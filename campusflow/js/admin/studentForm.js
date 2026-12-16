import { openFormDialog } from '../components/formDialog.js';
import { studentSchema, GENDERS, STUDENT_STATUSES } from '../validations/studentRules.js';
import { createAccount, updateStudent } from '../services/adminService.js';
import { toast } from '../components/toast.js';

const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const opts = (list) => list.map((x) => ({ value: x, label: cap(x) }));
const levelOpts = Array.from({ length: 10 }, (_, i) => ({ value: String(i + 1), label: `Level ${i + 1}` }));

/** mode: 'create' | 'edit'. departments = those the caller may create into. Resolves true when saved. */
export async function openStudentForm({ mode, student = null, departments, programmes }) {
  const create = mode === 'create';
  const progFor = (deptId) => [{ value: '', label: 'Select programme' }, ...programmes.filter((p) => p.department_id === deptId).map((p) => ({ value: p.id, label: p.name }))];
  const s = student ?? {};
  const fields = [
    ...(create ? [{ id: 'email', label: 'Email', type: 'email', required: true, autocomplete: 'off', span2: true, hint: 'An invitation to set a password is sent here.' }] : []),
    { id: 'first_name', label: 'First name', required: true, value: s.first_name ?? '' },
    { id: 'middle_name', label: 'Middle name', value: s.middle_name ?? '' },
    { id: 'last_name', label: 'Last name', required: true, value: s.last_name ?? '' },
    { id: 'gender', label: 'Gender', required: true, options: opts(GENDERS), value: s.gender ?? 'undisclosed' },
    { id: 'date_of_birth', label: 'Date of birth', type: 'date', required: true, value: s.date_of_birth ?? '' },
    { id: 'phone', label: 'Phone', type: 'tel', value: s.phone ?? '', hint: 'e.g. +232 76 123456' },
    ...(create ? [{ id: 'department_id', label: 'Department', required: true, options: [{ value: '', label: 'Select department' }, ...departments.map((d) => ({ value: d.id, label: d.name }))] }] : []),
    { id: 'programme_id', label: 'Programme', required: true, options: progFor(create ? '' : s.department_id), value: s.programme_id ?? '' },
    { id: 'level', label: 'Level', required: true, options: levelOpts, value: String(s.level ?? 1) },
    ...(create ? [{ id: 'admission_year', label: 'Admission year', type: 'number', required: true, value: String(new Date().getFullYear()) }]
                : [{ id: 'academic_status', label: 'Academic status', required: true, options: opts(STUDENT_STATUSES), value: s.academic_status ?? 'active' }]),
    { id: 'address', label: 'Residential address', rows: 2, span2: true, value: s.address ?? '' },
  ];
  return openFormDialog({
    title: create ? 'Register student' : `Edit ${s.first_name} ${s.last_name} (${s.student_number})`,
    fields, schema: studentSchema(mode), submitLabel: create ? 'Register student' : 'Save changes',
    setup(inputs) {
      if (!create) return;
      inputs.department_id.addEventListener('change', () => {
        const sel = inputs.programme_id; sel.replaceChildren(...progFor(inputs.department_id.value).map((o) => Object.assign(document.createElement('option'), { value: o.value, textContent: o.label })));
      });
    },
    async onSubmit(v) {
      if (create) {
        const res = await createAccount({ email: v.email, first_name: v.first_name, last_name: v.last_name, phone: v.phone, role: 'student', department_id: v.department_id,
          student: { middle_name: v.middle_name, gender: v.gender, date_of_birth: v.date_of_birth, address: v.address, programme_id: v.programme_id, level: Number(v.level), admission_year: Number(v.admission_year) } });
        toast(`Student registered. ID: ${res.identifier}. An invitation email was sent.`, 'success', 8000);
      } else {
        await updateStudent(s.id, { first_name: v.first_name, middle_name: v.middle_name, last_name: v.last_name, gender: v.gender, date_of_birth: v.date_of_birth,
          phone: v.phone, address: v.address, programme_id: v.programme_id, level: Number(v.level), academic_status: v.academic_status });
        toast('Student record updated.', 'success');
      }
    },
  });
}
