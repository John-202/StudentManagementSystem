-- Create the FIRST System Administrator. Run once, as the database owner (SQL editor "postgres" role or psql), AFTER creating the user in
-- Supabase Auth (Dashboard > Authentication > Add user, with "Auto confirm" and a strong password).
--   psql "$DATABASE_URL" -v admin_email='you@example.edu' -v first='Ada' -v last='Admin' -f scripts/bootstrap-admin.sql
-- Refuses (non-zero exit) if the user does not exist or a system administrator already exists; all later accounts go through the create-user Edge Function.
\set ON_ERROR_STOP on
select coalesce((select id::text from auth.users where lower(email) = lower(:'admin_email') limit 1), '') as uid \gset
select (:'uid' = '') as missing \gset
\if :missing
  do $$ begin raise exception 'No Supabase Auth user with that email. Create the user in Authentication first.'; end $$;
\endif
select (count(*) > 0) as has_admin from public.user_roles ur join public.roles r on r.id = ur.role_id where r.code = 'system_admin' \gset
\if :has_admin
  do $$ begin raise exception 'A system administrator already exists: refusing to create another here.'; end $$;
\endif
insert into public.profiles (id, email, first_name, last_name, status) values (:'uid', lower(:'admin_email'), :'first', :'last', 'active');
insert into public.user_roles (user_id, role_id) select :'uid', id from public.roles where code = 'system_admin';
\echo 'System administrator created. Sign in at login.html.'
