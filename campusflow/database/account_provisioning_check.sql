-- Read-only preflight for account provisioning. Run in Supabase SQL Editor after migrations 001-018.
-- This checks database prerequisites only; it cannot verify or deploy the create-user Edge Function.

with required_functions(function_name, signature) as (
  values
    ('provision_user', to_regprocedure('public.provision_user(uuid,uuid,jsonb)')),
    ('has_permission_for', to_regprocedure('public.has_permission_for(uuid,text,uuid)'))
)
select
  function_name,
  signature is not null as installed,
  case
    when signature is null then false
    else has_function_privilege('service_role', signature::oid, 'EXECUTE')
  end as executable_by_service_role
from required_functions
order by function_name;

select
  required.permission_code,
  exists (
    select 1
    from public.roles r
    join public.role_permissions rp on rp.role_id = r.id and rp.scope = 'global'
    join public.permissions p on p.id = rp.permission_id
    where r.code = 'system_admin' and p.code = required.permission_code
  ) as granted_to_system_admin
from (values
  ('users.manage'),
  ('roles.assign'),
  ('lecturers.manage'),
  ('students.manage')
) as required(permission_code)
order by required.permission_code;

with required_settings(setting_key) as (
  values ('lecturer.id_format'), ('student.id_format')
)
select
  required_settings.setting_key,
  case
    when settings.key is null then 'MISSING'
    when settings.value is null then 'NOT CONFIGURED'
    when jsonb_typeof(settings.value) <> 'string'
      or settings.value #>> '{}' !~ '\{SEQ:[0-9]+\}' then 'INVALID'
    else 'READY'
  end as status
from required_settings
left join public.system_settings settings on settings.key = required_settings.setting_key
order by required_settings.setting_key;
