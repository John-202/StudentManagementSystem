-- CampusFlow 008: session context, user provisioning (service-role only), avatar storage.

-- Session context: the ONLY source of role/permission truth for the browser (never localStorage).
create or replace function public.get_my_context() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'user_id', p.id, 'email', p.email, 'first_name', p.first_name, 'last_name', p.last_name,
    'status', p.status, 'avatar_path', p.avatar_path,
    'roles', coalesce((select jsonb_agg(jsonb_build_object('code', r.code, 'department_id', ur.department_id))
                       from public.user_roles ur join public.roles r on r.id = ur.role_id where ur.user_id = p.id), '[]'::jsonb),
    'permissions', coalesce((select jsonb_agg(distinct jsonb_build_object('code', pm.code, 'scope', rp.scope, 'department_id', ur.department_id))
                       from public.user_roles ur join public.role_permissions rp on rp.role_id = ur.role_id
                       join public.permissions pm on pm.id = rp.permission_id where ur.user_id = p.id), '[]'::jsonb),
    'student_id', (select id from public.students where profile_id = p.id),
    'lecturer_id', (select id from public.lecturers where profile_id = p.id))
  from public.profiles p where p.id = (select auth.uid()) $$;

create or replace function public.set_my_avatar(p_path text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_path is not null and split_part(p_path, '/', 1) <> (select auth.uid())::text then
    raise exception 'Invalid avatar path' using errcode = '42501'; end if;
  update public.profiles set avatar_path = p_path where id = (select auth.uid());
end $$;

-- Authorisation for a named user (the service-role path has no auth.uid()).
create or replace function public.has_permission_for(p_user uuid, p_code text, p_department uuid default null)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.user_roles ur
    join public.profiles pr on pr.id = ur.user_id and pr.status = 'active'
    join public.role_permissions rp on rp.role_id = ur.role_id
    join public.permissions p on p.id = rp.permission_id and p.code = p_code
    where ur.user_id = p_user
      and ((rp.scope = 'global' and ur.department_id is null)
        or (rp.scope = 'department' and p_department is not null and ur.department_id = p_department))) $$;

-- Identifier generation. Format comes from settings; unset => refuse (no invented policy).
create table id_counters (key text primary key, last_value integer not null default 0);
alter table id_counters enable row level security;
revoke all on id_counters from anon, authenticated;
insert into system_settings (key, value, description) values
  ('lecturer.id_format', null, 'Lecturer staff number pattern, tokens {YYYY} {SEQ:n}')
  on conflict (key) do nothing;

create or replace function public._next_identifier(p_setting text, p_year int) returns text
language plpgsql security definer set search_path = '' as $$
declare v_fmt text := public.setting(p_setting) #>> '{}'; v_seq int; v_width int; v_out text;
begin
  if v_fmt is null or v_fmt !~ '\{SEQ:[0-9]+\}' then
    raise exception 'Identifier format "%" is not configured (requires institutional approval)', p_setting; end if;
  insert into public.id_counters (key, last_value) values (p_setting || ':' || p_year, 1)
    on conflict (key) do update set last_value = public.id_counters.last_value + 1 returning last_value into v_seq;
  v_width := (regexp_match(v_fmt, '\{SEQ:([0-9]+)\}'))[1]::int;
  v_out := replace(v_fmt, '{YYYY}', p_year::text);
  return regexp_replace(v_out, '\{SEQ:[0-9]+\}', lpad(v_seq::text, v_width, '0'));
end $$;

