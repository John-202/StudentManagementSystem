// Reusable server-side data table: debounced search, filters, sortable columns, pagination, loading/empty/error states.
// fetchPage({ page, pageSize, search, filters, sort }) must resolve { rows, total }.
import { el } from '../utils/dom.js';
import { logError } from '../utils/errors.js';

export function createDataTable({ caption, columns, fetchPage, pageSize = 10, filters = [], searchLabel = 'Search', emptyText = 'No records found.', defaultSort = null, searchable = true, defaultFilters = {} }) {
  const state = { page: 1, search: '', filters: { ...defaultFilters }, sort: defaultSort, req: 0, total: 0 };
  const selects = {};
  let timer;

  const search = el('input', { class: 'input', id: `${caption.replace(/\W+/g, '-')}-search`, type: 'search', placeholder: 'Type to search…', autocomplete: 'off',
    on: { input: () => { clearTimeout(timer); timer = setTimeout(() => { state.search = search.value; state.page = 1; load(); }, 300); } } });
  const toolbar = el('div', { class: 'toolbar', role: 'search' },
    searchable ? el('div', { class: 'field grow' }, el('label', { for: search.id, text: searchLabel }), search) : null,
    filters.map((f) => {
      const sel = el('select', { class: 'input', id: `${search.id}-${f.name}`, on: { change: () => { state.filters[f.name] = sel.value; state.page = 1; load(); } } });
      selects[f.name] = sel; setOptions(f.name, f.options ?? []);
      return el('div', { class: 'field' }, el('label', { for: sel.id, text: f.label }), sel);
    }));
  function setOptions(name, options) {
    const sel = selects[name], prev = sel.value;
    sel.replaceChildren(el('option', { value: '', text: 'All' }), ...options.map((o) => el('option', { value: o.value, text: o.label })));
    const want = prev || state.filters[name] || '';
    sel.value = options.some((o) => String(o.value) === want) ? want : ''; state.filters[name] = sel.value;
  }

  const thead = el('tr', {}, columns.map((c) => {
    const th = el('th', { scope: 'col', 'aria-sort': c.sortKey ? 'none' : null });
    if (c.sortKey) th.append(el('button', { type: 'button', class: 'sort-btn', text: c.label, on: { click: () => {
      state.sort = state.sort?.key === c.sortKey && state.sort.asc ? { key: c.sortKey, asc: false } : { key: c.sortKey, asc: true };
      state.page = 1; load();
    } } }));
    else th.textContent = c.label;
    c.th = th; return th;
  }));
  const tbody = el('tbody');
  const status = el('div', { 'aria-live': 'polite', role: 'status' });
  const prev = el('button', { type: 'button', class: 'btn btn-secondary btn-sm', text: 'Previous', on: { click: () => { state.page -= 1; load(); } } });
  const next = el('button', { type: 'button', class: 'btn btn-secondary btn-sm', text: 'Next', on: { click: () => { state.page += 1; load(); } } });
  const pager = el('nav', { class: 'pager', 'aria-label': `${caption} pagination` }, status, el('div', { class: 'row-actions' }, prev, next));
  const wrap = el('div', { class: 'table-wrap' }, el('table', { class: 'table' }, el('caption', { class: 'sr-only', text: caption }), el('thead', {}, thead), tbody));
  const element = el('div', {}, toolbar, wrap, pager);

  const stateRow = (node) => tbody.replaceChildren(el('tr', {}, el('td', { colspan: String(columns.length) }, node)));

  async function load() {
    const id = ++state.req;
    wrap.setAttribute('aria-busy', 'true'); prev.disabled = next.disabled = true;
    stateRow(el('div', { class: 'skeleton', 'aria-hidden': 'true' }));
    columns.forEach((c) => c.sortKey && c.th.setAttribute('aria-sort', state.sort?.key === c.sortKey ? (state.sort.asc ? 'ascending' : 'descending') : 'none'));
    try {
      const { rows, total } = await fetchPage({ page: state.page, pageSize, search: state.search, filters: { ...state.filters }, sort: state.sort });
      if (id !== state.req) return;                                   // a newer request superseded this one
      state.total = total;
      const pages = Math.max(1, Math.ceil(total / pageSize));
      if (state.page > pages) { state.page = pages; return load(); }  // e.g. last row on the last page was deleted
      if (!rows.length) { stateRow(el('div', { class: 'empty', text: state.search || Object.values(state.filters).some(Boolean) ? 'No records match your filters.' : emptyText })); }
      else tbody.replaceChildren(...rows.map((row) => el('tr', {}, columns.map((c) => el('td', {}, c.render(row))))));
      const from = total ? (state.page - 1) * pageSize + 1 : 0;
      status.textContent = total ? `Showing ${from}–${Math.min(total, state.page * pageSize)} of ${total}` : '0 results';
      prev.disabled = state.page <= 1; next.disabled = state.page >= pages;
    } catch (err) {
      if (id !== state.req) return;
      logError(`table.${caption}`, err);
      stateRow(el('div', { class: 'error-state', role: 'alert' }, el('p', { text: 'Could not load data.' }),
        el('button', { type: 'button', class: 'btn btn-secondary btn-sm', text: 'Retry', on: { click: load } })));
      status.textContent = '';
    } finally { if (id === state.req) wrap.setAttribute('aria-busy', 'false'); }
  }
  return { element, reload: load, setFilterOptions: setOptions, load };
}
