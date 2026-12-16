import { supabase } from './supabaseClient.js';
/** Runs one scoped report RPC. The database decides which rows the caller may see. */
export async function runReport(def, args) {
  const { data, error } = await supabase.rpc(def.rpc, args);
  if (error) throw error; return data ?? [];
}
