-- Account creation, temporary passwords and ID sign-in inside the database. No Edge Functions needed.
alter table public.profiles add column if not exists must_change_password boolean not null default false;
create table if not exists public.login_attempts (id bigint generated always as identity primary key,
 identifier text not null, ip text not null, at timestamptz not null default now());
alter table public.login_attempts enable row level security;
revoke all on public.login_attempts from anon, authenticated;
drop function if exists public.resolve_login_id(text, text);

-- A temporary password gives no data access until it has been changed.
create or replace function public.is_active_account() returns boolean language sql stable security definer set search_path = '' as $$
 select exists (select 1 from public.profiles where id = (select auth.uid()) and status = 'active' and not must_change_password) $$;
create or replace function public.my_must_change_password() returns boolean language sql stable security definer set search_path = '' as $$
 select coalesce((select must_change_password from public.profiles where id = (select auth.uid())), false) $$;

create or replace function public.clear_must_change() returns trigger language plpgsql security definer set search_path = '' as $$
begin update public.profiles set must_change_password = false, updated_at = now() where id = new.id; return new; end $$;
drop trigger if exists trg_clear_must_change on auth.users;
create trigger trg_clear_must_change after update of encrypted_password on auth.users
 for each row when (old.encrypted_password is distinct from new.encrypted_password) execute function public.clear_must_change();

-- Update provisioning for deployments that already applied migration 008 before the finance role existed.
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
  if not coalesce(v_ok, false) then raise exception 'Not authorised to create this kind of account' using errcode = '42501'; end if;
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
revoke execute on function public.provision_user(uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.provision_user(uuid, uuid, jsonb) to service_role;

create or replace function public.create_account(p_payload jsonb, p_password text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_id uuid := gen_random_uuid(); v_email text := lower(trim(p_payload->>'email')); v_role text := p_payload->>'role';
 v_dept uuid := nullif(p_payload->>'department_id','')::uuid; v_ok boolean; v_result jsonb; begin
 v_ok := case v_role when 'student' then public.has_permission('students.manage', v_dept)
   when 'lecturer' then public.has_permission('lecturers.manage', v_dept)
   else public.has_permission('roles.assign') and public.has_permission('users.manage') end;
 if not coalesce(public.is_active_account() and v_ok, false) then raise exception 'You are not allowed to create this kind of account'; end if;
 if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]{2,}$' or length(coalesce(p_password,'')) < 10 then raise exception 'A valid email and password are required'; end if;
 if exists (select 1 from auth.users where lower(email) = v_email) then raise exception 'An account with this email already exists'; end if;
 insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data,
   created_at, updated_at, confirmation_token, recovery_token, email_change, email_change_token_new)
 values ('00000000-0000-0000-0000-000000000000', v_id, 'authenticated', 'authenticated', v_email,
   extensions.crypt(p_password, extensions.gen_salt('bf', 10)), now(), '{"provider":"email","providers":["email"]}', '{}', now(), now(), '', '', '', '');
 insert into auth.identities (user_id, provider_id, provider, identity_data, created_at, updated_at)
 values (v_id, v_id::text, 'email', jsonb_build_object('sub', v_id, 'email', v_email, 'email_verified', true), now(), now());
 v_result := public.provision_user(v_id, auth.uid(), p_payload - 'email');
 update public.profiles set must_change_password = true where id = v_id;
 return v_result; end $$;

create or replace function public.admin_set_temp_password(p_user uuid, p_password text) returns void
language plpgsql security definer set search_path = '' as $$
begin
 if not coalesce(public.is_active_account() and public.has_permission('users.manage'), false) or p_user = auth.uid()
   or (exists (select 1 from public.user_roles ur join public.roles r on r.id = ur.role_id where ur.user_id = p_user and r.code = 'system_admin')
       and not public.has_permission('roles.assign'))
 then raise exception 'Not allowed'; end if;
 if length(coalesce(p_password,'')) < 10 then raise exception 'Password too short'; end if;
 update auth.users set encrypted_password = extensions.crypt(p_password, extensions.gen_salt('bf', 10)), updated_at = now() where id = p_user;
 delete from auth.sessions where user_id = p_user;
 update public.profiles set must_change_password = true, status = case when status = 'pending' then 'active' else status end where id = p_user;
end $$;

-- Returns the sign-in email only when the ID AND password are both correct, so it cannot be used to look people up.
create or replace function public.login_email(p_identifier text, p_password text) returns text
language plpgsql security definer set search_path = '' as $$
declare v_id text := upper(trim(p_identifier)); v_emails text[];
 v_ip text := coalesce(split_part(nullif(current_setting('request.headers', true), '')::json->>'x-forwarded-for', ',', 1), 'unknown'); begin
 if length(v_id) > 50 or length(p_password) > 200 then return null; end if;
 perform pg_advisory_xact_lock(hashtext(v_id));
 delete from public.login_attempts where at < now() - interval '1 day';
 if (select count(*) from public.login_attempts where identifier = v_id and at > now() - interval '15 minutes') >= 10
 or (select count(*) from public.login_attempts where ip = v_ip and at > now() - interval '15 minutes') >= 30 then return null; end if;
 select array_agg(u.email) into v_emails from auth.users u
  where u.id in (select profile_id from public.students where upper(student_number) = v_id
                 union select profile_id from public.lecturers where upper(staff_number) = v_id)
    and u.encrypted_password = extensions.crypt(p_password, u.encrypted_password);
 if cardinality(v_emails) = 1 then return v_emails[1]; end if;
 insert into public.login_attempts (identifier, ip) values (v_id, v_ip);
 return null; end $$;

revoke all on function public.create_account(jsonb, text), public.admin_set_temp_password(uuid, text), public.my_must_change_password(),
 public.clear_must_change(), public.login_email(text, text) from public, anon, authenticated;
grant execute on function public.create_account(jsonb, text), public.admin_set_temp_password(uuid, text), public.my_must_change_password() to authenticated;
grant execute on function public.login_email(text, text) to anon, authenticated;
