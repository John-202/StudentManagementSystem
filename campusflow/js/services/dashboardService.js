import { supabase } from './supabaseClient.js';
import { feed } from './announcementService.js';
const RPC = { system_admin: 'dashboard_admin', dept_admin: 'dashboard_department', hod: 'dashboard_department', lecturer: 'dashboard_lecturer', student: 'dashboard_student' };
/** One round trip for the role's data (scoped in SQL) plus the latest announcements; the feed failing never blocks the dashboard. */
export async function loadDashboard(role) {
  const [data, ann] = await Promise.all([supabase.rpc(RPC[role]).then(({ data: d, error }) => { if (error) throw error; return d; }), feed({ page: 1, pageSize: 4 }).catch(() => null)]);
  return { data, announcements: ann?.rows ?? [], announcementsFailed: ann === null };
}
