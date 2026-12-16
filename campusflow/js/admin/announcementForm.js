import { openFormDialog } from '../components/formDialog.js';
import * as v from '../validations/validators.js';
import { LEVELS } from './announcementLogic.js';
import { saveAnnouncement, publishAnnouncement } from '../services/announcementService.js';
import { toLocalInput, fromLocalInput } from '../utils/dates.js';
import { toast } from '../components/toast.js';

/** allowAll: may post institution-wide (global permission). departments: those the caller may target. */
export function openAnnouncementForm({ announcement = null, departments, programmes, allowAll }) {
  const a = announcement, edit = Boolean(a);
  const progFor = (dept) => [{ value: '', label: 'All programmes' }, ...programmes.filter((p) => p.department_id === dept).map((p) => ({ value: p.id, label: p.name }))];
  return openFormDialog({
    title: edit ? 'Edit announcement' : 'New announcement', submitLabel: 'Save as draft', intro: 'Drafts are not visible to anyone. Publish or schedule from the list once you are happy.',
    schema: { title: [(x) => v.required(x, 'Title'), (x) => (x.length <= 150 ? '' : 'At most 150 characters.')], body: [(x) => v.required(x, 'Message'), (x) => (x.length <= 5000 ? '' : 'At most 5000 characters.')],
      department_id: [(x) => (allowAll || x ? '' : 'Choose a department.')], programme_id: [(x, all) => (x && !all.department_id ? 'Choose a department first.' : '')],
      expires_at: [(x) => (!x || new Date(x) > new Date() ? '' : 'The expiry must be in the future.')] },
    fields: [{ id: 'title', label: 'Title', required: true, span2: true, value: a?.title ?? '' }, { id: 'body', label: 'Message', rows: 6, required: true, span2: true, value: a?.body ?? '' },
      { id: 'department_id', label: 'Department', required: !allowAll, options: [...(allowAll ? [{ value: '', label: 'All departments' }] : [{ value: '', label: 'Select department' }]), ...departments.map((d) => ({ value: d.id, label: d.name }))], value: a?.department_id ?? '' },
      { id: 'programme_id', label: 'Programme', options: progFor(a?.department_id ?? ''), value: a?.programme_id ?? '' },
      { id: 'level', label: 'Level', options: [{ value: '', label: 'All levels' }, ...LEVELS], value: a?.level ? String(a.level) : '' },
      { id: 'expires_at', label: 'Expires (optional)', type: 'datetime-local', value: toLocalInput(a?.expires_at) }],
    setup(inputs) {
      inputs.department_id.addEventListener('change', () => { inputs.programme_id.replaceChildren(...progFor(inputs.department_id.value).map((o) => Object.assign(document.createElement('option'), { value: o.value, textContent: o.label }))); });
    },
    async onSubmit(f) {
      await saveAnnouncement(a?.id ?? null, { title: f.title, body: f.body, department_id: f.department_id, programme_id: f.programme_id, level: f.level, expires_at: fromLocalInput(f.expires_at) });
      toast('Saved as draft. Publish it when ready.', 'success');
    },
  });
}
export function openPublishDialog(a) {
  return openFormDialog({
    title: `Publish "${a.title}"`, submitLabel: 'Publish', intro: 'Leave the time empty to publish now. Recipients are notified when it goes live.',
    schema: { publish_at: [(x) => (!x || new Date(x) > new Date() ? '' : 'Choose a future time, or leave empty to publish now.')] },
    fields: [{ id: 'publish_at', label: 'Schedule for (optional)', type: 'datetime-local', span2: true, value: a.status === 'scheduled' ? toLocalInput(a.publish_at) : '' }],
    async onSubmit(f) { const s = await publishAnnouncement(a.id, fromLocalInput(f.publish_at)); toast(s === 'scheduled' ? 'Announcement scheduled.' : 'Announcement published and recipients notified.', 'success'); },
  });
}
