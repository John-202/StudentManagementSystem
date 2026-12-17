-- CampusFlow 023: configurable HOD management, cross-department assignment and course enrollment.
insert into public.permissions(code, description)
values ('registrations.manage', 'Assign and manage student course registrations')
on conflict (code) do nothing;

-- System administrators receive every permission, including permissions added by later migrations.
insert into public.role_permissions(role_id, permission_id, scope, requires_policy_confirmation)
select r.id, p.id, 'global', false
from public.roles r cross join public.permissions p
where r.code = 'system_admin'
on conflict (role_id, permission_id) do update
set scope = 'global', requires_policy_confirmation = false;

create or replace function public.grant_new_permissions_to_system_admin() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.role_permissions(role_id, permission_id, scope, requires_policy_confirmation)
  select r.id, new.id, 'global', false
  from public.roles r where r.code = 'system_admin'
  on conflict (role_id, permission_id) do update
  set scope = 'global', requires_policy_confirmation = false;
  return new;
end $$;
drop trigger if exists trg_system_admin_all_permissions on public.permissions;
create trigger trg_system_admin_all_permissions after insert on public.permissions
for each row execute function public.grant_new_permissions_to_system_admin();

-- A System Admin can explicitly grant global HOD permissions from Settings.
create or replace function public.set_hod_management_permission(p_code text, p_enabled boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare v_hod smallint; v_permission smallint;
begin
  if not public.has_permission('roles.assign') or not exists (
    select 1 from public.user_roles ur join public.roles r on r.id = ur.role_id
    where ur.user_id = (select auth.uid()) and r.code = 'system_admin'
  ) then
    raise exception 'Not authorised' using errcode = '42501';
  end if;
  if p_code not in ('students.manage', 'registrations.manage', 'lecturers.manage', 'courses.assign_lecturer') then
    raise exception 'Unsupported HOD permission';
  end if;

  select id into v_hod from public.roles where code = 'hod';
  select id into v_permission from public.permissions where code = p_code;
  if v_hod is null or v_permission is null then raise exception 'Role or permission is not configured'; end if;

  if p_enabled then
    insert into public.role_permissions(role_id, permission_id, scope, requires_policy_confirmation)
    values (v_hod, v_permission, 'global', false)
    on conflict (role_id, permission_id) do update
    set scope = 'global', requires_policy_confirmation = false;
  else
    delete from public.role_permissions where role_id = v_hod and permission_id = v_permission;
  end if;
end $$;

create or replace function public.get_hod_management_settings()
returns table(permission_code text, enabled boolean)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.has_permission('roles.assign') or not exists (
    select 1 from public.user_roles ur join public.roles r on r.id = ur.role_id
    where ur.user_id = (select auth.uid()) and r.code = 'system_admin'
  ) then
    raise exception 'Not authorised' using errcode = '42501';
  end if;
  return query
    select requested.code,
      exists (
        select 1 from public.role_permissions rp
        join public.roles r on r.id = rp.role_id and r.code = 'hod'
        join public.permissions p on p.id = rp.permission_id and p.code = requested.code
        where rp.scope = 'global'
      )
    from (values
      ('students.manage'::text),
      ('registrations.manage'::text),
      ('lecturers.manage'::text),
      ('courses.assign_lecturer'::text)
    ) requested(code);
end $$;

-- HOD global grants are explicit settings. Other department-scoped roles retain normal scope semantics.
create or replace function public.has_permission(p_code text, p_department uuid default null)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1
    from public.user_roles ur
    join public.profiles pr on pr.id = ur.user_id and pr.status = 'active'
    join public.roles r on r.id = ur.role_id
    join public.role_permissions rp on rp.role_id = ur.role_id
    join public.permissions p on p.id = rp.permission_id
      and p.code = any(case p_code
        when 'students.read' then array['students.read', 'students.manage']
        when 'lecturers.read' then array['lecturers.read', 'lecturers.manage', 'courses.assign_lecturer']
        else array[p_code] end)
    where ur.user_id = (select auth.uid())
      and (
        (rp.scope = 'global' and (ur.department_id is null or r.code = 'hod'))
        or (rp.scope = 'department' and p_department is not null and ur.department_id = p_department)
      )
  );
