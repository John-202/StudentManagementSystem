-- CampusFlow 011: lecturer-course assignment and administrative role assignment as validated RPCs.
-- Direct writes are revoked so the business rules below cannot be bypassed through the API.
revoke insert, update, delete on public.lecturer_courses, public.user_roles from authenticated;

create or replace function public.assign_lecturer(p_lecturer uuid, p_course uuid, p_semester uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare lec public.lecturers; c public.courses; v_id uuid;
begin
  select * into c from public.courses where id = p_course;
  if not found then raise exception 'Course not found'; end if;
  if not public.has_permission('courses.assign_lecturer', c.department_id) then raise exception 'Not authorised' using errcode = '42501'; end if;
  select * into lec from public.lecturers where id = p_lecturer;
  if not found then raise exception 'Lecturer not found'; end if;
  if lec.employment_status <> 'active' then raise exception 'Lecturer is not in active employment'; end if;
  if not c.is_active then raise exception 'Course is not active'; end if;
  if not exists (select 1 from public.semesters where id = p_semester) then raise exception 'Semester not found'; end if;
  insert into public.lecturer_courses (lecturer_id, course_id, semester_id, assigned_by)
    values (p_lecturer, p_course, p_semester, (select auth.uid())) on conflict (lecturer_id, course_id, semester_id) do nothing returning id into v_id;
  if v_id is null then raise exception 'This lecturer is already assigned to the course for that semester'; end if;
  perform public._notify(lec.profile_id, 'system', 'New course assignment', c.code || ' ' || c.title);
  return v_id;
end $$;

create or replace function public.unassign_lecturer(p_assignment uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare a public.lecturer_courses;
begin
  select * into a from public.lecturer_courses where id = p_assignment for update;
  if not found then raise exception 'Assignment not found'; end if;
  if not public.has_permission('courses.assign_lecturer', public.course_department(a.course_id)) then raise exception 'Not authorised' using errcode = '42501'; end if;
  if exists (select 1 from public.results where course_id = a.course_id and semester_id = a.semester_id) then
    raise exception 'Results already exist for this course and semester; the assignment can no longer be removed'; end if;
  delete from public.lecturer_courses where id = p_assignment;
end $$;

-- Student/lecturer roles follow the person's record (provisioning); only administrative roles are assigned here.
-- One HOD per department is enforced (institutional policy to confirm; revoke the current HOD first to replace).
create or replace function public.assign_role(p_user uuid, p_role text, p_department uuid default null) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_role smallint; v_id uuid;
begin
  if not public.has_permission('roles.assign') then raise exception 'Not authorised' using errcode = '42501'; end if;
  if p_role not in ('dept_admin', 'hod', 'system_admin') then raise exception 'Unsupported role: only administrative roles can be assigned here'; end if;
  if not exists (select 1 from public.profiles where id = p_user and status = 'active') then raise exception 'The account does not exist or is not active'; end if;
  if p_role = 'system_admin' then p_department := null;
  elsif p_department is null or not exists (select 1 from public.departments where id = p_department and is_active) then raise exception 'An active department is required for this role'; end if;
  select id into v_role from public.roles where code = p_role;
  if p_role = 'hod' and exists (select 1 from public.user_roles where role_id = v_role and department_id = p_department) then
    raise exception 'This department already has a Head of Department; revoke that role first'; end if;
  begin
    insert into public.user_roles (user_id, role_id, department_id, granted_by) values (p_user, v_role, p_department, (select auth.uid())) returning id into v_id;
  exception when unique_violation then raise exception 'The user already holds that role';
  end;
  perform public._notify(p_user, 'system', 'Your access was updated', 'A new role was assigned to your account.');
  return v_id;
end $$;

create or replace function public.revoke_role(p_user_role uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare ur public.user_roles; v_code text; v_other int;
begin
  if not public.has_permission('roles.assign') then raise exception 'Not authorised' using errcode = '42501'; end if;
  select * into ur from public.user_roles where id = p_user_role for update;
  if not found then raise exception 'Role assignment not found'; end if;
  select code into v_code from public.roles where id = ur.role_id;
  if v_code in ('student', 'lecturer') then raise exception 'Student and lecturer roles follow the person''s record and cannot be revoked here'; end if;
  if v_code = 'system_admin' then
    if ur.user_id = (select auth.uid()) then raise exception 'You cannot remove your own administrator role'; end if;
    select count(*) into v_other from public.user_roles x join public.roles r on r.id = x.role_id and r.code = 'system_admin'
      join public.profiles p on p.id = x.user_id and p.status = 'active' where x.id <> ur.id;
    if v_other = 0 then raise exception 'Cannot remove the last active system administrator'; end if;
  end if;
  delete from public.user_roles where id = p_user_role;
end $$;

revoke execute on function public.assign_lecturer(uuid, uuid, uuid), public.unassign_lecturer(uuid), public.assign_role(uuid, text, uuid), public.revoke_role(uuid) from public, anon;
grant  execute on function public.assign_lecturer(uuid, uuid, uuid), public.unassign_lecturer(uuid), public.assign_role(uuid, text, uuid), public.revoke_role(uuid) to authenticated;
