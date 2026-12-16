-- CampusFlow 006: privileges, policy helpers, RLS policies.
-- Model: tables are READ via RLS; sensitive tables are WRITTEN only through SECURITY DEFINER RPCs (007).

-- Privileges --------------------------------------------------------------
revoke all on all tables in schema public from anon, authenticated;
grant select on all tables in schema public to authenticated;
-- Direct writes allowed only on configuration/admin tables (each still gated by a policy below).
grant insert, update on profiles, departments, programmes, academic_sessions, semesters, students, lecturers,
      courses, grading_scales, announcements, system_settings, roles, permissions to authenticated;
grant insert, update, delete on user_roles, role_permissions, course_programmes, course_prerequisites,
      lecturer_courses, grading_rules to authenticated;
-- Notifications: users may only flip read_at on their own rows.
grant update (read_at) on notifications to authenticated;
-- NOT granted (RPC only): course_registrations, registration_items, results, result_approvals,
-- result_amendments, notifications insert, audit_logs writes.

-- Policy helpers (SECURITY DEFINER avoids RLS recursion; search_path pinned) ---
-- Suspended accounts keep a valid JWT until it expires, so every own-row policy must also check account status.
create or replace function public.is_active_account() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profiles where id = (select auth.uid()) and status = 'active') $$;

create or replace function public.course_department(p_course uuid) returns uuid
language sql stable security definer set search_path = '' as $$
  select department_id from public.courses where id = p_course $$;

create or replace function public.student_department(p_student uuid) returns uuid
language sql stable security definer set search_path = '' as $$
  select department_id from public.students where id = p_student $$;

