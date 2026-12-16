-- DEVELOPMENT ONLY. Opt-in flag + sample structure (departments, programmes, session/semester, courses, example policy values, grading scale).
-- For the Supabase SQL editor: run after database/all-in-one.sql. NEVER run on a production database.
select set_config('campusflow.allow_dev_seed', 'on', false);
-- DEVELOPMENT SEED DATA ONLY. Never run in production: it sets example institutional policy values and creates sample structure (no users).
-- Opt in explicitly:   psql -v ON_ERROR_STOP=1 -c "set campusflow.allow_dev_seed = 'on'" -f database/seed/dev_seed.sql   (same session; or run both in the SQL editor)
-- Safe to re-run.
do $$ begin
  if coalesce(current_setting('campusflow.allow_dev_seed', true), '') <> 'on' then
    raise exception 'Refusing to load development seed data. Run: set campusflow.allow_dev_seed = ''on''; first.';
  end if;
end $$;

insert into public.departments (code, name) values ('CSC', 'Computer Science'), ('MTH', 'Mathematics') on conflict (code) do nothing;
insert into public.programmes (department_id, code, name, duration_years, max_level)
  select d.id, v.code, v.name, 4, 4 from (values ('CSC', 'BSC-CSC', 'BSc Computer Science'), ('MTH', 'BSC-MTH', 'BSc Mathematics')) v(dept, code, name)
  join public.departments d on d.code = v.dept on conflict (code) do nothing;
insert into public.academic_sessions (name, start_date, end_date, is_active) values ('DEV 2026/27', '2026-09-01', '2027-07-31', true) on conflict (name) do nothing;
insert into public.semesters (session_id, name, sequence, start_date, end_date, registration_opens_at, registration_closes_at, result_submission_deadline, is_active)
  select s.id, 'Semester 1', 1, '2026-09-01', '2027-01-31', now(), now() + interval '60 days', now() + interval '150 days', true from public.academic_sessions s where s.name = 'DEV 2026/27'
  on conflict (session_id, sequence) do nothing;
insert into public.courses (code, title, credit_units, department_id, level, semester_number, course_type)
  select v.code, v.title, v.cr, d.id, v.lvl, 1, v.t::public.course_type from (values
    ('CSC101', 'Introduction to Computing', 3, 1, 'CSC', 'compulsory'), ('CSC102', 'Programming I', 3, 1, 'CSC', 'compulsory'), ('CSC201', 'Data Structures', 3, 2, 'CSC', 'compulsory'),
    ('MTH101', 'Calculus I', 3, 1, 'MTH', 'compulsory'), ('MTH102', 'Linear Algebra', 3, 1, 'MTH', 'elective')) v(code, title, cr, lvl, dept, t)
  join public.departments d on d.code = v.dept on conflict (code) do nothing;
insert into public.course_programmes select c.id, p.id from public.courses c join public.programmes p on p.department_id = c.department_id on conflict do nothing;
insert into public.course_prerequisites select c.id, r.id from public.courses c, public.courses r where c.code = 'CSC201' and r.code = 'CSC102' on conflict do nothing;

-- Example settings (flagged as NOT confirmed by an institution)
update public.system_settings set value = v.val from (values
  ('registration.min_credits', '12'::jsonb), ('registration.max_credits', '24'), ('registration.approval_required', 'true'), ('registration.block_completed_courses', 'true'),
  ('results.max_ca_score', '40'), ('results.max_exam_score', '60'), ('results.lecturer_may_publish', 'false'), ('gpa.calculation_method', '"credit_weighted"'),
  ('institution.name', '"CampusFlow Dev University"'), ('student.id_format', '"DEV{YYYY}{SEQ:4}"'), ('lecturer.id_format', '"DEVSTF{SEQ:3}"')) v(k, val)
 where key = v.k and value is null;
-- Example 0-100 scale with 2-decimal boundaries (activate via the UI, or directly here for dev)
insert into public.grading_scales (name, is_active, requires_policy_confirmation) values ('DEV scale', false, true) on conflict (name) do nothing;
insert into public.grading_rules (scale_id, letter, min_score, max_score, grade_point, is_pass)
  select s.id, v.l, v.lo, v.hi, v.gp, v.p from public.grading_scales s, (values ('F', 0, 49.99, 0, false), ('D', 50, 59.99, 2, true), ('C', 60, 69.99, 3, true), ('B', 70, 79.99, 4, true), ('A', 80, 100, 5, true)) v(l, lo, hi, gp, p)
  where s.name = 'DEV scale' and not exists (select 1 from public.grading_rules r where r.scale_id = s.id) and not exists (select 1 from public.grading_scales a where a.is_active);
update public.grading_scales set is_active = true where name = 'DEV scale' and not exists (select 1 from public.grading_scales a where a.is_active) and exists (select 1 from public.grading_rules r where r.scale_id = grading_scales.id);
