-- CampusFlow 007: transactional business-rule RPCs. All SECURITY DEFINER, search_path pinned, caller re-verified inside.
-- Conventions: SQLSTATE 42501 = not authorised; P0001 = business rule violation (message safe to show).

create or replace function public._notify(p_user uuid, p_cat public.notification_category, p_title text, p_body text default null, p_link text default null)
returns void language sql security definer set search_path = '' as $$
  insert into public.notifications (user_id, category, title, body, link) values (p_user, p_cat, p_title, p_body, p_link) $$;

create or replace function public._setting_num(p_key text) returns numeric
language sql stable security definer set search_path = '' as $$
  select nullif(public.setting(p_key) #>> '{}', '')::numeric $$;

create or replace function public._setting_bool(p_key text) returns boolean
language sql stable security definer set search_path = '' as $$
  select nullif(public.setting(p_key) #>> '{}', '')::boolean $$;

-- Insert-time result guard (the update guard lives in 004).
create or replace function public.guard_result_insert() returns trigger
language plpgsql set search_path = '' as $$
declare v_ca numeric := public._setting_num('results.max_ca_score'); v_ex numeric := public._setting_num('results.max_exam_score');
begin
  if new.status <> 'draft' then raise exception 'Results must be created as draft'; end if;
  if v_ca is not null and new.ca_score   > v_ca then raise exception 'CA score exceeds maximum'; end if;
  if v_ex is not null and new.exam_score > v_ex then raise exception 'Exam score exceeds maximum'; end if;
  return new;
end $$;
create trigger trg_guard_result_ins before insert on public.results for each row execute function public.guard_result_insert();

create or replace function public._has_passed(p_student uuid, p_course uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.results r
    join public.grading_rules gr on gr.scale_id = r.scale_id and gr.letter = r.grade
    where r.student_id = p_student and r.course_id = p_course and r.status = 'published' and gr.is_pass) $$;

create or replace function public._assert_registration_open(p_semester uuid) returns void
language plpgsql stable security definer set search_path = '' as $$
declare s record;
begin
  select registration_opens_at o, registration_closes_at c into s from public.semesters where id = p_semester;
  if not found then raise exception 'Semester not found'; end if;
  if s.o is null or s.c is null then raise exception 'Registration period is not configured'; end if;
  if now() < s.o or now() > s.c then raise exception 'Registration period is closed'; end if;
end $$;

-- Shared registration rule engine. p_final = true applies the submission-only rules (min credits, policy configured).
create or replace function public._validate_registration(p_student uuid, p_semester uuid, p_courses uuid[], p_final boolean)
returns numeric language plpgsql stable security definer set search_path = '' as $$
declare st record; seq smallint; v_total numeric; v_min numeric := public._setting_num('registration.min_credits');
        v_max numeric := public._setting_num('registration.max_credits'); v_bad text;
begin
  select * into st from public.students where id = p_student;
  if st.academic_status <> 'active' then raise exception 'Student account is not active for registration'; end if;
  select sequence into seq from public.semesters where id = p_semester;
  if p_courses is null then p_courses := '{}'; end if;
  if (select count(distinct x) from unnest(p_courses) x) <> cardinality(p_courses) then raise exception 'Duplicate courses selected'; end if;
  if (select count(*) from public.courses where id = any(p_courses) and is_active) <> cardinality(p_courses) then
    raise exception 'One or more courses are unavailable'; end if;
  select string_agg(c.code, ', ') into v_bad from public.courses c
   where c.id = any(p_courses) and (c.level > st.level or c.semester_number <> seq
     or not exists (select 1 from public.course_programmes cp where cp.course_id = c.id and cp.programme_id = st.programme_id));
  if v_bad is not null then raise exception 'Not permitted for your programme, level or semester: %', v_bad; end if;
  select string_agg(distinct pc.code, ', ') into v_bad from public.course_prerequisites cp
    join public.courses pc on pc.id = cp.prerequisite_id
   where cp.course_id = any(p_courses) and not public._has_passed(p_student, cp.prerequisite_id);
  if v_bad is not null then raise exception 'Unmet prerequisites: %', v_bad; end if;
  if coalesce(public._setting_bool('registration.block_completed_courses'), false) then
    select string_agg(c.code, ', ') into v_bad from public.courses c where c.id = any(p_courses) and public._has_passed(p_student, c.id);
    if v_bad is not null then raise exception 'Already completed: %', v_bad; end if;
  end if;
  select coalesce(sum(credit_units), 0) into v_total from public.courses where id = any(p_courses);
  if v_max is not null and v_total > v_max then raise exception 'Credit limit exceeded (% > %)', v_total, v_max; end if;
  if p_final then
    if v_min is null or v_max is null or public._setting_bool('registration.approval_required') is null then
      raise exception 'Registration policy is not configured (requires institutional approval)'; end if;
    if cardinality(p_courses) = 0 then raise exception 'Select at least one course'; end if;
    if v_total < v_min then raise exception 'Below minimum credits (% < %)', v_total, v_min; end if;
  end if;
  return v_total;
end $$;

create or replace function public.get_available_courses(p_semester uuid)
returns table (course_id uuid, code text, title text, credit_units numeric, course_type public.course_type, level smallint,
               lecturers text, prerequisites text, already_passed boolean)
language plpgsql stable security definer set search_path = '' as $$
declare st record; seq smallint;
begin
  select * into st from public.students where id = public.current_student_id();
  if not found then raise exception 'Students only' using errcode = '42501'; end if;
  select sequence into seq from public.semesters where id = p_semester;
  return query
    select c.id, c.code, c.title, c.credit_units, c.course_type, c.level,
      (select string_agg(p.first_name || ' ' || p.last_name, ', ') from public.lecturer_courses lc
         join public.lecturers l on l.id = lc.lecturer_id join public.profiles p on p.id = l.profile_id
        where lc.course_id = c.id and lc.semester_id = p_semester),
      (select string_agg(pc.code, ', ') from public.course_prerequisites cp join public.courses pc on pc.id = cp.prerequisite_id where cp.course_id = c.id),
      public._has_passed(st.id, c.id)
    from public.courses c
    where c.is_active and c.level <= st.level and c.semester_number = seq
      and exists (select 1 from public.course_programmes cp where cp.course_id = c.id and cp.programme_id = st.programme_id)
    order by c.code;
end $$;

create or replace function public.save_registration_draft(p_semester uuid, p_course_ids uuid[]) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_student uuid := public.current_student_id(); v_reg public.course_registrations; v_total numeric;
begin
  if v_student is null then raise exception 'Students only' using errcode = '42501'; end if;
  perform public._assert_registration_open(p_semester);
  insert into public.course_registrations (student_id, semester_id) values (v_student, p_semester) on conflict (student_id, semester_id) do nothing;
  select * into v_reg from public.course_registrations where student_id = v_student and semester_id = p_semester for update;
  if v_reg.status not in ('draft', 'rejected') then raise exception 'Registration is locked (status: %)', v_reg.status; end if;
  v_total := public._validate_registration(v_student, p_semester, p_course_ids, false);
  update public.course_registrations set status = 'draft' where id = v_reg.id;
  delete from public.registration_items where registration_id = v_reg.id;
  insert into public.registration_items (registration_id, course_id, credit_units)
    select v_reg.id, c.id, c.credit_units from public.courses c where c.id = any(coalesce(p_course_ids, '{}'));
  update public.course_registrations set total_credits = v_total where id = v_reg.id;
  return v_reg.id;
end $$;

create or replace function public.submit_registration(p_semester uuid) returns public.registration_status
language plpgsql security definer set search_path = '' as $$
declare v_student uuid := public.current_student_id(); v_reg public.course_registrations; v_total numeric; v_new public.registration_status;
begin
  if v_student is null then raise exception 'Students only' using errcode = '42501'; end if;
  perform public._assert_registration_open(p_semester);
  select * into v_reg from public.course_registrations where student_id = v_student and semester_id = p_semester for update;
  if not found or v_reg.status <> 'draft' then raise exception 'No draft registration to submit'; end if;
  v_total := public._validate_registration(v_student, p_semester,
      array(select course_id from public.registration_items where registration_id = v_reg.id), true);
  v_new := case when public._setting_bool('registration.approval_required') then 'pending_approval' else 'approved' end;
  update public.course_registrations set status = v_new, total_credits = v_total, submitted_at = now() where id = v_reg.id;
  perform public._notify((select profile_id from public.students where id = v_student), 'registration',
    case v_new when 'approved' then 'Registration approved' else 'Registration submitted for approval' end);
  return v_new;
end $$;

create or replace function public.review_registration(p_registration uuid, p_approve boolean, p_comment text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare r public.course_registrations;
begin
  select * into r from public.course_registrations where id = p_registration for update;
  if not found then raise exception 'Registration not found'; end if;
  if not public.has_permission('registrations.review', public.student_department(r.student_id)) then
    raise exception 'Not authorised' using errcode = '42501'; end if;
  if r.status <> 'pending_approval' then raise exception 'Registration is not pending approval'; end if;
  if not p_approve and length(btrim(coalesce(p_comment, ''))) = 0 then raise exception 'A comment is required to reject'; end if;
  update public.course_registrations set status = (case when p_approve then 'approved' else 'rejected' end)::public.registration_status,
    reviewed_by = (select auth.uid()), reviewed_at = now(), review_comment = p_comment where id = r.id;
  perform public._notify((select profile_id from public.students where id = r.student_id), 'registration',
    case when p_approve then 'Registration approved' else 'Registration rejected' end, p_comment);
end $$;

-- Results ---------------------------------------------------------------
create or replace function public.save_scores(p_course uuid, p_semester uuid, p_scores jsonb) returns integer
language plpgsql security definer set search_path = '' as $$
declare e jsonb; v_ri record; v_res public.results; n integer := 0; v_ca numeric; v_ex numeric;
begin
  if not public.lecturer_teaches_course(p_course, p_semester) then raise exception 'Not assigned to this course' using errcode = '42501'; end if;
  for e in select * from jsonb_array_elements(p_scores) loop
    v_ca := nullif(e->>'ca', '')::numeric; v_ex := nullif(e->>'exam', '')::numeric;
    select ri.id, cr.student_id into v_ri from public.registration_items ri
      join public.course_registrations cr on cr.id = ri.registration_id
     where ri.id = (e->>'registration_item_id')::uuid and ri.course_id = p_course and cr.semester_id = p_semester and cr.status = 'approved';
    if not found then raise exception 'Student is not enrolled in this course'; end if;
    select * into v_res from public.results where registration_item_id = v_ri.id for update;
    if not found then
      insert into public.results (registration_item_id, student_id, course_id, semester_id, ca_score, exam_score, entered_by)
        values (v_ri.id, v_ri.student_id, p_course, p_semester, v_ca, v_ex, (select auth.uid()));
    elsif v_res.status in ('draft', 'rejected') then
      update public.results set ca_score = v_ca, exam_score = v_ex, status = 'draft', entered_by = (select auth.uid()) where id = v_res.id;
    else raise exception 'Results already % and cannot be edited', v_res.status;
    end if;
    n := n + 1;
  end loop;
  return n;
end $$;

create or replace function public.submit_results(p_course uuid, p_semester uuid) returns integer
language plpgsql security definer set search_path = '' as $$
declare v_scale uuid; r public.results; g record; n integer := 0; v_deadline timestamptz; v_enrolled integer; v_dept uuid;
begin
  if not public.lecturer_teaches_course(p_course, p_semester) then raise exception 'Not assigned to this course' using errcode = '42501'; end if;
  select result_submission_deadline into v_deadline from public.semesters where id = p_semester;
  if v_deadline is not null and now() > v_deadline then raise exception 'Result submission deadline has passed'; end if;
  select id into v_scale from public.grading_scales where is_active;
  if v_scale is null then raise exception 'No active grading scale (requires institutional configuration)'; end if;
  select count(*) into v_enrolled from public.registration_items ri join public.course_registrations cr on cr.id = ri.registration_id
   where ri.course_id = p_course and cr.semester_id = p_semester and cr.status = 'approved';
  if v_enrolled = 0 or (select count(*) from public.results where course_id = p_course and semester_id = p_semester
        and ca_score is not null and exam_score is not null) <> v_enrolled then
    raise exception 'Scores must be completed for all % enrolled students', v_enrolled; end if;
  for r in select * from public.results where course_id = p_course and semester_id = p_semester and status in ('draft', 'rejected') for update loop
    select * into g from public.compute_grade(r.ca_score + r.exam_score, v_scale);
    update public.results set scale_id = v_scale, grade = g.letter, grade_point = g.grade_point, status = 'submitted', submitted_at = now() where id = r.id;
    insert into public.result_approvals (result_id, action, actor_id) values (r.id, 'submitted', (select auth.uid()));
    n := n + 1;
  end loop;
  if n = 0 then raise exception 'Nothing to submit'; end if;
  v_dept := public.course_department(p_course);
  perform public._notify(ur.user_id, 'results', 'Results submitted for review')
    from public.user_roles ur join public.roles ro on ro.id = ur.role_id and ro.code = 'hod' where ur.department_id = v_dept;
  return n;
end $$;

create or replace function public.review_results(p_course uuid, p_semester uuid, p_approve boolean, p_comment text default null)
returns integer language plpgsql security definer set search_path = '' as $$
declare r public.results; n integer := 0;
begin
  if not public.has_permission('results.review', public.course_department(p_course)) then raise exception 'Not authorised' using errcode = '42501'; end if;
  if not p_approve and length(btrim(coalesce(p_comment, ''))) = 0 then raise exception 'A comment is required to reject'; end if;
  for r in select * from public.results where course_id = p_course and semester_id = p_semester and status = 'submitted' for update loop
    update public.results set status = (case when p_approve then 'approved' else 'rejected' end)::public.result_status where id = r.id;
    insert into public.result_approvals (result_id, action, actor_id, comment)
      values (r.id, case when p_approve then 'approved' else 'rejected' end, (select auth.uid()), p_comment);
    n := n + 1;
  end loop;
  if n = 0 then raise exception 'No submitted results to review'; end if;
  perform public._notify(l.profile_id, 'results', case when p_approve then 'Results approved' else 'Results rejected' end, p_comment)
    from public.lecturer_courses lc join public.lecturers l on l.id = lc.lecturer_id where lc.course_id = p_course and lc.semester_id = p_semester;
  return n;
end $$;

create or replace function public.publish_results(p_course uuid, p_semester uuid) returns integer
language plpgsql security definer set search_path = '' as $$
declare r public.results; n integer := 0; v_pub timestamptz;
begin
  if not public.has_permission('results.publish', public.course_department(p_course)) then raise exception 'Not authorised' using errcode = '42501'; end if;
  select result_publication_date into v_pub from public.semesters where id = p_semester;
  if v_pub is not null and now() < v_pub then raise exception 'Publication date has not been reached'; end if;
  for r in select * from public.results where course_id = p_course and semester_id = p_semester and status = 'approved' for update loop
    update public.results set status = 'published', published_at = now() where id = r.id;
    insert into public.result_approvals (result_id, action, actor_id) values (r.id, 'published', (select auth.uid()));
    perform public._notify((select profile_id from public.students where id = r.student_id), 'results', 'Results published');
    n := n + 1;
  end loop;
  if n = 0 then raise exception 'No approved results to publish'; end if;
  return n;
end $$;

create or replace function public.amend_result(p_result uuid, p_ca numeric, p_exam numeric, p_requested_by uuid, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare r public.results; g record;
begin
  select * into r from public.results where id = p_result for update;
  if not found then raise exception 'Result not found'; end if;
  if not public.has_permission('results.amend', public.course_department(r.course_id)) then raise exception 'Not authorised' using errcode = '42501'; end if;
  if r.status <> 'published' then raise exception 'Only published results are amended here'; end if;
  if p_requested_by is null or p_requested_by = (select auth.uid()) then raise exception 'Requester and authoriser must be different people'; end if;
  if length(btrim(coalesce(p_reason, ''))) < 10 then raise exception 'A reason of at least 10 characters is required'; end if;
  select * into g from public.compute_grade(p_ca + p_exam, r.scale_id);
  perform set_config('campusflow.amendment', 'on', true);
  update public.results set ca_score = p_ca, exam_score = p_exam, grade = g.letter, grade_point = g.grade_point where id = r.id;
  perform set_config('campusflow.amendment', 'off', true);
  insert into public.result_amendments (result_id, old_ca, old_exam, old_grade, new_ca, new_exam, new_grade, reason, requested_by, authorised_by)
    values (r.id, r.ca_score, r.exam_score, r.grade, p_ca, p_exam, g.letter, p_reason, p_requested_by, (select auth.uid()));
  perform public._notify((select profile_id from public.students where id = r.student_id), 'results', 'A published result was amended');
end $$;

create or replace function public.calc_gpa(p_student uuid, p_semester uuid default null)
returns table (gpa numeric, credits numeric) language plpgsql stable security definer set search_path = '' as $$
begin
  if not (p_student = public.current_student_id() or public.has_permission('students.read', public.student_department(p_student))) then
    raise exception 'Not authorised' using errcode = '42501'; end if;
  if public.setting('gpa.calculation_method') #>> '{}' is distinct from 'credit_weighted' then
    raise exception 'GPA method is not configured (supported: credit_weighted)'; end if;
  return query select round(sum(r.grade_point * ri.credit_units) / nullif(sum(ri.credit_units), 0), 2), sum(ri.credit_units)
    from public.results r join public.registration_items ri on ri.id = r.registration_item_id
   where r.student_id = p_student and r.status = 'published' and (p_semester is null or r.semester_id = p_semester);
end $$;

-- Admin helpers ---------------------------------------------------------
-- Convention: boundaries use 2-decimal steps (next.min = prev.max + 0.01), first min = 0, last max = max_ca + max_exam.
create or replace function public.activate_grading_scale(p_scale uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_top numeric := public._setting_num('results.max_ca_score') + public._setting_num('results.max_exam_score'); prev numeric := -0.01; r record;
begin
  if not public.has_permission('grading.manage') then raise exception 'Not authorised' using errcode = '42501'; end if;
  if v_top is null then raise exception 'Maximum scores must be configured first'; end if;
  for r in select * from public.grading_rules where scale_id = p_scale order by min_score loop
    if r.min_score <> prev + 0.01 then raise exception 'Grade boundaries have a gap or overlap at %', r.min_score; end if;
    prev := r.max_score;
  end loop;
  if prev <> v_top then raise exception 'Grade boundaries must end at %', v_top; end if;
  update public.grading_scales set is_active = false where is_active and id <> p_scale;
  update public.grading_scales set is_active = true, requires_policy_confirmation = false where id = p_scale;
end $$;

create or replace function public.set_active_semester(p_semester uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_session uuid;
begin
  if not public.has_permission('sessions.manage') then raise exception 'Not authorised' using errcode = '42501'; end if;
  select session_id into v_session from public.semesters where id = p_semester;
  if v_session is null then raise exception 'Semester not found'; end if;
  update public.semesters set is_active = false where is_active;
  update public.academic_sessions set is_active = false where is_active and id <> v_session;
  update public.academic_sessions set is_active = true where id = v_session;
  update public.semesters set is_active = true where id = p_semester;
end $$;

create or replace function public.update_own_profile(p_phone text, p_address text) returns void
language plpgsql security definer set search_path = '' as $$
declare v uuid := public.current_student_id();
begin
  if v is null then raise exception 'Students only' using errcode = '42501'; end if;
  update public.students set phone = p_phone, address = p_address where id = v;
  update public.profiles set phone = p_phone where id = (select auth.uid());
end $$;

-- Execution privileges: nothing for anon; authenticated may call (each function re-checks the caller).
revoke execute on all functions in schema public from public, anon;
grant  execute on all functions in schema public to authenticated;
