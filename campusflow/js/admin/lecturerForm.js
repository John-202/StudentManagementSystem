import { openFormDialog } from '../components/formDialog.js';
import * as v from '../validations/validators.js';
import { createAccount, updateLecturer } from '../services/adminService.js';
import { toast } from '../components/toast.js';

const STATUSES = ['active', 'on_leave', 'suspended', 'retired', 'terminated'];
const label = (s) => s.replace('_', ' ').replace(/^./, (c) => c.toUpperCase());

export function openLecturerCreate({ departments }) {
  return openFormDialog({
    title: 'Register lecturer', submitLabel: 'Register lecturer', intro: 'You will be shown a temporary password to give to the user. They must change it at first sign-in.',
    schema: { email: [(x) => v.required(x, 'Email'), v.email], first_name: [(x) => v.required(x, 'First name')], last_name: [(x) => v.required(x, 'Last name')], phone: [v.phone], department_id: [(x) => v.required(x, 'Department')] },
    fields: [{ id: 'email', label: 'Email', type: 'email', required: true, span2: true }, { id: 'first_name', label: 'First name', required: true }, { id: 'last_name', label: 'Last name', required: true },
      { id: 'title', label: 'Title', hint: 'e.g. Dr., Prof.' }, { id: 'phone', label: 'Phone', type: 'tel' },
      { id: 'department_id', label: 'Department', required: true, span2: true, options: [{ value: '', label: 'Select department' }, ...departments.map((d) => ({ value: d.id, label: d.name }))] }],
    async onSubmit(f) {
      const res = await createAccount({ email: f.email, first_name: f.first_name, last_name: f.last_name, phone: f.phone, role: 'lecturer', department_id: f.department_id, lecturer: { title: f.title } });
      toast(`Lecturer registered. Staff number: ${res.identifier}.`, 'success', 8000);
    },
  });
}
export function openLecturerEdit(lec, { departments }) {
  return openFormDialog({
    title: `Edit ${lec.profiles.first_name} ${lec.profiles.last_name} (${lec.staff_number})`, submitLabel: 'Save changes',
    schema: { employment_status: [(x) => v.oneOf(x, STATUSES, 'Employment status')], title: [(x) => (x.length <= 30 ? '' : 'At most 30 characters.')], department_id: [(x) => v.required(x, 'Department')] },
    fields: [{ id: 'title', label: 'Title', value: lec.title ?? '' }, { id: 'department_id', label: 'Department', required: true, options: departments.map((d) => ({ value: d.id, label: d.name })), value: lec.department_id },
      { id: 'employment_status', label: 'Employment status', required: true, options: STATUSES.map((s) => ({ value: s, label: label(s) })), value: lec.employment_status,
      hint: 'Only lecturers in active employment can be assigned to courses.' }],
    async onSubmit(f) { await updateLecturer(lec.id, { title: f.title || null, employment_status: f.employment_status, department_id: f.department_id }); toast('Lecturer updated.', 'success'); },
  });
}
