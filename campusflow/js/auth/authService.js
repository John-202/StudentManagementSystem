import { supabase, setRemember } from '../services/supabaseClient.js';
import { appUrl } from '../config/constants.js';
import { AppError } from '../utils/errors.js';

const USER_LOGOUT_FLAG = 'cf.userLogout';

/** Verified identity + roles/permissions from the database. The browser never supplies its own role. */
export async function loadContext() {
  const { data, error } = await supabase.rpc('get_my_context');
  if (error) throw error;
  return data; // null when the auth user has no profile yet
}

export async function signIn(email, password, remember) {
  setRemember(remember);
  const id = email.trim();
  if (id.includes('@')) {
    const { error } = await supabase.auth.signInWithPassword({ email: id.toLowerCase(), password });
    if (error) throw error;
  } else {
    const { data: found, error } = await supabase.rpc('login_email', { p_identifier: id, p_password: password });
    if (error) throw new AppError('Sign-in is unavailable right now. Try again.');
    if (!found) throw new AppError('Incorrect ID or password. After several failed tries, wait 15 minutes.');
    const { error: signInError } = await supabase.auth.signInWithPassword({ email: found, password });
    if (signInError) throw signInError;
  }
  const ctx = await loadContext();
  if (!ctx) { await supabase.auth.signOut(); throw new AppError('Your account is not set up yet. Contact your administrator.'); }
  if (ctx.status !== 'active') {
    await supabase.auth.signOut();
    throw new AppError(ctx.status === 'suspended' ? 'This account has been suspended. Contact your administrator.' : 'This account is not active yet.');
  }
  sessionStorage.removeItem(USER_LOGOUT_FLAG);
  return ctx;
}

export async function signOut() {
  sessionStorage.setItem(USER_LOGOUT_FLAG, '1');
  await supabase.auth.signOut();
  window.location.replace(appUrl('login.html'));
}
export const wasUserLogout = () => sessionStorage.getItem(USER_LOGOUT_FLAG) === '1';

// Always resolves the same way for the UI so the form cannot be used to discover which emails have accounts.
export async function requestPasswordReset(email) {
  const { error } = await supabase.auth.resetPasswordForEmail(email.trim().toLowerCase(), { redirectTo: appUrl('reset-password.html') });
  if (error && /rate limit|network|fetch/i.test(error.message)) throw error;
}
export async function updatePassword(newPassword) {
  const { error } = await supabase.auth.updateUser({ password: newPassword });
  if (error) throw error;
}

/** Verifies the current password first (so a hijacked open session cannot silently change it), then sets the new one. */
export async function changePassword(email, currentPassword, newPassword) {
  const { error: verifyError } = await supabase.auth.signInWithPassword({ email, password: currentPassword });
  if (verifyError) throw new AppError('Your current password is incorrect.');
  const { error } = await supabase.auth.updateUser({ password: newPassword });
  if (error) throw error;
}
