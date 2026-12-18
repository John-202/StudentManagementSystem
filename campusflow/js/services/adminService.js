// Data access for admin modules. All authorisation is enforced by RLS/RPCs; this layer only shapes queries.
import { supabase } from './supabaseClient.js';
import { sanitizeSearch } from '../utils/search.js';
import { AppError } from '../utils/errors.js';
import { FINANCE_ROLES } from '../validations/studentRules.js';

const range = (page, size) => [(page - 1) * size, page * size - 1];

export async function listStudents({ page, pageSize, search, filters, sort }) {
  let q = supabase.from('students').select(
    'id,profile_id,student_number,first_name,middle_name,last_name,gender,date_of_birth,phone,address,department_id,programme_id,level,admission_year,academic_status,departments(name),programmes(name),profiles(email,status)',
    { count: 'exact' });
  for (const k of ['department_id', 'programme_id', 'level', 'academic_status']) if (filters[k]) q = q.eq(k, filters[k]);
  const t = sanitizeSearch(search);
  if (t) q = q.or(`first_name.ilike.%${t}%,last_name.ilike.%${t}%,student_number.ilike.%${t}%`);
  q = q.order(sort?.key ?? 'last_name', { ascending: sort?.asc ?? true }).order('id');
  const { data, count, error } = await q.range(...range(page, pageSize));
  if (error) throw error;
  return { rows: data, total: count ?? 0 };
}

export async function listUsers({ page, pageSize, search, filters, sort }) {
  const byRole = Boolean(filters.role);
  let q = supabase.from('profiles').select(
    `id,email,first_name,last_name,status,created_at,user_roles!user_roles_user_id_fkey${byRole ? '!inner' : ''}(id,department_id,roles${byRole ? '!inner' : ''}(code))`, { count: 'exact' });
  if (filters.status) q = q.eq('status', filters.status);
  if (byRole) q = q.eq('user_roles.roles.code', filters.role);
  const t = sanitizeSearch(search);
  if (t) q = q.or(`first_name.ilike.%${t}%,last_name.ilike.%${t}%,email.ilike.%${t}%`);
  q = q.order(sort?.key ?? 'last_name', { ascending: sort?.asc ?? true }).order('id');
  const { data, count, error } = await q.range(...range(page, pageSize));
  if (error) throw error;
  return { rows: data, total: count ?? 0 };
}

export async function listDepartments() {
  const { data, error } = await supabase.from('departments').select('id,code,name').eq('is_active', true).order('name');
  if (error) throw error; return data;
}
export async function listGradingDepartments() {
  const { data, error } = await supabase.from('departments').select('id,code,name,is_active').order('name');
  if (error) throw error; return data;
}
export async function listFinanceUnits() {
  const { data, error } = await supabase.from('finance_units').select('id,code,name').eq('is_active', true).order('name');
  if (error) throw error; return data;
}
export async function listFinanceStaff() {
  const { data: assignments, error } = await supabase.from('user_roles')
    .select('id,user_id,finance_unit_id,granted_at,roles!inner(code),finance_units(name)')
    .in('roles.code', [...FINANCE_ROLES, 'finance_officer'])
    .order('granted_at', { ascending: false });
  if (error) throw error;
  if (!assignments?.length) return [];
  const userIds = [...new Set(assignments.map((row) => row.user_id))];
  const { data: profiles, error: profileError } = await supabase.from('profiles')
    .select('id,email,first_name,last_name,status').in('id', userIds);
  if (profileError) throw profileError;
  const byId = new Map((profiles ?? []).map((profile) => [profile.id, profile]));
  return assignments.map((row) => ({ ...row, profile: byId.get(row.user_id) }));
}
export async function listProgrammes() {
  const { data, error } = await supabase.from('programmes').select('id,code,name,department_id,max_level').eq('is_active', true).order('name');
  if (error) throw error; return data;
}
export async function listGradingProgrammes() {
  const { data, error } = await supabase.from('programmes').select('id,code,name,department_id,max_level,is_active').order('name');
  if (error) throw error; return data;
}

