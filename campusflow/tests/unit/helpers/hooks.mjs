// Node module hook: replaces the real Supabase client module with an in-memory fake for page-level tests.
export async function resolve(specifier, context, next) {
  if (/(^|\/)supabaseClient\.js$/.test(specifier)) return { url: new URL('./fake-supabase.mjs', import.meta.url).href, shortCircuit: true };
  return next(specifier, context);
}
