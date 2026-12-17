# CampusFlow Database

Generated from the live catalogue after applying migrations 001-022 (re-generate after schema changes). All objects live in `public`; RLS is enabled on every table.

## Tables and Row Level Security policies

| Table | Columns | Purpose | Policies (command) |
|---|---|---|---|
| `academic_sessions` | 6 | Academic years (one active) | sess_select:SELECT, sess_write:ALL |
| `announcements` | 12 | Targeted announcements (draft/scheduled/published/archived) | ann_insert:INSERT, ann_select:SELECT, ann_update:UPDATE |
| `audit_logs` | 8 | Append-only audit trail (trigger-protected, API read via audit.view only) | audit_select:SELECT |
| `course_prerequisites` | 2 | Prerequisite graph (cycle-checked) | cpre_select:SELECT |
| `course_programmes` | 2 | Which programmes a course is offered to | cprog_select:SELECT |
| `course_registrations` | 11 | One registration per student per semester with a status workflow | reg_select:SELECT |
| `courses` | 11 | Course catalogue (deactivate, never delete) | courses_select:SELECT |
| `departments` | 6 | Organisational units | dept_select:SELECT, dept_write:ALL |
| `grading_rules` | 7 | Grade boundaries and points (frozen once a scale is active or used) | gr_select:SELECT, gr_write:ALL |
| `grading_scales` | 5 | Grading scales (one active) | gs_select:SELECT, gs_write:ALL |
| `id_counters` | 2 | Atomic student/staff number sequences | (none: deny all) |
| `lecturer_courses` | 6 | Lecturer-to-course-per-semester assignments | lc_select:SELECT, lc_write:ALL |
| `lecturers` | 8 | Lecturer records | lecturers_select:SELECT, lecturers_update:UPDATE |
| `notifications` | 8 | Per-user notifications | notif_select:SELECT, notif_update:UPDATE |
| `permissions` | 3 | Static permission catalogue | perms_select:SELECT, perms_write:ALL |
| `profiles` | 9 | Account identity and status (1:1 with Supabase auth.users) | profiles_insert:INSERT, profiles_select:SELECT, profiles_update:UPDATE |
| `programmes` | 9 | Academic programmes per department | prog_select:SELECT, prog_write:ALL |
| `registration_items` | 4 | Registered courses with a credit snapshot | ritems_select:SELECT |
| `result_amendments` | 12 | Audited post-publication changes with reason and a separate requester | ramend_select:SELECT |
| `result_approvals` | 6 | Per-result workflow history | rapp_select:SELECT |
| `results` | 17 | Scores, grade snapshot, status workflow draft -> submitted -> approved -> published | results_select:SELECT |
| `role_permissions` | 4 | Role -> permission with scope (global/department/own) and a "needs institutional confirmation" flag | rp_select:SELECT, rp_write:ALL |
| `roles` | 4 | Static role catalogue | roles_select:SELECT, roles_write:ALL |
| `semesters` | 11 | Semesters with registration window, result deadline, publication date (one active) | sem_select:SELECT, sem_write:ALL |
| `students` | 17 | Student records (PII) | students_select:SELECT |
| `system_settings` | 6 | Typed institutional policy values (NULL = not configured) | set_select:SELECT, set_write:ALL |
| `user_roles` | 6 | Role grants, optionally scoped to a department (HOD / department admin) | ur_select:SELECT, ur_write:ALL |

Writes: only the tables listed in `tests/security_audit.sql` section 5 accept direct API writes (administrative configuration, each gated by a policy and validated by triggers). Everything sensitive (registrations, results, approvals, notifications, identities, courses, roles, assignments, announcements) is written **only through the RPCs below**.

## Functions

### authenticated (94)

