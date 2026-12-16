import { supabase, isConfigured } from '../services/supabaseClient.js';
import { requestPasswordReset } from '../auth/authService.js';
import { $, refreshIcons } from '../utils/dom.js';
import { validate, required, email } from '../validations/validators.js';
import { applyErrors, setBusy, showFormMessage } from '../components/form.js';
import { friendlyError, logError } from '../utils/errors.js';

const form = $('#forgot-form'), msg = $('#form-message'), submit = $('#submit-btn');
refreshIcons();
if (!isConfigured || !supabase) { $('#config-banner').classList.remove('hidden'); form.querySelectorAll('input,button').forEach((n) => { n.disabled = true; }); }
else {
  let busy = false;
  form.addEventListener('submit', async (e) => {
    e.preventDefault(); if (busy) return;
    if (!applyErrors(form, validate({ email: form.elements.email.value }, { email: [(v) => required(v, 'Email'), email] }))) return;
    busy = true; setBusy(submit, true, 'Sending…'); showFormMessage(msg, 'error', '');
    try {
      await requestPasswordReset(form.elements.email.value);
      // Same message whether or not the account exists (prevents account enumeration).
      showFormMessage(msg, 'success', 'If an account exists for that email, a reset link has been sent. Check your inbox.');
      setTimeout(() => { busy = false; submit.disabled = false; }, 30000); // cool-down against repeated sends
      submit.textContent = 'Link sent'; submit.disabled = true; return;
    } catch (err) { logError('forgot', err); showFormMessage(msg, 'error', friendlyError(err)); }
    busy = false; setBusy(submit, false);
  });
}
