// Chainable, thenable fake of the supabase-js surface the app uses. Handlers receive the recorded call chain.
export const isConfigured = true;
export const setRemember = () => {};
const tableHandlers = {}, rpcHandlers = {};
export const fake = {
  calls: [], rpcCalls: [], storage: { uploads: [], removed: [] }, auth: { signInError: null, updates: [], signOuts: 0, resets: [], resetError: null },
  table(name, fn) { tableHandlers[name] = fn; }, rpc(name, fn) { rpcHandlers[name] = fn; },
  reset() { this.calls.length = 0; this.rpcCalls.length = 0; for (const k of Object.keys(tableHandlers)) delete tableHandlers[k]; for (const k of Object.keys(rpcHandlers)) delete rpcHandlers[k]; this.storage.uploads.length = 0; this.storage.removed.length = 0; this.auth.signInError = null; this.auth.updates.length = 0; this.auth.signOuts = 0; this.auth.resets.length = 0; this.auth.resetError = null; },
};
const builder = (table) => {
  const chain = [];
  const b = new Proxy({}, { get(_, prop) {
    if (prop === 'then') return (res, rej) => { fake.calls.push({ table, chain }); return Promise.resolve((tableHandlers[table] ?? (() => ({ data: [], count: 0 })))(chain)).then((r) => ({ error: null, ...r })).then(res, rej); };
    return (...args) => { chain.push([prop, args]); return b; };
  } });
  return b;
};
export const supabase = {
  from: (t) => builder(t),
  rpc: (name, args) => { fake.rpcCalls.push({ name, args }); return Promise.resolve({ error: null, data: null, ...(rpcHandlers[name]?.(args) ?? {}) }); },
  auth: { getUser: async () => ({ data: { user: { id: 'u1' } }, error: null }), onAuthStateChange() {}, signOut: async () => { fake.auth.signOuts += 1; }, resetPasswordForEmail: async (email, o) => { fake.auth.resets.push({ email, o }); return { error: fake.auth.resetError }; }, signInWithPassword: async () => ({ data: {}, error: fake.auth.signInError }), updateUser: async (u) => { fake.auth.updates.push(u); return { data: {}, error: null }; }, getSession: async () => ({ data: { session: {} } }) },
  functions: { invoke: async () => ({ data: {}, error: null }) },
  storage: { from: (bucket) => ({
    upload: async (path, file, opts) => { fake.storage.uploads.push({ bucket, path, opts, size: file.size }); return { data: { path }, error: null }; },
    createSignedUrl: async (path) => ({ data: { signedUrl: `https://x.supabase.co/signed/${path}` }, error: null }),
    remove: async (paths) => { fake.storage.removed.push(...paths); return { data: [], error: null }; } }) },
};
