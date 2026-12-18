-- CampusFlow 025: finance units, scoped finance roles, non-student receipts,
-- expenses, refunds and approved adjustments. Academic departments are unchanged.

create table public.finance_units (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (code ~ '^[A-Z0-9][A-Z0-9_-]*$'),
  name text not null check (length(btrim(name)) > 0),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

insert into public.finance_units(code, name)
values ('STUDENT_ACCOUNTS', 'Student Accounts')
on conflict (code) do nothing;

alter table public.user_roles
  add column if not exists finance_unit_id uuid references public.finance_units(id) on delete restrict;
create index if not exists user_roles_finance_unit_idx on public.user_roles(finance_unit_id);

insert into public.roles(code, name, description) values
  ('finance_manager', 'Finance Manager', 'Institution-wide finance oversight and approvals'),
  ('finance_supervisor', 'Finance Supervisor', 'Unit-scoped finance operations and approvals'),
  ('finance_accountant', 'Finance Accountant', 'Unit-scoped invoices, receipts and expense requests'),
  ('finance_cashier', 'Finance Cashier / Junior Officer', 'Unit-scoped receipt recording'),
  ('finance_auditor', 'Finance Auditor', 'Read-only finance records and audit trail')
on conflict (code) do update set name = excluded.name, description = excluded.description;

insert into public.permissions(code, description) values
  ('finance.invoice.create', 'Create student fee invoices'),
  ('finance.payment.record', 'Record student fee payments'),
  ('finance.transaction.create', 'Record non-student receipts'),
  ('finance.expense.record', 'Submit expenses for approval'),
  ('finance.expense.approve', 'Approve or reject expenses'),
  ('finance.refund.request', 'Request refunds against recorded student payments'),
  ('finance.refund.approve', 'Approve or reject refunds'),
  ('finance.adjustment.request', 'Submit financial adjustments for approval'),
  ('finance.adjustment.approve', 'Approve or reject financial adjustments'),
  ('finance.transaction.read', 'Read finance transactions'),
  ('finance.audit.read', 'Read finance audit records'),
  ('finance.reports.view', 'View finance reports')
on conflict (code) do update set description = excluded.description;

insert into public.role_permissions(role_id, permission_id, scope, requires_policy_confirmation)
select r.id, p.id, 'global', false
from public.roles r
cross join public.permissions p
where r.code = 'finance_manager'
  and p.code in (
    'finance.read', 'finance.invoice.create', 'finance.payment.record', 'finance.transaction.create',
    'finance.expense.record', 'finance.expense.approve', 'finance.refund.request', 'finance.refund.approve',
    'finance.adjustment.request', 'finance.adjustment.approve', 'finance.transaction.read',
    'finance.audit.read', 'finance.reports.view'
  )
on conflict (role_id, permission_id) do update set scope = 'global', requires_policy_confirmation = false;

insert into public.role_permissions(role_id, permission_id, scope, requires_policy_confirmation)
select r.id, p.id, 'department', false
from public.roles r
cross join public.permissions p
where r.code = 'finance_supervisor'
  and p.code in (
    'finance.read', 'finance.invoice.create', 'finance.payment.record', 'finance.transaction.create',
    'finance.expense.record', 'finance.expense.approve', 'finance.refund.request', 'finance.refund.approve',
    'finance.adjustment.request', 'finance.transaction.read', 'finance.reports.view'
  )
on conflict (role_id, permission_id) do update set scope = 'department', requires_policy_confirmation = false;

insert into public.role_permissions(role_id, permission_id, scope, requires_policy_confirmation)
select r.id, p.id, 'department', false
from public.roles r
cross join public.permissions p
where r.code = 'finance_accountant'
  and p.code in (
    'finance.read', 'finance.invoice.create', 'finance.payment.record', 'finance.transaction.create',
    'finance.expense.record', 'finance.refund.request', 'finance.adjustment.request',
    'finance.transaction.read', 'finance.reports.view'
  )
on conflict (role_id, permission_id) do update set scope = 'department', requires_policy_confirmation = false;

insert into public.role_permissions(role_id, permission_id, scope, requires_policy_confirmation)
select r.id, p.id, 'department', false
from public.roles r
cross join public.permissions p
where r.code = 'finance_cashier'
  and p.code in ('finance.read', 'finance.payment.record', 'finance.transaction.create', 'finance.transaction.read')
on conflict (role_id, permission_id) do update set scope = 'department', requires_policy_confirmation = false;

insert into public.role_permissions(role_id, permission_id, scope, requires_policy_confirmation)
select r.id, p.id, 'department', false
from public.roles r
cross join public.permissions p
where r.code = 'finance_auditor'
  and p.code in ('finance.read', 'finance.transaction.read', 'finance.audit.read', 'finance.reports.view')
on conflict (role_id, permission_id) do update set scope = 'department', requires_policy_confirmation = false;

create or replace function public.get_my_context() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'user_id', p.id, 'email', p.email, 'first_name', p.first_name, 'last_name', p.last_name,
    'status', p.status, 'avatar_path', p.avatar_path,
    'roles', coalesce((
      select jsonb_agg(jsonb_build_object(
        'code', r.code, 'department_id', ur.department_id, 'finance_unit_id', ur.finance_unit_id
      ))
      from public.user_roles ur join public.roles r on r.id = ur.role_id where ur.user_id = p.id
    ), '[]'::jsonb),
    'permissions', coalesce((
      select jsonb_agg(distinct jsonb_build_object(
        'code', pm.code, 'scope', rp.scope,
        'department_id', case when rp.scope = 'global' or ur.finance_unit_id is not null then null else ur.department_id end,
        'finance_unit_id', case when rp.scope = 'department' then ur.finance_unit_id else null end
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

create or replace function public.finance_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select public.is_active_account() and exists (
    select 1 from public.user_roles ur
    join public.roles r on r.id = ur.role_id and r.code = 'system_admin'
    where ur.user_id = (select auth.uid())
  )
$$;

create or replace function public.has_finance_permission(p_code text, p_finance_unit uuid default null)
returns boolean language sql stable security definer set search_path = '' as $$
  select public.is_active_account() and exists (
    select 1
    from public.user_roles ur
    join public.roles r on r.id = ur.role_id
    join public.role_permissions rp on rp.role_id = ur.role_id
    join public.permissions p on p.id = rp.permission_id and p.code = p_code
    where ur.user_id = (select auth.uid())
      and (
        (rp.scope = 'global' and (ur.finance_unit_id is null or r.code = 'finance_manager'))
        or (rp.scope = 'department' and p_finance_unit is not null and ur.finance_unit_id = p_finance_unit)
      )
  )
$$;

revoke all on function public.finance_admin(), public.has_finance_permission(text, uuid) from public, anon;
grant execute on function public.finance_admin(), public.has_finance_permission(text, uuid) to authenticated;

create trigger trg_finance_units_touch before update on public.finance_units
  for each row execute function public.touch_updated_at();
create trigger trg_finance_units_audit after insert or update or delete on public.finance_units
  for each row execute function public.audit_row_change();

alter table public.fee_invoices
  add column if not exists finance_unit_id uuid references public.finance_units(id) on delete restrict;
update public.fee_invoices
set finance_unit_id = (select id from public.finance_units where code = 'STUDENT_ACCOUNTS')
where finance_unit_id is null;
alter table public.fee_invoices alter column finance_unit_id set not null;
create index if not exists fee_invoices_finance_unit_idx on public.fee_invoices(finance_unit_id);

create table public.finance_transactions (
  id uuid primary key default gen_random_uuid(),
  finance_unit_id uuid not null references public.finance_units(id) on delete restrict,
  kind text not null check (kind in ('receipt', 'expense', 'refund', 'adjustment')),
  direction text not null check (direction in ('inflow', 'outflow')),
  category text not null check (length(btrim(category)) > 0),
  description text not null check (length(btrim(description)) > 0),
  amount numeric(14,2) not null check (amount > 0),
  reference text not null unique check (length(btrim(reference)) > 0),
  related_payment_id uuid references public.payments(id) on delete restrict,
  status text not null check (status in ('pending_approval', 'approved', 'rejected')),
  created_by uuid not null references public.profiles(id) on delete restrict,
  created_at timestamptz not null default now(),
  decided_by uuid references public.profiles(id) on delete restrict,
  decided_at timestamptz,
  decision_note text,
  check (
    (kind = 'receipt' and direction = 'inflow')
    or (kind in ('expense', 'refund') and direction = 'outflow')
    or kind = 'adjustment'
  ),
  check ((kind = 'refund' and related_payment_id is not null) or (kind <> 'refund' and related_payment_id is null)),
  check (
    (kind = 'receipt' and status = 'approved' and decided_by is null and decided_at is null)
    or (kind <> 'receipt' and status = 'pending_approval' and decided_by is null and decided_at is null)
    or (kind <> 'receipt' and status in ('approved', 'rejected') and decided_by is not null and decided_at is not null)
  )
);
create index on public.finance_transactions(finance_unit_id, created_at desc);
create index on public.finance_transactions(related_payment_id) where related_payment_id is not null;

create function public.student_refunded_amount(p_invoice uuid)
returns numeric language sql stable security definer set search_path = '' as $$
  select coalesce(sum(ft.amount), 0)
  from public.finance_transactions ft
  join public.payments pay on pay.id = ft.related_payment_id
  join public.fee_invoices i on i.id = pay.invoice_id
  where pay.invoice_id = p_invoice and ft.kind = 'refund' and ft.status = 'approved'
    and public.is_active_account()
    and (
      i.student_id = public.current_student_id()
      or public.has_finance_permission('finance.read', i.finance_unit_id)
      or public.has_permission('finance.manage')
    )
$$;
revoke all on function public.student_refunded_amount(uuid) from public, anon;
grant execute on function public.student_refunded_amount(uuid) to authenticated;

alter table public.finance_units enable row level security;
alter table public.finance_transactions enable row level security;
revoke all on public.finance_units, public.finance_transactions from anon, authenticated;
grant select on public.finance_units, public.finance_transactions to authenticated;
grant insert, update on public.finance_units to authenticated;
create policy finance_units_read on public.finance_units for select to authenticated
  using (public.finance_admin() or public.has_finance_permission('finance.read', id));
create policy finance_units_manage on public.finance_units for all to authenticated
  using (public.finance_admin()) with check (public.finance_admin());
create policy finance_transactions_read on public.finance_transactions for select to authenticated
  using (public.is_active_account() and (
    public.has_finance_permission('finance.read', finance_unit_id)
    or public.has_permission('finance.manage')
  ));
create trigger trg_finance_transactions_audit after insert or update or delete on public.finance_transactions
  for each row execute function public.audit_row_change();

alter table public.fee_invoices enable row level security;
alter table public.payments enable row level security;
drop policy if exists inv_read on public.fee_invoices;
create policy inv_read on public.fee_invoices for select to authenticated using (
  public.is_active_account()
  and (student_id = public.current_student_id()
       or public.has_finance_permission('finance.read', finance_unit_id)
       or public.has_permission('finance.manage'))
);
drop policy if exists pay_read on public.payments;
create policy pay_read on public.payments for select to authenticated using (
  public.is_active_account()
  and (
    public.has_permission('finance.manage')
    or exists (
      select 1 from public.fee_invoices i
      where i.id = invoice_id and (
        i.student_id = public.current_student_id()
        or public.has_finance_permission('finance.read', i.finance_unit_id)
      )
    )
  )
);

drop view public.fee_statement;
create view public.fee_statement with (security_barrier = true) as
select i.id, i.student_id, s.student_number, i.finance_unit_id, i.description, i.amount, i.discount,
  i.due_date, p.paid - r.refunded as paid,
  i.amount - i.discount - p.paid + r.refunded as balance,
  case
    when i.amount - i.discount - p.paid + r.refunded <= 0 then 'Paid'
    when i.due_date < current_date then 'Overdue'
    when p.paid - r.refunded > 0 then 'Partially Paid'
    else 'Pending'
  end as status
from public.fee_invoices i
join public.students s on s.id = i.student_id
cross join lateral (
  select coalesce(sum(amount), 0) as paid from public.payments where invoice_id = i.id
) p
cross join lateral (
  select public.student_refunded_amount(i.id) as refunded
) r
where public.is_active_account()
  and (
    i.student_id = public.current_student_id()
    or public.has_finance_permission('finance.read', i.finance_unit_id)
    or public.has_permission('finance.manage')
  );
revoke all on public.fee_statement from anon, authenticated;
grant select on public.fee_statement to authenticated;

drop function public.create_invoice(text, uuid, text, numeric, date, numeric);
create function public.create_invoice(
  p_student_number text, p_semester uuid, p_description text, p_amount numeric,
  p_due date, p_discount numeric, p_finance_unit uuid
) returns uuid language plpgsql security definer set search_path = '' as $$
declare v_student uuid; v_id uuid;
begin
  if not public.is_active_account() then raise exception 'Not authorised' using errcode = '42501'; end if;
  if not exists (select 1 from public.finance_units where id = p_finance_unit and is_active) then
    raise exception 'Select an active Finance unit';
  end if;
  if not (
    public.has_finance_permission('finance.invoice.create', p_finance_unit)
    or public.has_permission('finance.manage')
  ) then raise exception 'Not authorised' using errcode = '42501'; end if;
  select id into v_student from public.students where student_number = btrim(p_student_number);
  if v_student is null then raise exception 'Student not found'; end if;
  if p_amount is null or p_amount <= 0 or coalesce(p_discount, 0) < 0 or coalesce(p_discount, 0) > p_amount then
    raise exception 'Enter a positive amount and a valid discount';
  end if;
  if length(btrim(coalesce(p_description, ''))) = 0 or p_due is null then
    raise exception 'Description and due date are required';
  end if;
  insert into public.fee_invoices(student_id, semester_id, finance_unit_id, description, amount, discount, due_date, created_by)
  values (v_student, p_semester, p_finance_unit, btrim(p_description), p_amount, coalesce(p_discount, 0), p_due, auth.uid())
  returning id into v_id;
  return v_id;
end $$;

create or replace function public.record_payment(p_invoice uuid, p_amount numeric, p_method text, p_reference text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_due numeric; v_unit uuid; v_paid numeric; v_id uuid;
begin
  if not public.is_active_account() then raise exception 'Not authorised' using errcode = '42501'; end if;
  select amount - discount, finance_unit_id into v_due, v_unit
  from public.fee_invoices where id = p_invoice for update;
  if not found then raise exception 'Invoice not found'; end if;
  if not (
    public.has_finance_permission('finance.payment.record', v_unit)
    or public.has_permission('finance.manage')
  ) then raise exception 'Not authorised' using errcode = '42501'; end if;
  if p_amount is null or p_amount <= 0 or length(btrim(coalesce(p_reference, ''))) = 0 then
    raise exception 'Enter a positive payment amount and receipt reference';
  end if;
  select coalesce(sum(amount), 0) into v_paid from public.payments where invoice_id = p_invoice;
  select v_paid - coalesce(sum(ft.amount), 0) into v_paid
  from public.finance_transactions ft
  join public.payments pay on pay.id = ft.related_payment_id
  where pay.invoice_id = p_invoice and ft.kind = 'refund' and ft.status = 'approved';
  if p_amount > v_due - v_paid then raise exception 'Payment exceeds balance'; end if;
  insert into public.payments(invoice_id, amount, method, reference, recorded_by)
  values (p_invoice, p_amount, p_method, btrim(p_reference), auth.uid()) returning id into v_id;
  return v_id;
end $$;

create function public.create_finance_transaction(
  p_kind text, p_finance_unit uuid, p_category text, p_description text,
  p_amount numeric, p_reference text, p_related_payment_reference text default null,
  p_direction text default 'outflow'
) returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid; v_payment uuid; v_payment_amount numeric; v_total_refunds numeric; v_payment_unit uuid;
        v_permission text; v_status text;
begin
  if not public.is_active_account() then raise exception 'Not authorised' using errcode = '42501'; end if;
  if not exists (select 1 from public.finance_units where id = p_finance_unit and is_active) then
    raise exception 'Select an active Finance unit';
  end if;
  if p_kind is null or p_kind not in ('receipt', 'expense', 'refund', 'adjustment') then raise exception 'Unsupported transaction type'; end if;
  if p_direction is null or p_direction not in ('inflow', 'outflow') then raise exception 'Unsupported transaction direction'; end if;
  if p_kind = 'receipt' and p_direction <> 'inflow' then raise exception 'Receipts must be recorded as inflows'; end if;
  if p_kind in ('expense', 'refund') and p_direction <> 'outflow' then raise exception 'Expenses and refunds must be recorded as outflows'; end if;
  v_permission := case p_kind
    when 'receipt' then 'finance.transaction.create'
    when 'expense' then 'finance.expense.record'
    when 'refund' then 'finance.refund.request'
    else 'finance.adjustment.request'
  end;
  if not (public.has_finance_permission(v_permission, p_finance_unit) or public.has_permission('finance.manage')) then
    raise exception 'Not authorised' using errcode = '42501';
  end if;
  if p_amount is null or p_amount <= 0
    or length(btrim(coalesce(p_category, ''))) = 0
    or length(btrim(coalesce(p_description, ''))) = 0
    or length(btrim(coalesce(p_reference, ''))) = 0 then
    raise exception 'Category, description, positive amount and reference are required';
  end if;

  if p_kind = 'refund' then
    select pay.id, pay.amount, i.finance_unit_id into v_payment, v_payment_amount, v_payment_unit
    from public.payments pay
    join public.fee_invoices i on i.id = pay.invoice_id
    where pay.reference = btrim(coalesce(p_related_payment_reference, ''))
    for update of pay;
    if v_payment is null then raise exception 'Original payment reference not found'; end if;
    if v_payment_unit <> p_finance_unit then raise exception 'Refund and payment must belong to the same Finance unit'; end if;
    select coalesce(sum(amount), 0) into v_total_refunds
    from public.finance_transactions
    where related_payment_id = v_payment and kind = 'refund' and status <> 'rejected';
    if p_amount > v_payment_amount - v_total_refunds then raise exception 'Refund exceeds the unrefunded payment amount'; end if;
  end if;

  v_status := case when p_kind = 'receipt' then 'approved' else 'pending_approval' end;
  insert into public.finance_transactions(
    finance_unit_id, kind, direction, category, description, amount, reference,
    related_payment_id, status, created_by
  ) values (
    p_finance_unit, p_kind, p_direction, btrim(p_category), btrim(p_description), p_amount,
    btrim(p_reference), v_payment, v_status, auth.uid()
  ) returning id into v_id;
  return v_id;
end $$;

create function public.approve_finance_transaction(p_transaction uuid, p_approve boolean, p_note text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_transaction public.finance_transactions; v_permission text;
begin
  if not public.is_active_account() then raise exception 'Not authorised' using errcode = '42501'; end if;
  if p_approve is null then raise exception 'An approval decision is required'; end if;
  select * into v_transaction from public.finance_transactions where id = p_transaction for update;
  if not found then raise exception 'Transaction not found'; end if;
  if v_transaction.status <> 'pending_approval' then raise exception 'This transaction has already been decided'; end if;
  v_permission := case v_transaction.kind
    when 'expense' then 'finance.expense.approve'
    when 'refund' then 'finance.refund.approve'
    else 'finance.adjustment.approve'
  end;
  if not (
    public.has_finance_permission(v_permission, v_transaction.finance_unit_id)
    or public.has_permission('finance.manage')
  ) then raise exception 'Not authorised' using errcode = '42501'; end if;
  if v_transaction.created_by = auth.uid() then raise exception 'You cannot approve your own transaction'; end if;
  if not p_approve and length(btrim(coalesce(p_note, ''))) = 0 then
    raise exception 'A reason is required when rejecting a transaction';
  end if;
  update public.finance_transactions
  set status = case when p_approve then 'approved' else 'rejected' end,
      decided_by = auth.uid(), decided_at = now(), decision_note = nullif(btrim(coalesce(p_note, '')), '')
  where id = p_transaction;
end $$;

create function public.list_finance_audit(p_finance_unit uuid default null, p_limit int default 100, p_offset int default 0)
returns table (
  id bigint, created_at timestamptz, actor_id uuid, actor_name text,
  action text, entity_table text, entity_id text, metadata jsonb, total bigint
)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_active_account() then raise exception 'Not authorised' using errcode = '42501'; end if;
  if p_finance_unit is null then
    if not public.has_finance_permission('finance.audit.read') and not public.has_permission('audit.view') then
      raise exception 'Not authorised' using errcode = '42501';
    end if;
  elsif not public.has_finance_permission('finance.audit.read', p_finance_unit) and not public.has_permission('audit.view') then
    raise exception 'Not authorised' using errcode = '42501';
  end if;
  p_limit := least(greatest(coalesce(p_limit, 100), 1), 100);
  p_offset := greatest(coalesce(p_offset, 0), 0);

  return query
    select a.id, a.created_at, a.actor_id,
      coalesce(nullif(btrim(pr.first_name || ' ' || pr.last_name), ''), 'System'),
      a.action, a.entity_table, a.entity_id, a.metadata, count(*) over ()
    from public.audit_logs a
    left join public.profiles pr on pr.id = a.actor_id
    where a.entity_table in ('finance_units', 'fee_invoices', 'payments', 'finance_transactions', 'user_roles')
      and (
        p_finance_unit is null
        or case a.entity_table
          when 'finance_units' then a.entity_id = p_finance_unit::text
          when 'fee_invoices' then coalesce(a.metadata->'new'->>'finance_unit_id', a.metadata->'old'->>'finance_unit_id') = p_finance_unit::text
          when 'finance_transactions' then coalesce(a.metadata->'new'->>'finance_unit_id', a.metadata->'old'->>'finance_unit_id') = p_finance_unit::text
          when 'payments' then exists (
            select 1 from public.fee_invoices i
            where i.id::text = coalesce(a.metadata->'new'->>'invoice_id', a.metadata->'old'->>'invoice_id')
              and i.finance_unit_id = p_finance_unit
          )
          when 'user_roles' then coalesce(a.metadata->'new'->>'finance_unit_id', a.metadata->'old'->>'finance_unit_id') = p_finance_unit::text
          else false
        end
      )
    order by a.created_at desc, a.id desc
    limit p_limit offset p_offset;
end $$;

revoke all on function public.create_invoice(text, uuid, text, numeric, date, numeric, uuid),
  public.record_payment(uuid, numeric, text, text),
  public.create_finance_transaction(text, uuid, text, text, numeric, text, text, text),
  public.approve_finance_transaction(uuid, boolean, text),
  public.list_finance_audit(uuid, int, int) from public, anon;
grant execute on function public.create_invoice(text, uuid, text, numeric, date, numeric, uuid),
  public.record_payment(uuid, numeric, text, text),
  public.create_finance_transaction(text, uuid, text, text, numeric, text, text, text),
  public.approve_finance_transaction(uuid, boolean, text),
  public.list_finance_audit(uuid, int, int) to authenticated;

create function public.create_finance_account(p_payload jsonb, p_password text, p_finance_unit uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_role text := p_payload->>'role'; v_role_id smallint; v_result jsonb; v_user uuid;
        v_payload jsonb;
begin
  if not public.finance_admin() or not public.has_permission('users.manage') then
    raise exception 'Only a System Administrator can create Finance accounts' using errcode = '42501';
  end if;
  if v_role is null or v_role not in ('finance_manager', 'finance_supervisor', 'finance_accountant', 'finance_cashier', 'finance_auditor') then
    raise exception 'Unsupported Finance role';
  end if;
  if not exists (select 1 from public.finance_units where id = p_finance_unit and is_active) then
    raise exception 'Select an active Finance unit';
  end if;
  v_payload := (p_payload - 'finance_unit_id') || jsonb_build_object('role', 'finance_officer', 'department_id', '');
  v_result := public.create_account(v_payload, p_password);
  v_user := (v_result->>'user_id')::uuid;
  select id into v_role_id from public.roles where code = v_role;
  update public.user_roles
  set role_id = v_role_id, finance_unit_id = p_finance_unit
  where user_id = v_user and role_id = (select id from public.roles where code = 'finance_officer')
  returning role_id into v_role_id;
  if not found then raise exception 'Could not assign the Finance role'; end if;
  return v_result;
end $$;

create function public.assign_finance_role(p_user uuid, p_role text, p_finance_unit uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_role_id smallint; v_id uuid;
begin
  if not public.finance_admin() or not public.has_permission('roles.assign') or not public.has_permission('users.manage') then
    raise exception 'Only a System Administrator can assign Finance roles' using errcode = '42501';
  end if;
  if p_role is null or p_role not in ('finance_manager', 'finance_supervisor', 'finance_accountant', 'finance_cashier', 'finance_auditor') then
    raise exception 'Unsupported Finance role';
  end if;
  if not exists (select 1 from public.profiles where id = p_user and status = 'active') then
    raise exception 'The account does not exist or is not active';
  end if;
  if not exists (select 1 from public.finance_units where id = p_finance_unit and is_active) then
    raise exception 'Select an active Finance unit';
  end if;
  select id into v_role_id from public.roles where code = p_role;
  if exists (
    select 1 from public.user_roles
    where user_id = p_user and role_id = v_role_id and finance_unit_id = p_finance_unit
  ) then raise exception 'The user already holds this role in that Finance unit'; end if;
  insert into public.user_roles(user_id, role_id, finance_unit_id, granted_by)
  values (p_user, v_role_id, p_finance_unit, auth.uid()) returning id into v_id;
  perform public._notify(p_user, 'system', 'Your Finance access was updated', 'A Finance role was assigned to your account.');
  return v_id;
end $$;

revoke all on function public.create_finance_account(jsonb, text, uuid),
  public.assign_finance_role(uuid, text, uuid) from public, anon;
grant execute on function public.create_finance_account(jsonb, text, uuid),
  public.assign_finance_role(uuid, text, uuid) to authenticated;