$$;

create or replace function public.has_permission_for(p_user uuid, p_code text, p_department uuid default null)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.user_roles ur
    join public.profiles pr on pr.id = ur.user_id and pr.status = 'active'
    join public.roles r on r.id = ur.role_id
    join public.role_permissions rp on rp.role_id = ur.role_id
    join public.permissions p on p.id = rp.permission_id and p.code = p_code
    where ur.user_id = p_user
      and (
        (rp.scope = 'global' and (ur.department_id is null or r.code = 'hod'))
        or (rp.scope = 'department' and p_department is not null and ur.department_id = p_department)
      )
  );
$$;

-- A global management grant includes the read access needed to use its management page.
-- Cross-department HOD grants are opted into via the System Admin settings RPC above.
create or replace function public.permitted_departments(p_code text) returns uuid[]
language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(distinct x), '{}'::uuid[]) from (
    select d.id x from public.departments d
    where exists (
      select 1 from public.user_roles ur
      join public.profiles pr on pr.id = ur.user_id and pr.status = 'active'
      join public.roles r on r.id = ur.role_id
      join public.role_permissions rp on rp.role_id = ur.role_id
      join public.permissions p on p.id = rp.permission_id
      where ur.user_id = (select auth.uid())
        and p.code = any(case p_code
          when 'students.read' then array['students.read', 'students.manage']
          when 'lecturers.read' then array['lecturers.read', 'lecturers.manage', 'courses.assign_lecturer']
          else array[p_code] end)
        and rp.scope = 'global'
        and (ur.department_id is null or r.code = 'hod')
    )
    union
    select ur.department_id from public.user_roles ur
    join public.profiles pr on pr.id = ur.user_id and pr.status = 'active'
    join public.role_permissions rp on rp.role_id = ur.role_id
    join public.permissions p on p.id = rp.permission_id
    where ur.user_id = (select auth.uid())
      and p.code = any(case p_code
        when 'students.read' then array['students.read', 'students.manage']
        when 'lecturers.read' then array['lecturers.read', 'lecturers.manage', 'courses.assign_lecturer']
        else array[p_code] end)
      and rp.scope = 'department' and ur.department_id is not null
  ) t
$$;

create or replace function public.get_my_context() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'user_id', p.id, 'email', p.email, 'first_name', p.first_name, 'last_name', p.last_name,
    'status', p.status, 'avatar_path', p.avatar_path,
    'roles', coalesce((
      select jsonb_agg(jsonb_build_object('code', r.code, 'department_id', ur.department_id))
      from public.user_roles ur join public.roles r on r.id = ur.role_id where ur.user_id = p.id
    ), '[]'::jsonb),
    'permissions', coalesce((
      select jsonb_agg(distinct jsonb_build_object(
        'code', pm.code, 'scope', rp.scope,
        'department_id', case when rp.scope = 'global' then null else ur.department_id end
      ))
      from public.user_roles ur
      join public.role_permissions rp on rp.role_id = ur.role_id
      join public.permissions pm on pm.id = rp.permission_id
      where ur.user_id = p.id
    ), '[]'::jsonb),
    'student_id', (select id from public.students where profile_id = p.id),
    'lecturer_id', (select id from public.lecturers where profile_id = p.id)
  )
  from public.profiles p where p.id = (select auth.uid())
$$;

