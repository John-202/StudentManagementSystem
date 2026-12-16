-- CampusFlow 018: one scoped RPC per role dashboard (a single round trip each). All aggregation happens in SQL so the dashboards stay fast
-- and every number is limited to what the caller may see (permitted_departments / own records).

create or replace function public._semester_json(p_id uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select (select jsonb_build_object('id', s.id, 'semester', s.name, 'session', a.name, 'starts', s.start_date, 'ends', s.end_date, 'is_active', s.is_active,
            'registration_opens_at', s.registration_opens_at, 'registration_closes_at', s.registration_closes_at,
            'result_submission_deadline', s.result_submission_deadline, 'result_publication_date', s.result_publication_date)
          from public.semesters s join public.academic_sessions a on a.id = s.session_id where s.id = p_id) $$;
create or replace function public._active_semester_json() returns jsonb
language sql stable security definer set search_path = '' as $$ select public._semester_json((select id from public.semesters where is_active limit 1)) $$;
revoke execute on function public._semester_json(uuid) from public, anon, authenticated;
revoke execute on function public._active_semester_json() from public, anon, authenticated;

-- System administrator ----------------------------------------------------------------------------------------------
create or replace function public.dashboard_admin() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.has_permission('users.manage') then raise exception 'Not authorised' using errcode = '42501'; end if;
  return jsonb_build_object(
    'counts', jsonb_build_object('students', (select count(*) from public.students), 'lecturers', (select count(*) from public.lecturers),
      'departments', (select count(*) from public.departments where is_active), 'programmes', (select count(*) from public.programmes where is_active),
      'courses', (select count(*) from public.courses where is_active), 'accounts', (select count(*) from public.profiles)),
    'accounts_by_status', coalesce((select jsonb_object_agg(status, n) from (select status::text, count(*) n from public.profiles group by status) x), '{}'),
    'students_by_status', coalesce((select jsonb_object_agg(status, n) from (select academic_status::text status, count(*) n from public.students group by academic_status) x), '{}'),
    'accounts_by_role', coalesce((select jsonb_object_agg(code, n) from (select r.code, count(distinct ur.user_id) n from public.user_roles ur join public.roles r on r.id = ur.role_id group by r.code) x), '{}'),
    'students_by_department', coalesce((select jsonb_agg(jsonb_build_object('name', name, 'students', n) order by n desc) from (select d.name, count(*) n from public.students s join public.departments d on d.id = s.department_id group by d.name) x), '[]'),
    'semester', public._active_semester_json(),
    'unconfigured_settings', (select count(*) from public.system_settings where value is null),
    'recent_activity', case when public.has_permission('audit.view') then coalesce((select jsonb_agg(x) from (
        select a.created_at, coalesce(nullif(btrim(pr.first_name || ' ' || pr.last_name), ''), 'System') actor, a.action, a.entity_table
        from public.audit_logs a left join public.profiles pr on pr.id = a.actor_id order by a.created_at desc, a.id desc limit 8) x), '[]') else '[]'::jsonb end);
end $$;

-- Department administrator and HOD (scope = departments where the caller holds students.read) -----------------------------------
create or replace function public.dashboard_department() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare deps uuid[] := public.permitted_departments('students.read'); v_sem uuid := (select id from public.semesters where is_active limit 1);
begin
  if not public.has_any_permission('students.read') or cardinality(deps) = 0 then raise exception 'Not authorised' using errcode = '42501'; end if;
  return jsonb_build_object(
    'departments', coalesce((select jsonb_agg(name order by name) from public.departments where id = any(deps)), '[]'),
    'counts', jsonb_build_object('students', (select count(*) from public.students where department_id = any(deps)), 'lecturers', (select count(*) from public.lecturers where department_id = any(deps) and employment_status = 'active'),
      'courses', (select count(*) from public.courses where department_id = any(deps) and is_active), 'programmes', (select count(*) from public.programmes where department_id = any(deps) and is_active)),
    'students_by_level', coalesce((select jsonb_object_agg(level::text, n) from (select level, count(*) n from public.students where department_id = any(deps) group by level order by level) x), '{}'),
    'students_by_programme', coalesce((select jsonb_agg(jsonb_build_object('name', name, 'students', n) order by n desc) from (select p.name, count(*) n from public.students s join public.programmes p on p.id = s.programme_id where s.department_id = any(deps) group by p.name) x), '[]'),
    'registrations', coalesce((select jsonb_object_agg(status, n) from (select cr.status::text status, count(*) n from public.course_registrations cr join public.students s on s.id = cr.student_id
        where s.department_id = any(deps) and (v_sem is null or cr.semester_id = v_sem) group by cr.status) x), '{}'),
    'results', coalesce((select jsonb_object_agg(status, n) from (select r.status::text status, count(*) n from public.results r join public.courses c on c.id = r.course_id
        where c.department_id = any(deps) and (v_sem is null or r.semester_id = v_sem) group by r.status) x), '{}'),
    'performance', (select jsonb_build_object('results', count(*), 'mean', round(avg(r.total_score), 1), 'pass_rate', round(100.0 * count(*) filter (where gr.is_pass) / nullif(count(*), 0), 1))
        from public.results r join public.courses c on c.id = r.course_id left join public.grading_rules gr on gr.scale_id = r.scale_id and gr.letter = r.grade
        where r.status = 'published' and c.department_id = any(deps) and (v_sem is null or r.semester_id = v_sem)),
    'grade_distribution', coalesce((select jsonb_agg(jsonb_build_object('grade', grade, 'results', n) order by gp desc) from (select r.grade, max(r.grade_point) gp, count(*) n from public.results r join public.courses c on c.id = r.course_id
        where r.status = 'published' and c.department_id = any(deps) and (v_sem is null or r.semester_id = v_sem) group by r.grade) x), '[]'),
    'lecturer_activity', coalesce((select jsonb_agg(x) from (
        select pr.first_name || ' ' || pr.last_name lecturer, count(distinct lc.course_id) courses, count(r.id) results, (count(r.id) filter (where r.status <> 'draft')) submitted
        from public.lecturer_courses lc join public.lecturers l on l.id = lc.lecturer_id join public.profiles pr on pr.id = l.profile_id join public.courses c on c.id = lc.course_id
          left join public.results r on r.course_id = lc.course_id and r.semester_id = lc.semester_id
        where c.department_id = any(deps) and (v_sem is null or lc.semester_id = v_sem) group by l.id, pr.first_name, pr.last_name order by 3 desc, 1 limit 8) x), '[]'),
    'recent_registrations', coalesce((select jsonb_agg(x) from (
        select s.first_name || ' ' || s.last_name student, cr.status, cr.updated_at at from public.course_registrations cr join public.students s on s.id = cr.student_id
        where s.department_id = any(deps) and cr.status <> 'draft' order by cr.updated_at desc limit 6) x), '[]'),
    'recent_result_events', coalesce((select jsonb_agg(x) from (
        select c.code course, ra.action, max(ra.created_at) at, count(*) results from public.result_approvals ra join public.results r on r.id = ra.result_id join public.courses c on c.id = r.course_id
        where c.department_id = any(deps) group by c.code, ra.action, date_trunc('hour', ra.created_at) order by max(ra.created_at) desc limit 6) x), '[]'),
    'semester', public._active_semester_json());
end $$;

-- Lecturer ------------------------------------------------------------------------------------------------------------------
create or replace function public.dashboard_lecturer() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_lec uuid := public.current_lecturer_id(); v_sem uuid := (select id from public.semesters where is_active limit 1);
begin
  if v_lec is null then raise exception 'Not authorised' using errcode = '42501'; end if;
  return jsonb_build_object(
    'assignments', coalesce((select jsonb_agg(x order by (x->>'active')::boolean desc, x->>'code') from (
      select jsonb_build_object('course_id', c.id, 'semester_id', s.id, 'code', c.code, 'title', c.title, 'credits', c.credit_units, 'semester', s.name, 'session', a.name, 'active', s.is_active,
        'deadline', s.result_submission_deadline,
        'enrolled', (select count(*) from public.registration_items ri join public.course_registrations cr on cr.id = ri.registration_id where ri.course_id = c.id and cr.semester_id = s.id and cr.status = 'approved'),
        'results', coalesce((select jsonb_object_agg(st, n) from (select r.status::text st, count(*) n from public.results r where r.course_id = c.id and r.semester_id = s.id group by r.status) q), '{}')) x
      from public.lecturer_courses lc join public.courses c on c.id = lc.course_id join public.semesters s on s.id = lc.semester_id join public.academic_sessions a on a.id = s.session_id
      where lc.lecturer_id = v_lec) t), '[]'),
    'recent_events', coalesce((select jsonb_agg(x) from (
      select c.code course, ra.action, max(ra.created_at) at, count(*) results from public.result_approvals ra join public.results r on r.id = ra.result_id join public.courses c on c.id = r.course_id
      where (r.course_id, r.semester_id) in (select lc.course_id, lc.semester_id from public.lecturer_courses lc where lc.lecturer_id = v_lec)
      group by c.code, ra.action, date_trunc('hour', ra.created_at) order by max(ra.created_at) desc limit 6) x), '[]'),
    'students_this_semester', (select count(distinct cr.student_id) from public.lecturer_courses lc join public.registration_items ri on ri.course_id = lc.course_id
        join public.course_registrations cr on cr.id = ri.registration_id and cr.semester_id = lc.semester_id and cr.status = 'approved' where lc.lecturer_id = v_lec and (v_sem is null or lc.semester_id = v_sem)),
    'semester', public._active_semester_json());
end $$;

-- Student ---------------------------------------------------------------------------------------------------------------------
create or replace function public.dashboard_student() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_st uuid := public.current_student_id(); v_sem uuid; v_ok boolean; v_sgpa numeric; v_cgpa numeric; v_cred numeric; s jsonb;
begin
  if v_st is null then raise exception 'Not authorised' using errcode = '42501'; end if;
  -- the active semester, else the most recent semester in which this student registered (e.g. between semesters)
  v_sem := coalesce((select id from public.semesters where is_active limit 1),
    (select cr.semester_id from public.course_registrations cr join public.semesters sm on sm.id = cr.semester_id where cr.student_id = v_st order by sm.start_date desc limit 1));
  v_ok := (public.setting('gpa.calculation_method') #>> '{}') = 'credit_weighted';
  if v_ok then
    select round(sum(r.grade_point * ri.credit_units) / nullif(sum(ri.credit_units), 0), 2), sum(ri.credit_units) into v_cgpa, v_cred from public.results r join public.registration_items ri on ri.id = r.registration_item_id where r.student_id = v_st and r.status = 'published';
    select round(sum(r.grade_point * ri.credit_units) / nullif(sum(ri.credit_units), 0), 2) into v_sgpa from public.results r join public.registration_items ri on ri.id = r.registration_item_id where r.student_id = v_st and r.status = 'published' and r.semester_id = v_sem;
  end if;
  s := public._semester_json(v_sem);
  return jsonb_build_object(
    'profile', (select jsonb_build_object('student_number', st.student_number, 'first_name', st.first_name, 'last_name', st.last_name, 'level', st.level, 'status', st.academic_status, 'department', d.name, 'programme', p.name)
                from public.students st join public.departments d on d.id = st.department_id join public.programmes p on p.id = st.programme_id where st.id = v_st),
    'semester', s,
    'registration', (select jsonb_build_object('status', cr.status, 'total_credits', cr.total_credits, 'review_comment', cr.review_comment, 'courses', coalesce((select jsonb_agg(jsonb_build_object('code', c.code, 'title', c.title, 'credits', ri.credit_units, 'type', c.course_type) order by c.code)
                from public.registration_items ri join public.courses c on c.id = ri.course_id where ri.registration_id = cr.id), '[]'))
                from public.course_registrations cr where cr.student_id = v_st and cr.semester_id = v_sem),
    'gpa', jsonb_build_object('configured', coalesce(v_ok, false), 'semester', v_sgpa, 'cumulative', v_cgpa, 'credits', v_cred),
    'limits', jsonb_build_object('min', public.setting('registration.min_credits'), 'max', public.setting('registration.max_credits')),
    'recent_results', coalesce((select jsonb_agg(x) from (select c.code, c.title, r.total_score total, r.grade, r.grade_point, sem.name semester, r.published_at
        from public.results r join public.courses c on c.id = r.course_id join public.semesters sem on sem.id = r.semester_id where r.student_id = v_st and r.status = 'published' order by r.published_at desc limit 5) x), '[]'),
    'deadlines', coalesce((select jsonb_agg(d order by (d->>'at')::timestamptz) from (
        select jsonb_build_object('label', 'Registration opens', 'at', s->>'registration_opens_at') d where s is not null and s->>'registration_opens_at' is not null and (s->>'registration_opens_at')::timestamptz > now()
        union all select jsonb_build_object('label', 'Registration closes', 'at', s->>'registration_closes_at') where s is not null and s->>'registration_closes_at' is not null and (s->>'registration_closes_at')::timestamptz > now()
        union all select jsonb_build_object('label', 'Results published from', 'at', s->>'result_publication_date') where s is not null and s->>'result_publication_date' is not null and (s->>'result_publication_date')::timestamptz > now()
        union all select jsonb_build_object('label', 'Semester ends', 'at', s->>'ends') where s is not null and s->>'ends' is not null and (s->>'ends')::date >= current_date) q), '[]'));
end $$;

revoke execute on function public.dashboard_admin(), public.dashboard_department(), public.dashboard_lecturer(), public.dashboard_student() from public, anon;
grant  execute on function public.dashboard_admin(), public.dashboard_department(), public.dashboard_lecturer(), public.dashboard_student() to authenticated;
