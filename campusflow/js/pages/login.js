import { supabase, isConfigured } from '../services/supabaseClient.js';
import { signIn, loadContext } from '../auth/authService.js';
import { APP_ROOT, appUrl } from '../config/constants.js';
import { homePath, safeNext, areaOf, canAccessArea } from '../guards/access.js';
import { $, refreshIcons } from '../utils/dom.js';
import { validate, required, email } from '../validations/validators.js';
import { applyErrors, setBusy, showFormMessage, wirePasswordToggle } from '../components/form.js';
import { friendlyError, logError } from '../utils/errors.js';

const form = $('#login-form'), msg = $('#form-message'), submit = $('#submit-btn');
refreshIcons();
wirePasswordToggle($('#password'), $('#toggle-password'));

const params = new URLSearchParams(location.search);
if (params.get('reason') === 'inactive') showFormMessage(msg, 'error', 'This account is not active. Contact your administrator.');
if (params.get('reset') === '1') showFormMessage(msg, 'success', 'Password updated. Please sign in.');

function destination(ctx) {
  const next = safeNext(params.get('next'), APP_ROOT);
  if (next && canAccessArea(ctx, areaOf(next))) return next;
  return appUrl(homePath(ctx));
}

if (!isConfigured || !supabase) {
  $('#config-banner').classList.remove('hidden');
  form.querySelectorAll('input,button').forEach((n) => { n.disabled = true; });
} else {
  // Already signed in? Skip the form.
  supabase.auth.getUser().then(async ({ data }) => {
    if (!data?.user) return;
    const ctx = await loadContext(); if (ctx?.status === 'active' && homePath(ctx)) window.location.replace(destination(ctx));
  }).catch(() => {});
  let busy = false;
  form.addEventListener('submit', async (e) => {
    e.preventDefault(); if (busy) return;
    showFormMessage(msg, 'error', '');
    const values = { email: form.elements.email.value, password: form.elements.password.value };
    if (!applyErrors(form, validate(values, { email: [(v) => required(v, 'Email or ID'), (v) => (v.includes('@') ? email(v) : null)], password: [(v) => required(v, 'Password')] }))) return;
    busy = true; setBusy(submit, true, 'Signing in…');
    try {
      const ctx = await signIn(values.email, values.password, form.elements.remember.checked);
      if (!homePath(ctx)) throw new Error('no role');
      window.location.replace(destination(ctx)); return;
    } catch (err) {
      logError('login', err);
      showFormMessage(msg, 'error', err.message === 'no role' ? 'No role is assigned to this account. Contact your administrator.' : friendlyError(err));
      form.elements.password.value = ''; form.elements.password.focus();
    }
    busy = false; setBusy(submit, false);
  });
}
