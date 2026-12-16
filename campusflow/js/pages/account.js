// Account page for every role (student/profile.html, <area>/account.html): details, contact info (students), avatar, password.
import { mountAdminPage, pageHead, failPage } from '../admin/adminPage.js';
import { myProfileRecord, updateOwnProfile, signedAvatarUrl, uploadAvatar, removeAvatar } from '../services/profileService.js';
import { changePassword } from '../auth/authService.js';
import { validateAvatarFile, AVATAR_MAX_BYTES } from '../utils/files.js';
import { buildField, applyErrors, setBusy, showFormMessage, wirePasswordToggle } from '../components/form.js';
import { confirmDialog } from '../components/modal.js';
import { validate, required, phone, password, matches } from '../validations/validators.js';
import { ROLE_LABEL } from '../config/constants.js';
import { toast } from '../components/toast.js';
import { el, icon, refreshIcons, formatDate } from '../utils/dom.js';
import { friendlyError, logError } from '../utils/errors.js';

(async function init() {
  const page = await mountAdminPage({ title: 'My Account', activeId: 'profile' }); if (!page) return;
  const { ctx, main } = page, isStudent = Boolean(ctx.student_id);
  const initials = `${ctx.first_name?.[0] ?? ''}${ctx.last_name?.[0] ?? ''}`.toUpperCase();
  let avatarPath = ctx.avatar_path ?? null;

  // ---- Profile card (+ avatar) ----
  const avatarBox = el('div', { class: 'avatar avatar-lg', 'aria-hidden': 'true', text: initials }), details = el('div', {});
  async function paintAvatar() {
    const url = await signedAvatarUrl(avatarPath).catch(() => null);
    avatarBox.replaceChildren(); avatarBox.textContent = '';
    if (url) { avatarBox.append(el('img', { src: url, alt: '', class: 'avatar-img' })); avatarBox.setAttribute('aria-hidden', 'true'); } else avatarBox.textContent = initials;
  }
  const profileCard = el('section', { class: 'card', 'aria-labelledby': 'pf-h' }, el('h2', { id: 'pf-h', class: 'card-title' }, icon('user'), 'Profile'), el('div', { class: 'account-head' }, avatarBox, details));
  const row = (k, v) => [el('dt', { text: k }), el('dd', { text: v || '—' })];
  details.append(el('dl', { class: 'kv' }, ...row('Name', `${ctx.first_name} ${ctx.last_name}`), ...row('Email', ctx.email), ...row('Roles', ctx.roles.map((r) => ROLE_LABEL[r.code] ?? r.code).join(', '))));
  let record = null;
  if (isStudent) {
    try {
      record = await myProfileRecord(ctx.student_id);
      details.replaceChildren(el('dl', { class: 'kv' }, ...row('Name', `${record.first_name} ${record.middle_name ?? ''} ${record.last_name}`.replace(/\s+/g, ' ')), ...row('Student ID', record.student_number), ...row('Email', ctx.email),
        ...row('Department', record.departments?.name), ...row('Programme', record.programmes?.name), ...row('Level', String(record.level)), ...row('Admission year', String(record.admission_year)),
        ...row('Academic status', record.academic_status), ...row('Date of birth', record.date_of_birth ? formatDate(record.date_of_birth) : ''), ...row('Gender', record.gender)));
    } catch (e) { logError('account.record', e); details.append(el('div', { class: 'error-state', role: 'alert', text: 'Could not load your academic details.' })); }
  }

  // ---- Avatar ----
  const file = el('input', { type: 'file', id: 'avatar-file', class: 'input', accept: 'image/jpeg,image/png,image/webp' }), avatarMsg = el('div', { 'aria-live': 'polite' });
  const upBtn = el('button', { type: 'button', class: 'btn', text: 'Upload picture' }), rmBtn = el('button', { type: 'button', class: 'btn btn-secondary', text: 'Remove picture' });
  upBtn.addEventListener('click', async () => {
    showFormMessage(avatarMsg, 'error', ''); const check = await validateAvatarFile(file.files[0]);
    if (!check.ok) { showFormMessage(avatarMsg, 'error', check.error); return; }
    setBusy(upBtn, true, 'Uploading…');
    try { avatarPath = await uploadAvatar(ctx.user_id, file.files[0], check); file.value = ''; await paintAvatar(); toast('Profile picture updated.', 'success'); }
    catch (e) { logError('account.avatar', e); showFormMessage(avatarMsg, 'error', friendlyError(e)); } finally { setBusy(upBtn, false); }
  });
  rmBtn.addEventListener('click', async () => {
    if (!(await confirmDialog({ title: 'Remove profile picture?', danger: true, confirmText: 'Remove', message: 'Your initials will be shown instead.' }))) return;
    try { await removeAvatar(ctx.user_id); avatarPath = null; await paintAvatar(); toast('Profile picture removed.', 'success'); } catch (e) { logError('account.avatar.remove', e); toast(friendlyError(e), 'error'); }
  });
  const avatarCard = el('section', { class: 'card', 'aria-labelledby': 'av-h' }, el('h2', { id: 'av-h', class: 'card-title', text: 'Profile picture' }),
    el('div', { class: 'field' }, el('label', { for: 'avatar-file', text: 'Choose an image' }), file, el('div', { class: 'field-hint', text: `JPEG, PNG or WebP, up to ${AVATAR_MAX_BYTES / 1024 / 1024} MB.` })), avatarMsg, el('div', { class: 'row-actions' }, upBtn, rmBtn));

  // ---- Contact details (students) ----
  let contactCard = null;
  if (isStudent && record) {
    const ph = buildField({ id: 'phone', label: 'Phone', type: 'tel', value: record.phone ?? '', hint: 'e.g. +232 76 123456' }), ad = buildField({ id: 'address', label: 'Residential address', rows: 3, value: record.address ?? '' });
    const msg = el('div'), btn = el('button', { type: 'submit', class: 'btn', text: 'Save contact details' });
    const form = el('form', { novalidate: true }, msg, ph.wrapper, ad.wrapper, btn);
    form.addEventListener('submit', async (e) => {
      e.preventDefault(); const v = { phone: ph.input.value.trim(), address: ad.input.value.trim() };
      if (!applyErrors(form, validate(v, { phone: [phone], address: [(x) => (x.length <= 300 ? '' : 'At most 300 characters.')] }))) return;
      setBusy(btn, true, 'Saving…'); showFormMessage(msg, 'error', '');
      try { await updateOwnProfile(v.phone, v.address); toast('Contact details saved.', 'success'); } catch (err) { logError('account.contact', err); showFormMessage(msg, 'error', friendlyError(err)); } finally { setBusy(btn, false); }
    });
    contactCard = el('section', { class: 'card', 'aria-labelledby': 'ct-h' }, el('h2', { id: 'ct-h', class: 'card-title', text: 'Contact details' }), form);
  }

  // ---- Password ----
  const cur = buildField({ id: 'current', label: 'Current password', type: 'password', required: true, autocomplete: 'current-password' });
  const nw = buildField({ id: 'newpw', label: 'New password', type: 'password', required: true, autocomplete: 'new-password', hint: 'At least 10 characters with upper-case, lower-case and a number.' });
  const cf = buildField({ id: 'confirm', label: 'Confirm new password', type: 'password', required: true, autocomplete: 'new-password' });
  const pmsg = el('div'), pbtn = el('button', { type: 'submit', class: 'btn', text: 'Change password' });
  const pform = el('form', { novalidate: true }, pmsg, cur.wrapper, nw.wrapper, cf.wrapper, pbtn);
  pform.addEventListener('submit', async (e) => {
    e.preventDefault(); const v = { current: cur.input.value, newpw: nw.input.value, confirm: cf.input.value };
    const errors = validate(v, { current: [(x) => required(x, 'Current password')], newpw: [(x) => required(x, 'New password'), password, (x, all) => (x === all.current ? 'Choose a password you have not used before.' : '')], confirm: [(x, all) => matches(x, all.newpw)] });
    if (!applyErrors(pform, errors)) return;
    setBusy(pbtn, true, 'Updating…'); showFormMessage(pmsg, 'error', '');
    try { await changePassword(ctx.email, v.current, v.newpw); pform.reset(); toast('Password changed.', 'success'); }
    catch (err) { logError('account.password', err); showFormMessage(pmsg, 'error', friendlyError(err)); } finally { setBusy(pbtn, false); }
  });
  const passCard = el('section', { class: 'card', 'aria-labelledby': 'pw-h' }, el('h2', { id: 'pw-h', class: 'card-title', text: 'Password' }), pform);

  main.append(pageHead('My Account', 'Your details, picture and password.'), el('div', { class: 'account-grid' }, profileCard, avatarCard, contactCard, passCard));
  refreshIcons(); paintAvatar();
})().catch(failPage('account'));
