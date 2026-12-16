import { supabase } from './supabaseClient.js';
const ok = ({ data, error }) => { if (error) throw error; return data ?? []; };
/** Server-side paging: the RPC returns each row with `total` (the unpaged match count). */
export async function listAuditLogs({ page, pageSize, search, filters, from = null, to = null }) {
  const rows = ok(await supabase.rpc('list_audit_logs', { p_search: search || null, p_action: filters.action || null, p_table: filters.table || null, p_from: from, p_to: to, p_limit: pageSize, p_offset: (page - 1) * pageSize }));
  return { rows, total: rows[0] ? Number(rows[0].total) : 0 };
}
export const auditTables = async () => ok(await supabase.rpc('audit_entity_tables')).map((r) => r.entity_table);
