import { supabase } from './supabaseClient.js';
const BUCKET = 'avatars', EXTS = ['jpg', 'png', 'webp'];
const ok = ({ data, error }) => { if (error) throw error; return data; };

export const myProfileRecord = async (studentId) => ok(await supabase.from('students')
  .select('student_number,first_name,middle_name,last_name,gender,date_of_birth,phone,address,level,academic_status,admission_year,departments(name),programmes(name)').eq('id', studentId).single());
export async function updateOwnProfile(phone, address) { ok(await supabase.rpc('update_own_profile', { p_phone: phone || null, p_address: address || null })); }
export async function signedAvatarUrl(path) { if (!path) return null; const { data, error } = await supabase.storage.from(BUCKET).createSignedUrl(path, 3600); return error ? null : data.signedUrl; }
/** Uploads to <uid>/avatar.<ext>, records the path via RPC, and removes stale files with other extensions (best effort). */
export async function uploadAvatar(uid, file, { ext, mime }) {
  const path = `${uid}/avatar.${ext}`;
  const { error } = await supabase.storage.from(BUCKET).upload(path, file, { upsert: true, contentType: mime, cacheControl: '3600' }); if (error) throw error;
  ok(await supabase.rpc('set_my_avatar', { p_path: path }));
  await supabase.storage.from(BUCKET).remove(EXTS.filter((e) => e !== ext).map((e) => `${uid}/avatar.${e}`)).catch(() => {});
  return path;
}
export async function removeAvatar(uid) {
  ok(await supabase.rpc('set_my_avatar', { p_path: null }));
  await supabase.storage.from(BUCKET).remove(EXTS.map((e) => `${uid}/avatar.${e}`)).catch(() => {});
}
