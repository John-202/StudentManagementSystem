-- CampusFlow database security audit. Read-only catalogue checks. Run after migrations on any database:
--   psql -d <db> -f tests/security_audit.sql
-- Every section prints rows ONLY for findings; an empty section means "clean".
\pset format unaligned
\pset tuples_only on
\echo '== 1. public tables WITHOUT row level security'
select tablename from pg_tables where schemaname = 'public' and not rowsecurity;
\echo '== 2. SECURITY DEFINER functions without a pinned search_path'
select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid = p.pronamespace
 where n.nspname = 'public' and p.prosecdef and not exists (select 1 from unnest(coalesce(p.proconfig, '{}')) c where c like 'search_path=%');
\echo '== 3. functions executable by anon or PUBLIC (should be none, except none)'
select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid = p.pronamespace
 where n.nspname = 'public' and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('public', p.oid, 'execute'));
\echo '== 4. tables with ANY privilege for anon'
select table_name || ' ' || string_agg(privilege_type, ',') from information_schema.role_table_grants where table_schema = 'public' and grantee = 'anon' group by table_name;
\echo '== 5. tables where authenticated may INSERT/UPDATE/DELETE directly (review against the intended list)'
select table_name || ': ' || string_agg(privilege_type, ',' order by privilege_type) from information_schema.role_table_grants
 where table_schema = 'public' and grantee = 'authenticated' and privilege_type in ('INSERT', 'UPDATE', 'DELETE') group by table_name order by 1;
\echo '== 6. tables with RLS enabled but NO policy (deny-all; fine, but confirm intent)'
select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind = 'r' and c.relrowsecurity
 and not exists (select 1 from pg_policy p where p.polrelid = c.oid);
\echo '== 7. policies whose USING/CHECK is literally true for write commands'
select tablename || '.' || policyname || ' (' || cmd || ')' from pg_policies where schemaname = 'public' and cmd in ('INSERT', 'UPDATE', 'DELETE', 'ALL') and (qual = 'true' or with_check = 'true');
\echo '== 8. policies granted to PUBLIC/anon'
select tablename || '.' || policyname from pg_policies where schemaname = 'public' and (roles && array['public'::name, 'anon'::name]);
\echo '== 9. authenticated-executable SECURITY DEFINER functions that never check the caller (heuristic: no auth.uid()/permission helper in body)'
select p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
 where n.nspname = 'public' and p.prosecdef and has_function_privilege('authenticated', p.oid, 'execute') and p.prorettype <> 'trigger'::regtype
   and pg_get_functiondef(p.oid) !~* '(auth\.uid|has_permission|has_any_permission|current_student_id|current_lecturer_id|lecturer_teaches|is_active_account)' order by 1;
\echo '== 10. definer functions in public executable by authenticated (count) '
select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.prosecdef and has_function_privilege('authenticated', p.oid, 'execute');
\echo '== 11. audit_logs: API privileges and immutability trigger'
select 'authenticated privileges: ' || coalesce(string_agg(privilege_type, ','), 'none') from information_schema.role_table_grants where table_schema = 'public' and table_name = 'audit_logs' and grantee = 'authenticated';
select 'immutability trigger present: ' || exists (select 1 from pg_trigger where tgrelid = 'public.audit_logs'::regclass and tgname = 'trg_audit_immutable');
\echo '== 12. tables without an audit trigger (informational)'
select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind = 'r'
 and not exists (select 1 from pg_trigger t where t.tgrelid = c.oid and t.tgname = 'trg_audit') order by 1;