-- Student moves require manage permission over both the current and destination departments.
create or replace function public.update_student(p_id uuid, p_fields jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare
  s public.students;
  k text;
  v_department uuid;
  v_programme public.programmes;
  v_allowed text[] := array[
    'first_name','middle_name','last_name','gender','date_of_birth','phone','address',
    'department_id','programme_id','level','academic_status'
  ];
begin
  select * into s from public.students where id = p_id for update;
  if not found then raise exception 'Student not found'; end if;
  v_department := case when p_fields ? 'department_id' then (p_fields->>'department_id')::uuid else s.department_id end;
  if not public.has_permission('students.manage', s.department_id)
     or not public.has_permission('students.manage', v_department) then
    raise exception 'Not authorised' using errcode = '42501';
  end if;
  for k in select jsonb_object_keys(p_fields) loop
    if k <> all (v_allowed) then raise exception 'Field % cannot be changed here', k; end if;
  end loop;
  if p_fields ? 'first_name' and length(btrim(p_fields->>'first_name')) = 0 then raise exception 'First name is required'; end if;
  if p_fields ? 'last_name' and length(btrim(p_fields->>'last_name')) = 0 then raise exception 'Last name is required'; end if;
  if p_fields ? 'department_id' and not exists (
    select 1 from public.departments where id = v_department and is_active
  ) then raise exception 'Select an active department'; end if;

  select * into v_programme from public.programmes
  where id = case when p_fields ? 'programme_id' then (p_fields->>'programme_id')::uuid else s.programme_id end;
  if not found or v_programme.department_id <> v_department or not v_programme.is_active then
    raise exception 'Programme must be active and belong to the selected department';
  end if;

  update public.students set
    first_name = case when p_fields ? 'first_name' then btrim(p_fields->>'first_name') else first_name end,
    middle_name = case when p_fields ? 'middle_name' then nullif(btrim(p_fields->>'middle_name'), '') else middle_name end,
    last_name = case when p_fields ? 'last_name' then btrim(p_fields->>'last_name') else last_name end,
    gender = case when p_fields ? 'gender' then (p_fields->>'gender')::public.gender_type else gender end,
    date_of_birth = case when p_fields ? 'date_of_birth' then (p_fields->>'date_of_birth')::date else date_of_birth end,
    phone = case when p_fields ? 'phone' then nullif(btrim(p_fields->>'phone'), '') else phone end,
    address = case when p_fields ? 'address' then nullif(btrim(p_fields->>'address'), '') else address end,
    department_id = v_department,
    programme_id = case when p_fields ? 'programme_id' then (p_fields->>'programme_id')::uuid else programme_id end,
    level = case when p_fields ? 'level' then (p_fields->>'level')::smallint else level end,
    academic_status = case when p_fields ? 'academic_status' then (p_fields->>'academic_status')::public.student_status else academic_status end
  where id = p_id returning * into s;
  update public.profiles set first_name = s.first_name, last_name = s.last_name, phone = s.phone where id = s.profile_id;
end $$;

create or replace function public.update_lecturer(p_id uuid, p_fields jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare
  l public.lecturers;
  v_department uuid;
  k text;
  v_allowed text[] := array['title','employment_status','department_id'];
begin
  select * into l from public.lecturers where id = p_id for update;
  if not found then raise exception 'Lecturer not found'; end if;
  v_department := case when p_fields ? 'department_id' then (p_fields->>'department_id')::uuid else l.department_id end;
  if not public.has_permission('lecturers.manage', l.department_id)
     or not public.has_permission('lecturers.manage', v_department) then
    raise exception 'Not authorised' using errcode = '42501';
  end if;
  for k in select jsonb_object_keys(p_fields) loop
    if k <> all (v_allowed) then raise exception 'Field % cannot be changed here', k; end if;
  end loop;
  if p_fields ? 'department_id' and not exists (
    select 1 from public.departments where id = v_department and is_active
  ) then raise exception 'Select an active department'; end if;
  update public.lecturers set
    title = case when p_fields ? 'title' then nullif(btrim(p_fields->>'title'), '') else title end,
    employment_status = case when p_fields ? 'employment_status' then (p_fields->>'employment_status')::public.employment_status else employment_status end,
    department_id = v_department
  where id = p_id;
end $$;

create or replace function public.student_course_assignment_options(p_student uuid, p_semester uuid)
returns table(course_id uuid, code text, title text, credit_units numeric, selected boolean)
language plpgsql stable security definer set search_path = '' as $$
declare st public.students; v_sequence smallint; v_registration uuid;
begin
  select * into st from public.students where id = p_student;
  if not found then raise exception 'Student not found'; end if;
  if not (public.has_permission('students.read', st.department_id) or public.has_permission('students.manage', st.department_id))
     or not public.has_permission('registrations.manage', st.department_id) then
    raise exception 'Not authorised' using errcode = '42501';
  end if;
  select sequence into v_sequence from public.semesters where id = p_semester;
  if not found then raise exception 'Semester not found'; end if;
  perform public._assert_registration_open(p_semester);
  select id into v_registration from public.course_registrations
  where student_id = p_student and semester_id = p_semester;

  return query
    select c.id, c.code, c.title, c.credit_units,
      exists(select 1 from public.registration_items ri where ri.registration_id = v_registration and ri.course_id = c.id)
    from public.courses c
    where c.is_active and c.level <= st.level and c.semester_number = v_sequence
      and exists(select 1 from public.course_programmes cp where cp.course_id = c.id and cp.programme_id = st.programme_id)
      and not exists (
        select 1 from public.course_prerequisites cp
        where cp.course_id = c.id and not public._has_passed(p_student, cp.prerequisite_id)
      )
      and not (
        coalesce(public._setting_bool('registration.block_completed_courses'), false)
        and public._has_passed(p_student, c.id)
      )
    order by c.code;
end $$;

create or replace function public.assign_student_courses(p_student uuid, p_semester uuid, p_course_ids uuid[])
returns integer language plpgsql security definer set search_path = '' as $$
declare
  st public.students;
  v_registration public.course_registrations;
  v_credits numeric;
  v_count integer;
begin
  select * into st from public.students where id = p_student;
  if not found then raise exception 'Student not found'; end if;
  if not (public.has_permission('students.read', st.department_id) or public.has_permission('students.manage', st.department_id))
     or not public.has_permission('registrations.manage', st.department_id) then
    raise exception 'Not authorised' using errcode = '42501';
  end if;

  perform public._assert_registration_open(p_semester);
  v_credits := public._validate_registration(p_student, p_semester, p_course_ids, true);
  insert into public.course_registrations(student_id, semester_id)
  values (p_student, p_semester) on conflict (student_id, semester_id) do nothing;
  select * into v_registration from public.course_registrations
  where student_id = p_student and semester_id = p_semester for update;
  if v_registration.status = 'closed' then raise exception 'This registration is closed'; end if;
  if exists (
    select 1 from public.results r
    join public.registration_items ri on ri.id = r.registration_item_id
    where ri.registration_id = v_registration.id
  ) then raise exception 'Courses cannot be changed after results have been entered'; end if;

  update public.course_registrations set status = 'draft' where id = v_registration.id;
  delete from public.registration_items where registration_id = v_registration.id;
  insert into public.registration_items(registration_id, course_id, credit_units)
  select v_registration.id, c.id, c.credit_units
  from public.courses c where c.id = any(coalesce(p_course_ids, '{}'::uuid[]));
  get diagnostics v_count = row_count;

  update public.course_registrations set status = 'approved', total_credits = v_credits,
    submitted_at = coalesce(submitted_at, now()), reviewed_by = (select auth.uid()),
    reviewed_at = now(), review_comment = 'Course selection assigned by department'
  where id = v_registration.id;
  perform public._notify(
    (select profile_id from public.students where id = p_student),
    'registration', 'Courses assigned', 'Your course selection was assigned by your department.'
  );
  return v_count;
end $$;

revoke all on function public.grant_new_permissions_to_system_admin() from public, anon, authenticated;
revoke all on function public.set_hod_management_permission(text, boolean),
  public.get_hod_management_settings(), public.student_course_assignment_options(uuid, uuid),
  public.assign_student_courses(uuid, uuid, uuid[]),
  public.update_student(uuid, jsonb), public.update_lecturer(uuid, jsonb)
from public, anon;
grant execute on function public.set_hod_management_permission(text, boolean),
  public.get_hod_management_settings(), public.student_course_assignment_options(uuid, uuid),
  public.assign_student_courses(uuid, uuid, uuid[]),
  public.update_student(uuid, jsonb), public.update_lecturer(uuid, jsonb)
to authenticated;

-- HOD grants are disabled by default; only the System Admin settings RPC can enable them.