/** Account creation goes through the Edge Function (service role stays server-side). */
// Temporary password: shown to the administrator once, never stored or emailed by the app.
const tempPassword = () => 'Cf7!' + Array.from(crypto.getRandomValues(new Uint32Array(10)), (n) => 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ23456789'[n % 55]).join('');
const showPassword = (pw) => globalThis.window?.prompt('Temporary password. Copy it now and give it to the user privately; it is shown only once.', pw);
export async function createAccount(body) {
  const pw = tempPassword();
  const financeRole = ['finance_manager', 'finance_supervisor', 'finance_accountant', 'finance_cashier', 'finance_auditor'].includes(body.role);
  const { data, error } = financeRole
    ? await supabase.rpc('create_finance_account', { p_payload: body, p_password: pw, p_finance_unit: body.finance_unit_id })
    : await supabase.rpc('create_account', { p_payload: body, p_password: pw });
  if (error) throw error.code === 'P0001' ? new AppError(error.message) : error;
  showPassword(pw);
  return data;
}
export async function resetToTempPassword(userId) {
  const pw = tempPassword();
  const { error } = await supabase.rpc('admin_set_temp_password', { p_user: userId, p_password: pw });
  if (error) throw error;
  showPassword(pw);
}
export async function updateStudent(id, fields) { const { error } = await supabase.rpc('update_student', { p_id: id, p_fields: fields }); if (error) throw error; }
export async function getHodManagementSettings() {
  const { data, error } = await supabase.rpc('get_hod_management_settings');
  if (error) throw error; return data;
}
export async function setHodManagementPermission(code, enabled) {
  const { error } = await supabase.rpc('set_hod_management_permission', { p_code: code, p_enabled: enabled });
  if (error) throw error;
}
export async function studentCourseAssignmentOptions(studentId, semesterId) {
  const { data, error } = await supabase.rpc('student_course_assignment_options', { p_student: studentId, p_semester: semesterId });
  if (error) throw error; return data;
}
export async function assignStudentCourses(studentId, semesterId, courseIds) {
  const { data, error } = await supabase.rpc('assign_student_courses', { p_student: studentId, p_semester: semesterId, p_course_ids: courseIds });
  if (error) throw error; return data;
}
export async function setAccountStatus(userId, status) { const { error } = await supabase.rpc('set_account_status', { p_user: userId, p_status: status }); if (error) throw error; }

// ---- Generic paged query (departments, programmes, courses, sessions) ------------------------------------------
/** filterMap: filter name -> column. Search text is sanitised before use in the or() filter. */
export async function pagedQuery({ table, select, page, pageSize, search, searchCols = [], filters = {}, filterMap = {}, sort, defaultSort }) {
  let q = supabase.from(table).select(select, { count: 'exact' });
  for (const [name, value] of Object.entries(filters)) if (value && filterMap[name]) q = q.eq(filterMap[name], value);
  const t = sanitizeSearch(search);
  if (t && searchCols.length) q = q.or(searchCols.map((c) => `${c}.ilike.%${t}%`).join(','));
  const s = sort ?? defaultSort;
  if (s) q = q.order(s.key, { ascending: s.asc });
  const { data, count, error } = await q.order('id').range(...range(page, pageSize));
  if (error) throw error;
  return { rows: data, total: count ?? 0 };
}

/** Insert/update that treats "0 rows changed" (RLS silently filtered it) as a permission failure. */
async function mutate(query) {
  const { data, error } = await query.select();
  if (error) throw error;
  if (!data?.length) throw new AppError('You do not have permission to do that.');
  return data;
}
export const saveDepartment = (id, f) => mutate(id ? supabase.from('departments').update(f).eq('id', id) : supabase.from('departments').insert(f));
export const saveProgramme = (id, f) => mutate(id ? supabase.from('programmes').update(f).eq('id', id) : supabase.from('programmes').insert(f));
export const saveSession = (id, f) => mutate(id ? supabase.from('academic_sessions').update(f).eq('id', id) : supabase.from('academic_sessions').insert(f));
export const saveSemester = (id, f) => mutate(id ? supabase.from('semesters').update(f).eq('id', id) : supabase.from('semesters').insert(f));
export const saveSetting = (key, f) => mutate(supabase.from('system_settings').update(f).eq('key', key));
export const createScale = (fields) => mutate(supabase.from('grading_scales').insert({ ...fields, is_active: false, score_basis: 'percentage' }));
export const saveScale = (id, fields) => mutate(supabase.from('grading_scales').update(fields).eq('id', id));
export const saveRule = (id, f) => mutate(id ? supabase.from('grading_rules').update(f).eq('id', id) : supabase.from('grading_rules').insert(f));
export async function deleteRule(id) { const { error } = await supabase.from('grading_rules').delete().eq('id', id); if (error) throw error; }
export async function activateScale(id) { const { error } = await supabase.rpc('activate_grading_scale', { p_scale: id }); if (error) throw error; }
export async function deactivateScale(id) { const { error } = await supabase.rpc('deactivate_grading_scale', { p_scale: id }); if (error) throw error; }
export async function deleteScale(id) { const { error } = await supabase.rpc('delete_grading_scale', { p_scale: id }); if (error) throw error; }
export async function setActiveSemester(id) { const { error } = await supabase.rpc('set_active_semester', { p_semester: id }); if (error) throw error; }
export async function saveCourse(id, fields, programmeIds, prereqIds) {
  const { data, error } = await supabase.rpc('upsert_course', { p_id: id, p_fields: fields, p_programme_ids: programmeIds, p_prereq_ids: prereqIds });
  if (error) throw error; return data;
}
export async function listSemesters(sessionId) {
  const { data, error } = await supabase.from('semesters').select('*').eq('session_id', sessionId).order('sequence');
  if (error) throw error; return data;
}
export async function listCoursesLite() {
  const { data, error } = await supabase.from('courses').select('id,code,title').order('code').limit(1000);
  if (error) throw error; return data;
}
export async function courseLinks(courseId) {
  const [p, r] = await Promise.all([supabase.from('course_programmes').select('programme_id').eq('course_id', courseId),
                                    supabase.from('course_prerequisites').select('prerequisite_id').eq('course_id', courseId)]);
  if (p.error) throw p.error; if (r.error) throw r.error;
  return { programmeIds: p.data.map((x) => x.programme_id), prereqIds: r.data.map((x) => x.prerequisite_id) };
}
export async function listSettings() { const { data, error } = await supabase.from('system_settings').select('*').order('key'); if (error) throw error; return data; }
export async function listScales() {
  const [s, r] = await Promise.all([supabase.from('grading_scales').select('*').order('name'), supabase.from('grading_rules').select('*').order('min_score')]);
  if (s.error) throw s.error; if (r.error) throw r.error;
  return s.data.map((sc) => ({ ...sc, rules: r.data.filter((x) => x.scale_id === sc.id) }));
}

// ---- Lecturers, assignments, roles ----------------------------------------------------------------------------
export async function listLecturers({ page, pageSize, search, filters, sort }) {
  let q = supabase.from('lecturers').select('id,profile_id,staff_number,title,department_id,employment_status,departments(name),profiles!inner(first_name,last_name,email,status)', { count: 'exact' });
  if (filters.department_id) q = q.eq('department_id', filters.department_id);
  if (filters.employment_status) q = q.eq('employment_status', filters.employment_status);
  const t = sanitizeSearch(search);
  if (t) q = q.or(`first_name.ilike.%${t}%,last_name.ilike.%${t}%,email.ilike.%${t}%`, { referencedTable: 'profiles' });
  q = q.order(sort?.key ?? 'staff_number', { ascending: sort?.asc ?? true }).order('id');
  const { data, count, error } = await q.range(...range(page, pageSize));
  if (error) throw error;
  return { rows: data, total: count ?? 0 };
}
export async function updateLecturer(id, fields) { const { error } = await supabase.rpc('update_lecturer', { p_id: id, p_fields: fields }); if (error) throw error; }
export async function listAllSemesters() {
  const { data, error } = await supabase.from('semesters').select('id,name,is_active,start_date,academic_sessions(name)').order('start_date', { ascending: false });
  if (error) throw error; return data;
}
export async function listActiveCourses() {
  const { data, error } = await supabase.from('courses').select('id,code,title,department_id').eq('is_active', true).order('code').limit(1000);
  if (error) throw error; return data;
}
export async function listAssignments(lecturerId, semesterId) {
  const { data, error } = await supabase.from('lecturer_courses').select('id,course_id,courses(code,title)').eq('lecturer_id', lecturerId).eq('semester_id', semesterId);
  if (error) throw error; return data;
}
export async function assignLecturer(lecturerId, courseId, semesterId) {
  const { error } = await supabase.rpc('assign_lecturer', { p_lecturer: lecturerId, p_course: courseId, p_semester: semesterId }); if (error) throw error;
}
export async function unassignLecturer(id) { const { error } = await supabase.rpc('unassign_lecturer', { p_assignment: id }); if (error) throw error; }
export async function listUserRoles(userId) {
  const { data, error } = await supabase.from('user_roles').select('id,department_id,finance_unit_id,roles(code),departments(name),finance_units(name)').eq('user_id', userId);
  if (error) throw error; return data;
}
export async function assignRole(userId, role, departmentId) {
  const { error } = await supabase.rpc('assign_role', { p_user: userId, p_role: role, p_department: departmentId || null }); if (error) throw error;
}
export async function assignFinanceRole(userId, role, financeUnitId) {
  const { error } = await supabase.rpc('assign_finance_role', { p_user: userId, p_role: role, p_finance_unit: financeUnitId });
  if (error) throw error;
}
export async function revokeRole(userRoleId) { const { error } = await supabase.rpc('revoke_role', { p_user_role: userRoleId }); if (error) throw error; }
