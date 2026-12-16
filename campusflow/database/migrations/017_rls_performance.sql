-- CampusFlow 017: RLS performance. Found by the F1 load test (20k students / 120k results): unfiltered reads of `results` took 14-24 s because
-- policies called has_permission(..., course_department(course_id)) once PER ROW. Permitted departments are now computed once per query
-- (InitPlan via `(select ...)`) and matched with hashed semi-joins. Semantics are unchanged; the full SQL suite is the regression test.

-- Departments where the caller holds a permission: all departments for a global grant, else the departments of scoped grants.
create or replace function public.permitted_departments(p_code text) returns uuid[]
language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(distinct x), '{}'::uuid[]) from (
    select d.id x from public.departments d
     where exists (select 1 from public.user_roles ur join public.profiles pr on pr.id = ur.user_id and pr.status = 'active'
                     join public.role_permissions rp on rp.role_id = ur.role_id join public.permissions p on p.id = rp.permission_id and p.code = p_code
                    where ur.user_id = (select auth.uid()) and rp.scope = 'global' and ur.department_id is null)
    union
    select ur.department_id from public.user_roles ur join public.profiles pr on pr.id = ur.user_id and pr.status = 'active'
      join public.role_permissions rp on rp.role_id = ur.role_id join public.permissions p on p.id = rp.permission_id and p.code = p_code
     where ur.user_id = (select auth.uid()) and rp.scope = 'department' and ur.department_id is not null) t $$;

create or replace function public.permitted_departments_any(p_codes text[]) returns uuid[]
language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(distinct x), '{}'::uuid[]) from unnest(p_codes) c, lateral unnest(public.permitted_departments(c)) x $$;

create or replace function public.students_in_departments(p_code text) returns setof uuid
language sql stable security definer set search_path = '' as $$
  select s.id from public.students s where s.department_id = any((select public.permitted_departments(p_code))::uuid[]) $$;

create or replace function public.my_taught_course_semesters() returns table (course_id uuid, semester_id uuid)
language sql stable security definer set search_path = '' as $$
  select lc.course_id, lc.semester_id from public.lecturer_courses lc where lc.lecturer_id = public.current_lecturer_id() $$;

create or replace function public.lecturer_registration_ids() returns setof uuid
language sql stable security definer set search_path = '' as $$
  select distinct cr.id from public.lecturer_courses lc join public.registration_items ri on ri.course_id = lc.course_id
    join public.course_registrations cr on cr.id = ri.registration_id and cr.semester_id = lc.semester_id and cr.status = 'approved'
   where lc.lecturer_id = public.current_lecturer_id() $$;

revoke execute on function public.permitted_departments(text), public.permitted_departments_any(text[]), public.students_in_departments(text),
  public.my_taught_course_semesters(), public.lecturer_registration_ids() from public, anon;
grant  execute on function public.permitted_departments(text), public.permitted_departments_any(text[]), public.students_in_departments(text),
  public.my_taught_course_semesters(), public.lecturer_registration_ids() to authenticated;

-- Hot-path policies, rewritten set-based.
drop policy if exists students_select on public.students;
create policy students_select on public.students for select to authenticated using (
  (profile_id = (select auth.uid()) and is_active_account()) or department_id = any((select public.permitted_departments('students.read'))::uuid[]));
drop policy if exists lecturers_select on public.lecturers;
create policy lecturers_select on public.lecturers for select to authenticated using (
  (profile_id = (select auth.uid()) and is_active_account()) or department_id = any((select public.permitted_departments('lecturers.read'))::uuid[]));
drop policy if exists reg_select on public.course_registrations;
create policy reg_select on public.course_registrations for select to authenticated using (
  student_id = (select public.current_student_id())
  or student_id in (select public.students_in_departments('registrations.read'))
  or id in (select public.lecturer_registration_ids()));
drop policy if exists ritems_select on public.registration_items;
create policy ritems_select on public.registration_items for select to authenticated using (registration_id in (select id from public.course_registrations));
drop policy if exists results_select on public.results;
create policy results_select on public.results for select to authenticated using (
  (student_id = (select public.current_student_id()) and status = 'published')
  or (course_id, semester_id) in (select t.course_id, t.semester_id from public.my_taught_course_semesters() t)
  or course_id in (select c.id from public.courses c where c.department_id = any((select public.permitted_departments_any(array['results.review', 'results.publish']))::uuid[])));
