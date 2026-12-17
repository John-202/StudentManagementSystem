# CampusFlow: Role–Permission Matrix (Phase 0)

Source of truth: migrations `005_seed_config.sql` and `023_hod_management_permissions.sql`. Scope: **G** global, **D** own department, **O** own records / assigned courses. ⚑ = requires institutional policy confirmation.

| Permission | System Admin | Dept Admin | HOD | Lecturer | Student |
|---|---|---|---|---|---|
| All current and future permissions | G | | | | |
| users.manage, roles.assign | G | | | | |
| departments / programmes / sessions / settings / grading .manage | G | | | | |
| students.read | G | D | D | | |
| students.manage | G | D | Off by default; System Admin toggle | | |
| registrations.manage (HOD course assignment) | G | | Off by default; System Admin toggle | | |
| lecturers.read | G | D | D | | |
| lecturers.manage | G | D | Off by default; System Admin toggle | | |
| courses.manage | G | D | | | |
| courses.assign_lecturer | G | D | Off by default; System Admin toggle | | |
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
- System Admin has every current permission globally; a database trigger grants future permissions globally as they are added.
- Publishing and amendment sit with HOD ⚑; lecturers cannot publish. `results.lecturer_may_publish` exists as a setting but is not wired to a grant until confirmed.
- HOD and Dept Admin are the same mechanism: a `user_roles` row with `department_id`. HOD global management capabilities are disabled by default and are enabled for all HODs through System Admin Settings.
- HOD management toggles cover student creation/transfer, student course assignment (immediately approved after validation), lecturer creation/transfer, and lecturer-course assignment. Each enabled capability is checked by database RPCs/RLS, including source and target departments for transfers.
- A user's scope is a (role, department) pair, so multi-department assignments need no schema change.

## Open policy questions (all stored as NULL settings; dependent operations refuse until set)
Credit min/max · approval workflow on/off · re-registration of passed courses · max CA/exam scores · GPA/CGPA method · grade boundaries · student ID format · lecturer self-publish.
