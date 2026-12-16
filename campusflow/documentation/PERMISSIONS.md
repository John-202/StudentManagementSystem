# CampusFlow: Role–Permission Matrix (Phase 0)

Source of truth: `005_seed_config.sql` (`role_permissions`). Scope: **G** global, **D** own department, **O** own records / assigned courses. ⚑ = requires institutional policy confirmation.

| Permission | System Admin | Dept Admin | HOD | Lecturer | Student |
|---|---|---|---|---|---|
| users.manage, roles.assign | G | | | | |
| departments / programmes / sessions / settings / grading .manage | G | | | | |
| students.read | G | D | D | | |
| students.manage | G | D | | | |
| lecturers.read | G | D | D | | |
| lecturers.manage | G | D | | | |
| courses.manage, courses.assign_lecturer | G | D | | | |
| registrations.read | | D | D | | |
| registrations.review | | D ⚑ | D ⚑ | | |
| results.enter | | | | O | |
| results.review | | | D | | |
| results.publish | | | D ⚑ | | |
| results.amend | | | D ⚑ | | |
| announcements.manage | G | D | | | |
| reports.view | G | D | D | | |
| audit.view | G | | | | |
| profile.update_own / registration.submit_own / results.view_own | | | | | O |

## Decisions embedded
- System Admin deliberately has **no** result permissions (separation of duties).
- Publishing and amendment sit with HOD ⚑; lecturers cannot publish. `results.lecturer_may_publish` exists as a setting but is not wired to a grant until confirmed.
- HOD and Dept Admin are the same mechanism: a `user_roles` row with `department_id`. Configurable HOD permissions = edit `role_permissions`.
- A user's scope is a (role, department) pair, so multi-department assignments need no schema change.

## Open policy questions (all stored as NULL settings; dependent operations refuse until set)
Credit min/max · approval workflow on/off · re-registration of passed courses · max CA/exam scores · GPA/CGPA method · grade boundaries · student ID format · lecturer self-publish.