drop policy if exists rapp_select on public.result_approvals;
create policy rapp_select on public.result_approvals for select to authenticated using (
  result_id in (select r.id from public.results r where r.student_id is distinct from (select public.current_student_id())));

-- Report RPCs: same logic as migration 014, scope check evaluated once instead of per row.
create or replace function public.report_population(p_department uuid default null, p_programme uuid default null, p_level smallint default null, p_status public.student_status default null)
returns table (department text, programme text, level smallint, status public.student_status, students int)
language sql stable security definer set search_path = '' as $$
  select d.name, p.name, s.level, s.academic_status, count(*)::int
  from public.students s join public.departments d on d.id = s.department_id join public.programmes p on p.id = s.programme_id
  where (p_department is null or s.department_id = p_department) and (p_programme is null or s.programme_id = p_programme)
    and (p_level is null or s.level = p_level) and (p_status is null or s.academic_status = p_status)
    and s.department_id = any((select public.permitted_departments('reports.view'))::uuid[])
  group by d.name, p.name, s.level, s.academic_status order by d.name, p.name, s.level, s.academic_status $$;

create or replace function public.report_registrations(p_semester uuid default null, p_department uuid default null, p_programme uuid default null, p_level smallint default null,
                                                         p_from timestamptz default null, p_to timestamptz default null)
returns table (department text, programme text, level smallint, status public.registration_status, registrations int, total_credits numeric, avg_credits numeric)
language sql stable security definer set search_path = '' as $$
  select d.name, p.name, s.level, cr.status, count(*)::int, sum(cr.total_credits), round(avg(cr.total_credits), 1)
  from public.course_registrations cr join public.students s on s.id = cr.student_id
    join public.departments d on d.id = s.department_id join public.programmes p on p.id = s.programme_id
  where (p_semester is null or cr.semester_id = p_semester) and (p_department is null or s.department_id = p_department) and (p_programme is null or s.programme_id = p_programme)
    and (p_level is null or s.level = p_level) and (p_from is null or coalesce(cr.submitted_at, cr.created_at) >= p_from) and (p_to is null or coalesce(cr.submitted_at, cr.created_at) <= p_to)
    and s.department_id = any((select public.permitted_departments('reports.view'))::uuid[])
  group by d.name, p.name, s.level, cr.status order by d.name, p.name, s.level, cr.status $$;

create or replace function public.report_lecturer_assignments(p_semester uuid default null, p_department uuid default null)
returns table (lecturer text, staff_number text, department text, course_code text, course_title text, semester text, session text, enrolled int)
language sql stable security definer set search_path = '' as $$
  select pr.last_name || ', ' || pr.first_name, l.staff_number, d.name, c.code, c.title, sem.name, a.name,
         (select count(*)::int from public.registration_items ri join public.course_registrations cr on cr.id = ri.registration_id
           where ri.course_id = c.id and cr.semester_id = sem.id and cr.status = 'approved')
  from public.lecturer_courses lc join public.lecturers l on l.id = lc.lecturer_id join public.profiles pr on pr.id = l.profile_id
    join public.courses c on c.id = lc.course_id join public.departments d on d.id = c.department_id
    join public.semesters sem on sem.id = lc.semester_id join public.academic_sessions a on a.id = sem.session_id
  where (p_semester is null or lc.semester_id = p_semester) and (p_department is null or c.department_id = p_department)
    and c.department_id = any((select public.permitted_departments('reports.view'))::uuid[])
  order by a.name desc, sem.name, c.code, pr.last_name $$;

create or replace function public.report_course_performance(p_semester uuid default null, p_department uuid default null, p_programme uuid default null, p_level smallint default null)
returns table (department text, course_code text, course_title text, semester text, session text, students int, mean_score numeric, min_score numeric, max_score numeric, pass_rate numeric)
language sql stable security definer set search_path = '' as $$
  select d.name, c.code, c.title, sem.name, a.name, count(*)::int, round(avg(r.total_score), 1), min(r.total_score), max(r.total_score),
         round(100.0 * count(*) filter (where gr.is_pass) / count(*), 1)
  from public.results r join public.courses c on c.id = r.course_id join public.departments d on d.id = c.department_id
    join public.semesters sem on sem.id = r.semester_id join public.academic_sessions a on a.id = sem.session_id join public.students s on s.id = r.student_id
    left join public.grading_rules gr on gr.scale_id = r.scale_id and gr.letter = r.grade
  where r.status = 'published' and (p_semester is null or r.semester_id = p_semester) and (p_department is null or c.department_id = p_department)
    and (p_programme is null or s.programme_id = p_programme) and (p_level is null or s.level = p_level) and c.department_id = any((select public.permitted_departments('reports.view'))::uuid[])
  group by d.name, c.code, c.title, sem.name, a.name, sem.start_date order by sem.start_date desc, c.code $$;

