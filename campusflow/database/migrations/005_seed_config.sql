-- CampusFlow 005: initial configuration (production-safe; contains NO users and NO institutional policy values).
insert into roles (code, name, description) values
 ('system_admin','System Administrator','Institution-wide administration'),
 ('dept_admin','Department Administrator','Administration scoped to a department'),
 ('hod','Head of Department','Academic oversight and result approval for a department'),
 ('lecturer','Lecturer','Teaches assigned courses and enters results'),
 ('student','Student','Own academic records');

insert into permissions (code, description) values
 ('users.manage','Create/suspend user accounts'),('roles.assign','Assign roles'),
 ('departments.manage','Manage departments'),('programmes.manage','Manage programmes'),
 ('sessions.manage','Manage sessions and semesters'),('settings.manage','Manage system settings'),
 ('grading.manage','Manage grading scales and rules'),
 ('students.read','Read student records'),('students.manage','Create/update student records'),
 ('lecturers.read','Read lecturer records'),('lecturers.manage','Manage lecturer records'),
 ('courses.manage','Manage courses'),('courses.assign_lecturer','Assign lecturers to courses'),
 ('registrations.read','Read registrations'),('registrations.review','Approve/reject registrations'),
 ('results.enter','Enter results for assigned courses'),('results.review','Approve/reject submitted results'),
 ('results.publish','Publish approved results'),('results.amend','Authorise amendments to published results'),
 ('announcements.manage','Create/publish announcements'),
 ('reports.view','View reports'),('audit.view','View audit logs'),
 ('profile.update_own','Update permitted own profile fields'),
 ('registration.submit_own','Register own courses'),('results.view_own','View own published results');

-- (role, permission, scope, needs_policy_confirmation)
insert into role_permissions (role_id, permission_id, scope, requires_policy_confirmation)
select r.id, p.id, v.scope::permission_scope, v.confirm
from (values
 ('system_admin','users.manage','global',false),('system_admin','roles.assign','global',false),
 ('system_admin','departments.manage','global',false),('system_admin','programmes.manage','global',false),
 ('system_admin','sessions.manage','global',false),('system_admin','settings.manage','global',false),
 ('system_admin','grading.manage','global',false),('system_admin','students.read','global',false),
 ('system_admin','students.manage','global',false),('system_admin','lecturers.read','global',false),
 ('system_admin','lecturers.manage','global',false),('system_admin','courses.manage','global',false),
 ('system_admin','courses.assign_lecturer','global',false),('system_admin','announcements.manage','global',false),
 ('system_admin','reports.view','global',false),('system_admin','audit.view','global',false),
 ('dept_admin','students.read','department',false),('dept_admin','students.manage','department',false),
 ('dept_admin','lecturers.read','department',false),('dept_admin','lecturers.manage','department',false),
 ('dept_admin','courses.manage','department',false),('dept_admin','courses.assign_lecturer','department',false),
 ('dept_admin','registrations.read','department',false),('dept_admin','registrations.review','department',true),
 ('dept_admin','announcements.manage','department',false),('dept_admin','reports.view','department',false),
 ('hod','students.read','department',false),('hod','lecturers.read','department',false),
 ('hod','registrations.read','department',false),('hod','registrations.review','department',true),
 ('hod','results.review','department',false),('hod','results.publish','department',true),
 ('hod','results.amend','department',true),('hod','reports.view','department',false),
 ('lecturer','results.enter','own',false),
 ('student','profile.update_own','own',false),('student','registration.submit_own','own',false),
 ('student','results.view_own','own',false)
) as v(role_code, perm_code, scope, confirm)
join roles r on r.code = v.role_code
join permissions p on p.code = v.perm_code;

-- Policy values are intentionally NULL: the app refuses dependent operations until configured.
insert into system_settings (key, value, description) values
 ('registration.min_credits', null, 'Minimum credit units per semester'),
 ('registration.max_credits', null, 'Maximum credit units per semester'),
 ('registration.approval_required', null, 'true/false: registrations need approval'),
 ('registration.block_completed_courses', null, 'true/false: block re-registration of passed courses'),
 ('results.max_ca_score', null, 'Maximum continuous-assessment score'),
 ('results.max_exam_score', null, 'Maximum exam score'),
 ('results.lecturer_may_publish', null, 'true/false: lecturers may publish own results'),
 ('gpa.calculation_method', null, 'Institution GPA/CGPA rule (credit-weighted expected)'),
 ('institution.name', null, 'Institution display name'),
 ('student.id_format', null, 'Student number pattern');

-- Placeholder scale container only; boundaries must be entered by an authorised administrator.
insert into grading_scales (name, is_active, requires_policy_confirmation) values ('Unconfigured scale', false, true);
