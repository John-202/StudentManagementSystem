-- Create the FIRST System Administrator from the Supabase SQL editor (the psql version is scripts/bootstrap-admin.sql).
-- 1) Authentication > Users > Add user (auto-confirm, strong password).  2) Edit the three values below.  3) Run.
-- Refuses if the user does not exist or an administrator already exists.
do $$
declare v_email text := 'you@example.edu'; v_first text := 'Ada'; v_last text := 'Admin'; v_uid uuid;
begin
  select id into v_uid from auth.users where lower(email) = lower(v_email) limit 1;
  if v_uid is null then raise exception 'No Authentication user with email %. Create the user first.', v_email; end if;
  if exists (select 1 from public.user_roles ur join public.roles r on r.id = ur.role_id where r.code = 'system_admin') then raise exception 'A system administrator already exists.'; end if;
  insert into public.profiles (id, email, first_name, last_name, status) values (v_uid, lower(v_email), v_first, v_last, 'active');
  insert into public.user_roles (user_id, role_id) select v_uid, id from public.roles where code = 'system_admin';
  raise notice 'System administrator created. Sign in at login.html.';
end $$;
