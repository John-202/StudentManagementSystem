-- CampusFlow 002: check constraints & uniqueness rules not expressible inline.
alter table profiles add constraint profiles_email_fmt check (email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$');
create unique index profiles_email_uq on profiles (lower(email));

-- One role grant per (user, role, department); NULL department treated as one value.
create unique index user_roles_uq on user_roles (user_id, role_id, coalesce(department_id, '00000000-0000-0000-0000-000000000000'::uuid));

alter table departments add constraint departments_code_fmt check (code ~ '^[A-Z0-9-]{2,12}$');
alter table programmes  add constraint programmes_code_fmt  check (code ~ '^[A-Z0-9-]{2,16}$');
alter table programmes  add constraint programmes_duration  check (duration_years between 1 and 8);
alter table programmes  add constraint programmes_levels    check (max_level between 1 and 10);

alter table academic_sessions add constraint sessions_dates check (end_date > start_date);
create unique index one_active_session on academic_sessions (is_active) where is_active;

alter table semesters add constraint semesters_dates check (end_date > start_date);
alter table semesters add constraint semesters_reg_window check (registration_closes_at is null or registration_opens_at is null or registration_closes_at > registration_opens_at);
create unique index one_active_semester on semesters (is_active) where is_active;

alter table students add constraint students_level check (level between 1 and 10);
alter table students add constraint students_admission_year check (admission_year between 1950 and 2100);
alter table students add constraint students_dob check (date_of_birth < current_date);
alter table students add constraint students_phone check (phone is null or phone ~ '^\+?[0-9 ()-]{7,20}$');
alter table lecturers add constraint lecturers_staff_fmt check (length(btrim(staff_number)) > 0);

-- Credit upper bound is a technical sanity cap only; the institutional limit lives in system_settings.
alter table courses add constraint courses_credit check (credit_units > 0 and credit_units <= 20);
alter table courses add constraint courses_level  check (level between 1 and 10);
alter table courses add constraint courses_sem    check (semester_number between 1 and 4);
alter table course_prerequisites add constraint no_self_prereq check (course_id <> prerequisite_id);
alter table registration_items   add constraint items_credit check (credit_units > 0);
alter table course_registrations add constraint reg_credits  check (total_credits >= 0);

alter table grading_rules add constraint rule_range check (min_score >= 0 and max_score >= min_score);
alter table grading_rules add constraint rule_gp    check (grade_point >= 0);
create unique index one_active_scale on grading_scales (is_active) where is_active;

alter table results add constraint scores_non_negative check ((ca_score is null or ca_score >= 0) and (exam_score is null or exam_score >= 0));
-- Max-score ceilings come from system_settings and are enforced in trigger (004).
alter table result_approvals add constraint rej_needs_comment check (action <> 'rejected' or length(btrim(coalesce(comment,''))) > 0);

alter table announcements add constraint ann_window check (expires_at is null or publish_at is null or expires_at > publish_at);
alter table announcements add constraint ann_level  check (level is null or level between 1 and 10);
