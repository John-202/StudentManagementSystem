import { supabase } from './supabaseClient.js';
import { pagedQuery } from './adminService.js';
const range = (page, size) => [(page - 1) * size, page * size - 1];
const ok = ({ data, error }) => { if (error) throw error; return data; };

const COLS = 'id,title,body,status,department_id,programme_id,level,publish_at,expires_at,created_at,departments(name),programmes(name)';
export const listAnnouncements = (a) => pagedQuery({ table: 'announcements', select: COLS, searchCols: ['title'], filterMap: { status: 'status' }, defaultSort: { key: 'created_at', asc: false }, ...a });
export const saveAnnouncement = async (id, fields) => ok(await supabase.rpc('save_announcement', { p_id: id, p_fields: fields }));
export const publishAnnouncement = async (id, publishAt = null) => ok(await supabase.rpc('publish_announcement', { p_id: id, p_publish_at: publishAt }));
export const archiveAnnouncement = async (id) => ok(await supabase.rpc('archive_announcement', { p_id: id }));

/** What this user may read right now: published (or due) and not expired. RLS additionally restricts by audience. */
export async function feed({ page, pageSize }) {
  const now = new Date().toISOString();
  const { data, count, error } = await supabase.from('announcements').select(COLS, { count: 'exact' }).in('status', ['published', 'scheduled'])
    .lte('publish_at', now).or(`expires_at.is.null,expires_at.gt.${now}`).order('publish_at', { ascending: false }).order('id').range(...range(page, pageSize));
  if (error) throw error; return { rows: data, total: count ?? 0 };
}

export async function listNotifications({ page, pageSize, filters }) {
  let q = supabase.from('notifications').select('id,title,body,category,read_at,created_at', { count: 'exact' });
  if (filters.category) q = q.eq('category', filters.category);
  if (filters.state === 'unread') q = q.is('read_at', null); else if (filters.state === 'read') q = q.not('read_at', 'is', null);
  const { data, count, error } = await q.order('created_at', { ascending: false }).order('id').range(...range(page, pageSize));
  if (error) throw error; return { rows: data, total: count ?? 0 };
}
export async function markRead(id) {
  const { data, error } = await supabase.from('notifications').update({ read_at: new Date().toISOString() }).eq('id', id).is('read_at', null).select('id');
  if (error) throw error; return data?.length ?? 0;
}
