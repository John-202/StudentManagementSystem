// Page guard. Resolves the verified context or redirects. Remember: this is UX; RLS is the security boundary.
import { supabase, isConfigured } from '../services/supabaseClient.js';
import { loadContext, wasUserLogout } from '../auth/authService.js';
import { appUrl } from '../config/constants.js';
import { areaOf, canAccessArea } from './access.js';
import { logError } from '../utils/errors.js';

const go = (path) => window.location.replace(appUrl(path));

export async function guardPage() {
  if (!isConfigured || !supabase) return go('login.html');
  const next = encodeURIComponent(window.location.pathname + window.location.search);
  // getUser() validates the token with the Auth server (getSession() alone only reads local storage).
  const { data, error } = await supabase.auth.getUser();
  if (error || !data?.user) return go(`login.html?next=${next}`);
  let ctx;
  try { ctx = await loadContext(); } catch (e) { logError('guard.context', e); return go('session-expired.html'); }
  if (!ctx || ctx.status !== 'active') { await supabase.auth.signOut(); return go('login.html?reason=inactive'); }
  const { data: mustChange } = await supabase.rpc('my_must_change_password');
  if (mustChange === true) return go('reset-password.html');
  if (!canAccessArea(ctx, areaOf(window.location.pathname))) return go('unauthorized.html');

  supabase.auth.onAuthStateChange((event) => {
    if (event === 'SIGNED_OUT' && !wasUserLogout()) go('session-expired.html');
  });
  return ctx;
}