`activate_grading_scale`, `amend_result`, `announcement_visible`, `archive_announcement`, `armor`, `armor`, `assign_lecturer`, `assign_role`, `audit_entity_tables`, `calc_gpa`, `course_department`, `crypt`, `current_lecturer_id`, `current_student_id`, `dashboard_admin`, `dashboard_department`, `dashboard_lecturer`, `dashboard_student`, `dearmor`, `decrypt`, `decrypt_iv`, `digest`, `digest`, `encrypt`, `encrypt_iv`, `gen_random_bytes`, `gen_random_uuid`, `gen_salt`, `gen_salt`, `get_available_courses`, `get_my_context`, `has_any_permission`, `has_permission`, `hmac`, `hmac`, `is_active_account`, `lecturer_registration_ids`, `lecturer_roster`, `lecturer_sees_registration`, `lecturer_student_count`, `lecturer_teaches_course`, `list_audit_logs`, `my_taught_course_semesters`, `permitted_departments`, `permitted_departments_any`, `pgp_armor_headers`, `pgp_key_id`, `pgp_pub_decrypt`, `pgp_pub_decrypt`, `pgp_pub_decrypt`, `pgp_pub_decrypt_bytea`, `pgp_pub_decrypt_bytea`, `pgp_pub_decrypt_bytea`, `pgp_pub_encrypt`, `pgp_pub_encrypt`, `pgp_pub_encrypt_bytea`, `pgp_pub_encrypt_bytea`, `pgp_sym_decrypt`, `pgp_sym_decrypt`, `pgp_sym_decrypt_bytea`, `pgp_sym_decrypt_bytea`, `pgp_sym_encrypt`, `pgp_sym_encrypt`, `pgp_sym_encrypt_bytea`, `pgp_sym_encrypt_bytea`, `publish_announcement`, `publish_results`, `release_due_announcements`, `report_course_performance`, `report_gpa_distribution`, `report_grade_distribution`, `report_lecturer_assignments`, `report_population`, `report_registrations`, `report_result_status`, `result_batches`, `review_registration`, `review_results`, `revoke_role`, `save_announcement`, `save_registration_draft`, `save_scores`, `set_account_status`, `set_active_semester`, `set_my_avatar`, `setting`, `student_department`, `students_in_departments`, `submit_registration`, `submit_results`, `unassign_lecturer`, `update_own_profile`, `update_student`, `upsert_course`

### service_role only (3)

`_next_identifier`, `has_permission_for`, `provision_user`

### internal (not API-callable) (10)

`_active_semester_json`, `_assert_registration_open`, `_fan_out_announcement`, `_has_passed`, `_notify`, `_semester_json`, `_setting_bool`, `_setting_num`, `_validate_registration`, `compute_grade`

`authenticated` functions are `SECURITY DEFINER` (or policy helpers) with a pinned `search_path`; RPCs re-check the caller inside, and policy helpers (`has_permission`, `current_student_id`, ...) are executable because policies evaluate them as the caller. `service_role only` functions (`provision_user`, `has_permission_for`, `_next_identifier`) are retained for compatibility; migration 022 also provides database-side account creation through `create_account`.

## Migrations (apply in order)

| # | Purpose |
|---|---|
| 001 | Schema: 27 tables, enums, foreign keys (RESTRICT on academic history), RLS enabled everywhere |
| 002 | Check constraints, partial unique indexes (one active session/semester/scale) |
| 003 | Indexes for FKs and policy predicates |
| 004 | Audit triggers, immutability guards, state machines, `has_permission` |
| 005 | Roles, permissions, role mapping, unconfigured policy settings |
| 006 | Privileges and RLS policies |
| 007 | Registration, scoring, approval, publication, amendment, GPA RPCs |
| 008 | Session context, provisioning, identifier generation, avatar bucket |
| 009 | Student edit and account status RPCs |
| 010 | Course save RPC, typed setting validation, grading-rule lock, semester date guard |
| 011 | Lecturer/role assignment RPCs |
| 012 | Reviewer result batches |
| 013 | Announcement lifecycle and notification fan-out |
| 014 | Scoped report RPCs |
| 015 | Audit viewer queries |
| 016 | Security hardening from the F1 review |
| 017 | Set-based RLS (performance) and report scope |
| 018 | Role dashboard RPCs (one scoped request per dashboard) |
| 019 | Finance role, invoice/payment tables, statement view and RPCs |
| 020 | Original ID-login lookup support |
| 021 | Invitation and password-activation profile handling |
| 022 | Database-only account creation, temporary passwords and ID sign-in |

Migrations are forward-only. After a production deployment, never edit an applied file; add a new migration.

Layout note: the specification suggested separate `policies/`, `functions/` and `seed/` folders. Policies and functions live in the numbered migrations (a single ordered source of truth that cannot be applied out of order); development seed data is in `database/seed/dev_seed.sql`.