-- Atomic provisioning of profile + role + student/lecturer row. Called by the create-user Edge Function
-- (service role) AFTER auth.users exists. p_actor is the verified caller; authorisation is decided HERE.
create or replace function public.provision_user(p_user uuid, p_actor uuid, p_payload jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_role text := p_payload->>'role'; v_dept uuid := nullif(p_payload->>'department_id', '')::uuid;
        v_email text; v_num text; s jsonb := coalesce(p_payload->'student', '{}'); l jsonb := coalesce(p_payload->'lecturer', '{}');
        v_year int; v_role_id smallint; v_ok boolean;
begin
  select email into v_email from auth.users where id = p_user;
  if v_email is null then raise exception 'Auth user not found'; end if;
  if v_role not in ('student', 'lecturer', 'dept_admin', 'hod', 'finance_officer', 'system_admin') then raise exception 'Unknown role'; end if;
  v_ok := case v_role
      when 'student'  then public.has_permission_for(p_actor, 'students.manage', v_dept)
      when 'lecturer' then public.has_permission_for(p_actor, 'lecturers.manage', v_dept)
      else public.has_permission_for(p_actor, 'roles.assign') and public.has_permission_for(p_actor, 'users.manage') end;
  if not coalesce(v_ok, false) then
    raise exception 'Not authorised to create this kind of account' using errcode = '42501'; end if;
  if v_role in ('student', 'lecturer', 'dept_admin', 'hod') and v_dept is null then raise exception 'Department is required'; end if;

  insert into public.profiles (id, email, first_name, last_name, phone, status)
    values (p_user, v_email, p_payload->>'first_name', p_payload->>'last_name', nullif(p_payload->>'phone', ''), 'active');
  select id into v_role_id from public.roles where code = v_role;
  insert into public.user_roles (user_id, role_id, department_id, granted_by)
    values (p_user, v_role_id, case when v_role in ('student', 'lecturer', 'dept_admin', 'hod') then v_dept end, p_actor);

  if v_role = 'student' then
    v_year := (s->>'admission_year')::int;
    v_num := public._next_identifier('student.id_format', v_year);
    insert into public.students (profile_id, student_number, first_name, middle_name, last_name, gender, date_of_birth, phone, address,
                                 department_id, programme_id, level, admission_year)
      values (p_user, v_num, p_payload->>'first_name', nullif(s->>'middle_name', ''), p_payload->>'last_name',
              coalesce(nullif(s->>'gender', ''), 'undisclosed')::public.gender_type, (s->>'date_of_birth')::date,
              nullif(p_payload->>'phone', ''), nullif(s->>'address', ''), v_dept, (s->>'programme_id')::uuid, (s->>'level')::smallint, v_year);
  elsif v_role = 'lecturer' then
    v_num := public._next_identifier('lecturer.id_format', extract(year from now())::int);
    insert into public.lecturers (profile_id, staff_number, title, department_id)
      values (p_user, v_num, nullif(l->>'title', ''), v_dept);
  end if;
  return jsonb_build_object('user_id', p_user, 'identifier', v_num);
end $$;

-- Only the service role may provision; browsers can never call this.
revoke execute on function public.provision_user(uuid, uuid, jsonb) from public, anon, authenticated;
revoke execute on function public._next_identifier(text, int) from public, anon, authenticated;
revoke execute on function public.has_permission_for(uuid, text, uuid) from public, anon, authenticated;
grant  execute on function public.provision_user(uuid, uuid, jsonb) to service_role;
grant  execute on function public._next_identifier(text, int) to service_role;
grant  execute on function public.has_permission_for(uuid, text, uuid) to service_role;
revoke execute on function public.get_my_context() from public, anon;
revoke execute on function public.set_my_avatar(text) from public, anon;
grant  execute on function public.get_my_context(), public.set_my_avatar(text) to authenticated;

-- Avatars: private bucket, 2 MB, images only. Path convention: <profile_uuid>/<file>. Access via signed URLs.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('avatars', 'avatars', false, 2097152, array['image/jpeg', 'image/png', 'image/webp'])
  on conflict (id) do update set public = false, file_size_limit = 2097152, allowed_mime_types = excluded.allowed_mime_types;

create policy avatars_own_write on storage.objects for all to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text)
  with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy avatars_staff_read on storage.objects for select to authenticated
  using (bucket_id = 'avatars' and exists (
    select 1 from public.students s where s.profile_id::text = (storage.foldername(name))[1]
      and public.has_permission('students.read', s.department_id)));
