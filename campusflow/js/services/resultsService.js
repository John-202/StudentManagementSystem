import { supabase } from './supabaseClient.js';
import { pagedQuery } from './adminService.js';
const ok = ({ data, error }) => { if (error) throw error; return data; };

export async function resultSettings() {
  const rows = ok(await supabase.from('system_settings').select('key,value').in('key', ['results.max_ca_score', 'results.max_exam_score']));
  const m = Object.fromEntries(rows.map((r) => [r.key, r.value])); return { ca: m['results.max_ca_score'] ?? null, exam: m['results.max_exam_score'] ?? null };
}
// Lecturer
export const myAssignments = async () => ok(await supabase.from('lecturer_courses')
  .select('id,course_id,semester_id,courses(code,title,credit_units),semesters(name,is_active,result_submission_deadline,academic_sessions(name))'));
/** Restricted roster via RPC (no date of birth / address / phone). Returns [{ itemId, student: { id, student_number, first_name, last_name, level } }]. */
export const courseRoster = async (courseId, semesterId) => (ok(await supabase.rpc('lecturer_roster', { p_course: courseId, p_semester: semesterId })) ?? [])
  .map((r) => ({ itemId: r.item_id, student: { id: r.student_id, student_number: r.student_number, first_name: r.first_name, last_name: r.last_name, level: r.level } }));
export const courseResults = async (courseId, semesterId) => ok(await supabase.from('results').select('id,registration_item_id,ca_score,exam_score,total_score,percentage_score,grade,grade_point,remark,is_pass,status').eq('course_id', courseId).eq('semester_id', semesterId));
export async function lastRejection(resultIds) {
  if (!resultIds.length) return null;
  const rows = ok(await supabase.from('result_approvals').select('result_id,comment,created_at').in('result_id', resultIds).eq('action', 'rejected').order('created_at', { ascending: false }).limit(1));
  return rows[0] ?? null;
}
export async function saveScores(courseId, semesterId, scores) { return ok(await supabase.rpc('save_scores', { p_course: courseId, p_semester: semesterId, p_scores: scores })); }
export async function submitResults(courseId, semesterId) { return ok(await supabase.rpc('submit_results', { p_course: courseId, p_semester: semesterId })); }
// HOD / reviewers
export const resultBatches = async () => ok(await supabase.rpc('result_batches')) ?? [];
export const batchResults = async (courseId, semesterId) => ok(await supabase.from('results')
  .select('id,ca_score,exam_score,total_score,maximum_score,percentage_score,grade,grade_point,remark,is_pass,status,students(student_number,first_name,last_name)').eq('course_id', courseId).eq('semester_id', semesterId).neq('status', 'draft').order('id'));
export const reviewResults = async (courseId, semesterId, approve, comment = null) => ok(await supabase.rpc('review_results', { p_course: courseId, p_semester: semesterId, p_approve: approve, p_comment: comment }));
export const publishResults = async (courseId, semesterId) => ok(await supabase.rpc('publish_results', { p_course: courseId, p_semester: semesterId }));
export const amendResult = async (resultId, ca, exam, requestedBy, reason) => ok(await supabase.rpc('amend_result', { p_result: resultId, p_ca: ca, p_exam: exam, p_requested_by: requestedBy, p_reason: reason }));
export const courseLecturers = async (courseId, semesterId) => ok(await supabase.from('lecturer_courses').select('lecturers(profile_id,profiles(first_name,last_name))').eq('course_id', courseId).eq('semester_id', semesterId));
// Registrations review
export const listRegistrations = (a) => pagedQuery({ table: 'course_registrations',
  select: 'id,status,total_credits,submitted_at,review_comment,students(student_number,first_name,last_name,level,programmes(name)),semesters(name),registration_items(credit_units,courses(code,title))',
  filterMap: { status: 'status', semester_id: 'semester_id' }, defaultSort: { key: 'submitted_at', asc: false }, ...a });
export async function reviewRegistration(id, approve, comment = null) { ok(await supabase.rpc('review_registration', { p_registration: id, p_approve: approve, p_comment: comment })); }
// Student
export const myResults = async () => ok(await supabase.from('results')
  .select('id,total_score,maximum_score,percentage_score,grade,grade_point,remark,is_pass,semester_id,courses(code,title),semesters(name,start_date,academic_sessions(name)),registration_items(credit_units)').order('published_at', { ascending: false }));
/** Returns { gpa, credits } or { unavailable: true } when the institution has not configured the GPA method. */
export async function gpa(studentId, semesterId = null) {
  const { data, error } = await supabase.rpc('calc_gpa', { p_student: studentId, p_semester: semesterId });
  if (error) { if (error.code === 'P0001') return { unavailable: true }; throw error; }
  const r = data?.[0]; return r?.gpa == null ? { gpa: null, credits: 0 } : { gpa: Number(r.gpa), credits: Number(r.credits) };
}
