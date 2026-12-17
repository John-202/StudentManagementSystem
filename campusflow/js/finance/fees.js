import { guardPage } from '../guards/routeGuard.js';
import { mountShell } from '../components/shell.js';
import { supabase } from '../services/supabaseClient.js';
import { el } from '../utils/dom.js';
import { friendlyError, logError } from '../utils/errors.js';

const staff = location.pathname.includes('/finance/');
const node = (tag, text, attrs = {}) => el(tag, { ...attrs, text });
const box = (tag, kids, attrs = {}) => { const n = el(tag, attrs); n.append(...kids); return n; };
const money = (v) => Number(v).toLocaleString('en', { minimumFractionDigits: 2 });
const ask = (labels) => { const out = []; for (const l of labels) { const v = window.prompt(l); if (v === null) return null; out.push(v.trim()); } return out; };

const ctx = await guardPage();
if (ctx) {
  const main = mountShell({ ctx, role: staff ? 'finance_officer' : 'student', title: 'Fees', crumbs: ['Fees'], activeId: 'fees' });
  const host = el('div', {}); main.append(host);
  const run = async (fn, args) => { const { error } = await supabase.rpc(fn, args); if (error) window.alert(friendlyError(error)); else await load(); };
  const button = (text, on) => { const b = node('button', text, { type: 'button', class: 'btn' }); b.addEventListener('click', on); return b; };
  async function load() {
    let q = supabase.from('fee_statement').select('*').order('due_date');
    if (!staff) q = q.eq('student_id', ctx.student_id);
    const { data, error } = await q; if (error) throw error;
    const total = (k) => money(data.reduce((s, r) => s + Number(r[k]), 0));
    const head = ['Student', 'Fee', 'Amount', 'Discount', 'Paid', 'Balance', 'Due', 'Status', ''];
    const rows = data.map((r) => box('tr', [
      ...[r.student_number, r.description, money(r.amount), money(r.discount), money(r.paid), money(r.balance), r.due_date, r.status].map((v) => node('td', v)),
      box('td', staff && r.balance > 0 ? [button('Record payment', () => {
        const a = ask(['Amount', 'Method: cash, bank or mobile_money', 'Receipt / transaction reference']);
        if (a) run('record_payment', { p_invoice: r.id, p_amount: a[0], p_method: a[1], p_reference: a[2] });
      })] : []),
    ]));
    host.replaceChildren(
      node('p', `Paid: ${total('paid')} · Outstanding: ${total('balance')}`, { class: 'card' }),
      ...(staff ? [button('New invoice', async () => {
        const { data: sem } = await supabase.from('semesters').select('id,name');
        const a = ask(['Student ID', `Semester number:\n${(sem ?? []).map((s, i) => `${i + 1}. ${s.name}`).join('\n')}`, 'Description', 'Amount', 'Due date (YYYY-MM-DD)', 'Discount / scholarship (0 if none)']);
        if (a) {
          const semesterIndex = Number(a[1]) - 1;
          if (!sem?.[semesterIndex]) { window.alert('Select a valid semester number.'); return; }
          run('create_invoice', { p_student_number: a[0], p_semester: sem[semesterIndex].id, p_description: a[2], p_amount: a[3], p_due: a[4], p_discount: a[5] || 0 });
        }
      })] : []),
      button('Print statement', () => window.print()),
      data.length ? box('div', [box('table', [box('tr', head.map((h) => node('th', h))), ...rows], { class: 'table' })], { style: 'overflow-x:auto' }) : node('p', 'No invoices yet.', { class: 'empty' }),
    );
  }
  load().catch((e) => { logError('fees', e); host.replaceChildren(node('p', friendlyError(e), { class: 'error-state', role: 'alert' })); });
}