create or replace function public.lecturer_teaches_course(p_course uuid, p_semester uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select public.current_lecturer_id() is not null and exists (
    select 1 from public.lecturer_courses lc
    where lc.lecturer_id = public.current_lecturer_id() and lc.course_id = p_course and lc.semester_id = p_semester) $$;

create or replace function public.lecturer_teaches_student(p_student uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select public.current_lecturer_id() is not null and exists (
    select 1 from public.registration_items ri
    join public.course_registrations cr on cr.id = ri.registration_id
    join public.lecturer_courses lc on lc.course_id = ri.course_id and lc.semester_id = cr.semester_id
    where cr.student_id = p_student and cr.status = 'approved' and lc.lecturer_id = public.current_lecturer_id()) $$;

create or replace function public.lecturer_sees_registration(p_reg uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select public.current_lecturer_id() is not null and exists (
    select 1 from public.registration_items ri
    join public.course_registrations cr on cr.id = ri.registration_id
    join public.lecturer_courses lc on lc.course_id = ri.course_id and lc.semester_id = cr.semester_id
    where cr.id = p_reg and cr.status = 'approved' and lc.lecturer_id = public.current_lecturer_id()) $$;

create or replace function public.announcement_visible(p_dept uuid, p_prog uuid, p_level smallint) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.students s
          where s.id = public.current_student_id()
            and (p_dept is null or s.department_id = p_dept)
            and (p_prog is null or s.programme_id = p_prog)
            and (p_level is null or s.level = p_level))
      or exists (select 1 from public.lecturers l
          where l.id = public.current_lecturer_id() and (p_dept is null or l.department_id = p_dept))
      or exists (select 1 from public.user_roles ur
          where ur.user_id = (select auth.uid()) and public.is_active_account() and (p_dept is null or ur.department_id is null or ur.department_id = p_dept)
            and ur.role_id in (select id from public.roles where code <> 'student')) $$;

-- Policies ----------------------------------------------------------------
-- Identity
create policy profiles_select on profiles for select to authenticated using (
  (id = (select auth.uid()) and is_active_account()) or has_permission('users.manage')
  or exists (select 1 from students s where s.profile_id = profiles.id and has_permission('students.read', s.department_id))
  or exists (select 1 from lecturers l where l.profile_id = profiles.id and has_permission('lecturers.read', l.department_id)));
create policy profiles_update on profiles for update to authenticated
  using (has_permission('users.manage')) with check (has_permission('users.manage'));
create policy profiles_insert on profiles for insert to authenticated with check (has_permission('users.manage'));

create policy roles_select on roles for select to authenticated using (true);
create policy roles_write on roles for all to authenticated using (has_permission('roles.assign')) with check (has_permission('roles.assign'));
create policy perms_select on permissions for select to authenticated using (true);
create policy perms_write on permissions for all to authenticated using (has_permission('roles.assign')) with check (has_permission('roles.assign'));
create policy rp_select on role_permissions for select to authenticated using (true);
create policy rp_write on role_permissions for all to authenticated using (has_permission('roles.assign')) with check (has_permission('roles.assign'));
create policy ur_select on user_roles for select to authenticated using ((user_id = (select auth.uid()) and is_active_account()) or has_permission('roles.assign'));
create policy ur_write on user_roles for all to authenticated using (has_permission('roles.assign')) with check (has_permission('roles.assign'));

-- Reference data: readable by any signed-in user, writable by permission
create policy dept_select on departments for select to authenticated using (true);
create policy dept_write  on departments for all to authenticated using (has_permission('departments.manage')) with check (has_permission('departments.manage'));
create policy prog_select on programmes for select to authenticated using (true);
create policy prog_write  on programmes for all to authenticated using (has_permission('programmes.manage')) with check (has_permission('programmes.manage'));
create policy sess_select on academic_sessions for select to authenticated using (true);
create policy sess_write  on academic_sessions for all to authenticated using (has_permission('sessions.manage')) with check (has_permission('sessions.manage'));
create policy sem_select  on semesters for select to authenticated using (true);
create policy sem_write   on semesters for all to authenticated using (has_permission('sessions.manage')) with check (has_permission('sessions.manage'));
create policy gs_select   on grading_scales for select to authenticated using (true);
create policy gs_write    on grading_scales for all to authenticated using (has_permission('grading.manage')) with check (has_permission('grading.manage'));
create policy gr_select   on grading_rules for select to authenticated using (true);
create policy gr_write    on grading_rules for all to authenticated using (has_permission('grading.manage')) with check (has_permission('grading.manage'));
create policy set_select  on system_settings for select to authenticated using (true);
create policy set_write   on system_settings for all to authenticated using (has_permission('settings.manage')) with check (has_permission('settings.manage'));

-- People
create policy students_select on students for select to authenticated using (
  (profile_id = (select auth.uid()) and is_active_account()) or has_permission('students.read', department_id) or lecturer_teaches_student(id));
create policy students_insert on students for insert to authenticated with check (has_permission('students.manage', department_id));
create policy students_update on students for update to authenticated
  using (has_permission('students.manage', department_id)) with check (has_permission('students.manage', department_id));
create policy lecturers_select on lecturers for select to authenticated using (
  (profile_id = (select auth.uid()) and is_active_account()) or has_permission('lecturers.read', department_id));
create policy lecturers_insert on lecturers for insert to authenticated with check (has_permission('lecturers.manage', department_id));
create policy lecturers_update on lecturers for update to authenticated
  using (has_permission('lecturers.manage', department_id)) with check (has_permission('lecturers.manage', department_id));

-- Courses (catalogue readable; writes scoped to course department)
create policy courses_select on courses for select to authenticated using (true);
create policy courses_insert on courses for insert to authenticated with check (has_permission('courses.manage', department_id));
create policy courses_update on courses for update to authenticated
  using (has_permission('courses.manage', department_id)) with check (has_permission('courses.manage', department_id));
create policy cprog_select on course_programmes for select to authenticated using (true);
create policy cprog_write  on course_programmes for all to authenticated
  using (has_permission('courses.manage', course_department(course_id))) with check (has_permission('courses.manage', course_department(course_id)));
create policy cpre_select on course_prerequisites for select to authenticated using (true);
create policy cpre_write  on course_prerequisites for all to authenticated
  using (has_permission('courses.manage', course_department(course_id))) with check (has_permission('courses.manage', course_department(course_id)));
create policy lc_select on lecturer_courses for select to authenticated using (
  lecturer_id = current_lecturer_id() or has_permission('lecturers.read', course_department(course_id)));
create policy lc_write on lecturer_courses for all to authenticated
  using (has_permission('courses.assign_lecturer', course_department(course_id)))
  with check (has_permission('courses.assign_lecturer', course_department(course_id)));

-- Registration (read-only via API; writes via RPC)
create policy reg_select on course_registrations for select to authenticated using (
  student_id = current_student_id() or has_permission('registrations.read', student_department(student_id))
  or lecturer_sees_registration(id));
create policy ritems_select on registration_items for select to authenticated using (
  exists (select 1 from course_registrations cr where cr.id = registration_id)  -- inherits reg_select
  and (course_id in (select id from courses) ) );

-- Results: students see ONLY their own PUBLISHED rows
create policy results_select on results for select to authenticated using (
  (student_id = current_student_id() and status = 'published')
  or lecturer_teaches_course(course_id, semester_id)
  or has_permission('results.review', course_department(course_id))
  or has_permission('results.publish', course_department(course_id)));
create policy rapp_select on result_approvals for select to authenticated using (
  exists (select 1 from results r where r.id = result_id and r.student_id is distinct from current_student_id()));
create policy ramend_select on result_amendments for select to authenticated using (
  exists (select 1 from results r where r.id = result_id
          and (has_permission('results.amend', course_department(r.course_id)) or has_permission('results.review', course_department(r.course_id)))));

-- Announcements & notifications
create policy ann_select on announcements for select to authenticated using (
  ((status = 'published' and (publish_at is null or publish_at <= now()))
    or (status = 'scheduled' and publish_at <= now()))
  and (expires_at is null or expires_at > now()) and announcement_visible(department_id, programme_id, level)
  or has_permission('announcements.manage', department_id));
create policy ann_insert on announcements for insert to authenticated
  with check (created_by = (select auth.uid()) and has_permission('announcements.manage', department_id));
create policy ann_update on announcements for update to authenticated
  using (has_permission('announcements.manage', department_id)) with check (has_permission('announcements.manage', department_id));
create policy notif_select on notifications for select to authenticated using (user_id = (select auth.uid()) and is_active_account());
create policy notif_update on notifications for update to authenticated
  using (user_id = (select auth.uid()) and is_active_account()) with check (user_id = (select auth.uid()) and is_active_account());

-- Audit: read-only, permission-gated; append-only enforced by trigger in 004
create policy audit_select on audit_logs for select to authenticated using (has_permission('audit.view'));