create or replace function public.report_grade_distribution(p_semester uuid default null, p_department uuid default null, p_programme uuid default null, p_level smallint default null)
returns table (grade text, grade_point numeric, students int)
language sql stable security definer set search_path = '' as $$
  select r.grade, r.grade_point, count(*)::int
  from public.results r join public.courses c on c.id = r.course_id join public.students s on s.id = r.student_id
  where r.status = 'published' and (p_semester is null or r.semester_id = p_semester) and (p_department is null or c.department_id = p_department)
    and (p_programme is null or s.programme_id = p_programme) and (p_level is null or s.level = p_level) and c.department_id = any((select public.permitted_departments('reports.view'))::uuid[])
  group by r.grade, r.grade_point order by r.grade_point desc, r.grade $$;

create or replace function public.report_gpa_distribution(p_semester uuid default null, p_department uuid default null, p_programme uuid default null, p_level smallint default null)
returns table (band text, band_min numeric, band_max numeric, students int)
language plpgsql stable security definer set search_path = '' as $$
declare m numeric;
begin
  if not public.has_any_permission('reports.view') then return; end if;
  if public.setting('gpa.calculation_method') #>> '{}' is distinct from 'credit_weighted' then raise exception 'GPA method is not configured (supported: credit_weighted)'; end if;
  select coalesce((select max(gr.grade_point) from public.grading_rules gr join public.grading_scales gs on gs.id = gr.scale_id where gs.is_active),
                  (select max(grade_point) from public.results where status = 'published')) into m;
  if m is null or m <= 0 then return; end if;
  return query
    with g as (
      select r.student_id, sum(r.grade_point * ri.credit_units) / nullif(sum(ri.credit_units), 0) gpa
      from public.results r join public.registration_items ri on ri.id = r.registration_item_id join public.students s on s.id = r.student_id
      where r.status = 'published' and (p_semester is null or r.semester_id = p_semester) and (p_department is null or s.department_id = p_department)
        and (p_programme is null or s.programme_id = p_programme) and (p_level is null or s.level = p_level) and s.department_id = any((select public.permitted_departments('reports.view'))::uuid[])
      group by r.student_id),
    b as (select least(floor(gpa / (m / 4)), 3)::int as i from g where gpa is not null)
    select round(i.n * m / 4, 2)::text || '–' || round((i.n + 1) * m / 4, 2)::text, round(i.n * m / 4, 2), round((i.n + 1) * m / 4, 2), (select count(*)::int from b where b.i = i.n)
    from generate_series(0, 3) as i(n) order by i.n;
end $$;

create or replace function public.report_result_status(p_semester uuid default null, p_department uuid default null)
returns table (department text, course_code text, course_title text, semester text, session text, draft int, submitted int, approved int, rejected int, published int)
language sql stable security definer set search_path = '' as $$
  select d.name, c.code, c.title, sem.name, a.name,
         (count(*) filter (where r.status = 'draft'))::int, (count(*) filter (where r.status = 'submitted'))::int, (count(*) filter (where r.status = 'approved'))::int,
         (count(*) filter (where r.status = 'rejected'))::int, (count(*) filter (where r.status = 'published'))::int
  from public.results r join public.courses c on c.id = r.course_id join public.departments d on d.id = c.department_id
    join public.semesters sem on sem.id = r.semester_id join public.academic_sessions a on a.id = sem.session_id
  where (p_semester is null or r.semester_id = p_semester) and (p_department is null or c.department_id = p_department) and c.department_id = any((select public.permitted_departments('reports.view'))::uuid[])
  group by d.name, c.code, c.title, sem.name, a.name, sem.start_date order by sem.start_date desc, c.code $$;
