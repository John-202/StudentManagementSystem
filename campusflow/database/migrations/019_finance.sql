-- Additive only: new roles, permissions, two tables, one view, two RPCs.
insert into roles(code,name,description) values ('finance_officer','Finance Officer','Invoices and payments') on conflict (code) do nothing;
insert into permissions(code,description) values ('finance.read','Read financial records'),('finance.manage','Issue invoices and record payments') on conflict (code) do nothing;
insert into role_permissions(role_id,permission_id,scope)
 select r.id,p.id,'global' from roles r, permissions p where r.code in ('finance_officer','system_admin') and p.code like 'finance.%' on conflict do nothing;

create table fee_invoices(
 id uuid primary key default gen_random_uuid(),
 student_id uuid not null references students(id) on delete restrict,
 semester_id uuid not null references semesters(id) on delete restrict,
 description text not null check (length(trim(description))>0),
 amount numeric(14,2) not null check (amount>0),
 discount numeric(14,2) not null default 0 check (discount>=0 and discount<=amount),
 due_date date not null,
 created_by uuid not null references profiles(id),
 created_at timestamptz not null default now());
create table payments(
 id uuid primary key default gen_random_uuid(),
 invoice_id uuid not null references fee_invoices(id) on delete restrict,
 amount numeric(14,2) not null check (amount>0),
 method text not null check (method in ('cash','bank','mobile_money')),
 reference text not null unique,
 recorded_by uuid not null references profiles(id),
 paid_at timestamptz not null default now());
create index on fee_invoices(student_id); create index on payments(invoice_id);

do $$ declare t text; begin foreach t in array array['fee_invoices','payments'] loop
 execute format('alter table public.%I enable row level security',t);
 execute format('revoke all on public.%I from anon, authenticated',t);
 execute format('grant select on public.%I to authenticated',t);
 execute format('create trigger trg_audit after insert or update or delete on public.%I for each row execute function public.audit_row_change()',t);
end loop; end $$;
create policy inv_read on fee_invoices for select to authenticated using (is_active_account() and (student_id=current_student_id() or has_permission('finance.read')));
create policy pay_read on payments for select to authenticated using (is_active_account() and (has_permission('finance.read')
 or exists(select 1 from fee_invoices i where i.id=invoice_id and i.student_id=current_student_id())));

create view fee_statement with (security_invoker=true) as
 select i.id, i.student_id, s.student_number, i.description, i.amount, i.discount, i.due_date, p.paid,
  i.amount-i.discount-p.paid as balance,
  case when i.amount-i.discount-p.paid<=0 then 'Paid' when i.due_date<current_date then 'Overdue'
       when p.paid>0 then 'Partially Paid' else 'Pending' end as status
 from fee_invoices i join students s on s.id=i.student_id
 cross join lateral (select coalesce(sum(amount),0) paid from payments where invoice_id=i.id) p;
revoke all on fee_statement from anon, authenticated; grant select on fee_statement to authenticated;

create function create_invoice(p_student_number text,p_semester uuid,p_description text,p_amount numeric,p_due date,p_discount numeric default 0)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_student uuid; v_id uuid; begin
 if not (public.is_active_account() and public.has_permission('finance.manage')) then raise exception 'Not authorised' using errcode='42501'; end if;
 select id into v_student from public.students where student_number=trim(p_student_number);
 if v_student is null then raise exception 'Student not found'; end if;
 insert into public.fee_invoices(student_id,semester_id,description,amount,discount,due_date,created_by)
  values(v_student,p_semester,p_description,p_amount,p_discount,p_due,auth.uid()) returning id into v_id;
 return v_id; end $$;
create function record_payment(p_invoice uuid,p_amount numeric,p_method text,p_reference text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_due numeric; v_id uuid; begin
 if not (public.is_active_account() and public.has_permission('finance.manage')) then raise exception 'Not authorised' using errcode='42501'; end if;
 select amount-discount into v_due from public.fee_invoices where id=p_invoice for update;
 if v_due is null then raise exception 'Invoice not found'; end if;
 if p_amount > v_due-(select coalesce(sum(amount),0) from public.payments where invoice_id=p_invoice) then raise exception 'Payment exceeds balance'; end if;
 insert into public.payments(invoice_id,amount,method,reference,recorded_by) values(p_invoice,p_amount,p_method,trim(p_reference),auth.uid()) returning id into v_id;
 return v_id; end $$;
revoke all on function create_invoice(text,uuid,text,numeric,date,numeric), record_payment(uuid,numeric,text,text) from public, anon;
grant execute on function create_invoice(text,uuid,text,numeric,date,numeric), record_payment(uuid,numeric,text,text) to authenticated;
