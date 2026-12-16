import * as v from './validators.js';

const yesNo = (x) => v.oneOf(x, ['yes', 'no'], 'Option');
export const departmentSchema = (mode) => ({
  code: [(x) => v.pattern(x.toUpperCase(), /^[A-Z0-9-]{2,12}$/, 'Code must be 2-12 letters, numbers or hyphens.')],
  name: [(x) => v.required(x, 'Name'), (x) => v.minLength(x.trim(), 3, 'Name')],
  ...(mode === 'edit' ? { is_active: [yesNo] } : {}),
});
export const programmeSchema = (mode) => ({
  code: [(x) => v.pattern(x.toUpperCase(), /^[A-Z0-9-]{2,16}$/, 'Code must be 2-16 letters, numbers or hyphens.')],
  name: [(x) => v.required(x, 'Name')],
  duration_years: [(x) => v.integerInRange(x, 1, 8, 'Duration')], max_level: [(x) => v.integerInRange(x, 1, 10, 'Maximum level')],
  ...(mode === 'create' ? { department_id: [(x) => v.required(x, 'Department')] } : { is_active: [yesNo] }),
});
export const courseSchema = (mode) => ({
  code: [(x) => v.required(x, 'Course code'), (x) => v.pattern(x.toUpperCase(), /^[A-Z0-9 -]{2,16}$/, 'Code may contain letters, numbers, spaces and hyphens.')],
  title: [(x) => v.required(x, 'Title')],
  credit_units: [(x) => v.numberBetween(x, 0.5, 20, 'Credit units')],
  level: [(x) => v.integerInRange(x, 1, 10, 'Level')], semester_number: [(x) => v.integerInRange(x, 1, 4, 'Semester')],
  course_type: [(x) => v.oneOf(x, ['compulsory', 'elective'], 'Course type')],
  ...(mode === 'create' ? { department_id: [(x) => v.required(x, 'Department')] } : { is_active: [yesNo] }),
});
export const sessionSchema = () => ({
  name: [(x) => v.required(x, 'Name')],
  start_date: [(x) => v.isoDate(x, 'Start date')], end_date: [(x) => v.isoDate(x, 'End date'), (x, all) => v.laterThan(x, all.start_date, 'End date')],
});
export const semesterSchema = () => ({
  name: [(x) => v.required(x, 'Name')], sequence: [(x) => v.integerInRange(x, 1, 4, 'Sequence')],
  start_date: [(x) => v.isoDate(x, 'Start date')], end_date: [(x) => v.isoDate(x, 'End date'), (x, all) => v.laterThan(x, all.start_date, 'End date')],
  registration_opens_at: [], registration_closes_at: [(x, all) => v.laterThan(x, all.registration_opens_at, 'Registration close')],
  result_submission_deadline: [], result_publication_date: [],
});
export const ruleSchema = () => ({
  letter: [(x) => v.required(x, 'Letter'), (x) => (x.length <= 4 ? '' : 'Letter must be at most 4 characters.')],
  min_score: [(x) => v.numberBetween(x, 0, 1000, 'Minimum')],
  max_score: [(x) => v.numberBetween(x, 0, 1000, 'Maximum'), (x, all) => (Number(x) >= Number(all.min_score) ? '' : 'Maximum must not be below minimum.')],
  grade_point: [(x) => v.numberBetween(x, 0, 10, 'Grade point')], is_pass: [yesNo],
});
