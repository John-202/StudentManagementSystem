import { supabase } from '../services/supabaseClient.js';
export async function unreadCount() {
  const { count, error } = await supabase.from('notifications').select('*', { count: 'exact', head: true }).is('read_at', null);
  if (error) throw error; return count ?? 0;
}
export async function recent(limit = 8) {
  const { data, error } = await supabase.from('notifications').select('id,title,body,category,read_at,created_at').order('created_at', { ascending: false }).limit(limit);
  if (error) throw error; return data;
}
export async function markAllRead() {
  const { error } = await supabase.from('notifications').update({ read_at: new Date().toISOString() }).is('read_at', null);
  if (error) throw error;
}

/** Releases scheduled announcements whose time has come (idempotent, throttled to once per 5 minutes per tab). Production should also run it via pg_cron. */
export async function releaseDue() {
  const k = 'cf.releaseDue', last = Number(sessionStorage.getItem(k) || 0);
  if (Date.now() - last < 300000) return 0;
  sessionStorage.setItem(k, String(Date.now()));
  const { data, error } = await supabase.rpc('release_due_announcements');
  if (error) throw error; return data ?? 0;
}
