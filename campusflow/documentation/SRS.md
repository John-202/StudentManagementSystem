# CampusFlow: Requirements Traceability
Maps each module of the specification (section 5) to where it is implemented and its status. Status codes: **T** implemented and tested (SQL on PostgreSQL 16 / jsdom), **C** implemented, needs live Supabase configuration/verification (all T items are also C), **P** partial, **N** not implemented, **A** needs institutional policy confirmation. Details and caveats: `STATUS.md`.

| # | Module | Implementation | Status |
|---|---|---|---|
| 1 | Authentication (login, forgot, reset, unauthorised, session expired, remember-me, guards, role redirect) | `login/forgot-password/reset-password/unauthorized/session-expired.html`, `js/auth`, `js/guards`; roles from `get_my_context()` | T (service + page logic), C (real GoTrue flows) |
| 2 | Student management (register, ID generation, edit, search/filter, activate/suspend, avatar) | `admin/students.html`, `provision_user`, `update_student`, `set_account_status`, account page | T, C, A (ID format) |
| 3 | Departments and programmes (create/edit/activate, duplicate prevention, assign admins/HODs) | `admin/departments|programmes.html`, `assign_role` | T, C |
| 4 | Lecturers (register, ID, profile, employment, course assignment, search) | `admin/lecturers.html`, `assign_lecturer`, `unassign_lecturer` | T, C, A (ID format) |
| 5 | Courses (create/edit/deactivate, credits, programmes, level/semester, type, prerequisites, lecturers) | `admin/courses.html`, `upsert_course`, prerequisite cycle trigger | T, C |
| 6 | Course registration (all listed validations, states, approval, confirmation) | `student/registration.html`, `courses.html`, `admin|hod/registrations.html`, RPCs 007 | T, C, A (limits, approval, completed-course rule) |
| 7 | Results and grading (score entry, validation, configurable scale, submit, HOD approve/reject, publish, amend with audit, student view, GPA/CGPA) | `lecturer/results-management.html`, `hod/result-approvals.html`, `student/results.html`, RPCs 007/012 | T, C, A (maxima, scale, GPA method, who publishes) |
| 8 | Academic sessions and semesters (windows, deadlines, active session/semester) | `admin/academic-sessions.html`, `set_active_semester`, triggers | T, C |
| 9 | Announcements (create/edit/publish/schedule/archive, targeting, expiry, feed) | `admin/announcements.html`, role feeds, RPCs 013 | T, C (scheduler needs pg_cron) |
| 10 | Notifications (read/unread, categories, history, mark all) | shell bell, `*/notifications.html`, fan-out functions | T, C; Realtime not implemented (P) |
| 11 | Reporting and analytics (7 reports, filters, search/sort/pagination, PDF, Excel, print) | `admin|hod/reports.html`, RPCs 014/017, exporters | T (data scope, exporters via stubs), C (real files unverified) |
| 12 | Audit logs (capture, immutable, viewer) | triggers 004/016, `admin/audit-logs.html` | T, C |
| - | Role dashboards (KPIs, charts, activity, deadlines, quick actions per role) | `js/dashboards/*`, `js/components/widgets.js`, RPCs 018 | T (RPC scope/values, renderers), C |
| - | Account settings (profile, avatar, password) | `pages/account.js` | T, C |
| - | HOD academic-performance page | covered by the performance, grade and GPA reports | N (no dedicated page) |
| - | Global search in the top bar | - | N |
