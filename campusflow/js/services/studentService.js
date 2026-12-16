import { supabase } from './supabaseClient.js';

export async function activeSemester() {
  const { data, error } = await supabase.from('semesters').select('id,name,start_date,end_date,registration_opens_at,registration_closes_at,academic_sessions(name)').eq('is_active', true).maybeSingle();
  if (error) throw error; return data;
}
export async function availableCourses(semesterId) {
  const { data, error } = await supabase.rpc('get_available_courses', { p_semester: semesterId });
  if (error) throw error; return data ?? [];
}
export async function myRegistration(semesterId) {
  const { data, error } = await supabase.from('course_registrations')
    .select('id,status,total_credits,submitted_at,review_comment,registration_items(course_id,credit_units,courses(code,title,course_type))').eq('semester_id', semesterId).maybeSingle();
  if (error) throw error; return data;
}
export async function myRegistrationHistory() {
  const { data, error } = await supabase.from('course_registrations').select('id,status,total_credits,submitted_at,semesters(name,academic_sessions(name))').order('created_at', { ascending: false }).limit(20);
  if (error) throw error; return data;
}
export async function registrationPolicy() {
  const { data, error } = await supabase.from('system_settings').select('key,value').in('key', ['registration.min_credits', 'registration.max_credits', 'registration.approval_required', 'registration.block_completed_courses']);
  if (error) throw error;
  const m = Object.fromEntries(data.map((r) => [r.key, r.value]));
  return { min: m['registration.min_credits'] ?? null, max: m['registration.max_credits'] ?? null, approval: m['registration.approval_required'] ?? null, blockCompleted: m['registration.block_completed_courses'] === true };
}
export async function saveDraft(semesterId, courseIds) {
  const { data, error } = await supabase.rpc('save_registration_draft', { p_semester: semesterId, p_course_ids: courseIds }); if (error) throw error; return data;
}
export async function submitRegistration(semesterId) {
  const { data, error } = await supabase.rpc('submit_registration', { p_semester: semesterId }); if (error) throw error; return data;
}
export async function myStudentRecord(studentId) {
  const { data, error } = await supabase.from('students').select('student_number,first_name,last_name,level,departments(name),programmes(name)').eq('id', studentId).single();
  if (error) throw error; return data;
}
