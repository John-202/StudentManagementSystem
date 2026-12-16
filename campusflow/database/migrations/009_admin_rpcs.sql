-- CampusFlow 009: admin RPCs used by the Students and Users modules.

-- Edit a student record and keep the linked profile in sync, atomically. Department changes are intentionally excluded
-- (moving a student across departments needs both departments' authority; add a dedicated workflow if required).
create or replace function public.update_student(p_id uuid, p_fields jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare s public.students; k text;
        v_allowed text[] := array['first_name','middle_name','last_name','gender','date_of_birth','phone','address','programme_id','level','academic_status'];
begin
  select * into s from public.students where id = p_id for update;
  if not found then raise exception 'Student not found'; end if;
  if not public.has_permission('students.manage', s.department_id) then raise exception 'Not authorised' using errcode = '42501'; end if;
  for k in select jsonb_object_keys(p_fields) loop
    if k <> all (v_allowed) then raise exception 'Field % cannot be changed here', k; end if;
  end loop;
  if p_fields ? 'first_name' and length(btrim(p_fields->>'first_name')) = 0 then raise exception 'First name is required'; end if;
  if p_fields ? 'last_name'  and length(btrim(p_fields->>'last_name'))  = 0 then raise exception 'Last name is required'; end if;
  update public.students set
    first_name      = case when p_fields ? 'first_name' then btrim(p_fields->>'first_name') else first_name end,
    middle_name     = case when p_fields ? 'middle_name' then nullif(btrim(p_fields->>'middle_name'), '') else middle_name end,
    last_name       = case when p_fields ? 'last_name' then btrim(p_fields->>'last_name') else last_name end,
    gender          = case when p_fields ? 'gender' then (p_fields->>'gender')::public.gender_type else gender end,
    date_of_birth   = case when p_fields ? 'date_of_birth' then (p_fields->>'date_of_birth')::date else date_of_birth end,
    phone           = case when p_fields ? 'phone' then nullif(btrim(p_fields->>'phone'), '') else phone end,
    address         = case when p_fields ? 'address' then nullif(btrim(p_fields->>'address'), '') else address end,
    programme_id    = case when p_fields ? 'programme_id' then (p_fields->>'programme_id')::uuid else programme_id end,
    level           = case when p_fields ? 'level' then (p_fields->>'level')::smallint else level end,
    academic_status = case when p_fields ? 'academic_status' then (p_fields->>'academic_status')::public.student_status else academic_status end
  where id = p_id returning * into s;
  update public.profiles set first_name = s.first_name, last_name = s.last_name, phone = s.phone where id = s.profile_id;
end $$;

-- Activate / suspend an account. Users with users.manage can act on anyone; a department's student managers only on its students.
create or replace function public.set_account_status(p_user uuid, p_status public.account_status) returns void
language plpgsql security definer set search_path = '' as $$
declare v_student_dept uuid; v_ok boolean; v_admins int;
begin
  if p_status = 'pending' then raise exception 'Status can only be set to active or suspended'; end if;
  if p_user = (select auth.uid()) then raise exception 'You cannot change your own account status'; end if;
  select department_id into v_student_dept from public.students where profile_id = p_user;
  v_ok := public.has_permission('users.manage') or (v_student_dept is not null and public.has_permission('students.manage', v_student_dept));
  if not v_ok then raise exception 'Not authorised' using errcode = '42501'; end if;
  if p_status = 'suspended' and exists (select 1 from public.user_roles ur join public.roles r on r.id = ur.role_id and r.code = 'system_admin' where ur.user_id = p_user) then
    select count(*) into v_admins from public.user_roles ur join public.roles r on r.id = ur.role_id and r.code = 'system_admin'
      join public.profiles p on p.id = ur.user_id and p.status = 'active' where ur.user_id <> p_user;
    if v_admins = 0 then raise exception 'Cannot suspend the last active system administrator'; end if;
  end if;
  update public.profiles set status = p_status where id = p_user;
  if not found then raise exception 'Account not found'; end if;
end $$;

revoke execute on function public.update_student(uuid, jsonb), public.set_account_status(uuid, public.account_status) from public, anon;
grant  execute on function public.update_student(uuid, jsonb), public.set_account_status(uuid, public.account_status) to authenticated;
