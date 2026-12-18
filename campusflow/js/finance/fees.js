import { guardPage } from '../guards/routeGuard.js';
import { mountShell } from '../components/shell.js';
import { can, canFinance, roleForArea } from '../guards/access.js';
import { listFinanceStaff } from '../services/adminService.js';
import { supabase } from '../services/supabaseClient.js';
import { el } from '../utils/dom.js';
import { friendlyError, logError } from '../utils/errors.js';
import { ROLE_LABEL } from '../config/constants.js';
import { openAssignFinanceRoleForm, openFinanceAccountForm } from './staffDialogs.js';

const staff = location.pathname.includes('/finance/');
const node = (tag, text, attrs = {}) => el(tag, { ...attrs, text });
const box = (tag, kids, attrs = {}) => { const n = el(tag, attrs); n.append(...kids); return n; };
const money = (v) => Number(v).toLocaleString('en', { minimumFractionDigits: 2 });
const ask = (labels) => {
  const out = [];
  for (const label of labels) {
    const value = window.prompt(label);
    if (value === null) return null;
    out.push(value.trim());
  }
  return out;
};

const ctx = await guardPage();
if (ctx) {
  const role = staff ? roleForArea(ctx, 'finance') : 'student';
  const main = mountShell({ ctx, role, title: 'Finance', crumbs: ['Finance'], activeId: 'fees' });
  const host = el('div', {});
  main.append(host);
  const isSystemAdmin = (ctx.roles ?? []).some((r) => r.code === 'system_admin');
  const hasFinanceAccess = (permission, unitId) => canFinance(ctx, permission, unitId) || can(ctx, 'finance.manage');
  const button = (text, on) => {
    const b = node('button', text, { type: 'button', class: 'btn' });
    b.addEventListener('click', on);
    return b;
  };
  const loadUnits = async () => {
    const { data, error } = await supabase.from('finance_units').select('id,code,name').eq('is_active', true).order('name');
    if (error) throw error;
    return data ?? [];
  };
  const chooseUnit = (available, promptTitle) => {
    const answer = window.prompt(`${promptTitle}\n${available.map((u, i) => `${i + 1}. ${u.name}`).join('\n')}`);
    if (answer === null) return null;
    const index = Number(answer) - 1;
    if (!Number.isInteger(index) || !available[index]) {
      window.alert('Select a valid Finance unit number.');
      return null;
    }
    return available[index];
  };
  const run = async (fn, args) => {
    const { error } = await supabase.rpc(fn, args);
    if (error) {
      logError(`finance.${fn}`, error);
      window.alert(friendlyError(error));
      return;
    }
    try { await load(); }
    catch (e) { logError('finance.refresh', e); window.alert(friendlyError(e)); }
  };
  const reloadPage = async () => {
    try { await load(); }
    catch (e) { logError('finance.refresh', e); window.alert(friendlyError(e)); }
  };

  async function createInvoice(units) {
    const available = units.filter((u) => hasFinanceAccess('finance.invoice.create', u.id));
    if (!available.length) return;
    const unit = chooseUnit(available, 'Finance unit for this invoice:');
    if (!unit) return;
    const { data: semesters, error } = await supabase.from('semesters').select('id,name').order('start_date', { ascending: false });
    if (error) { logError('finance.semesters', error); window.alert(friendlyError(error)); return; }
    const values = ask([
      'Student number',
      `Semester number:\n${(semesters ?? []).map((s, i) => `${i + 1}. ${s.name}`).join('\n')}`,
      'Description',
      'Amount',
      'Due date (YYYY-MM-DD)',
      'Discount / scholarship (0 if none)',
    ]);
    if (!values) return;
    const semester = semesters?.[Number(values[1]) - 1];
    if (!semester) { window.alert('Select a valid semester number.'); return; }
    await run('create_invoice', {
      p_student_number: values[0], p_semester: semester.id, p_description: values[2],
      p_amount: values[3], p_due: values[4], p_discount: values[5] || 0, p_finance_unit: unit.id,
    });
  }

  async function createTransaction(units) {
    const choices = [
      ['receipt', 'finance.transaction.create'],
      ['expense', 'finance.expense.record'],
      ['refund', 'finance.refund.request'],
      ['adjustment', 'finance.adjustment.request'],
    ].filter(([, permission]) => units.some((u) => hasFinanceAccess(permission, u.id)));
    if (!choices.length) return;
    const selected = window.prompt(`Transaction type:\n${choices.map(([kind], i) => `${i + 1}. ${kind}`).join('\n')}`);
    if (selected === null) return;
    const [kind, permission] = choices[Number(selected) - 1] ?? [];
    if (!kind) { window.alert('Select a valid transaction type.'); return; }
    const available = units.filter((u) => hasFinanceAccess(permission, u.id));
    const unit = chooseUnit(available, 'Finance unit:');
    if (!unit) return;
    const details = ask(['Category', 'Description', 'Amount', 'Receipt / transaction reference']);
    if (!details) return;
    let relatedPaymentReference = null, direction = kind === 'receipt' ? 'inflow' : 'outflow';
    if (kind === 'refund') {
      const values = ask(['Original student payment reference']);
      if (!values) return;
      const [reference] = values;
      if (!reference) return;
      relatedPaymentReference = reference;
    }
    if (kind === 'adjustment') {
      const values = ask(['Adjustment direction: inflow or outflow']);
      if (!values) return;
      const [value] = values;
      if (!value) return;
      direction = value.toLowerCase();
    }
    await run('create_finance_transaction', {
      p_kind: kind, p_finance_unit: unit.id, p_category: details[0], p_description: details[1],
      p_amount: details[2], p_reference: details[3], p_related_payment_reference: relatedPaymentReference,
      p_direction: direction,
    });
  }

  async function decideTransaction(transaction, approve) {
    const values = ask([approve ? 'Approval note (optional)' : 'Reason for rejection']);
    if (!values) return;
    const [note] = values;
    await run('approve_finance_transaction', { p_transaction: transaction.id, p_approve: approve, p_note: note });
  }

  async function addFinanceUnit() {
    const values = ask(['Unit code (letters, numbers, _ or -)', 'Finance unit name']);
    if (!values) return;
    const code = values[0].toUpperCase();
    if (!/^[A-Z0-9][A-Z0-9_-]*$/.test(code) || !values[1]) {
      window.alert('Enter a valid unit code and a non-empty unit name.');
      return;
    }
    const { error } = await supabase.from('finance_units').insert({ code, name: values[1] });
    if (error) { logError('finance.unit.create', error); window.alert(friendlyError(error)); return; }
    try { await load(); } catch (e) { logError('finance.refresh', e); window.alert(friendlyError(e)); }
  }

  async function load() {
    const { data, error } = await supabase.from('fee_statement').select('*').order('due_date');
    if (error) throw error;
    const invoices = data ?? [];
    const units = staff ? await loadUnits() : [];
    const financeStaff = isSystemAdmin ? await listFinanceStaff() : [];
    const unitName = new Map(units.map((u) => [u.id, u.name]));
    let transactions = [];
    let payments = [];
    let auditEvents = [];
    let canReadFinanceAudit = false;
    if (staff) {
      const result = await supabase.from('finance_transactions')
        .select('id,finance_unit_id,kind,direction,category,description,amount,reference,related_payment_id,status,created_by,created_at,decided_by,decided_at,decision_note,finance_units(name)')
        .order('created_at', { ascending: false });
      if (result.error) throw result.error;
      transactions = result.data ?? [];
      const paymentResult = await supabase.from('payments')
        .select('id,invoice_id,amount,method,reference,paid_at,fee_invoices(description,finance_unit_id)')
        .order('paid_at', { ascending: false });
      if (paymentResult.error) throw paymentResult.error;
      payments = paymentResult.data ?? [];
      const globalAudit = canFinance(ctx, 'finance.audit.read') || can(ctx, 'audit.view');
      const auditUnits = units.filter((u) => hasFinanceAccess('finance.audit.read', u.id));
      canReadFinanceAudit = globalAudit || auditUnits.length > 0;
      if (globalAudit || auditUnits.length) {
        const scopes = globalAudit ? [null] : auditUnits.map((u) => u.id);
        const auditResults = await Promise.all(scopes.map((financeUnit) => supabase.rpc('list_finance_audit', {
          p_finance_unit: financeUnit, p_limit: 100, p_offset: 0,
        })));
        const auditError = auditResults.find((result) => result.error)?.error;
        if (auditError) throw auditError;
        auditEvents = auditResults.flatMap((result) => result.data ?? [])
          .sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
      }
    }
    const total = (key) => money(invoices.reduce((sum, row) => sum + Number(row[key]), 0));
    const transactionTotal = (predicate) => money(transactions.filter(predicate).reduce((sum, row) => sum + Number(row.amount), 0));
    const invoiceHead = [...(staff ? ['Finance unit'] : []), 'Student', 'Fee', 'Amount', 'Discount', 'Paid', 'Balance', 'Due', 'Status', ''];
    const invoiceRows = invoices.map((row) => box('tr', [
      ...(staff ? [node('td', unitName.get(row.finance_unit_id) ?? 'Finance unit')] : []),
      ...[row.student_number, row.description, money(row.amount), money(row.discount), money(row.paid), money(row.balance), row.due_date, row.status].map((value) => node('td', value)),
      box('td', staff && row.balance > 0 && hasFinanceAccess('finance.payment.record', row.finance_unit_id)
        ? [button('Record payment', async () => {
          const values = ask(['Amount', 'Method: cash, bank or mobile_money', 'Receipt / transaction reference']);
          if (values) await run('record_payment', { p_invoice: row.id, p_amount: values[0], p_method: values[1], p_reference: values[2] });
        })] : []),
    ]));
    const invoiceStudent = new Map(invoices.map((invoice) => [invoice.id, invoice.student_number]));
    const paymentRows = payments.map((payment) => {
      const invoice = payment.fee_invoices ?? {};
      return box('tr', [
        node('td', unitName.get(invoice.finance_unit_id) ?? 'Finance unit'),
        node('td', invoiceStudent.get(payment.invoice_id) ?? 'Student'),
        node('td', invoice.description ?? ''),
        node('td', money(payment.amount)),
        node('td', payment.method),
        node('td', payment.reference),
        node('td', new Date(payment.paid_at).toLocaleString()),
      ]);
    });
    const transactionRows = transactions.map((transaction) => {
      const approvalPermission = transaction.kind === 'expense' ? 'finance.expense.approve'
        : transaction.kind === 'refund' ? 'finance.refund.approve' : 'finance.adjustment.approve';
      const canApprove = transaction.status === 'pending_approval' && transaction.created_by !== ctx.user_id
        && hasFinanceAccess(approvalPermission, transaction.finance_unit_id);
      return box('tr', [
        node('td', transaction.finance_units?.name ?? unitName.get(transaction.finance_unit_id) ?? 'Finance unit'),
        node('td', transaction.kind),
        node('td', transaction.category),
        node('td', transaction.description),
        node('td', `${transaction.direction === 'outflow' ? '−' : '+'}${money(transaction.amount)}`),
        node('td', transaction.reference),
        node('td', transaction.status),
        node('td', new Date(transaction.created_at).toLocaleString()),
        node('td', transaction.decision_note || '—'),
        box('td', canApprove ? [
          button('Approve', async () => decideTransaction(transaction, true)),
          button('Reject', async () => decideTransaction(transaction, false)),
        ] : []),
      ]);
    });
    const auditRows = auditEvents.map((event) => {
      const details = JSON.stringify(event.metadata?.new ?? event.metadata?.old ?? {});
      return box('tr', [
        node('td', new Date(event.created_at).toLocaleString()),
        node('td', event.actor_name),
        node('td', event.action),
        node('td', `${event.entity_table} · ${event.entity_id ?? ''}`),
        node('td', details),
      ]);
    });
    const financeStaffRows = financeStaff.map((assignment) => {
      const profile = assignment.profile ?? {};
      return box('tr', [
        node('td', `${profile.first_name ?? ''} ${profile.last_name ?? ''}`.trim()),
        node('td', profile.email ?? ''),
        node('td', ROLE_LABEL[assignment.roles?.code] ?? assignment.roles?.code ?? ''),
        node('td', assignment.finance_units?.name ?? 'Legacy / unscoped'),
        node('td', profile.status ?? ''),
        box('td', profile.email ? [
          button('Add role/unit', async () => {
            if (await openAssignFinanceRoleForm({ financeUnits: units, email: profile.email })) await reloadPage();
          }),
        ] : []),
      ]);
    });
    const invoiceUnits = units.filter((u) => hasFinanceAccess('finance.invoice.create', u.id));
    const transactionCreateUnits = units.filter((u) => [
      'finance.transaction.create', 'finance.expense.record', 'finance.refund.request', 'finance.adjustment.request',
    ].some((permission) => hasFinanceAccess(permission, u.id)));
    const actionButtons = staff ? [
      ...(invoiceUnits.length ? [button('New invoice', () => createInvoice(units))] : []),
      ...(transactionCreateUnits.length ? [button('New transaction', () => createTransaction(units))] : []),
      ...(isSystemAdmin ? [button('Add Finance unit', addFinanceUnit)] : []),
      ...(isSystemAdmin && units.length ? [
        button('Create Finance account', async () => {
          if (await openFinanceAccountForm({ financeUnits: units })) await reloadPage();
        }),
        button('Assign Finance role', async () => {
          if (await openAssignFinanceRoleForm({ financeUnits: units })) await reloadPage();
        }),
      ] : []),
    ] : [];
    host.replaceChildren(
      node('p', `Paid: ${total('paid')} · Outstanding: ${total('balance')}`, { class: 'card' }),
      ...(staff ? [node('p', `Other receipts: ${transactionTotal((t) => t.kind === 'receipt')} · Approved outflows: ${transactionTotal((t) => t.direction === 'outflow' && t.status === 'approved')} · Pending approval: ${transactionTotal((t) => t.status === 'pending_approval')}`, { class: 'card' })] : []),
      box('div', actionButtons, { class: 'toolbar' }),
      node('h2', 'Student invoices'),
      invoices.length
        ? box('div', [box('table', [box('tr', invoiceHead.map((heading) => node('th', heading))), ...invoiceRows], { class: 'table' })], { style: 'overflow-x:auto' })
        : node('p', 'No invoices yet.', { class: 'empty' }),
      ...(staff ? [
        ...(isSystemAdmin ? [
          node('h2', 'Finance staff'),
          node('p', 'Create accounts or assign Finance roles and units here. Only System Administrators can manage Finance access.', { class: 'muted' }),
          financeStaff.length
            ? box('div', [box('table', [
              box('tr', ['Name', 'Email', 'Role', 'Finance unit', 'Account status', ''].map((heading) => node('th', heading))),
              ...financeStaffRows,
            ], { class: 'table' })], { style: 'overflow-x:auto' })
            : node('p', 'No Finance staff accounts yet.', { class: 'empty' }),
        ] : []),
        node('h2', 'Student payment receipts'),
        payments.length
          ? box('div', [box('table', [
            box('tr', ['Finance unit', 'Student', 'Fee', 'Amount', 'Method', 'Receipt reference', 'Paid'].map((heading) => node('th', heading))),
            ...paymentRows,
          ], { class: 'table' })], { style: 'overflow-x:auto' })
          : node('p', 'No student payments yet.', { class: 'empty' }),
        node('h2', 'Other receipts, expenses, refunds & adjustments'),
        transactions.length
          ? box('div', [box('table', [
            box('tr', ['Finance unit', 'Type', 'Category', 'Description', 'Amount', 'Reference', 'Status', 'Created', 'Decision note', ''].map((heading) => node('th', heading))),
            ...transactionRows,
          ], { class: 'table' })], { style: 'overflow-x:auto' })
          : node('p', 'No other transactions yet.', { class: 'empty' }),
        ...(canReadFinanceAudit ? [
          node('h2', 'Finance audit history'),
          auditEvents.length
            ? box('div', [box('table', [
              box('tr', ['Time', 'Actor', 'Action', 'Record', 'Change details'].map((heading) => node('th', heading))),
              ...auditRows,
            ], { class: 'table' })], { style: 'overflow-x:auto' })
            : node('p', 'No Finance audit events yet.', { class: 'empty' }),
        ] : []),
      ] : []),
      button('Print statement', () => window.print()),
    );
  }

  load().catch((e) => {
    logError('fees', e);
    host.replaceChildren(node('p', friendlyError(e), { class: 'error-state', role: 'alert' }));
  });
}
