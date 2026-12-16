import { supabase, isConfigured } from '../services/supabaseClient.js';
import { updatePassword } from '../auth/authService.js';
import { appUrl } from '../config/constants.js';
import { $, refreshIcons } from '../utils/dom.js';
import { validate, required, password, matches } from '../validations/validators.js';
import { applyErrors, setBusy, showFormMessage, wirePasswordToggle } from '../components/form.js';
import { friendlyError, logError } from '../utils/errors.js';

const form = $('#reset-form'), msg = $('#form-message'), submit = $('#submit-btn'), invalid = $('#invalid-link');
refreshIcons();
wirePasswordToggle($('#password'), $('#toggle-password'));
const showInvalid = () => { form.classList.add('hidden'); invalid.classList.remove('hidden'); };

if (!isConfigured || !supabase) { $('#config-banner').classList.remove('hidden'); form.classList.add('hidden'); }
else {
  // Recovery/invite links establish a short-lived session; without one, the link is invalid or expired.
  let ready = false;
  const enable = () => { ready = true; form.classList.remove('hidden'); invalid.classList.add('hidden'); };
  form.classList.add('hidden');
  supabase.auth.onAuthStateChange((event) => { if (event === 'PASSWORD_RECOVERY' || event === 'SIGNED_IN') enable(); });
  supabase.auth.getSession().then(({ data }) => { if (data?.session) enable(); });
  setTimeout(() => { if (!ready) showInvalid(); }, 5000);

  let busy = false;
  form.addEventListener('submit', async (e) => {
    e.preventDefault(); if (busy) return;
    const v = { password: form.elements.password.value, confirm: form.elements.confirm.value };
    if (!applyErrors(form, validate(v, { password: [(x) => required(x, 'Password'), password], confirm: [(x, all) => matches(x, all.password)] }))) return;
    busy = true; setBusy(submit, true, 'Saving…'); showFormMessage(msg, 'error', '');
    try {
      await updatePassword(v.password);
      await supabase.auth.signOut();
      window.location.replace(appUrl('login.html?reset=1')); return;
    } catch (err) { logError('reset', err); showFormMessage(msg, 'error', friendlyError(err)); }
    busy = false; setBusy(submit, false);
  });
}
