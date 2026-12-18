-- CampusFlow: ALL MIGRATIONS (001-024) in one file, in order. Paste into the Supabase SQL editor and run ONCE on a NEW project.
-- Equivalent to applying database/migrations/*.sql one by one. Do not run twice (migrations are not idempotent).


-- =====================================================================
-- 001_schema.sql
-- =====================================================================

-- CampusFlow 001: schema (tables, PKs, FKs). Run in order 001..005.
-- Deletion policy: ON DELETE RESTRICT everywhere academic history exists.
create extension if not exists pgcrypto;

create type account_status      as enum ('pending','active','suspended');
create type gender_type         as enum ('female','male','other','undisclosed');
create type student_status      as enum ('active','suspended','deferred','withdrawn','graduated');
create type employment_status   as enum ('active','on_leave','suspended','retired','terminated');
create type course_type         as enum ('compulsory','elective');
create type registration_status as enum ('draft','submitted','pending_approval','approved','rejected','closed');
create type result_status       as enum ('draft','submitted','approved','rejected','published');
create type permission_scope    as enum ('global','department','own');
create type announcement_status as enum ('draft','scheduled','published','archived');
create type notification_category as enum ('registration','results','announcement','academic_session','system');

-- Identity & RBAC ---------------------------------------------------------
create table profiles (
  id          uuid primary key references auth.users(id) on delete restrict,
  email       text not null,
  first_name  text not null,
  last_name   text not null,
  phone       text,
  avatar_path text,                       -- private Storage object path (signed URLs only)
  status      account_status not null default 'pending',
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create table roles (
  id          smallint generated always as identity primary key,
  code        text not null unique,
  name        text not null,
  description text
);

create table permissions (
  id          smallint generated always as identity primary key,
  code        text not null unique,
  description text not null
);

create table role_permissions (
  role_id       smallint not null references roles(id) on delete cascade,
  permission_id smallint not null references permissions(id) on delete cascade,
  scope         permission_scope not null,
  requires_policy_confirmation boolean not null default false,  -- institutional sign-off flag
  primary key (role_id, permission_id)
);

-- Organisation ------------------------------------------------------------
create table departments (
  id         uuid primary key default gen_random_uuid(),
  code       text not null unique,
  name       text not null,
  is_active  boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- department_id NULL = global assignment. HOD / dept admin = role scoped to a department.
create table user_roles (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null references profiles(id) on delete restrict,
  role_id       smallint not null references roles(id) on delete restrict,
  department_id uuid references departments(id) on delete restrict,
  granted_by    uuid references profiles(id),
  granted_at    timestamptz not null default now()
);

create table programmes (
  id             uuid primary key default gen_random_uuid(),
  department_id  uuid not null references departments(id) on delete restrict,
  code           text not null unique,
  name           text not null,
  duration_years smallint not null,
  max_level      smallint not null,
  is_active      boolean not null default true,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);

create table academic_sessions (
  id         uuid primary key default gen_random_uuid(),
  name       text not null unique,
  start_date date not null,
  end_date   date not null,
  is_active  boolean not null default false,
  created_at timestamptz not null default now()
);

create table semesters (
  id                         uuid primary key default gen_random_uuid(),
  session_id                 uuid not null references academic_sessions(id) on delete restrict,
  name                       text not null,
  sequence                   smallint not null,
  start_date                 date not null,
  end_date                   date not null,
  registration_opens_at      timestamptz,
  registration_closes_at     timestamptz,
  result_submission_deadline timestamptz,
  result_publication_date    timestamptz,
  is_active                  boolean not null default false,
  unique (session_id, sequence)
);

-- People ------------------------------------------------------------------
create table students (
  id              uuid primary key default gen_random_uuid(),
  profile_id      uuid not null unique references profiles(id) on delete restrict,
  student_number  text not null unique,
  first_name      text not null,
  middle_name     text,
  last_name       text not null,
  gender          gender_type not null default 'undisclosed',
  date_of_birth   date not null,
  phone           text,
  address         text,
  department_id   uuid not null references departments(id) on delete restrict,
  programme_id    uuid not null references programmes(id) on delete restrict,
  level           smallint not null,
  admission_year  smallint not null,
  academic_status student_status not null default 'active',
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

create table lecturers (
  id                uuid primary key default gen_random_uuid(),
  profile_id        uuid not null unique references profiles(id) on delete restrict,
  staff_number      text not null unique,
  title             text,
  department_id     uuid not null references departments(id) on delete restrict,
  employment_status employment_status not null default 'active',
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);

-- Courses -----------------------------------------------------------------
create table courses (
  id              uuid primary key default gen_random_uuid(),
  code            text not null unique,
  title           text not null,
  credit_units    numeric(3,1) not null,
  department_id   uuid not null references departments(id) on delete restrict,
  level           smallint not null,
  semester_number smallint not null,
  course_type     course_type not null default 'compulsory',
  is_active       boolean not null default true,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

-- Not in the original table list but required for "assign programmes to courses".
create table course_programmes (
  course_id    uuid not null references courses(id) on delete restrict,
  programme_id uuid not null references programmes(id) on delete restrict,
  primary key (course_id, programme_id)
);

create table course_prerequisites (
  course_id        uuid not null references courses(id) on delete restrict,
  prerequisite_id  uuid not null references courses(id) on delete restrict,
  primary key (course_id, prerequisite_id)
);

create table lecturer_courses (
  id          uuid primary key default gen_random_uuid(),
  lecturer_id uuid not null references lecturers(id) on delete restrict,
  course_id   uuid not null references courses(id) on delete restrict,
  semester_id uuid not null references semesters(id) on delete restrict,
  assigned_by uuid references profiles(id),
  assigned_at timestamptz not null default now(),
  unique (lecturer_id, course_id, semester_id)
);

-- Registration ------------------------------------------------------------
create table course_registrations (
  id             uuid primary key default gen_random_uuid(),
  student_id     uuid not null references students(id) on delete restrict,
  semester_id    uuid not null references semesters(id) on delete restrict,
  status         registration_status not null default 'draft',
  total_credits  numeric(4,1) not null default 0,
  submitted_at   timestamptz,
  reviewed_by    uuid references profiles(id),
  reviewed_at    timestamptz,
  review_comment text,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  unique (student_id, semester_id)
);

create table registration_items (
  id              uuid primary key default gen_random_uuid(),
  registration_id uuid not null references course_registrations(id) on delete restrict,
  course_id       uuid not null references courses(id) on delete restrict,
  credit_units    numeric(3,1) not null,   -- snapshot: preserves history if course changes
  unique (registration_id, course_id)
);

-- Grading & results -------------------------------------------------------
create table grading_scales (
  id         uuid primary key default gen_random_uuid(),
  name       text not null unique,
  is_active  boolean not null default false,
  requires_policy_confirmation boolean not null default true,
  created_at timestamptz not null default now()
);

create table grading_rules (
  id          uuid primary key default gen_random_uuid(),
  scale_id    uuid not null references grading_scales(id) on delete restrict,
  letter      text not null,
  min_score   numeric(5,2) not null,
  max_score   numeric(5,2) not null,
  grade_point numeric(3,2) not null,
  is_pass     boolean not null,
  unique (scale_id, letter)
);

create table results (
  id                   uuid primary key default gen_random_uuid(),
  registration_item_id uuid not null unique references registration_items(id) on delete restrict,
  student_id           uuid not null references students(id) on delete restrict,
  course_id            uuid not null references courses(id) on delete restrict,
  semester_id          uuid not null references semesters(id) on delete restrict,
  scale_id             uuid references grading_scales(id) on delete restrict, -- scale frozen at submission
  ca_score             numeric(5,2),
  exam_score           numeric(5,2),
  total_score          numeric(5,2) generated always as (coalesce(ca_score,0) + coalesce(exam_score,0)) stored,
  grade                text,
  grade_point          numeric(3,2),
  status               result_status not null default 'draft',
  entered_by           uuid references profiles(id),
  submitted_at         timestamptz,
  published_at         timestamptz,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),
  unique (student_id, course_id, semester_id)
);

create table result_approvals (
  id         uuid primary key default gen_random_uuid(),
  result_id  uuid not null references results(id) on delete restrict,
  action     text not null check (action in ('submitted','approved','rejected','published')),
  actor_id   uuid not null references profiles(id),
  comment    text,
  created_at timestamptz not null default now()
);

create table result_amendments (
  id           uuid primary key default gen_random_uuid(),
  result_id    uuid not null references results(id) on delete restrict,
  old_ca       numeric(5,2), old_exam numeric(5,2), old_grade text,
  new_ca       numeric(5,2), new_exam numeric(5,2), new_grade text,
  reason       text not null check (length(btrim(reason)) >= 10),
  requested_by uuid not null references profiles(id),
  authorised_by uuid not null references profiles(id),
  created_at   timestamptz not null default now()
);

-- Communication, audit, settings -----------------------------------------
create table announcements (
  id            uuid primary key default gen_random_uuid(),
  title         text not null,
  body          text not null,
  status        announcement_status not null default 'draft',
  department_id uuid references departments(id) on delete restrict,   -- NULL = all
  programme_id  uuid references programmes(id) on delete restrict,
  level         smallint,
  publish_at    timestamptz,
  expires_at    timestamptz,
  created_by    uuid not null references profiles(id),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

create table notifications (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references profiles(id) on delete cascade,
  category   notification_category not null,
  title      text not null,
  body       text,
  link       text,
  read_at    timestamptz,
  created_at timestamptz not null default now()
);

create table audit_logs (
  id           bigint generated always as identity primary key,
  actor_id     uuid,                       -- no FK: log must survive account changes
  action       text not null,
  entity_table text not null,
  entity_id    text,
  metadata     jsonb not null default '{}',
  reason       text,
  created_at   timestamptz not null default now()
);

create table system_settings (
  key         text primary key,
  value       jsonb,                       -- NULL = not yet configured
  description text,
  requires_policy_confirmation boolean not null default true,
  updated_by  uuid references profiles(id),
  updated_at  timestamptz not null default now()
);

-- Deny-by-default: enable RLS everywhere now; policies arrive in Phase 2 (006+).
do $$ declare t text; begin
  for t in select tablename from pg_tables where schemaname = 'public' loop
    execute format('alter table public.%I enable row level security', t);
  end loop;
end $$;


-- =====================================================================
-- 002_constraints.sql
-- =====================================================================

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


-- =====================================================================
-- 003_indexes.sql
-- =====================================================================

-- CampusFlow 003: indexes (FKs and RLS predicate columns).
create index on user_roles (user_id);
create index on user_roles (role_id, department_id);
create index on programmes (department_id);
create index on semesters (session_id);
create index on students (department_id, programme_id, level);
create index on students (academic_status);
create index on students (lower(last_name), lower(first_name));
create index on lecturers (department_id);
create index on courses (department_id, level, semester_number);
create index on course_programmes (programme_id);
create index on course_prerequisites (prerequisite_id);
create index on lecturer_courses (course_id, semester_id);
create index on lecturer_courses (lecturer_id);
create index on course_registrations (semester_id, status);
create index on registration_items (course_id);
create index on grading_rules (scale_id, min_score);
create index on results (course_id, semester_id, status);
create index on results (student_id, status);
create index on result_approvals (result_id);
create index on result_amendments (result_id);
create index on announcements (status, publish_at);
create index on announcements (department_id, programme_id, level);
create index on notifications (user_id, created_at desc) where read_at is null;
create index on notifications (user_id, created_at desc);
create index on audit_logs (entity_table, entity_id);
create index on audit_logs (actor_id, created_at desc);
create index on audit_logs (created_at desc);


-- =====================================================================
-- 004_functions_triggers.sql
-- =====================================================================

-- CampusFlow 004: helpers, audit, integrity triggers.
-- Every SECURITY DEFINER function pins search_path to '' and schema-qualifies all objects.

create or replace function public.touch_updated_at() returns trigger
language plpgsql set search_path = '' as $$
begin new.updated_at := now(); return new; end $$;

do $$ declare t text; begin
  foreach t in array array['profiles','departments','programmes','students','lecturers','courses','course_registrations','results','announcements'] loop
    execute format('create trigger trg_touch before update on public.%I for each row execute function public.touch_updated_at()', t);
  end loop;
end $$;

-- Authorisation helper. p_department NULL => caller must hold the permission at global scope.
-- Phase 2 RLS policies call this; client code never decides authorisation.
create or replace function public.has_permission(p_code text, p_department uuid default null)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1
    from public.user_roles ur
    join public.profiles pr        on pr.id = ur.user_id and pr.status = 'active'
    join public.role_permissions rp on rp.role_id = ur.role_id
    join public.permissions p       on p.id = rp.permission_id and p.code = p_code
    where ur.user_id = (select auth.uid())
      and (
        (rp.scope = 'global' and ur.department_id is null)
        or (rp.scope = 'department' and p_department is not null and ur.department_id = p_department)
      )
  );
$$;

create or replace function public.current_student_id() returns uuid
language sql stable security definer set search_path = '' as $$
  select s.id from public.students s join public.profiles p on p.id = s.profile_id
  where s.profile_id = (select auth.uid()) and p.status = 'active';
$$;

create or replace function public.current_lecturer_id() returns uuid
language sql stable security definer set search_path = '' as $$
  select l.id from public.lecturers l join public.profiles p on p.id = l.profile_id
  where l.profile_id = (select auth.uid()) and p.status = 'active' and l.employment_status = 'active';
$$;

create or replace function public.setting(p_key text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select value from public.system_settings where key = p_key;
$$;

-- Grade lookup against the ACTIVE scale; raises if policy is not configured (no assumed scale).
create or replace function public.compute_grade(p_total numeric, p_scale uuid)
returns table (letter text, grade_point numeric, is_pass boolean)
language plpgsql stable security definer set search_path = '' as $$
begin
  return query
    select r.letter, r.grade_point, r.is_pass from public.grading_rules r
    where r.scale_id = p_scale and p_total >= r.min_score and p_total <= r.max_score
    order by r.min_score desc limit 1;
  if not found then raise exception 'No grading rule covers score % in scale %', p_total, p_scale using errcode = 'P0002'; end if;
end $$;

-- Audit ------------------------------------------------------------------
create or replace function public.audit_row_change() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_new jsonb := case when tg_op <> 'DELETE' then to_jsonb(new) end;
        v_old jsonb := case when tg_op <> 'INSERT' then to_jsonb(old) end;
begin
  insert into public.audit_logs (actor_id, action, entity_table, entity_id, metadata)
  values ((select auth.uid()), lower(tg_op), tg_table_name,
          coalesce(v_new->>'id', v_old->>'id', v_new->>'key', v_old->>'key'),
          jsonb_build_object('old', v_old, 'new', v_new));
  return coalesce(new, old);
end $$;

do $$ declare t text; begin
  foreach t in array array['user_roles','role_permissions','departments','programmes','academic_sessions','semesters',
    'students','lecturers','courses','lecturer_courses','course_registrations','grading_scales','grading_rules',
    'results','result_approvals','result_amendments','system_settings'] loop
    execute format('create trigger trg_audit after insert or update or delete on public.%I for each row execute function public.audit_row_change()', t);
  end loop;
end $$;

-- audit_logs is append-only: block mutation even for privileged roles, and remove API access.
create or replace function public.block_audit_mutation() returns trigger
language plpgsql set search_path = '' as $$
begin raise exception 'audit_logs is append-only' using errcode = '42501'; end $$;
create trigger trg_audit_immutable before update or delete on public.audit_logs
  for each row execute function public.block_audit_mutation();
revoke all on public.audit_logs from anon, authenticated;
-- Phase 2 grants SELECT to authenticated behind an RLS policy requiring audit.view.

-- Integrity ---------------------------------------------------------------
-- Programme must belong to the student's department; level within programme range.
create or replace function public.check_student_consistency() returns trigger
language plpgsql set search_path = '' as $$
declare p record;
begin
  select department_id, max_level into p from public.programmes where id = new.programme_id;
  if p.department_id <> new.department_id then raise exception 'Programme does not belong to department'; end if;
  if new.level > p.max_level then raise exception 'Level exceeds programme maximum'; end if;
  return new;
end $$;
create trigger trg_student_consistency before insert or update of department_id, programme_id, level on public.students
  for each row execute function public.check_student_consistency();

-- Prerequisite graph must stay acyclic.
create or replace function public.check_prereq_cycle() returns trigger
language plpgsql set search_path = '' as $$
begin
  if exists (
    with recursive chain(id) as (
      select new.prerequisite_id
      union
      select cp.prerequisite_id from public.course_prerequisites cp join chain c on cp.course_id = c.id
    ) select 1 from chain where id = new.course_id) then
    raise exception 'Circular prerequisite detected';
  end if;
  return new;
end $$;
create trigger trg_prereq_cycle before insert or update on public.course_prerequisites
  for each row execute function public.check_prereq_cycle();

-- Result state machine + immutability. Amendments set a transaction-local flag via the Phase 2 RPC.
create or replace function public.guard_result_update() returns trigger
language plpgsql set search_path = '' as $$
declare v_max_ca jsonb := public.setting('results.max_ca_score');
        v_max_ex jsonb := public.setting('results.max_exam_score');
begin
  if old.status = 'published' and coalesce(current_setting('campusflow.amendment', true),'') <> 'on' then
    raise exception 'Published results are immutable; use the amendment workflow' using errcode = '42501';
  end if;
  if new.status is distinct from old.status and not (
       (old.status, new.status) in (('draft','submitted'),('rejected','draft'),('rejected','submitted'),
                                    ('submitted','approved'),('submitted','rejected'),('approved','published'))
       or coalesce(current_setting('campusflow.amendment', true),'') = 'on') then
    raise exception 'Illegal result transition % -> %', old.status, new.status;
  end if;
  if new.status = 'submitted' and old.status <> 'submitted' then
    if v_max_ca is null or v_max_ex is null then
      raise exception 'Maximum scores are not configured (requires institutional approval)';
    end if;
    if new.ca_score is null or new.exam_score is null then raise exception 'CA and exam scores are required'; end if;
  end if;
  if v_max_ca is not null and new.ca_score   > (v_max_ca #>> '{}')::numeric then raise exception 'CA score exceeds maximum'; end if;
  if v_max_ex is not null and new.exam_score > (v_max_ex #>> '{}')::numeric then raise exception 'Exam score exceeds maximum'; end if;
  return new;
end $$;
create trigger trg_guard_result before update on public.results
  for each row execute function public.guard_result_update();

-- Registration items are frozen once the registration leaves draft.
create or replace function public.guard_registration_items() returns trigger
language plpgsql set search_path = '' as $$
declare s public.registration_status;
begin
  select status into s from public.course_registrations where id = coalesce(new.registration_id, old.registration_id);
  if s <> 'draft' then raise exception 'Registration is not editable in status %', s using errcode = '42501'; end if;
  return coalesce(new, old);
end $$;
create trigger trg_guard_items before insert or update or delete on public.registration_items
  for each row execute function public.guard_registration_items();


-- =====================================================================
-- 005_seed_config.sql
-- =====================================================================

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


-- =====================================================================
-- 006_rls_policies.sql
-- =====================================================================

-- CampusFlow 006: privileges, policy helpers, RLS policies.
-- Model: tables are READ via RLS; sensitive tables are WRITTEN only through SECURITY DEFINER RPCs (007).

-- Privileges --------------------------------------------------------------
revoke all on all tables in schema public from anon, authenticated;
grant select on all tables in schema public to authenticated;
-- Direct writes allowed only on configuration/admin tables (each still gated by a policy below).
grant insert, update on profiles, departments, programmes, academic_sessions, semesters, students, lecturers,
      courses, grading_scales, announcements, system_settings, roles, permissions to authenticated;
grant insert, update, delete on user_roles, role_permissions, course_programmes, course_prerequisites,
      lecturer_courses, grading_rules to authenticated;
-- Notifications: users may only flip read_at on their own rows.
grant update (read_at) on notifications to authenticated;
-- NOT granted (RPC only): course_registrations, registration_items, results, result_approvals,
-- result_amendments, notifications insert, audit_logs writes.

-- Policy helpers (SECURITY DEFINER avoids RLS recursion; search_path pinned) ---
-- Suspended accounts keep a valid JWT until it expires, so every own-row policy must also check account status.
create or replace function public.is_active_account() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profiles where id = (select auth.uid()) and status = 'active') $$;

create or replace function public.course_department(p_course uuid) returns uuid
language sql stable security definer set search_path = '' as $$
  select department_id from public.courses where id = p_course $$;

create or replace function public.student_department(p_student uuid) returns uuid
language sql stable security definer set search_path = '' as $$
  select department_id from public.students where id = p_student $$;

create or replace function public.lecturer_teaches_course(p_course uuid, p_semester uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select public.current_lecturer_id() is not null and exists (
    select 1 from public.lecturer_courses lc
    where lc.lecturer_id = public.current_lecturer_id() and lc.course_id = p_course and lc.semester_id = p_semester) $$;

create or replace function public.lecturer_teaches_student(p_student uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select public.current_lecturer_id() is not null and exists (
    select 1 from public.registration_items ri
    join public.course_registrations cr on cr.id = ri.registration_id
    join public.lecturer_courses lc on lc.course_id = ri.course_id and lc.semester_id = cr.semester_id
    where cr.student_id = p_student and cr.status = 'approved' and lc.lecturer_id = public.current_lecturer_id()) $$;

create or replace function public.lecturer_sees_registration(p_reg uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select public.current_lecturer_id() is not null and exists (
    select 1 from public.registration_items ri
    join public.course_registrations cr on cr.id = ri.registration_id
    join public.lecturer_courses lc on lc.course_id = ri.course_id and lc.semester_id = cr.semester_id
    where cr.id = p_reg and cr.status = 'approved' and lc.lecturer_id = public.current_lecturer_id()) $$;

create or replace function public.announcement_visible(p_dept uuid, p_prog uuid, p_level smallint) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.students s
          where s.id = public.current_student_id()
            and (p_dept is null or s.department_id = p_dept)
            and (p_prog is null or s.programme_id = p_prog)
            and (p_level is null or s.level = p_level))
      or exists (select 1 from public.lecturers l
          where l.id = public.current_lecturer_id() and (p_dept is null or l.department_id = p_dept))
      or exists (select 1 from public.user_roles ur
          where ur.user_id = (select auth.uid()) and public.is_active_account() and (p_dept is null or ur.department_id is null or ur.department_id = p_dept)
            and ur.role_id in (select id from public.roles where code <> 'student')) $$;

-- Policies ----------------------------------------------------------------
-- Identity
create policy profiles_select on profiles for select to authenticated using (
  (id = (select auth.uid()) and is_active_account()) or has_permission('users.manage')
  or exists (select 1 from students s where s.profile_id = profiles.id and has_permission('students.read', s.department_id))
  or exists (select 1 from lecturers l where l.profile_id = profiles.id and has_permission('lecturers.read', l.department_id)));
create policy profiles_update on profiles for update to authenticated
  using (has_permission('users.manage')) with check (has_permission('users.manage'));
create policy profiles_insert on profiles for insert to authenticated with check (has_permission('users.manage'));

create policy roles_select on roles for select to authenticated using (true);
create policy roles_write on roles for all to authenticated using (has_permission('roles.assign')) with check (has_permission('roles.assign'));
create policy perms_select on permissions for select to authenticated using (true);
create policy perms_write on permissions for all to authenticated using (has_permission('roles.assign')) with check (has_permission('roles.assign'));
create policy rp_select on role_permissions for select to authenticated using (true);
create policy rp_write on role_permissions for all to authenticated using (has_permission('roles.assign')) with check (has_permission('roles.assign'));
create policy ur_select on user_roles for select to authenticated using ((user_id = (select auth.uid()) and is_active_account()) or has_permission('roles.assign'));
create policy ur_write on user_roles for all to authenticated using (has_permission('roles.assign')) with check (has_permission('roles.assign'));

-- Reference data: readable by any signed-in user, writable by permission
create policy dept_select on departments for select to authenticated using (true);
create policy dept_write  on departments for all to authenticated using (has_permission('departments.manage')) with check (has_permission('departments.manage'));
create policy prog_select on programmes for select to authenticated using (true);
create policy prog_write  on programmes for all to authenticated using (has_permission('programmes.manage')) with check (has_permission('programmes.manage'));
create policy sess_select on academic_sessions for select to authenticated using (true);
create policy sess_write  on academic_sessions for all to authenticated using (has_permission('sessions.manage')) with check (has_permission('sessions.manage'));
create policy sem_select  on semesters for select to authenticated using (true);
create policy sem_write   on semesters for all to authenticated using (has_permission('sessions.manage')) with check (has_permission('sessions.manage'));
create policy gs_select   on grading_scales for select to authenticated using (true);
create policy gs_write    on grading_scales for all to authenticated using (has_permission('grading.manage')) with check (has_permission('grading.manage'));
create policy gr_select   on grading_rules for select to authenticated using (true);
create policy gr_write    on grading_rules for all to authenticated using (has_permission('grading.manage')) with check (has_permission('grading.manage'));
create policy set_select  on system_settings for select to authenticated using (true);
create policy set_write   on system_settings for all to authenticated using (has_permission('settings.manage')) with check (has_permission('settings.manage'));

-- People
create policy students_select on students for select to authenticated using (
  (profile_id = (select auth.uid()) and is_active_account()) or has_permission('students.read', department_id) or lecturer_teaches_student(id));
create policy students_insert on students for insert to authenticated with check (has_permission('students.manage', department_id));
create policy students_update on students for update to authenticated
  using (has_permission('students.manage', department_id)) with check (has_permission('students.manage', department_id));
create policy lecturers_select on lecturers for select to authenticated using (
  (profile_id = (select auth.uid()) and is_active_account()) or has_permission('lecturers.read', department_id));
create policy lecturers_insert on lecturers for insert to authenticated with check (has_permission('lecturers.manage', department_id));
create policy lecturers_update on lecturers for update to authenticated
  using (has_permission('lecturers.manage', department_id)) with check (has_permission('lecturers.manage', department_id));

-- Courses (catalogue readable; writes scoped to course department)
create policy courses_select on courses for select to authenticated using (true);
create policy courses_insert on courses for insert to authenticated with check (has_permission('courses.manage', department_id));
create policy courses_update on courses for update to authenticated
  using (has_permission('courses.manage', department_id)) with check (has_permission('courses.manage', department_id));
create policy cprog_select on course_programmes for select to authenticated using (true);
create policy cprog_write  on course_programmes for all to authenticated
  using (has_permission('courses.manage', course_department(course_id))) with check (has_permission('courses.manage', course_department(course_id)));
create policy cpre_select on course_prerequisites for select to authenticated using (true);
create policy cpre_write  on course_prerequisites for all to authenticated
  using (has_permission('courses.manage', course_department(course_id))) with check (has_permission('courses.manage', course_department(course_id)));
create policy lc_select on lecturer_courses for select to authenticated using (
  lecturer_id = current_lecturer_id() or has_permission('lecturers.read', course_department(course_id)));
create policy lc_write on lecturer_courses for all to authenticated
  using (has_permission('courses.assign_lecturer', course_department(course_id)))
  with check (has_permission('courses.assign_lecturer', course_department(course_id)));

-- Registration (read-only via API; writes via RPC)
create policy reg_select on course_registrations for select to authenticated using (
  student_id = current_student_id() or has_permission('registrations.read', student_department(student_id))
  or lecturer_sees_registration(id));
create policy ritems_select on registration_items for select to authenticated using (
  exists (select 1 from course_registrations cr where cr.id = registration_id)  -- inherits reg_select
  and (course_id in (select id from courses) ) );

-- Results: students see ONLY their own PUBLISHED rows
create policy results_select on results for select to authenticated using (
  (student_id = current_student_id() and status = 'published')
  or lecturer_teaches_course(course_id, semester_id)
  or has_permission('results.review', course_department(course_id))
  or has_permission('results.publish', course_department(course_id)));
create policy rapp_select on result_approvals for select to authenticated using (
  exists (select 1 from results r where r.id = result_id and r.student_id is distinct from current_student_id()));
create policy ramend_select on result_amendments for select to authenticated using (
  exists (select 1 from results r where r.id = result_id
          and (has_permission('results.amend', course_department(r.course_id)) or has_permission('results.review', course_department(r.course_id)))));

-- Announcements & notifications
create policy ann_select on announcements for select to authenticated using (
  ((status = 'published' and (publish_at is null or publish_at <= now()))
    or (status = 'scheduled' and publish_at <= now()))
  and (expires_at is null or expires_at > now()) and announcement_visible(department_id, programme_id, level)
  or has_permission('announcements.manage', department_id));
create policy ann_insert on announcements for insert to authenticated
  with check (created_by = (select auth.uid()) and has_permission('announcements.manage', department_id));
create policy ann_update on announcements for update to authenticated
  using (has_permission('announcements.manage', department_id)) with check (has_permission('announcements.manage', department_id));
create policy notif_select on notifications for select to authenticated using (user_id = (select auth.uid()) and is_active_account());
create policy notif_update on notifications for update to authenticated
  using (user_id = (select auth.uid()) and is_active_account()) with check (user_id = (select auth.uid()) and is_active_account());

-- Audit: read-only, permission-gated; append-only enforced by trigger in 004
create policy audit_select on audit_logs for select to authenticated using (has_permission('audit.view'));


-- =====================================================================
-- 007_rpc_functions.sql
-- =====================================================================

-- CampusFlow 007: transactional business-rule RPCs. All SECURITY DEFINER, search_path pinned, caller re-verified inside.
-- Conventions: SQLSTATE 42501 = not authorised; P0001 = business rule violation (message safe to show).

create or replace function public._notify(p_user uuid, p_cat public.notification_category, p_title text, p_body text default null, p_link text default null)
returns void language sql security definer set search_path = '' as $$
  insert into public.notifications (user_id, category, title, body, link) values (p_user, p_cat, p_title, p_body, p_link) $$;

create or replace function public._setting_num(p_key text) returns numeric
language sql stable security definer set search_path = '' as $$
  select nullif(public.setting(p_key) #>> '{}', '')::numeric $$;

create or replace function public._setting_bool(p_key text) returns boolean
language sql stable security definer set search_path = '' as $$
  select nullif(public.setting(p_key) #>> '{}', '')::boolean $$;

-- Insert-time result guard (the update guard lives in 004).
create or replace function public.guard_result_insert() returns trigger
language plpgsql set search_path = '' as $$
declare v_ca numeric := public._setting_num('results.max_ca_score'); v_ex numeric := public._setting_num('results.max_exam_score');
begin
  if new.status <> 'draft' then raise exception 'Results must be created as draft'; end if;
  if v_ca is not null and new.ca_score   > v_ca then raise exception 'CA score exceeds maximum'; end if;
  if v_ex is not null and new.exam_score > v_ex then raise exception 'Exam score exceeds maximum'; end if;
  return new;
end $$;
create trigger trg_guard_result_ins before insert on public.results for each row execute function public.guard_result_insert();

create or replace function public._has_passed(p_student uuid, p_course uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.results r
    join public.grading_rules gr on gr.scale_id = r.scale_id and gr.letter = r.grade
    where r.student_id = p_student and r.course_id = p_course and r.status = 'published' and gr.is_pass) $$;

create or replace function public._assert_registration_open(p_semester uuid) returns void
language plpgsql stable security definer set search_path = '' as $$
declare s record;
begin
  select registration_opens_at o, registration_closes_at c into s from public.semesters where id = p_semester;
  if not found then raise exception 'Semester not found'; end if;
  if s.o is null or s.c is null then raise exception 'Registration period is not configured'; end if;
  if now() < s.o or now() > s.c then raise exception 'Registration period is closed'; end if;
end $$;

-- Shared registration rule engine. p_final = true applies the submission-only rules (min credits, policy configured).
create or replace function public._validate_registration(p_student uuid, p_semester uuid, p_courses uuid[], p_final boolean)
returns numeric language plpgsql stable security definer set search_path = '' as $$
declare st record; seq smallint; v_total numeric; v_min numeric := public._setting_num('registration.min_credits');
        v_max numeric := public._setting_num('registration.max_credits'); v_bad text;
begin
  select * into st from public.students where id = p_student;
  if st.academic_status <> 'active' then raise exception 'Student account is not active for registration'; end if;
  select sequence into seq from public.semesters where id = p_semester;
  if p_courses is null then p_courses := '{}'; end if;
  if (select count(distinct x) from unnest(p_courses) x) <> cardinality(p_courses) then raise exception 'Duplicate courses selected'; end if;
  if (select count(*) from public.courses where id = any(p_courses) and is_active) <> cardinality(p_courses) then
    raise exception 'One or more courses are unavailable'; end if;
  select string_agg(c.code, ', ') into v_bad from public.courses c
   where c.id = any(p_courses) and (c.level > st.level or c.semester_number <> seq
     or not exists (select 1 from public.course_programmes cp where cp.course_id = c.id and cp.programme_id = st.programme_id));
  if v_bad is not null then raise exception 'Not permitted for your programme, level or semester: %', v_bad; end if;
  select string_agg(distinct pc.code, ', ') into v_bad from public.course_prerequisites cp
    join public.courses pc on pc.id = cp.prerequisite_id
   where cp.course_id = any(p_courses) and not public._has_passed(p_student, cp.prerequisite_id);
  if v_bad is not null then raise exception 'Unmet prerequisites: %', v_bad; end if;
  if coalesce(public._setting_bool('registration.block_completed_courses'), false) then
    select string_agg(c.code, ', ') into v_bad from public.courses c where c.id = any(p_courses) and public._has_passed(p_student, c.id);
    if v_bad is not null then raise exception 'Already completed: %', v_bad; end if;
  end if;
  select coalesce(sum(credit_units), 0) into v_total from public.courses where id = any(p_courses);
  if v_max is not null and v_total > v_max then raise exception 'Credit limit exceeded (% > %)', v_total, v_max; end if;
  if p_final then
    if v_min is null or v_max is null or public._setting_bool('registration.approval_required') is null then
      raise exception 'Registration policy is not configured (requires institutional approval)'; end if;
    if cardinality(p_courses) = 0 then raise exception 'Select at least one course'; end if;
    if v_total < v_min then raise exception 'Below minimum credits (% < %)', v_total, v_min; end if;
  end if;
  return v_total;
end $$;

create or replace function public.get_available_courses(p_semester uuid)
returns table (course_id uuid, code text, title text, credit_units numeric, course_type public.course_type, level smallint,
               lecturers text, prerequisites text, already_passed boolean)
language plpgsql stable security definer set search_path = '' as $$
declare st record; seq smallint;
begin
  select * into st from public.students where id = public.current_student_id();
  if not found then raise exception 'Students only' using errcode = '42501'; end if;
  select sequence into seq from public.semesters where id = p_semester;
  return query
    select c.id, c.code, c.title, c.credit_units, c.course_type, c.level,
      (select string_agg(p.first_name || ' ' || p.last_name, ', ') from public.lecturer_courses lc
         join public.lecturers l on l.id = lc.lecturer_id join public.profiles p on p.id = l.profile_id
        where lc.course_id = c.id and lc.semester_id = p_semester),
      (select string_agg(pc.code, ', ') from public.course_prerequisites cp join public.courses pc on pc.id = cp.prerequisite_id where cp.course_id = c.id),
      public._has_passed(st.id, c.id)
    from public.courses c
    where c.is_active and c.level <= st.level and c.semester_number = seq
      and exists (select 1 from public.course_programmes cp where cp.course_id = c.id and cp.programme_id = st.programme_id)
    order by c.code;
end $$;

create or replace function public.save_registration_draft(p_semester uuid, p_course_ids uuid[]) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_student uuid := public.current_student_id(); v_reg public.course_registrations; v_total numeric;
begin
  if v_student is null then raise exception 'Students only' using errcode = '42501'; end if;
  perform public._assert_registration_open(p_semester);
  insert into public.course_registrations (student_id, semester_id) values (v_student, p_semester) on conflict (student_id, semester_id) do nothing;
  select * into v_reg from public.course_registrations where student_id = v_student and semester_id = p_semester for update;
  if v_reg.status not in ('draft', 'rejected') then raise exception 'Registration is locked (status: %)', v_reg.status; end if;
  v_total := public._validate_registration(v_student, p_semester, p_course_ids, false);
  update public.course_registrations set status = 'draft' where id = v_reg.id;
  delete from public.registration_items where registration_id = v_reg.id;
  insert into public.registration_items (registration_id, course_id, credit_units)
    select v_reg.id, c.id, c.credit_units from public.courses c where c.id = any(coalesce(p_course_ids, '{}'));
  update public.course_registrations set total_credits = v_total where id = v_reg.id;
  return v_reg.id;
end $$;

create or replace function public.submit_registration(p_semester uuid) returns public.registration_status
language plpgsql security definer set search_path = '' as $$
declare v_student uuid := public.current_student_id(); v_reg public.course_registrations; v_total numeric; v_new public.registration_status;
begin
  if v_student is null then raise exception 'Students only' using errcode = '42501'; end if;
  perform public._assert_registration_open(p_semester);
  select * into v_reg from public.course_registrations where student_id = v_student and semester_id = p_semester for update;
  if not found or v_reg.status <> 'draft' then raise exception 'No draft registration to submit'; end if;
  v_total := public._validate_registration(v_student, p_semester,
      array(select course_id from public.registration_items where registration_id = v_reg.id), true);
  v_new := case when public._setting_bool('registration.approval_required') then 'pending_approval' else 'approved' end;
  update public.course_registrations set status = v_new, total_credits = v_total, submitted_at = now() where id = v_reg.id;
  perform public._notify((select profile_id from public.students where id = v_student), 'registration',
    case v_new when 'approved' then 'Registration approved' else 'Registration submitted for approval' end);
  return v_new;
end $$;

create or replace function public.review_registration(p_registration uuid, p_approve boolean, p_comment text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare r public.course_registrations;
begin
  select * into r from public.course_registrations where id = p_registration for update;
  if not found then raise exception 'Registration not found'; end if;
  if not public.has_permission('registrations.review', public.student_department(r.student_id)) then
    raise exception 'Not authorised' using errcode = '42501'; end if;
  if r.status <> 'pending_approval' then raise exception 'Registration is not pending approval'; end if;
  if not p_approve and length(btrim(coalesce(p_comment, ''))) = 0 then raise exception 'A comment is required to reject'; end if;
  update public.course_registrations set status = (case when p_approve then 'approved' else 'rejected' end)::public.registration_status,
    reviewed_by = (select auth.uid()), reviewed_at = now(), review_comment = p_comment where id = r.id;
  perform public._notify((select profile_id from public.students where id = r.student_id), 'registration',
    case when p_approve then 'Registration approved' else 'Registration rejected' end, p_comment);
end $$;

-- Results ---------------------------------------------------------------
create or replace function public.save_scores(p_course uuid, p_semester uuid, p_scores jsonb) returns integer
language plpgsql security definer set search_path = '' as $$
declare e jsonb; v_ri record; v_res public.results; n integer := 0; v_ca numeric; v_ex numeric;
begin
  if not public.lecturer_teaches_course(p_course, p_semester) then raise exception 'Not assigned to this course' using errcode = '42501'; end if;
  for e in select * from jsonb_array_elements(p_scores) loop
    v_ca := nullif(e->>'ca', '')::numeric; v_ex := nullif(e->>'exam', '')::numeric;
    select ri.id, cr.student_id into v_ri from public.registration_items ri
      join public.course_registrations cr on cr.id = ri.registration_id
     where ri.id = (e->>'registration_item_id')::uuid and ri.course_id = p_course and cr.semester_id = p_semester and cr.status = 'approved';
    if not found then raise exception 'Student is not enrolled in this course'; end if;
    select * into v_res from public.results where registration_item_id = v_ri.id for update;
    if not found then
      insert into public.results (registration_item_id, student_id, course_id, semester_id, ca_score, exam_score, entered_by)
        values (v_ri.id, v_ri.student_id, p_course, p_semester, v_ca, v_ex, (select auth.uid()));
    elsif v_res.status in ('draft', 'rejected') then
      update public.results set ca_score = v_ca, exam_score = v_ex, status = 'draft', entered_by = (select auth.uid()) where id = v_res.id;
    else raise exception 'Results already % and cannot be edited', v_res.status;
    end if;
    n := n + 1;
  end loop;
  return n;
end $$;

create or replace function public.submit_results(p_course uuid, p_semester uuid) returns integer
language plpgsql security definer set search_path = '' as $$
declare v_scale uuid; r public.results; g record; n integer := 0; v_deadline timestamptz; v_enrolled integer; v_dept uuid;
begin
  if not public.lecturer_teaches_course(p_course, p_semester) then raise exception 'Not assigned to this course' using errcode = '42501'; end if;
  select result_submission_deadline into v_deadline from public.semesters where id = p_semester;
  if v_deadline is not null and now() > v_deadline then raise exception 'Result submission deadline has passed'; end if;
  select id into v_scale from public.grading_scales where is_active;
  if v_scale is null then raise exception 'No active grading scale (requires institutional configuration)'; end if;
  select count(*) into v_enrolled from public.registration_items ri join public.course_registrations cr on cr.id = ri.registration_id
   where ri.course_id = p_course and cr.semester_id = p_semester and cr.status = 'approved';
  if v_enrolled = 0 or (select count(*) from public.results where course_id = p_course and semester_id = p_semester
        and ca_score is not null and exam_score is not null) <> v_enrolled then
    raise exception 'Scores must be completed for all % enrolled students', v_enrolled; end if;
  for r in select * from public.results where course_id = p_course and semester_id = p_semester and status in ('draft', 'rejected') for update loop
    select * into g from public.compute_grade(r.ca_score + r.exam_score, v_scale);
    update public.results set scale_id = v_scale, grade = g.letter, grade_point = g.grade_point, status = 'submitted', submitted_at = now() where id = r.id;
    insert into public.result_approvals (result_id, action, actor_id) values (r.id, 'submitted', (select auth.uid()));
    n := n + 1;
  end loop;
  if n = 0 then raise exception 'Nothing to submit'; end if;
  v_dept := public.course_department(p_course);
  perform public._notify(ur.user_id, 'results', 'Results submitted for review')
    from public.user_roles ur join public.roles ro on ro.id = ur.role_id and ro.code = 'hod' where ur.department_id = v_dept;
  return n;
end $$;

create or replace function public.review_results(p_course uuid, p_semester uuid, p_approve boolean, p_comment text default null)
returns integer language plpgsql security definer set search_path = '' as $$
declare r public.results; n integer := 0;
begin
  if not public.has_permission('results.review', public.course_department(p_course)) then raise exception 'Not authorised' using errcode = '42501'; end if;
  if not p_approve and length(btrim(coalesce(p_comment, ''))) = 0 then raise exception 'A comment is required to reject'; end if;
  for r in select * from public.results where course_id = p_course and semester_id = p_semester and status = 'submitted' for update loop
    update public.results set status = (case when p_approve then 'approved' else 'rejected' end)::public.result_status where id = r.id;
    insert into public.result_approvals (result_id, action, actor_id, comment)
      values (r.id, case when p_approve then 'approved' else 'rejected' end, (select auth.uid()), p_comment);
    n := n + 1;
  end loop;
  if n = 0 then raise exception 'No submitted results to review'; end if;
  perform public._notify(l.profile_id, 'results', case when p_approve then 'Results approved' else 'Results rejected' end, p_comment)
    from public.lecturer_courses lc join public.lecturers l on l.id = lc.lecturer_id where lc.course_id = p_course and lc.semester_id = p_semester;
  return n;
end $$;

create or replace function public.publish_results(p_course uuid, p_semester uuid) returns integer
language plpgsql security definer set search_path = '' as $$
declare r public.results; n integer := 0; v_pub timestamptz;
begin
  if not public.has_permission('results.publish', public.course_department(p_course)) then raise exception 'Not authorised' using errcode = '42501'; end if;
  select result_publication_date into v_pub from public.semesters where id = p_semester;
  if v_pub is not null and now() < v_pub then raise exception 'Publication date has not been reached'; end if;
  for r in select * from public.results where course_id = p_course and semester_id = p_semester and status = 'approved' for update loop
    update public.results set status = 'published', published_at = now() where id = r.id;
    insert into public.result_approvals (result_id, action, actor_id) values (r.id, 'published', (select auth.uid()));
    perform public._notify((select profile_id from public.students where id = r.student_id), 'results', 'Results published');
    n := n + 1;
  end loop;
  if n = 0 then raise exception 'No approved results to publish'; end if;
  return n;
end $$;

create or replace function public.amend_result(p_result uuid, p_ca numeric, p_exam numeric, p_requested_by uuid, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare r public.results; g record;
begin
  select * into r from public.results where id = p_result for update;
  if not found then raise exception 'Result not found'; end if;
  if not public.has_permission('results.amend', public.course_department(r.course_id)) then raise exception 'Not authorised' using errcode = '42501'; end if;
  if r.status <> 'published' then raise exception 'Only published results are amended here'; end if;
  if p_requested_by is null or p_requested_by = (select auth.uid()) then raise exception 'Requester and authoriser must be different people'; end if;
  if length(btrim(coalesce(p_reason, ''))) < 10 then raise exception 'A reason of at least 10 characters is required'; end if;
  select * into g from public.compute_grade(p_ca + p_exam, r.scale_id);
  perform set_config('campusflow.amendment', 'on', true);
  update public.results set ca_score = p_ca, exam_score = p_exam, grade = g.letter, grade_point = g.grade_point where id = r.id;
  perform set_config('campusflow.amendment', 'off', true);
  insert into public.result_amendments (result_id, old_ca, old_exam, old_grade, new_ca, new_exam, new_grade, reason, requested_by, authorised_by)
    values (r.id, r.ca_score, r.exam_score, r.grade, p_ca, p_exam, g.letter, p_reason, p_requested_by, (select auth.uid()));
  perform public._notify((select profile_id from public.students where id = r.student_id), 'results', 'A published result was amended');
end $$;

create or replace function public.calc_gpa(p_student uuid, p_semester uuid default null)
returns table (gpa numeric, credits numeric) language plpgsql stable security definer set search_path = '' as $$
begin
  if not (p_student = public.current_student_id() or public.has_permission('students.read', public.student_department(p_student))) then
    raise exception 'Not authorised' using errcode = '42501'; end if;
  if public.setting('gpa.calculation_method') #>> '{}' is distinct from 'credit_weighted' then
    raise exception 'GPA method is not configured (supported: credit_weighted)'; end if;
  return query select round(sum(r.grade_point * ri.credit_units) / nullif(sum(ri.credit_units), 0), 2), sum(ri.credit_units)
    from public.results r join public.registration_items ri on ri.id = r.registration_item_id
   where r.student_id = p_student and r.status = 'published' and (p_semester is null or r.semester_id = p_semester);
end $$;

-- Admin helpers ---------------------------------------------------------
-- Convention: boundaries use 2-decimal steps (next.min = prev.max + 0.01), first min = 0, last max = max_ca + max_exam.
create or replace function public.activate_grading_scale(p_scale uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_top numeric := public._setting_num('results.max_ca_score') + public._setting_num('results.max_exam_score'); prev numeric := -0.01; r record;
begin
  if not public.has_permission('grading.manage') then raise exception 'Not authorised' using errcode = '42501'; end if;
  if v_top is null then raise exception 'Maximum scores must be configured first'; end if;
  for r in select * from public.grading_rules where scale_id = p_scale order by min_score loop
    if r.min_score <> prev + 0.01 then raise exception 'Grade boundaries have a gap or overlap at %', r.min_score; end if;
    prev := r.max_score;
  end loop;
  if prev <> v_top then raise exception 'Grade boundaries must end at %', v_top; end if;
  update public.grading_scales set is_active = false where is_active and id <> p_scale;
  update public.grading_scales set is_active = true, requires_policy_confirmation = false where id = p_scale;
end $$;

create or replace function public.set_active_semester(p_semester uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_session uuid;
begin
  if not public.has_permission('sessions.manage') then raise exception 'Not authorised' using errcode = '42501'; end if;
  select session_id into v_session from public.semesters where id = p_semester;
  if v_session is null then raise exception 'Semester not found'; end if;
  update public.semesters set is_active = false where is_active;
  update public.academic_sessions set is_active = false where is_active and id <> v_session;
  update public.academic_sessions set is_active = true where id = v_session;
  update public.semesters set is_active = true where id = p_semester;
end $$;

create or replace function public.update_own_profile(p_phone text, p_address text) returns void
language plpgsql security definer set search_path = '' as $$
declare v uuid := public.current_student_id();
begin
  if v is null then raise exception 'Students only' using errcode = '42501'; end if;
  update public.students set phone = p_phone, address = p_address where id = v;
  update public.profiles set phone = p_phone where id = (select auth.uid());
end $$;

-- Execution privileges: nothing for anon; authenticated may call (each function re-checks the caller).
revoke execute on all functions in schema public from public, anon;
grant  execute on all functions in schema public to authenticated;


-- =====================================================================
-- 008_context_provisioning_storage.sql
-- =====================================================================

-- CampusFlow 008: session context, user provisioning (service-role only), avatar storage.

-- Session context: the ONLY source of role/permission truth for the browser (never localStorage).
create or replace function public.get_my_context() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'user_id', p.id, 'email', p.email, 'first_name', p.first_name, 'last_name', p.last_name,
    'status', p.status, 'avatar_path', p.avatar_path,
    'roles', coalesce((select jsonb_agg(jsonb_build_object('code', r.code, 'department_id', ur.department_id))
                       from public.user_roles ur join public.roles r on r.id = ur.role_id where ur.user_id = p.id), '[]'::jsonb),
    'permissions', coalesce((select jsonb_agg(distinct jsonb_build_object('code', pm.code, 'scope', rp.scope, 'department_id', ur.department_id))
                       from public.user_roles ur join public.role_permissions rp on rp.role_id = ur.role_id
                       join public.permissions pm on pm.id = rp.permission_id where ur.user_id = p.id), '[]'::jsonb),
    'student_id', (select id from public.students where profile_id = p.id),
    'lecturer_id', (select id from public.lecturers where profile_id = p.id))
  from public.profiles p where p.id = (select auth.uid()) $$;

create or replace function public.set_my_avatar(p_path text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_path is not null and split_part(p_path, '/', 1) <> (select auth.uid())::text then
    raise exception 'Invalid avatar path' using errcode = '42501'; end if;
  update public.profiles set avatar_path = p_path where id = (select auth.uid());
end $$;

-- Authorisation for a named user (the service-role path has no auth.uid()).
create or replace function public.has_permission_for(p_user uuid, p_code text, p_department uuid default null)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.user_roles ur
    join public.profiles pr on pr.id = ur.user_id and pr.status = 'active'
    join public.role_permissions rp on rp.role_id = ur.role_id
    join public.permissions p on p.id = rp.permission_id and p.code = p_code
    where ur.user_id = p_user
      and ((rp.scope = 'global' and ur.department_id is null)
        or (rp.scope = 'department' and p_department is not null and ur.department_id = p_department))) $$;

-- Identifier generation. Format comes from settings; unset => refuse (no invented policy).
create table id_counters (key text primary key, last_value integer not null default 0);
alter table id_counters enable row level security;
revoke all on id_counters from anon, authenticated;
insert into system_settings (key, value, description) values
  ('lecturer.id_format', null, 'Lecturer staff number pattern, tokens {YYYY} {SEQ:n}')
  on conflict (key) do nothing;

create or replace function public._next_identifier(p_setting text, p_year int) returns text
language plpgsql security definer set search_path = '' as $$
declare v_fmt text := public.setting(p_setting) #>> '{}'; v_seq int; v_width int; v_out text;
begin
  if v_fmt is null or v_fmt !~ '\{SEQ:[0-9]+\}' then
    raise exception 'Identifier format "%" is not configured (requires institutional approval)', p_setting; end if;
  insert into public.id_counters (key, last_value) values (p_setting || ':' || p_year, 1)
    on conflict (key) do update set last_value = public.id_counters.last_value + 1 returning last_value into v_seq;
  v_width := (regexp_match(v_fmt, '\{SEQ:([0-9]+)\}'))[1]::int;
  v_out := replace(v_fmt, '{YYYY}', p_year::text);
  return regexp_replace(v_out, '\{SEQ:[0-9]+\}', lpad(v_seq::text, v_width, '0'));
end $$;

-- Atomic provisioning of profile + role + student/lecturer row. Called by the create-user Edge Function
-- (service role) AFTER auth.users exists. p_actor is the verified caller; authorisation is decided HERE.
create or replace function public.provision_user(p_user uuid, p_actor uuid, p_payload jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_role text := p_payload->>'role'; v_dept uuid := nullif(p_payload->>'department_id', '')::uuid;
        v_email text; v_num text; s jsonb := coalesce(p_payload->'student', '{}'); l jsonb := coalesce(p_payload->'lecturer', '{}');
        v_year int; v_role_id smallint; v_ok boolean;
begin
  select email into v_email from auth.users where id = p_user;
  if v_email is null then raise exception 'Auth user not found'; end if;
  if v_role not in ('student', 'lecturer', 'dept_admin', 'hod', 'finance_officer', 'system_admin') then raise exception 'Unknown role'; end if;
  v_ok := case v_role
      when 'student'  then public.has_permission_for(p_actor, 'students.manage', v_dept)
      when 'lecturer' then public.has_permission_for(p_actor, 'lecturers.manage', v_dept)
      else public.has_permission_for(p_actor, 'roles.assign') and public.has_permission_for(p_actor, 'users.manage') end;
  if not coalesce(v_ok, false) then
    raise exception 'Not authorised to create this kind of account' using errcode = '42501'; end if;
  if v_role in ('student', 'lecturer', 'dept_admin', 'hod') and v_dept is null then raise exception 'Department is required'; end if;

  insert into public.profiles (id, email, first_name, last_name, phone, status)
    values (p_user, v_email, p_payload->>'first_name', p_payload->>'last_name', nullif(p_payload->>'phone', ''), 'active');
  select id into v_role_id from public.roles where code = v_role;
  insert into public.user_roles (user_id, role_id, department_id, granted_by)
    values (p_user, v_role_id, case when v_role in ('student', 'lecturer', 'dept_admin', 'hod') then v_dept end, p_actor);

  if v_role = 'student' then
    v_year := (s->>'admission_year')::int;
    v_num := public._next_identifier('student.id_format', v_year);
    insert into public.students (profile_id, student_number, first_name, middle_name, last_name, gender, date_of_birth, phone, address,
                                 department_id, programme_id, level, admission_year)
      values (p_user, v_num, p_payload->>'first_name', nullif(s->>'middle_name', ''), p_payload->>'last_name',
              coalesce(nullif(s->>'gender', ''), 'undisclosed')::public.gender_type, (s->>'date_of_birth')::date,
              nullif(p_payload->>'phone', ''), nullif(s->>'address', ''), v_dept, (s->>'programme_id')::uuid, (s->>'level')::smallint, v_year);
  elsif v_role = 'lecturer' then
    v_num := public._next_identifier('lecturer.id_format', extract(year from now())::int);
    insert into public.lecturers (profile_id, staff_number, title, department_id)
      values (p_user, v_num, nullif(l->>'title', ''), v_dept);
  end if;
  return jsonb_build_object('user_id', p_user, 'identifier', v_num);
end $$;

-- Only the service role may provision; browsers can never call this.
revoke execute on function public.provision_user(uuid, uuid, jsonb) from public, anon, authenticated;
revoke execute on function public._next_identifier(text, int) from public, anon, authenticated;
revoke execute on function public.has_permission_for(uuid, text, uuid) from public, anon, authenticated;
grant  execute on function public.provision_user(uuid, uuid, jsonb) to service_role;
grant  execute on function public._next_identifier(text, int) to service_role;
grant  execute on function public.has_permission_for(uuid, text, uuid) to service_role;
revoke execute on function public.get_my_context() from public, anon;
revoke execute on function public.set_my_avatar(text) from public, anon;
grant  execute on function public.get_my_context(), public.set_my_avatar(text) to authenticated;

-- Avatars: private bucket, 2 MB, images only. Path convention: <profile_uuid>/<file>. Access via signed URLs.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('avatars', 'avatars', false, 2097152, array['image/jpeg', 'image/png', 'image/webp'])
  on conflict (id) do update set public = false, file_size_limit = 2097152, allowed_mime_types = excluded.allowed_mime_types;

create policy avatars_own_write on storage.objects for all to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text)
  with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy avatars_staff_read on storage.objects for select to authenticated
  using (bucket_id = 'avatars' and exists (
    select 1 from public.students s where s.profile_id::text = (storage.foldername(name))[1]
      and public.has_permission('students.read', s.department_id)));


-- =====================================================================
-- 009_admin_rpcs.sql
-- =====================================================================

-- CampusFlow 009: admin RPCs used by the Students and Users modules.

-- Edit a student record and keep the linked profile in sync, atomically. Department changes are intentionally excluded
-- (moving a student across departments needs both departments' authority; add a dedicated workflow if required).
create or replace function public.update_student(p_id uuid, p_fields jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare s public.students; k text;
        v_allowed text[] := array['first_name','middle_name','last_name','gender','date_of_birth','phone','address','programme_id','level','academic_status'];
begin
  select * into s from public.students where id = p_id for update;
  if not found then raise exception 'Student not found'; end if;
  if not public.has_permission('students.manage', s.department_id) then raise exception 'Not authorised' using errcode = '42501'; end if;
  for k in select jsonb_object_keys(p_fields) loop
    if k <> all (v_allowed) then raise exception 'Field % cannot be changed here', k; end if;
  end loop;
  if p_fields ? 'first_name' and length(btrim(p_fields->>'first_name')) = 0 then raise exception 'First name is required'; end if;
  if p_fields ? 'last_name'  and length(btrim(p_fields->>'last_name'))  = 0 then raise exception 'Last name is required'; end if;
  update public.students set
    first_name      = case when p_fields ? 'first_name' then btrim(p_fields->>'first_name') else first_name end,
    middle_name     = case when p_fields ? 'middle_name' then nullif(btrim(p_fields->>'middle_name'), '') else middle_name end,
    last_name       = case when p_fields ? 'last_name' then btrim(p_fields->>'last_name') else last_name end,
    gender          = case when p_fields ? 'gender' then (p_fields->>'gender')::public.gender_type else gender end,
    date_of_birth   = case when p_fields ? 'date_of_birth' then (p_fields->>'date_of_birth')::date else date_of_birth end,
    phone           = case when p_fields ? 'phone' then nullif(btrim(p_fields->>'phone'), '') else phone end,
    address         = case when p_fields ? 'address' then nullif(btrim(p_fields->>'address'), '') else address end,
    programme_id    = case when p_fields ? 'programme_id' then (p_fields->>'programme_id')::uuid else programme_id end,
    level           = case when p_fields ? 'level' then (p_fields->>'level')::smallint else level end,
    academic_status = case when p_fields ? 'academic_status' then (p_fields->>'academic_status')::public.student_status else academic_status end
  where id = p_id returning * into s;
  update public.profiles set first_name = s.first_name, last_name = s.last_name, phone = s.phone where id = s.profile_id;
end $$;

-- Activate / suspend an account. Users with users.manage can act on anyone; a department's student managers only on its students.
create or replace function public.set_account_status(p_user uuid, p_status public.account_status) returns void
language plpgsql security definer set search_path = '' as $$
declare v_student_dept uuid; v_ok boolean; v_admins int;
begin
  if p_status = 'pending' then raise exception 'Status can only be set to active or suspended'; end if;
  if p_user = (select auth.uid()) then raise exception 'You cannot change your own account status'; end if;
  select department_id into v_student_dept from public.students where profile_id = p_user;
  v_ok := public.has_permission('users.manage') or (v_student_dept is not null and public.has_permission('students.manage', v_student_dept));
  if not v_ok then raise exception 'Not authorised' using errcode = '42501'; end if;
  if p_status = 'suspended' and exists (select 1 from public.user_roles ur join public.roles r on r.id = ur.role_id and r.code = 'system_admin' where ur.user_id = p_user) then
    select count(*) into v_admins from public.user_roles ur join public.roles r on r.id = ur.role_id and r.code = 'system_admin'
      join public.profiles p on p.id = ur.user_id and p.status = 'active' where ur.user_id <> p_user;
    if v_admins = 0 then raise exception 'Cannot suspend the last active system administrator'; end if;
  end if;
  update public.profiles set status = p_status where id = p_user;
  if not found then raise exception 'Account not found'; end if;
end $$;

revoke execute on function public.update_student(uuid, jsonb), public.set_account_status(uuid, public.account_status) from public, anon;
grant  execute on function public.update_student(uuid, jsonb), public.set_account_status(uuid, public.account_status) to authenticated;


-- =====================================================================
-- 010_config_rules.sql
-- =====================================================================

-- CampusFlow 010: configuration integrity (courses, settings, grading rules, semesters).

-- Atomic course save: fields + programme mapping + prerequisites in one transaction. No delete path exists (history is preserved; use is_active).
create or replace function public.upsert_course(p_id uuid, p_fields jsonb, p_programme_ids uuid[], p_prereq_ids uuid[]) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_dept uuid; v_old public.courses; v_id uuid; k text; n int;
        v_allowed text[] := array['code','title','credit_units','department_id','level','semester_number','course_type','is_active'];
begin
  for k in select jsonb_object_keys(p_fields) loop
    if k <> all (v_allowed) then raise exception 'Field % cannot be set', k; end if;
  end loop;
  if p_id is null then v_dept := (p_fields->>'department_id')::uuid;
  else
    select * into v_old from public.courses where id = p_id for update;
    if not found then raise exception 'Course not found'; end if;
    v_dept := v_old.department_id;
    if p_fields ? 'department_id' and (p_fields->>'department_id')::uuid <> v_dept then raise exception 'A course cannot be moved to another department'; end if;
  end if;
  if v_dept is null or not public.has_permission('courses.manage', v_dept) then raise exception 'Not authorised' using errcode = '42501'; end if;
  if p_fields ? 'code' and length(btrim(p_fields->>'code')) = 0 then raise exception 'Course code is required'; end if;
  if p_fields ? 'title' and length(btrim(p_fields->>'title')) = 0 then raise exception 'Course title is required'; end if;

  begin
    if p_id is null then
      insert into public.courses (code, title, credit_units, department_id, level, semester_number, course_type, is_active)
      values (upper(btrim(p_fields->>'code')), btrim(p_fields->>'title'), (p_fields->>'credit_units')::numeric, v_dept, (p_fields->>'level')::smallint,
              (p_fields->>'semester_number')::smallint, coalesce(p_fields->>'course_type', 'compulsory')::public.course_type, coalesce((p_fields->>'is_active')::boolean, true))
      returning id into v_id;
    else
      v_id := p_id;
      update public.courses set
        code = case when p_fields ? 'code' then upper(btrim(p_fields->>'code')) else code end,
        title = case when p_fields ? 'title' then btrim(p_fields->>'title') else title end,
        credit_units = case when p_fields ? 'credit_units' then (p_fields->>'credit_units')::numeric else credit_units end,
        level = case when p_fields ? 'level' then (p_fields->>'level')::smallint else level end,
        semester_number = case when p_fields ? 'semester_number' then (p_fields->>'semester_number')::smallint else semester_number end,
        course_type = case when p_fields ? 'course_type' then (p_fields->>'course_type')::public.course_type else course_type end,
        is_active = case when p_fields ? 'is_active' then (p_fields->>'is_active')::boolean else is_active end
      where id = v_id;
    end if;
  exception when unique_violation then raise exception 'Course code % already exists', upper(btrim(p_fields->>'code'));
  end;

  if p_programme_ids is not null then
    select count(*) into n from public.programmes where id = any(p_programme_ids);
    if n <> cardinality(p_programme_ids) then raise exception 'One or more programmes do not exist'; end if;
    delete from public.course_programmes where course_id = v_id;
    insert into public.course_programmes select v_id, x from unnest(p_programme_ids) x;
  end if;
  if p_prereq_ids is not null then
    if v_id = any(p_prereq_ids) then raise exception 'A course cannot be its own prerequisite'; end if;
    select count(*) into n from public.courses where id = any(p_prereq_ids);
    if n <> cardinality(p_prereq_ids) then raise exception 'One or more prerequisites do not exist'; end if;
    delete from public.course_prerequisites where course_id = v_id;
    insert into public.course_prerequisites select v_id, x from unnest(p_prereq_ids) x;   -- cycle trigger runs per row
  end if;
  return v_id;
end $$;
revoke execute on function public.upsert_course(uuid, jsonb, uuid[], uuid[]) from public, anon;
grant  execute on function public.upsert_course(uuid, jsonb, uuid[], uuid[]) to authenticated;

-- Settings: typed validation + audit stamp. JSON null == "not configured".
create or replace function public.validate_setting() returns trigger
language plpgsql set search_path = '' as $$
declare v jsonb := new.value; other jsonb;
begin
  if v = 'null'::jsonb then new.value := null; v := null; end if;
  if tg_op = 'UPDATE' then new.updated_at := now(); new.updated_by := coalesce((select auth.uid()), old.updated_by); end if;
  if v is null then return new; end if;
  if new.key in ('registration.min_credits', 'registration.max_credits', 'results.max_ca_score', 'results.max_exam_score') then
    if jsonb_typeof(v) <> 'number' or (v #>> '{}')::numeric < 0 then raise exception 'Setting % must be a non-negative number', new.key; end if;
    if new.key <> 'registration.min_credits' and (v #>> '{}')::numeric = 0 then raise exception 'Setting % must be greater than zero', new.key; end if;
    if new.key = 'registration.min_credits' then other := (select value from public.system_settings where key = 'registration.max_credits');
      if other is not null and (v #>> '{}')::numeric > (other #>> '{}')::numeric then raise exception 'Minimum credits cannot exceed maximum credits'; end if; end if;
    if new.key = 'registration.max_credits' then other := (select value from public.system_settings where key = 'registration.min_credits');
      if other is not null and (v #>> '{}')::numeric < (other #>> '{}')::numeric then raise exception 'Maximum credits cannot be below minimum credits'; end if; end if;
  elsif new.key in ('registration.approval_required', 'registration.block_completed_courses', 'results.lecturer_may_publish') then
    if jsonb_typeof(v) <> 'boolean' then raise exception 'Setting % must be true or false', new.key; end if;
  elsif new.key = 'gpa.calculation_method' then
    if v #>> '{}' is distinct from 'credit_weighted' then raise exception 'Unsupported GPA method (supported: credit_weighted)'; end if;
  elsif new.key in ('student.id_format', 'lecturer.id_format') then
    if jsonb_typeof(v) <> 'string' or (v #>> '{}') !~ '\{SEQ:[0-9]+\}' then raise exception 'Identifier format must be text containing {SEQ:n}, e.g. CF{YYYY}{SEQ:5}'; end if;
  elsif new.key = 'institution.name' then
    if jsonb_typeof(v) <> 'string' or length(btrim(v #>> '{}')) not between 1 and 200 then raise exception 'Institution name must be 1-200 characters'; end if;
  end if;
  return new;
end $$;
create trigger trg_validate_setting before insert or update on public.system_settings for each row execute function public.validate_setting();

-- Grading rules are frozen once their scale is active or has been used by any result (use a new scale instead).
create or replace function public.guard_grading_rules() returns trigger
language plpgsql set search_path = '' as $$
declare s uuid;
begin
  for s in select distinct x from unnest(array[case when tg_op <> 'INSERT' then old.scale_id end, case when tg_op <> 'DELETE' then new.scale_id end]) x where x is not null loop
    if exists (select 1 from public.grading_scales where id = s and is_active) or exists (select 1 from public.results where scale_id = s) then
      raise exception 'Rules of an active or used grading scale cannot be changed; create a new scale instead' using errcode = '42501';
    end if;
  end loop;
  return coalesce(new, old);
end $$;
create trigger trg_guard_grading_rules before insert or update or delete on public.grading_rules for each row execute function public.guard_grading_rules();

-- Semesters must sit inside their academic session.
create or replace function public.check_semester_dates() returns trigger
language plpgsql set search_path = '' as $$
declare s record;
begin
  select start_date, end_date into s from public.academic_sessions where id = new.session_id;
  if new.start_date < s.start_date or new.end_date > s.end_date then raise exception 'Semester dates must fall within the academic session (% to %)', s.start_date, s.end_date; end if;
  return new;
end $$;
create trigger trg_semester_dates before insert or update on public.semesters for each row execute function public.check_semester_dates();


-- =====================================================================
-- 011_assignments.sql
-- =====================================================================

-- CampusFlow 011: lecturer-course assignment and administrative role assignment as validated RPCs.
-- Direct writes are revoked so the business rules below cannot be bypassed through the API.
revoke insert, update, delete on public.lecturer_courses, public.user_roles from authenticated;

create or replace function public.assign_lecturer(p_lecturer uuid, p_course uuid, p_semester uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare lec public.lecturers; c public.courses; v_id uuid;
begin
  select * into c from public.courses where id = p_course;
  if not found then raise exception 'Course not found'; end if;
  if not public.has_permission('courses.assign_lecturer', c.department_id) then raise exception 'Not authorised' using errcode = '42501'; end if;
  select * into lec from public.lecturers where id = p_lecturer;
  if not found then raise exception 'Lecturer not found'; end if;
  if lec.employment_status <> 'active' then raise exception 'Lecturer is not in active employment'; end if;
  if not c.is_active then raise exception 'Course is not active'; end if;
  if not exists (select 1 from public.semesters where id = p_semester) then raise exception 'Semester not found'; end if;
  insert into public.lecturer_courses (lecturer_id, course_id, semester_id, assigned_by)
    values (p_lecturer, p_course, p_semester, (select auth.uid())) on conflict (lecturer_id, course_id, semester_id) do nothing returning id into v_id;
  if v_id is null then raise exception 'This lecturer is already assigned to the course for that semester'; end if;
  perform public._notify(lec.profile_id, 'system', 'New course assignment', c.code || ' ' || c.title);
  return v_id;
end $$;

create or replace function public.unassign_lecturer(p_assignment uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare a public.lecturer_courses;
begin
  select * into a from public.lecturer_courses where id = p_assignment for update;
  if not found then raise exception 'Assignment not found'; end if;
  if not public.has_permission('courses.assign_lecturer', public.course_department(a.course_id)) then raise exception 'Not authorised' using errcode = '42501'; end if;
  if exists (select 1 from public.results where course_id = a.course_id and semester_id = a.semester_id) then
    raise exception 'Results already exist for this course and semester; the assignment can no longer be removed'; end if;
  delete from public.lecturer_courses where id = p_assignment;
end $$;

-- Student/lecturer roles follow the person's record (provisioning); only administrative roles are assigned here.
-- One HOD per department is enforced (institutional policy to confirm; revoke the current HOD first to replace).
create or replace function public.assign_role(p_user uuid, p_role text, p_department uuid default null) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_role smallint; v_id uuid;
begin
  if not public.has_permission('roles.assign') then raise exception 'Not authorised' using errcode = '42501'; end if;
  if p_role not in ('dept_admin', 'hod', 'system_admin') then raise exception 'Unsupported role: only administrative roles can be assigned here'; end if;
  if not exists (select 1 from public.profiles where id = p_user and status = 'active') then raise exception 'The account does not exist or is not active'; end if;
  if p_role = 'system_admin' then p_department := null;
  elsif p_department is null or not exists (select 1 from public.departments where id = p_department and is_active) then raise exception 'An active department is required for this role'; end if;
  select id into v_role from public.roles where code = p_role;
  if p_role = 'hod' and exists (select 1 from public.user_roles where role_id = v_role and department_id = p_department) then
    raise exception 'This department already has a Head of Department; revoke that role first'; end if;
  begin
    insert into public.user_roles (user_id, role_id, department_id, granted_by) values (p_user, v_role, p_department, (select auth.uid())) returning id into v_id;
  exception when unique_violation then raise exception 'The user already holds that role';
  end;
  perform public._notify(p_user, 'system', 'Your access was updated', 'A new role was assigned to your account.');
  return v_id;
end $$;

create or replace function public.revoke_role(p_user_role uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare ur public.user_roles; v_code text; v_other int;
begin
  if not public.has_permission('roles.assign') then raise exception 'Not authorised' using errcode = '42501'; end if;
  select * into ur from public.user_roles where id = p_user_role for update;
  if not found then raise exception 'Role assignment not found'; end if;
  select code into v_code from public.roles where id = ur.role_id;
  if v_code in ('student', 'lecturer') then raise exception 'Student and lecturer roles follow the person''s record and cannot be revoked here'; end if;
  if v_code = 'system_admin' then
    if ur.user_id = (select auth.uid()) then raise exception 'You cannot remove your own administrator role'; end if;
    select count(*) into v_other from public.user_roles x join public.roles r on r.id = x.role_id and r.code = 'system_admin'
      join public.profiles p on p.id = x.user_id and p.status = 'active' where x.id <> ur.id;
    if v_other = 0 then raise exception 'Cannot remove the last active system administrator'; end if;
  end if;
  delete from public.user_roles where id = p_user_role;
end $$;

revoke execute on function public.assign_lecturer(uuid, uuid, uuid), public.unassign_lecturer(uuid), public.assign_role(uuid, text, uuid), public.revoke_role(uuid) from public, anon;
grant  execute on function public.assign_lecturer(uuid, uuid, uuid), public.unassign_lecturer(uuid), public.assign_role(uuid, text, uuid), public.revoke_role(uuid) to authenticated;


-- =====================================================================
-- 012_result_batches.sql
-- =====================================================================

-- CampusFlow 012: per-course/semester result batches for reviewers (HOD / publishers). Drafts are never exposed to reviewers.
create or replace function public.result_batches()
returns table (course_id uuid, course_code text, course_title text, department_id uuid, semester_id uuid, semester_name text, session_name text,
               submitted int, approved int, rejected int, published int, total int)
language sql stable security definer set search_path = '' as $$
  select c.id, c.code, c.title, c.department_id, s.id, s.name, a.name,
         (count(*) filter (where r.status = 'submitted'))::int, (count(*) filter (where r.status = 'approved'))::int,
         (count(*) filter (where r.status = 'rejected'))::int, (count(*) filter (where r.status = 'published'))::int, count(*)::int
  from public.results r
  join public.courses c on c.id = r.course_id
  join public.semesters s on s.id = r.semester_id
  join public.academic_sessions a on a.id = s.session_id
  where r.status <> 'draft'
    and (public.has_permission('results.review', c.department_id) or public.has_permission('results.publish', c.department_id))
  group by c.id, c.code, c.title, c.department_id, s.id, s.name, a.name, s.start_date
  order by s.start_date desc, c.code $$;
revoke execute on function public.result_batches() from public, anon;
grant  execute on function public.result_batches() to authenticated;


-- =====================================================================
-- 013_announcements.sql
-- =====================================================================

-- CampusFlow 013: announcement lifecycle (draft -> scheduled/published -> archived) with audience fan-out to notifications.
revoke insert, update on public.announcements from authenticated;   -- all writes go through the RPCs below
create trigger trg_audit after insert or update or delete on public.announcements for each row execute function public.audit_row_change();

-- Audience mirrors announcement_visible(): students are filtered by department/programme/level; lecturers and staff by department only.
create or replace function public._fan_out_announcement(a public.announcements) returns integer
language plpgsql security definer set search_path = '' as $$
declare n integer;
begin
  insert into public.notifications (user_id, category, title, body, link)
  select distinct u.uid, 'announcement'::public.notification_category, a.title, left(a.body, 200), 'announcements.html'
  from (
    select s.profile_id uid from public.students s join public.profiles p on p.id = s.profile_id and p.status = 'active'
     where s.academic_status = 'active' and (a.department_id is null or s.department_id = a.department_id)
       and (a.programme_id is null or s.programme_id = a.programme_id) and (a.level is null or s.level = a.level)
    union
    select l.profile_id from public.lecturers l join public.profiles p on p.id = l.profile_id and p.status = 'active'
     where l.employment_status = 'active' and (a.department_id is null or l.department_id = a.department_id)
    union
    select ur.user_id from public.user_roles ur join public.roles r on r.id = ur.role_id and r.code <> 'student'
      join public.profiles p on p.id = ur.user_id and p.status = 'active'
     where a.department_id is null or ur.department_id is null or ur.department_id = a.department_id
  ) u;
  get diagnostics n = row_count;
  return n;
end $$;

create or replace function public.save_announcement(p_id uuid, p_fields jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare old public.announcements; v_dept uuid; v_prog uuid; v_level smallint; v_id uuid; k text; v_expires timestamptz;
        v_allowed text[] := array['title', 'body', 'department_id', 'programme_id', 'level', 'expires_at'];
begin
  for k in select jsonb_object_keys(p_fields) loop if k <> all (v_allowed) then raise exception 'Field % cannot be set', k; end if; end loop;
  if p_id is not null then
    select * into old from public.announcements where id = p_id for update;
    if not found then raise exception 'Announcement not found'; end if;
    if old.status not in ('draft', 'scheduled') then raise exception 'Only drafts and scheduled announcements can be edited'; end if;
  end if;
  v_dept  := case when p_fields ? 'department_id' then nullif(p_fields->>'department_id', '')::uuid else old.department_id end;
  v_prog  := case when p_fields ? 'programme_id'  then nullif(p_fields->>'programme_id', '')::uuid  else old.programme_id end;
  v_level := case when p_fields ? 'level' then nullif(p_fields->>'level', '')::smallint else old.level end;
  v_expires := case when p_fields ? 'expires_at' then nullif(p_fields->>'expires_at', '')::timestamptz else old.expires_at end;
  if not public.has_permission('announcements.manage', v_dept) then raise exception 'Not authorised' using errcode = '42501'; end if;
  if p_id is not null and not public.has_permission('announcements.manage', old.department_id) then raise exception 'Not authorised' using errcode = '42501'; end if;
  if v_prog is not null then
    if v_dept is null then raise exception 'Choose a department when targeting a programme'; end if;
    if not exists (select 1 from public.programmes where id = v_prog and department_id = v_dept) then raise exception 'The programme does not belong to that department'; end if;
  end if;
  if v_level is not null and v_level not between 1 and 10 then raise exception 'Level must be between 1 and 10'; end if;
  if p_fields ? 'title' and length(btrim(p_fields->>'title')) = 0 then raise exception 'Title is required'; end if;
  if p_fields ? 'body' and length(btrim(p_fields->>'body')) = 0 then raise exception 'Message is required'; end if;
  if v_expires is not null and v_expires <= now() then raise exception 'The expiry must be in the future'; end if;
  if p_id is null then
    insert into public.announcements (title, body, department_id, programme_id, level, expires_at, created_by)
      values (btrim(p_fields->>'title'), btrim(p_fields->>'body'), v_dept, v_prog, v_level, v_expires, (select auth.uid())) returning id into v_id;
  else
    v_id := p_id;
    update public.announcements set title = coalesce(btrim(p_fields->>'title'), title), body = coalesce(btrim(p_fields->>'body'), body),
      department_id = v_dept, programme_id = v_prog, level = v_level, expires_at = v_expires where id = v_id;
  end if;
  return v_id;
end $$;

-- p_publish_at null/past = publish now; future = schedule (released by release_due_announcements()).
create or replace function public.publish_announcement(p_id uuid, p_publish_at timestamptz default null) returns public.announcement_status
language plpgsql security definer set search_path = '' as $$
declare a public.announcements; v_new public.announcement_status;
begin
  select * into a from public.announcements where id = p_id for update;
  if not found then raise exception 'Announcement not found'; end if;
  if not public.has_permission('announcements.manage', a.department_id) then raise exception 'Not authorised' using errcode = '42501'; end if;
  if a.status not in ('draft', 'scheduled') then raise exception 'Only drafts and scheduled announcements can be published'; end if;
  if a.expires_at is not null and a.expires_at <= coalesce(p_publish_at, now()) then raise exception 'The announcement would expire before it is published'; end if;
  if p_publish_at is null or p_publish_at <= now() then
    update public.announcements set status = 'published', publish_at = now() where id = p_id returning * into a;
    perform public._fan_out_announcement(a); v_new := 'published';
  else
    update public.announcements set status = 'scheduled', publish_at = p_publish_at where id = p_id; v_new := 'scheduled';
  end if;
  return v_new;
end $$;

create or replace function public.archive_announcement(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare a public.announcements;
begin
  select * into a from public.announcements where id = p_id for update;
  if not found then raise exception 'Announcement not found'; end if;
  if not public.has_permission('announcements.manage', a.department_id) then raise exception 'Not authorised' using errcode = '42501'; end if;
  if a.status = 'archived' then raise exception 'Already archived'; end if;
  update public.announcements set status = 'archived' where id = p_id;
end $$;

-- Idempotent and safe for any signed-in user to call; production should also schedule it (pg_cron, every minute).
create or replace function public.release_due_announcements() returns integer
language plpgsql security definer set search_path = '' as $$
declare a public.announcements; n integer := 0;
begin
  for a in select * from public.announcements where status = 'scheduled' and publish_at <= now() for update skip locked loop
    update public.announcements set status = 'published' where id = a.id returning * into a;
    perform public._fan_out_announcement(a); n := n + 1;
  end loop;
  return n;
end $$;

revoke execute on function public._fan_out_announcement(public.announcements) from public, anon, authenticated;
revoke execute on function public.save_announcement(uuid, jsonb), public.publish_announcement(uuid, timestamptz), public.archive_announcement(uuid), public.release_due_announcements() from public, anon;
grant  execute on function public.save_announcement(uuid, jsonb), public.publish_announcement(uuid, timestamptz), public.archive_announcement(uuid), public.release_due_announcements() to authenticated;


-- =====================================================================
-- 014_reports.sql
-- =====================================================================

-- CampusFlow 014: scoped reporting RPCs. Every row is filtered with has_permission('reports.view', <department>), so
-- system admins see everything, department admins/HODs only their department, and everyone else gets zero rows.
-- Aggregates are small (grouped); the client paginates, sorts and exports them.

create or replace function public.report_population(p_department uuid default null, p_programme uuid default null, p_level smallint default null, p_status public.student_status default null)
returns table (department text, programme text, level smallint, status public.student_status, students int)
language sql stable security definer set search_path = '' as $$
  select d.name, p.name, s.level, s.academic_status, count(*)::int
  from public.students s join public.departments d on d.id = s.department_id join public.programmes p on p.id = s.programme_id
  where (p_department is null or s.department_id = p_department) and (p_programme is null or s.programme_id = p_programme)
    and (p_level is null or s.level = p_level) and (p_status is null or s.academic_status = p_status)
    and public.has_permission('reports.view', s.department_id)
  group by d.name, p.name, s.level, s.academic_status order by d.name, p.name, s.level, s.academic_status $$;

create or replace function public.report_registrations(p_semester uuid default null, p_department uuid default null, p_programme uuid default null, p_level smallint default null,
                                                         p_from timestamptz default null, p_to timestamptz default null)
returns table (department text, programme text, level smallint, status public.registration_status, registrations int, total_credits numeric, avg_credits numeric)
language sql stable security definer set search_path = '' as $$
  select d.name, p.name, s.level, cr.status, count(*)::int, sum(cr.total_credits), round(avg(cr.total_credits), 1)
  from public.course_registrations cr join public.students s on s.id = cr.student_id
    join public.departments d on d.id = s.department_id join public.programmes p on p.id = s.programme_id
  where (p_semester is null or cr.semester_id = p_semester) and (p_department is null or s.department_id = p_department) and (p_programme is null or s.programme_id = p_programme)
    and (p_level is null or s.level = p_level) and (p_from is null or coalesce(cr.submitted_at, cr.created_at) >= p_from) and (p_to is null or coalesce(cr.submitted_at, cr.created_at) <= p_to)
    and public.has_permission('reports.view', s.department_id)
  group by d.name, p.name, s.level, cr.status order by d.name, p.name, s.level, cr.status $$;

create or replace function public.report_lecturer_assignments(p_semester uuid default null, p_department uuid default null)
returns table (lecturer text, staff_number text, department text, course_code text, course_title text, semester text, session text, enrolled int)
language sql stable security definer set search_path = '' as $$
  select pr.last_name || ', ' || pr.first_name, l.staff_number, d.name, c.code, c.title, sem.name, a.name,
         (select count(*)::int from public.registration_items ri join public.course_registrations cr on cr.id = ri.registration_id
           where ri.course_id = c.id and cr.semester_id = sem.id and cr.status = 'approved')
  from public.lecturer_courses lc join public.lecturers l on l.id = lc.lecturer_id join public.profiles pr on pr.id = l.profile_id
    join public.courses c on c.id = lc.course_id join public.departments d on d.id = c.department_id
    join public.semesters sem on sem.id = lc.semester_id join public.academic_sessions a on a.id = sem.session_id
  where (p_semester is null or lc.semester_id = p_semester) and (p_department is null or c.department_id = p_department)
    and public.has_permission('reports.view', c.department_id)
  order by a.name desc, sem.name, c.code, pr.last_name $$;

create or replace function public.report_course_performance(p_semester uuid default null, p_department uuid default null, p_programme uuid default null, p_level smallint default null)
returns table (department text, course_code text, course_title text, semester text, session text, students int, mean_score numeric, min_score numeric, max_score numeric, pass_rate numeric)
language sql stable security definer set search_path = '' as $$
  select d.name, c.code, c.title, sem.name, a.name, count(*)::int, round(avg(r.total_score), 1), min(r.total_score), max(r.total_score),
         round(100.0 * count(*) filter (where gr.is_pass) / count(*), 1)
  from public.results r join public.courses c on c.id = r.course_id join public.departments d on d.id = c.department_id
    join public.semesters sem on sem.id = r.semester_id join public.academic_sessions a on a.id = sem.session_id join public.students s on s.id = r.student_id
    left join public.grading_rules gr on gr.scale_id = r.scale_id and gr.letter = r.grade
  where r.status = 'published' and (p_semester is null or r.semester_id = p_semester) and (p_department is null or c.department_id = p_department)
    and (p_programme is null or s.programme_id = p_programme) and (p_level is null or s.level = p_level) and public.has_permission('reports.view', c.department_id)
  group by d.name, c.code, c.title, sem.name, a.name, sem.start_date order by sem.start_date desc, c.code $$;

create or replace function public.report_grade_distribution(p_semester uuid default null, p_department uuid default null, p_programme uuid default null, p_level smallint default null)
returns table (grade text, grade_point numeric, students int)
language sql stable security definer set search_path = '' as $$
  select r.grade, r.grade_point, count(*)::int
  from public.results r join public.courses c on c.id = r.course_id join public.students s on s.id = r.student_id
  where r.status = 'published' and (p_semester is null or r.semester_id = p_semester) and (p_department is null or c.department_id = p_department)
    and (p_programme is null or s.programme_id = p_programme) and (p_level is null or s.level = p_level) and public.has_permission('reports.view', c.department_id)
  group by r.grade, r.grade_point order by r.grade_point desc, r.grade $$;

-- True when the caller holds the permission in at least one scope (used to refuse reports outright instead of returning empty shells).
create or replace function public.has_any_permission(p_code text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.user_roles ur join public.profiles pr on pr.id = ur.user_id and pr.status = 'active'
    join public.role_permissions rp on rp.role_id = ur.role_id join public.permissions p on p.id = rp.permission_id and p.code = p_code
    where ur.user_id = (select auth.uid()) and rp.scope in ('global', 'department')) $$;

-- Four equal bands of the maximum grade point of the active scale (no assumed GPA scale). p_semester null = CGPA.
create or replace function public.report_gpa_distribution(p_semester uuid default null, p_department uuid default null, p_programme uuid default null, p_level smallint default null)
returns table (band text, band_min numeric, band_max numeric, students int)
language plpgsql stable security definer set search_path = '' as $$
declare m numeric;
begin
  if not public.has_any_permission('reports.view') then return; end if;
  if public.setting('gpa.calculation_method') #>> '{}' is distinct from 'credit_weighted' then raise exception 'GPA method is not configured (supported: credit_weighted)'; end if;
  select coalesce((select max(gr.grade_point) from public.grading_rules gr join public.grading_scales gs on gs.id = gr.scale_id where gs.is_active),
                  (select max(grade_point) from public.results where status = 'published')) into m;
  if m is null or m <= 0 then return; end if;
  return query
    with g as (
      select r.student_id, sum(r.grade_point * ri.credit_units) / nullif(sum(ri.credit_units), 0) gpa
      from public.results r join public.registration_items ri on ri.id = r.registration_item_id join public.students s on s.id = r.student_id
      where r.status = 'published' and (p_semester is null or r.semester_id = p_semester) and (p_department is null or s.department_id = p_department)
        and (p_programme is null or s.programme_id = p_programme) and (p_level is null or s.level = p_level) and public.has_permission('reports.view', s.department_id)
      group by r.student_id),
    b as (select least(floor(gpa / (m / 4)), 3)::int as i from g where gpa is not null)
    select round(i.n * m / 4, 2)::text || '–' || round((i.n + 1) * m / 4, 2)::text, round(i.n * m / 4, 2), round((i.n + 1) * m / 4, 2), (select count(*)::int from b where b.i = i.n)
    from generate_series(0, 3) as i(n) order by i.n;
end $$;

create or replace function public.report_result_status(p_semester uuid default null, p_department uuid default null)
returns table (department text, course_code text, course_title text, semester text, session text, draft int, submitted int, approved int, rejected int, published int)
language sql stable security definer set search_path = '' as $$
  select d.name, c.code, c.title, sem.name, a.name,
         (count(*) filter (where r.status = 'draft'))::int, (count(*) filter (where r.status = 'submitted'))::int, (count(*) filter (where r.status = 'approved'))::int,
         (count(*) filter (where r.status = 'rejected'))::int, (count(*) filter (where r.status = 'published'))::int
  from public.results r join public.courses c on c.id = r.course_id join public.departments d on d.id = c.department_id
    join public.semesters sem on sem.id = r.semester_id join public.academic_sessions a on a.id = sem.session_id
  where (p_semester is null or r.semester_id = p_semester) and (p_department is null or c.department_id = p_department) and public.has_permission('reports.view', c.department_id)
  group by d.name, c.code, c.title, sem.name, a.name, sem.start_date order by sem.start_date desc, c.code $$;

revoke execute on function public.report_population(uuid, uuid, smallint, public.student_status), public.report_registrations(uuid, uuid, uuid, smallint, timestamptz, timestamptz),
  public.report_lecturer_assignments(uuid, uuid), public.report_course_performance(uuid, uuid, uuid, smallint), public.report_grade_distribution(uuid, uuid, uuid, smallint),
  public.report_gpa_distribution(uuid, uuid, uuid, smallint), public.report_result_status(uuid, uuid) from public, anon;
revoke execute on function public.has_any_permission(text) from public, anon;
grant execute on function public.has_any_permission(text) to authenticated;
grant execute on function public.report_population(uuid, uuid, smallint, public.student_status), public.report_registrations(uuid, uuid, uuid, smallint, timestamptz, timestamptz),
  public.report_lecturer_assignments(uuid, uuid), public.report_course_performance(uuid, uuid, uuid, smallint), public.report_grade_distribution(uuid, uuid, uuid, smallint),
  public.report_gpa_distribution(uuid, uuid, uuid, smallint), public.report_result_status(uuid, uuid) to authenticated;


-- =====================================================================
-- 015_audit_viewer.sql
-- =====================================================================

-- CampusFlow 015: read-only audit viewer queries. Only holders of audit.view may call them; everyone else gets 42501.
-- Search text is LIKE-escaped; paging is capped at 100 rows; `total` is the unpaged match count.
create or replace function public.list_audit_logs(p_search text default null, p_action text default null, p_table text default null,
    p_from timestamptz default null, p_to timestamptz default null, p_limit int default 20, p_offset int default 0)
returns table (id bigint, created_at timestamptz, actor_id uuid, actor_name text, action text, entity_table text, entity_id text, reason text, metadata jsonb, total bigint)
language plpgsql stable security definer set search_path = '' as $$
declare v_like text;
begin
  if not public.has_permission('audit.view') then raise exception 'Not authorised' using errcode = '42501'; end if;
  p_limit := least(greatest(coalesce(p_limit, 20), 1), 100); p_offset := greatest(coalesce(p_offset, 0), 0);
  v_like := case when coalesce(btrim(p_search), '') = '' then null else '%' || replace(replace(replace(btrim(p_search), '\', '\\'), '%', '\%'), '_', '\_') || '%' end;
  return query
    select a.id, a.created_at, a.actor_id, coalesce(nullif(btrim(pr.first_name || ' ' || pr.last_name), ''), 'System'), a.action, a.entity_table, a.entity_id, a.reason, a.metadata, count(*) over ()
    from public.audit_logs a left join public.profiles pr on pr.id = a.actor_id
    where (p_action is null or a.action = p_action) and (p_table is null or a.entity_table = p_table)
      and (p_from is null or a.created_at >= p_from) and (p_to is null or a.created_at <= p_to)
      and (v_like is null or pr.first_name ilike v_like or pr.last_name ilike v_like or pr.email ilike v_like or a.entity_id ilike v_like)
    order by a.created_at desc, a.id desc limit p_limit offset p_offset;
end $$;

create or replace function public.audit_entity_tables() returns table (entity_table text)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.has_permission('audit.view') then raise exception 'Not authorised' using errcode = '42501'; end if;
  return query select distinct a.entity_table from public.audit_logs a order by 1;
end $$;

revoke execute on function public.list_audit_logs(text, text, text, timestamptz, timestamptz, int, int), public.audit_entity_tables() from public, anon;
grant  execute on function public.list_audit_logs(text, text, text, timestamptz, timestamptz, int, int), public.audit_entity_tables() to authenticated;


-- =====================================================================
-- 016_security_hardening.sql
-- =====================================================================

-- CampusFlow 016: hardening from the F1 security review (see documentation/SECURITY.md).

-- 1. Internal helpers must not be callable from the API. (_notify let any user create notifications for any user;
--    _has_passed / _validate_registration disclosed another student's results and eligibility.)
revoke execute on function public._notify(uuid, public.notification_category, text, text, text), public._has_passed(uuid, uuid),
  public._validate_registration(uuid, uuid, uuid[], boolean), public._assert_registration_open(uuid), public._setting_num(text), public._setting_bool(text),
  public.compute_grade(numeric, uuid) from authenticated;
-- Trigger functions created after the blanket revoke in 007, and future functions, are not executable by PUBLIC/anon by default.
revoke execute on all functions in schema public from public, anon;
alter default privileges in schema public revoke execute on functions from public;
alter default privileges in schema public revoke execute on functions from anon;

-- 2. Identity-bearing tables are written only by RPCs (provision_user / update_student / upsert_course). Direct updates would
--    let a department admin repoint students.profile_id at another account.
drop policy if exists students_insert on public.students;      drop policy if exists students_update on public.students;
drop policy if exists lecturers_insert on public.lecturers;
drop policy if exists courses_insert on public.courses;        drop policy if exists courses_update on public.courses;
drop policy if exists cprog_write on public.course_programmes; drop policy if exists cpre_write on public.course_prerequisites;
revoke insert, update on public.students from authenticated;
revoke insert, update on public.lecturers from authenticated;
grant  update (title, employment_status) on public.lecturers to authenticated;        -- the only fields staff edit directly
revoke insert, update on public.courses from authenticated;
revoke insert, update, delete on public.course_programmes, public.course_prerequisites from authenticated;
revoke insert, update on public.roles, public.permissions from authenticated;         -- static catalogues

-- 3. Lecturers see a restricted roster, not full student records (no date of birth, address or phone).
drop policy if exists students_select on public.students;
create policy students_select on public.students for select to authenticated using (
  (profile_id = (select auth.uid()) and is_active_account()) or has_permission('students.read', department_id));
drop function if exists public.lecturer_teaches_student(uuid);

create or replace function public.lecturer_roster(p_course uuid, p_semester uuid)
returns table (item_id uuid, student_id uuid, student_number text, first_name text, last_name text, level smallint)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.lecturer_teaches_course(p_course, p_semester) then raise exception 'Not assigned to this course' using errcode = '42501'; end if;
  return query
    select ri.id, s.id, s.student_number, s.first_name, s.last_name, s.level
    from public.registration_items ri join public.course_registrations cr on cr.id = ri.registration_id join public.students s on s.id = cr.student_id
    where ri.course_id = p_course and cr.semester_id = p_semester and cr.status = 'approved' order by s.last_name, s.first_name;
end $$;

create or replace function public.lecturer_student_count() returns integer
language sql stable security definer set search_path = '' as $$
  select count(distinct cr.student_id)::int
  from public.lecturer_courses lc join public.registration_items ri on ri.course_id = lc.course_id
    join public.course_registrations cr on cr.id = ri.registration_id and cr.semester_id = lc.semester_id and cr.status = 'approved'
  where lc.lecturer_id = public.current_lecturer_id() $$;
revoke execute on function public.lecturer_roster(uuid, uuid), public.lecturer_student_count() from public, anon;
grant  execute on function public.lecturer_roster(uuid, uuid), public.lecturer_student_count() to authenticated;

-- 4. Audit coverage: account status changes (profiles), registration contents and course links; composite keys for tables without an id column.
create or replace function public.audit_row_change() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_new jsonb := case when tg_op <> 'DELETE' then to_jsonb(new) end;
        v_old jsonb := case when tg_op <> 'INSERT' then to_jsonb(old) end; v jsonb := coalesce(v_new, v_old);
begin
  insert into public.audit_logs (actor_id, action, entity_table, entity_id, metadata)
  values ((select auth.uid()), lower(tg_op), tg_table_name,
          coalesce(v->>'id', v->>'key', nullif(concat_ws('/', v->>'course_id', v->>'programme_id', v->>'prerequisite_id'), '')),
          jsonb_build_object('old', v_old, 'new', v_new));
  return coalesce(new, old);
end $$;
do $$ declare t text; begin
  foreach t in array array['profiles', 'registration_items', 'course_programmes', 'course_prerequisites'] loop
    execute format('create trigger trg_audit after insert or update or delete on public.%I for each row execute function public.audit_row_change()', t);
  end loop;
end $$;


-- =====================================================================
-- 017_rls_performance.sql
-- =====================================================================

-- CampusFlow 017: RLS performance. Found by the F1 load test (20k students / 120k results): unfiltered reads of `results` took 14-24 s because
-- policies called has_permission(..., course_department(course_id)) once PER ROW. Permitted departments are now computed once per query
-- (InitPlan via `(select ...)`) and matched with hashed semi-joins. Semantics are unchanged; the full SQL suite is the regression test.

-- Departments where the caller holds a permission: all departments for a global grant, else the departments of scoped grants.
create or replace function public.permitted_departments(p_code text) returns uuid[]
language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(distinct x), '{}'::uuid[]) from (
    select d.id x from public.departments d
     where exists (select 1 from public.user_roles ur join public.profiles pr on pr.id = ur.user_id and pr.status = 'active'
                     join public.role_permissions rp on rp.role_id = ur.role_id join public.permissions p on p.id = rp.permission_id and p.code = p_code
                    where ur.user_id = (select auth.uid()) and rp.scope = 'global' and ur.department_id is null)
    union
    select ur.department_id from public.user_roles ur join public.profiles pr on pr.id = ur.user_id and pr.status = 'active'
      join public.role_permissions rp on rp.role_id = ur.role_id join public.permissions p on p.id = rp.permission_id and p.code = p_code
     where ur.user_id = (select auth.uid()) and rp.scope = 'department' and ur.department_id is not null) t $$;

create or replace function public.permitted_departments_any(p_codes text[]) returns uuid[]
language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(distinct x), '{}'::uuid[]) from unnest(p_codes) c, lateral unnest(public.permitted_departments(c)) x $$;

create or replace function public.students_in_departments(p_code text) returns setof uuid
language sql stable security definer set search_path = '' as $$
  select s.id from public.students s where s.department_id = any((select public.permitted_departments(p_code))::uuid[]) $$;

create or replace function public.my_taught_course_semesters() returns table (course_id uuid, semester_id uuid)
language sql stable security definer set search_path = '' as $$
  select lc.course_id, lc.semester_id from public.lecturer_courses lc where lc.lecturer_id = public.current_lecturer_id() $$;

create or replace function public.lecturer_registration_ids() returns setof uuid
language sql stable security definer set search_path = '' as $$
  select distinct cr.id from public.lecturer_courses lc join public.registration_items ri on ri.course_id = lc.course_id
    join public.course_registrations cr on cr.id = ri.registration_id and cr.semester_id = lc.semester_id and cr.status = 'approved'
   where lc.lecturer_id = public.current_lecturer_id() $$;

revoke execute on function public.permitted_departments(text), public.permitted_departments_any(text[]), public.students_in_departments(text),
  public.my_taught_course_semesters(), public.lecturer_registration_ids() from public, anon;
grant  execute on function public.permitted_departments(text), public.permitted_departments_any(text[]), public.students_in_departments(text),
  public.my_taught_course_semesters(), public.lecturer_registration_ids() to authenticated;

-- Hot-path policies, rewritten set-based.
drop policy if exists students_select on public.students;
create policy students_select on public.students for select to authenticated using (
  (profile_id = (select auth.uid()) and is_active_account()) or department_id = any((select public.permitted_departments('students.read'))::uuid[]));
drop policy if exists lecturers_select on public.lecturers;
create policy lecturers_select on public.lecturers for select to authenticated using (
  (profile_id = (select auth.uid()) and is_active_account()) or department_id = any((select public.permitted_departments('lecturers.read'))::uuid[]));
drop policy if exists reg_select on public.course_registrations;
create policy reg_select on public.course_registrations for select to authenticated using (
  student_id = (select public.current_student_id())
  or student_id in (select public.students_in_departments('registrations.read'))
  or id in (select public.lecturer_registration_ids()));
drop policy if exists ritems_select on public.registration_items;
create policy ritems_select on public.registration_items for select to authenticated using (registration_id in (select id from public.course_registrations));
drop policy if exists results_select on public.results;
create policy results_select on public.results for select to authenticated using (
  (student_id = (select public.current_student_id()) and status = 'published')
  or (course_id, semester_id) in (select t.course_id, t.semester_id from public.my_taught_course_semesters() t)
  or course_id in (select c.id from public.courses c where c.department_id = any((select public.permitted_departments_any(array['results.review', 'results.publish']))::uuid[])));
drop policy if exists rapp_select on public.result_approvals;
create policy rapp_select on public.result_approvals for select to authenticated using (
  result_id in (select r.id from public.results r where r.student_id is distinct from (select public.current_student_id())));

-- Report RPCs: same logic as migration 014, scope check evaluated once instead of per row.
create or replace function public.report_population(p_department uuid default null, p_programme uuid default null, p_level smallint default null, p_status public.student_status default null)
returns table (department text, programme text, level smallint, status public.student_status, students int)
language sql stable security definer set search_path = '' as $$
  select d.name, p.name, s.level, s.academic_status, count(*)::int
  from public.students s join public.departments d on d.id = s.department_id join public.programmes p on p.id = s.programme_id
  where (p_department is null or s.department_id = p_department) and (p_programme is null or s.programme_id = p_programme)
    and (p_level is null or s.level = p_level) and (p_status is null or s.academic_status = p_status)
    and s.department_id = any((select public.permitted_departments('reports.view'))::uuid[])
  group by d.name, p.name, s.level, s.academic_status order by d.name, p.name, s.level, s.academic_status $$;

create or replace function public.report_registrations(p_semester uuid default null, p_department uuid default null, p_programme uuid default null, p_level smallint default null,
                                                         p_from timestamptz default null, p_to timestamptz default null)
returns table (department text, programme text, level smallint, status public.registration_status, registrations int, total_credits numeric, avg_credits numeric)
language sql stable security definer set search_path = '' as $$
  select d.name, p.name, s.level, cr.status, count(*)::int, sum(cr.total_credits), round(avg(cr.total_credits), 1)
  from public.course_registrations cr join public.students s on s.id = cr.student_id
    join public.departments d on d.id = s.department_id join public.programmes p on p.id = s.programme_id
  where (p_semester is null or cr.semester_id = p_semester) and (p_department is null or s.department_id = p_department) and (p_programme is null or s.programme_id = p_programme)
    and (p_level is null or s.level = p_level) and (p_from is null or coalesce(cr.submitted_at, cr.created_at) >= p_from) and (p_to is null or coalesce(cr.submitted_at, cr.created_at) <= p_to)
    and s.department_id = any((select public.permitted_departments('reports.view'))::uuid[])
  group by d.name, p.name, s.level, cr.status order by d.name, p.name, s.level, cr.status $$;

create or replace function public.report_lecturer_assignments(p_semester uuid default null, p_department uuid default null)
returns table (lecturer text, staff_number text, department text, course_code text, course_title text, semester text, session text, enrolled int)
language sql stable security definer set search_path = '' as $$
  select pr.last_name || ', ' || pr.first_name, l.staff_number, d.name, c.code, c.title, sem.name, a.name,
         (select count(*)::int from public.registration_items ri join public.course_registrations cr on cr.id = ri.registration_id
           where ri.course_id = c.id and cr.semester_id = sem.id and cr.status = 'approved')
  from public.lecturer_courses lc join public.lecturers l on l.id = lc.lecturer_id join public.profiles pr on pr.id = l.profile_id
    join public.courses c on c.id = lc.course_id join public.departments d on d.id = c.department_id
    join public.semesters sem on sem.id = lc.semester_id join public.academic_sessions a on a.id = sem.session_id
  where (p_semester is null or lc.semester_id = p_semester) and (p_department is null or c.department_id = p_department)
    and c.department_id = any((select public.permitted_departments('reports.view'))::uuid[])
  order by a.name desc, sem.name, c.code, pr.last_name $$;

create or replace function public.report_course_performance(p_semester uuid default null, p_department uuid default null, p_programme uuid default null, p_level smallint default null)
returns table (department text, course_code text, course_title text, semester text, session text, students int, mean_score numeric, min_score numeric, max_score numeric, pass_rate numeric)
language sql stable security definer set search_path = '' as $$
  select d.name, c.code, c.title, sem.name, a.name, count(*)::int, round(avg(r.total_score), 1), min(r.total_score), max(r.total_score),
         round(100.0 * count(*) filter (where gr.is_pass) / count(*), 1)
  from public.results r join public.courses c on c.id = r.course_id join public.departments d on d.id = c.department_id
    join public.semesters sem on sem.id = r.semester_id join public.academic_sessions a on a.id = sem.session_id join public.students s on s.id = r.student_id
    left join public.grading_rules gr on gr.scale_id = r.scale_id and gr.letter = r.grade
  where r.status = 'published' and (p_semester is null or r.semester_id = p_semester) and (p_department is null or c.department_id = p_department)
    and (p_programme is null or s.programme_id = p_programme) and (p_level is null or s.level = p_level) and c.department_id = any((select public.permitted_departments('reports.view'))::uuid[])
  group by d.name, c.code, c.title, sem.name, a.name, sem.start_date order by sem.start_date desc, c.code $$;

create or replace function public.report_grade_distribution(p_semester uuid default null, p_department uuid default null, p_programme uuid default null, p_level smallint default null)
returns table (grade text, grade_point numeric, students int)
language sql stable security definer set search_path = '' as $$
  select r.grade, r.grade_point, count(*)::int
  from public.results r join public.courses c on c.id = r.course_id join public.students s on s.id = r.student_id
  where r.status = 'published' and (p_semester is null or r.semester_id = p_semester) and (p_department is null or c.department_id = p_department)
    and (p_programme is null or s.programme_id = p_programme) and (p_level is null or s.level = p_level) and c.department_id = any((select public.permitted_departments('reports.view'))::uuid[])
  group by r.grade, r.grade_point order by r.grade_point desc, r.grade $$;

create or replace function public.report_gpa_distribution(p_semester uuid default null, p_department uuid default null, p_programme uuid default null, p_level smallint default null)
returns table (band text, band_min numeric, band_max numeric, students int)
language plpgsql stable security definer set search_path = '' as $$
declare m numeric;
begin
  if not public.has_any_permission('reports.view') then return; end if;
  if public.setting('gpa.calculation_method') #>> '{}' is distinct from 'credit_weighted' then raise exception 'GPA method is not configured (supported: credit_weighted)'; end if;
  select coalesce((select max(gr.grade_point) from public.grading_rules gr join public.grading_scales gs on gs.id = gr.scale_id where gs.is_active),
                  (select max(grade_point) from public.results where status = 'published')) into m;
  if m is null or m <= 0 then return; end if;
  return query
    with g as (
      select r.student_id, sum(r.grade_point * ri.credit_units) / nullif(sum(ri.credit_units), 0) gpa
      from public.results r join public.registration_items ri on ri.id = r.registration_item_id join public.students s on s.id = r.student_id
      where r.status = 'published' and (p_semester is null or r.semester_id = p_semester) and (p_department is null or s.department_id = p_department)
        and (p_programme is null or s.programme_id = p_programme) and (p_level is null or s.level = p_level) and s.department_id = any((select public.permitted_departments('reports.view'))::uuid[])
      group by r.student_id),
    b as (select least(floor(gpa / (m / 4)), 3)::int as i from g where gpa is not null)
    select round(i.n * m / 4, 2)::text || '–' || round((i.n + 1) * m / 4, 2)::text, round(i.n * m / 4, 2), round((i.n + 1) * m / 4, 2), (select count(*)::int from b where b.i = i.n)
    from generate_series(0, 3) as i(n) order by i.n;
end $$;

create or replace function public.report_result_status(p_semester uuid default null, p_department uuid default null)
returns table (department text, course_code text, course_title text, semester text, session text, draft int, submitted int, approved int, rejected int, published int)
language sql stable security definer set search_path = '' as $$
  select d.name, c.code, c.title, sem.name, a.name,
         (count(*) filter (where r.status = 'draft'))::int, (count(*) filter (where r.status = 'submitted'))::int, (count(*) filter (where r.status = 'approved'))::int,
         (count(*) filter (where r.status = 'rejected'))::int, (count(*) filter (where r.status = 'published'))::int
  from public.results r join public.courses c on c.id = r.course_id join public.departments d on d.id = c.department_id
    join public.semesters sem on sem.id = r.semester_id join public.academic_sessions a on a.id = sem.session_id
  where (p_semester is null or r.semester_id = p_semester) and (p_department is null or c.department_id = p_department) and c.department_id = any((select public.permitted_departments('reports.view'))::uuid[])
  group by d.name, c.code, c.title, sem.name, a.name, sem.start_date order by sem.start_date desc, c.code $$;


-- =====================================================================
-- 018_dashboards.sql
-- =====================================================================

-- CampusFlow 018: one scoped RPC per role dashboard (a single round trip each). All aggregation happens in SQL so the dashboards stay fast
-- and every number is limited to what the caller may see (permitted_departments / own records).

create or replace function public._semester_json(p_id uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select (select jsonb_build_object('id', s.id, 'semester', s.name, 'session', a.name, 'starts', s.start_date, 'ends', s.end_date, 'is_active', s.is_active,
            'registration_opens_at', s.registration_opens_at, 'registration_closes_at', s.registration_closes_at,
            'result_submission_deadline', s.result_submission_deadline, 'result_publication_date', s.result_publication_date)
          from public.semesters s join public.academic_sessions a on a.id = s.session_id where s.id = p_id) $$;
create or replace function public._active_semester_json() returns jsonb
language sql stable security definer set search_path = '' as $$ select public._semester_json((select id from public.semesters where is_active limit 1)) $$;
revoke execute on function public._semester_json(uuid) from public, anon, authenticated;
revoke execute on function public._active_semester_json() from public, anon, authenticated;

-- System administrator ----------------------------------------------------------------------------------------------
create or replace function public.dashboard_admin() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.has_permission('users.manage') then raise exception 'Not authorised' using errcode = '42501'; end if;
  return jsonb_build_object(
    'counts', jsonb_build_object('students', (select count(*) from public.students), 'lecturers', (select count(*) from public.lecturers),
      'departments', (select count(*) from public.departments where is_active), 'programmes', (select count(*) from public.programmes where is_active),
      'courses', (select count(*) from public.courses where is_active), 'accounts', (select count(*) from public.profiles)),
    'accounts_by_status', coalesce((select jsonb_object_agg(status, n) from (select status::text, count(*) n from public.profiles group by status) x), '{}'),
    'students_by_status', coalesce((select jsonb_object_agg(status, n) from (select academic_status::text status, count(*) n from public.students group by academic_status) x), '{}'),
    'accounts_by_role', coalesce((select jsonb_object_agg(code, n) from (select r.code, count(distinct ur.user_id) n from public.user_roles ur join public.roles r on r.id = ur.role_id group by r.code) x), '{}'),
    'students_by_department', coalesce((select jsonb_agg(jsonb_build_object('name', name, 'students', n) order by n desc) from (select d.name, count(*) n from public.students s join public.departments d on d.id = s.department_id group by d.name) x), '[]'),
    'semester', public._active_semester_json(),
    'unconfigured_settings', (select count(*) from public.system_settings where value is null),
    'recent_activity', case when public.has_permission('audit.view') then coalesce((select jsonb_agg(x) from (
        select a.created_at, coalesce(nullif(btrim(pr.first_name || ' ' || pr.last_name), ''), 'System') actor, a.action, a.entity_table
        from public.audit_logs a left join public.profiles pr on pr.id = a.actor_id order by a.created_at desc, a.id desc limit 8) x), '[]') else '[]'::jsonb end);
end $$;

-- Department administrator and HOD (scope = departments where the caller holds students.read) -----------------------------------
create or replace function public.dashboard_department() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare deps uuid[] := public.permitted_departments('students.read'); v_sem uuid := (select id from public.semesters where is_active limit 1);
begin
  if not public.has_any_permission('students.read') or cardinality(deps) = 0 then raise exception 'Not authorised' using errcode = '42501'; end if;
  return jsonb_build_object(
    'departments', coalesce((select jsonb_agg(name order by name) from public.departments where id = any(deps)), '[]'),
    'counts', jsonb_build_object('students', (select count(*) from public.students where department_id = any(deps)), 'lecturers', (select count(*) from public.lecturers where department_id = any(deps) and employment_status = 'active'),
      'courses', (select count(*) from public.courses where department_id = any(deps) and is_active), 'programmes', (select count(*) from public.programmes where department_id = any(deps) and is_active)),
    'students_by_level', coalesce((select jsonb_object_agg(level::text, n) from (select level, count(*) n from public.students where department_id = any(deps) group by level order by level) x), '{}'),
    'students_by_programme', coalesce((select jsonb_agg(jsonb_build_object('name', name, 'students', n) order by n desc) from (select p.name, count(*) n from public.students s join public.programmes p on p.id = s.programme_id where s.department_id = any(deps) group by p.name) x), '[]'),
    'registrations', coalesce((select jsonb_object_agg(status, n) from (select cr.status::text status, count(*) n from public.course_registrations cr join public.students s on s.id = cr.student_id
        where s.department_id = any(deps) and (v_sem is null or cr.semester_id = v_sem) group by cr.status) x), '{}'),
    'results', coalesce((select jsonb_object_agg(status, n) from (select r.status::text status, count(*) n from public.results r join public.courses c on c.id = r.course_id
        where c.department_id = any(deps) and (v_sem is null or r.semester_id = v_sem) group by r.status) x), '{}'),
    'performance', (select jsonb_build_object('results', count(*), 'mean', round(avg(r.total_score), 1), 'pass_rate', round(100.0 * count(*) filter (where gr.is_pass) / nullif(count(*), 0), 1))
        from public.results r join public.courses c on c.id = r.course_id left join public.grading_rules gr on gr.scale_id = r.scale_id and gr.letter = r.grade
        where r.status = 'published' and c.department_id = any(deps) and (v_sem is null or r.semester_id = v_sem)),
    'grade_distribution', coalesce((select jsonb_agg(jsonb_build_object('grade', grade, 'results', n) order by gp desc) from (select r.grade, max(r.grade_point) gp, count(*) n from public.results r join public.courses c on c.id = r.course_id
        where r.status = 'published' and c.department_id = any(deps) and (v_sem is null or r.semester_id = v_sem) group by r.grade) x), '[]'),
    'lecturer_activity', coalesce((select jsonb_agg(x) from (
        select pr.first_name || ' ' || pr.last_name lecturer, count(distinct lc.course_id) courses, count(r.id) results, (count(r.id) filter (where r.status <> 'draft')) submitted
        from public.lecturer_courses lc join public.lecturers l on l.id = lc.lecturer_id join public.profiles pr on pr.id = l.profile_id join public.courses c on c.id = lc.course_id
          left join public.results r on r.course_id = lc.course_id and r.semester_id = lc.semester_id
        where c.department_id = any(deps) and (v_sem is null or lc.semester_id = v_sem) group by l.id, pr.first_name, pr.last_name order by 3 desc, 1 limit 8) x), '[]'),
    'recent_registrations', coalesce((select jsonb_agg(x) from (
        select s.first_name || ' ' || s.last_name student, cr.status, cr.updated_at at from public.course_registrations cr join public.students s on s.id = cr.student_id
        where s.department_id = any(deps) and cr.status <> 'draft' order by cr.updated_at desc limit 6) x), '[]'),
    'recent_result_events', coalesce((select jsonb_agg(x) from (
        select c.code course, ra.action, max(ra.created_at) at, count(*) results from public.result_approvals ra join public.results r on r.id = ra.result_id join public.courses c on c.id = r.course_id
        where c.department_id = any(deps) group by c.code, ra.action, date_trunc('hour', ra.created_at) order by max(ra.created_at) desc limit 6) x), '[]'),
    'semester', public._active_semester_json());
end $$;

-- Lecturer ------------------------------------------------------------------------------------------------------------------
create or replace function public.dashboard_lecturer() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_lec uuid := public.current_lecturer_id(); v_sem uuid := (select id from public.semesters where is_active limit 1);
begin
  if v_lec is null then raise exception 'Not authorised' using errcode = '42501'; end if;
  return jsonb_build_object(
    'assignments', coalesce((select jsonb_agg(x order by (x->>'active')::boolean desc, x->>'code') from (
      select jsonb_build_object('course_id', c.id, 'semester_id', s.id, 'code', c.code, 'title', c.title, 'credits', c.credit_units, 'semester', s.name, 'session', a.name, 'active', s.is_active,
        'deadline', s.result_submission_deadline,
        'enrolled', (select count(*) from public.registration_items ri join public.course_registrations cr on cr.id = ri.registration_id where ri.course_id = c.id and cr.semester_id = s.id and cr.status = 'approved'),
        'results', coalesce((select jsonb_object_agg(st, n) from (select r.status::text st, count(*) n from public.results r where r.course_id = c.id and r.semester_id = s.id group by r.status) q), '{}')) x
      from public.lecturer_courses lc join public.courses c on c.id = lc.course_id join public.semesters s on s.id = lc.semester_id join public.academic_sessions a on a.id = s.session_id
      where lc.lecturer_id = v_lec) t), '[]'),
    'recent_events', coalesce((select jsonb_agg(x) from (
      select c.code course, ra.action, max(ra.created_at) at, count(*) results from public.result_approvals ra join public.results r on r.id = ra.result_id join public.courses c on c.id = r.course_id
      where (r.course_id, r.semester_id) in (select lc.course_id, lc.semester_id from public.lecturer_courses lc where lc.lecturer_id = v_lec)
      group by c.code, ra.action, date_trunc('hour', ra.created_at) order by max(ra.created_at) desc limit 6) x), '[]'),
    'students_this_semester', (select count(distinct cr.student_id) from public.lecturer_courses lc join public.registration_items ri on ri.course_id = lc.course_id
        join public.course_registrations cr on cr.id = ri.registration_id and cr.semester_id = lc.semester_id and cr.status = 'approved' where lc.lecturer_id = v_lec and (v_sem is null or lc.semester_id = v_sem)),
    'semester', public._active_semester_json());
end $$;

-- Student ---------------------------------------------------------------------------------------------------------------------
create or replace function public.dashboard_student() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_st uuid := public.current_student_id(); v_sem uuid; v_ok boolean; v_sgpa numeric; v_cgpa numeric; v_cred numeric; s jsonb;
begin
  if v_st is null then raise exception 'Not authorised' using errcode = '42501'; end if;
  -- the active semester, else the most recent semester in which this student registered (e.g. between semesters)
  v_sem := coalesce((select id from public.semesters where is_active limit 1),
    (select cr.semester_id from public.course_registrations cr join public.semesters sm on sm.id = cr.semester_id where cr.student_id = v_st order by sm.start_date desc limit 1));
  v_ok := (public.setting('gpa.calculation_method') #>> '{}') = 'credit_weighted';
  if v_ok then
    select round(sum(r.grade_point * ri.credit_units) / nullif(sum(ri.credit_units), 0), 2), sum(ri.credit_units) into v_cgpa, v_cred from public.results r join public.registration_items ri on ri.id = r.registration_item_id where r.student_id = v_st and r.status = 'published';
    select round(sum(r.grade_point * ri.credit_units) / nullif(sum(ri.credit_units), 0), 2) into v_sgpa from public.results r join public.registration_items ri on ri.id = r.registration_item_id where r.student_id = v_st and r.status = 'published' and r.semester_id = v_sem;
  end if;
  s := public._semester_json(v_sem);
  return jsonb_build_object(
    'profile', (select jsonb_build_object('student_number', st.student_number, 'first_name', st.first_name, 'last_name', st.last_name, 'level', st.level, 'status', st.academic_status, 'department', d.name, 'programme', p.name)
                from public.students st join public.departments d on d.id = st.department_id join public.programmes p on p.id = st.programme_id where st.id = v_st),
    'semester', s,
    'registration', (select jsonb_build_object('status', cr.status, 'total_credits', cr.total_credits, 'review_comment', cr.review_comment, 'courses', coalesce((select jsonb_agg(jsonb_build_object('code', c.code, 'title', c.title, 'credits', ri.credit_units, 'type', c.course_type) order by c.code)
                from public.registration_items ri join public.courses c on c.id = ri.course_id where ri.registration_id = cr.id), '[]'))
                from public.course_registrations cr where cr.student_id = v_st and cr.semester_id = v_sem),
    'gpa', jsonb_build_object('configured', coalesce(v_ok, false), 'semester', v_sgpa, 'cumulative', v_cgpa, 'credits', v_cred),
    'limits', jsonb_build_object('min', public.setting('registration.min_credits'), 'max', public.setting('registration.max_credits')),
    'recent_results', coalesce((select jsonb_agg(x) from (select c.code, c.title, r.total_score total, r.grade, r.grade_point, sem.name semester, r.published_at
        from public.results r join public.courses c on c.id = r.course_id join public.semesters sem on sem.id = r.semester_id where r.student_id = v_st and r.status = 'published' order by r.published_at desc limit 5) x), '[]'),
    'deadlines', coalesce((select jsonb_agg(d order by (d->>'at')::timestamptz) from (
        select jsonb_build_object('label', 'Registration opens', 'at', s->>'registration_opens_at') d where s is not null and s->>'registration_opens_at' is not null and (s->>'registration_opens_at')::timestamptz > now()
        union all select jsonb_build_object('label', 'Registration closes', 'at', s->>'registration_closes_at') where s is not null and s->>'registration_closes_at' is not null and (s->>'registration_closes_at')::timestamptz > now()
        union all select jsonb_build_object('label', 'Results published from', 'at', s->>'result_publication_date') where s is not null and s->>'result_publication_date' is not null and (s->>'result_publication_date')::timestamptz > now()
        union all select jsonb_build_object('label', 'Semester ends', 'at', s->>'ends') where s is not null and s->>'ends' is not null and (s->>'ends')::date >= current_date) q), '[]'));
end $$;

revoke execute on function public.dashboard_admin(), public.dashboard_department(), public.dashboard_lecturer(), public.dashboard_student() from public, anon;
grant  execute on function public.dashboard_admin(), public.dashboard_department(), public.dashboard_lecturer(), public.dashboard_student() to authenticated;

-- =====================================================================
-- 019_finance.sql through 022_no_edge_functions.sql
-- =====================================================================

insert into roles(code,name,description) values ('finance_officer','Finance Officer','Invoices and payments') on conflict (code) do nothing;
insert into permissions(code,description) values ('finance.read','Read financial records'),('finance.manage','Issue invoices and record payments') on conflict (code) do nothing;
insert into role_permissions(role_id,permission_id,scope)
 select r.id,p.id,'global' from roles r, permissions p where r.code in ('finance_officer','system_admin') and p.code like 'finance.%' on conflict do nothing;

create table fee_invoices(
 id uuid primary key default gen_random_uuid(),
 student_id uuid not null references students(id) on delete restrict,
 semester_id uuid not null references semesters(id) on delete restrict,
 description text not null check (length(trim(description))>0),
 amount numeric(14,2) not null check (amount>0),
 discount numeric(14,2) not null default 0 check (discount>=0 and discount<=amount),
 due_date date not null,
 created_by uuid not null references profiles(id),
 created_at timestamptz not null default now());
create table payments(
 id uuid primary key default gen_random_uuid(),
 invoice_id uuid not null references fee_invoices(id) on delete restrict,
 amount numeric(14,2) not null check (amount>0),
 method text not null check (method in ('cash','bank','mobile_money')),
 reference text not null unique,
 recorded_by uuid not null references profiles(id),
 paid_at timestamptz not null default now());
create index on fee_invoices(student_id); create index on payments(invoice_id);

do $$ declare t text; begin foreach t in array array['fee_invoices','payments'] loop
 execute format('alter table public.%I enable row level security',t);
 execute format('revoke all on public.%I from anon, authenticated',t);
 execute format('grant select on public.%I to authenticated',t);
 execute format('create trigger trg_audit after insert or update or delete on public.%I for each row execute function public.audit_row_change()',t);
end loop; end $$;
create policy inv_read on fee_invoices for select to authenticated using (is_active_account() and (student_id=current_student_id() or has_permission('finance.read')));
create policy pay_read on payments for select to authenticated using (is_active_account() and (has_permission('finance.read')
 or exists(select 1 from fee_invoices i where i.id=invoice_id and i.student_id=current_student_id())));

create view fee_statement with (security_invoker=true) as
 select i.id, i.student_id, s.student_number, i.description, i.amount, i.discount, i.due_date, p.paid,
  i.amount-i.discount-p.paid as balance,
  case when i.amount-i.discount-p.paid<=0 then 'Paid' when i.due_date<current_date then 'Overdue'
       when p.paid>0 then 'Partially Paid' else 'Pending' end as status
 from fee_invoices i join students s on s.id=i.student_id
 cross join lateral (select coalesce(sum(amount),0) paid from payments where invoice_id=i.id) p;
revoke all on fee_statement from anon, authenticated; grant select on fee_statement to authenticated;

create function create_invoice(p_student_number text,p_semester uuid,p_description text,p_amount numeric,p_due date,p_discount numeric default 0)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_student uuid; v_id uuid; begin
 if not (public.is_active_account() and public.has_permission('finance.manage')) then raise exception 'Not authorised' using errcode='42501'; end if;
 select id into v_student from public.students where student_number=trim(p_student_number);
 if v_student is null then raise exception 'Student not found'; end if;
 insert into public.fee_invoices(student_id,semester_id,description,amount,discount,due_date,created_by)
  values(v_student,p_semester,p_description,p_amount,p_discount,p_due,auth.uid()) returning id into v_id;
 return v_id; end $$;
create function record_payment(p_invoice uuid,p_amount numeric,p_method text,p_reference text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_due numeric; v_id uuid; begin
 if not (public.is_active_account() and public.has_permission('finance.manage')) then raise exception 'Not authorised' using errcode='42501'; end if;
 select amount-discount into v_due from public.fee_invoices where id=p_invoice for update;
 if v_due is null then raise exception 'Invoice not found'; end if;
 if p_amount > v_due-(select coalesce(sum(amount),0) from public.payments where invoice_id=p_invoice) then raise exception 'Payment exceeds balance'; end if;
 insert into public.payments(invoice_id,amount,method,reference,recorded_by) values(p_invoice,p_amount,p_method,trim(p_reference),auth.uid()) returning id into v_id;
 return v_id; end $$;
revoke all on function create_invoice(text,uuid,text,numeric,date,numeric), record_payment(uuid,numeric,text,text) from public, anon;
grant execute on function create_invoice(text,uuid,text,numeric,date,numeric), record_payment(uuid,numeric,text,text) to authenticated;

alter table public.profiles add column if not exists must_change_password boolean not null default false;
create table if not exists public.login_attempts (id bigint generated always as identity primary key,
 identifier text not null, ip text not null, at timestamptz not null default now());
alter table public.login_attempts enable row level security;
revoke all on public.login_attempts from anon, authenticated;
drop function if exists public.resolve_login_id(text, text);

create or replace function public.is_active_account() returns boolean language sql stable security definer set search_path = '' as $$
 select exists (select 1 from public.profiles where id=(select auth.uid()) and status='active' and not must_change_password) $$;
create or replace function public.my_must_change_password() returns boolean language sql stable security definer set search_path = '' as $$
 select coalesce((select must_change_password from public.profiles where id=(select auth.uid())),false) $$;
create or replace function public.clear_must_change() returns trigger language plpgsql security definer set search_path = '' as $$
begin update public.profiles set must_change_password=false, updated_at=now() where id=new.id; return new; end $$;
drop trigger if exists trg_clear_must_change on auth.users;
create trigger trg_clear_must_change after update of encrypted_password on auth.users
 for each row when (old.encrypted_password is distinct from new.encrypted_password) execute function public.clear_must_change();

create or replace function public.create_account(p_payload jsonb,p_password text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare v_id uuid:=gen_random_uuid(); v_email text:=lower(trim(p_payload->>'email')); v_role text:=p_payload->>'role';
 v_dept uuid:=nullif(p_payload->>'department_id','')::uuid; v_ok boolean; v_result jsonb; begin
 v_ok:=case v_role when 'student' then public.has_permission('students.manage',v_dept)
   when 'lecturer' then public.has_permission('lecturers.manage',v_dept)
   else public.has_permission('roles.assign') and public.has_permission('users.manage') end;
 if not coalesce(public.is_active_account() and v_ok,false) then raise exception 'You are not allowed to create this kind of account'; end if;
 if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]{2,}$' or length(coalesce(p_password,''))<10 then raise exception 'A valid email and password are required'; end if;
 if exists(select 1 from auth.users where lower(email)=v_email) then raise exception 'An account with this email already exists'; end if;
 insert into auth.users(instance_id,id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data,created_at,updated_at,confirmation_token,recovery_token,email_change,email_change_token_new)
 values('00000000-0000-0000-0000-000000000000',v_id,'authenticated','authenticated',v_email,extensions.crypt(p_password,extensions.gen_salt('bf',10)),now(),'{"provider":"email","providers":["email"]}','{}',now(),now(),'','','','');
 insert into auth.identities(user_id,provider_id,provider,identity_data,created_at,updated_at)
 values(v_id,v_id::text,'email',jsonb_build_object('sub',v_id,'email',v_email,'email_verified',true),now(),now());
 v_result:=public.provision_user(v_id,auth.uid(),p_payload-'email');
 update public.profiles set must_change_password=true where id=v_id;
 return v_result; end $$;

create or replace function public.admin_set_temp_password(p_user uuid,p_password text) returns void
language plpgsql security definer set search_path='' as $$
begin
 if not coalesce(public.is_active_account() and public.has_permission('users.manage'),false) or p_user=auth.uid()
 or(exists(select 1 from public.user_roles ur join public.roles r on r.id=ur.role_id where ur.user_id=p_user and r.code='system_admin')
 and not public.has_permission('roles.assign')) then raise exception 'Not allowed'; end if;
 if length(coalesce(p_password,''))<10 then raise exception 'Password too short'; end if;
 update auth.users set encrypted_password=extensions.crypt(p_password,extensions.gen_salt('bf',10)),updated_at=now() where id=p_user;
 delete from auth.sessions where user_id=p_user;
 update public.profiles set must_change_password=true,status=case when status='pending' then 'active' else status end where id=p_user;
end $$;

create or replace function public.login_email(p_identifier text,p_password text) returns text
language plpgsql security definer set search_path='' as $$
declare v_id text:=upper(trim(p_identifier)); v_emails text[];
 v_ip text:=coalesce(split_part(nullif(current_setting('request.headers',true),'')::json->>'x-forwarded-for',',',1),'unknown'); begin
 if length(v_id)>50 or length(p_password)>200 then return null; end if;
 perform pg_advisory_xact_lock(hashtext(v_id));
 delete from public.login_attempts where at<now()-interval '1 day';
 if(select count(*) from public.login_attempts where identifier=v_id and at>now()-interval '15 minutes')>=10
 or(select count(*) from public.login_attempts where ip=v_ip and at>now()-interval '15 minutes')>=30 then return null; end if;
 select array_agg(u.email) into v_emails from auth.users u
  where u.id in(select profile_id from public.students where upper(student_number)=v_id
                 union select profile_id from public.lecturers where upper(staff_number)=v_id)
    and u.encrypted_password=extensions.crypt(p_password,u.encrypted_password);
 if cardinality(v_emails)=1 then return v_emails[1]; end if;
 insert into public.login_attempts(identifier,ip) values(v_id,v_ip);
 return null; end $$;

revoke all on function public.create_account(jsonb,text),public.admin_set_temp_password(uuid,text),public.my_must_change_password(),
 public.clear_must_change(),public.login_email(text,text) from public,anon,authenticated;
grant execute on function public.create_account(jsonb,text),public.admin_set_temp_password(uuid,text),public.my_must_change_password() to authenticated;
grant execute on function public.login_email(text,text) to anon,authenticated;


-- =====================================================================
-- 023_hod_management_permissions.sql
-- =====================================================================
-- CampusFlow 023: configurable HOD management, cross-department assignment and course enrollment.
insert into public.permissions(code, description)
values ('registrations.manage', 'Assign and manage student course registrations')
on conflict (code) do nothing;

-- System administrators receive every permission, including permissions added by later migrations.
insert into public.role_permissions(role_id, permission_id, scope, requires_policy_confirmation)
select r.id, p.id, 'global', false
from public.roles r cross join public.permissions p
where r.code = 'system_admin'
on conflict (role_id, permission_id) do update
set scope = 'global', requires_policy_confirmation = false;

create or replace function public.grant_new_permissions_to_system_admin() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.role_permissions(role_id, permission_id, scope, requires_policy_confirmation)
  select r.id, new.id, 'global', false
  from public.roles r where r.code = 'system_admin'
  on conflict (role_id, permission_id) do update
  set scope = 'global', requires_policy_confirmation = false;
  return new;
end $$;
drop trigger if exists trg_system_admin_all_permissions on public.permissions;
create trigger trg_system_admin_all_permissions after insert on public.permissions
for each row execute function public.grant_new_permissions_to_system_admin();

-- A System Admin can explicitly grant global HOD permissions from Settings.
create or replace function public.set_hod_management_permission(p_code text, p_enabled boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare v_hod smallint; v_permission smallint;
begin
  if not public.has_permission('roles.assign') or not exists (
    select 1 from public.user_roles ur join public.roles r on r.id = ur.role_id
    where ur.user_id = (select auth.uid()) and r.code = 'system_admin'
  ) then
    raise exception 'Not authorised' using errcode = '42501';
  end if;
  if p_code not in ('students.manage', 'registrations.manage', 'lecturers.manage', 'courses.assign_lecturer') then
    raise exception 'Unsupported HOD permission';
  end if;

  select id into v_hod from public.roles where code = 'hod';
  select id into v_permission from public.permissions where code = p_code;
  if v_hod is null or v_permission is null then raise exception 'Role or permission is not configured'; end if;

  if p_enabled then
    insert into public.role_permissions(role_id, permission_id, scope, requires_policy_confirmation)
    values (v_hod, v_permission, 'global', false)
    on conflict (role_id, permission_id) do update
    set scope = 'global', requires_policy_confirmation = false;
  else
    delete from public.role_permissions where role_id = v_hod and permission_id = v_permission;
  end if;
end $$;

create or replace function public.get_hod_management_settings()
returns table(permission_code text, enabled boolean)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.has_permission('roles.assign') or not exists (
    select 1 from public.user_roles ur join public.roles r on r.id = ur.role_id
    where ur.user_id = (select auth.uid()) and r.code = 'system_admin'
  ) then
    raise exception 'Not authorised' using errcode = '42501';
  end if;
  return query
    select requested.code,
      exists (
        select 1 from public.role_permissions rp
        join public.roles r on r.id = rp.role_id and r.code = 'hod'
        join public.permissions p on p.id = rp.permission_id and p.code = requested.code
        where rp.scope = 'global'
      )
    from (values
      ('students.manage'::text),
      ('registrations.manage'::text),
      ('lecturers.manage'::text),
      ('courses.assign_lecturer'::text)
    ) requested(code);
end $$;

-- HOD global grants are explicit settings. Other department-scoped roles retain normal scope semantics.
create or replace function public.has_permission(p_code text, p_department uuid default null)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1
    from public.user_roles ur
    join public.profiles pr on pr.id = ur.user_id and pr.status = 'active'
    join public.roles r on r.id = ur.role_id
    join public.role_permissions rp on rp.role_id = ur.role_id
    join public.permissions p on p.id = rp.permission_id
      and p.code = any(case p_code
        when 'students.read' then array['students.read', 'students.manage']
        when 'lecturers.read' then array['lecturers.read', 'lecturers.manage', 'courses.assign_lecturer']
        else array[p_code] end)
    where ur.user_id = (select auth.uid())
      and (
        (rp.scope = 'global' and (ur.department_id is null or r.code = 'hod'))
        or (rp.scope = 'department' and p_department is not null and ur.department_id = p_department)
      )
  );
$$;

create or replace function public.has_permission_for(p_user uuid, p_code text, p_department uuid default null)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.user_roles ur
    join public.profiles pr on pr.id = ur.user_id and pr.status = 'active'
    join public.roles r on r.id = ur.role_id
    join public.role_permissions rp on rp.role_id = ur.role_id
    join public.permissions p on p.id = rp.permission_id and p.code = p_code
    where ur.user_id = p_user
      and (
        (rp.scope = 'global' and (ur.department_id is null or r.code = 'hod'))
        or (rp.scope = 'department' and p_department is not null and ur.department_id = p_department)
      )
  );
$$;

-- A global management grant includes the read access needed to use its management page.
-- Cross-department HOD grants are opted into via the System Admin settings RPC above.
create or replace function public.permitted_departments(p_code text) returns uuid[]
language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(distinct x), '{}'::uuid[]) from (
    select d.id x from public.departments d
    where exists (
      select 1 from public.user_roles ur
      join public.profiles pr on pr.id = ur.user_id and pr.status = 'active'
      join public.roles r on r.id = ur.role_id
      join public.role_permissions rp on rp.role_id = ur.role_id
      join public.permissions p on p.id = rp.permission_id
      where ur.user_id = (select auth.uid())
        and p.code = any(case p_code
          when 'students.read' then array['students.read', 'students.manage']
          when 'lecturers.read' then array['lecturers.read', 'lecturers.manage', 'courses.assign_lecturer']
          else array[p_code] end)
        and rp.scope = 'global'
        and (ur.department_id is null or r.code = 'hod')
    )
    union
    select ur.department_id from public.user_roles ur
    join public.profiles pr on pr.id = ur.user_id and pr.status = 'active'
    join public.role_permissions rp on rp.role_id = ur.role_id
    join public.permissions p on p.id = rp.permission_id
    where ur.user_id = (select auth.uid())
      and p.code = any(case p_code
        when 'students.read' then array['students.read', 'students.manage']
        when 'lecturers.read' then array['lecturers.read', 'lecturers.manage', 'courses.assign_lecturer']
        else array[p_code] end)
      and rp.scope = 'department' and ur.department_id is not null
  ) t
$$;

create or replace function public.get_my_context() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'user_id', p.id, 'email', p.email, 'first_name', p.first_name, 'last_name', p.last_name,
    'status', p.status, 'avatar_path', p.avatar_path,
    'roles', coalesce((
      select jsonb_agg(jsonb_build_object('code', r.code, 'department_id', ur.department_id))
      from public.user_roles ur join public.roles r on r.id = ur.role_id where ur.user_id = p.id
    ), '[]'::jsonb),
    'permissions', coalesce((
      select jsonb_agg(distinct jsonb_build_object(
        'code', pm.code, 'scope', rp.scope,
        'department_id', case when rp.scope = 'global' then null else ur.department_id end
      ))
      from public.user_roles ur
      join public.role_permissions rp on rp.role_id = ur.role_id
      join public.permissions pm on pm.id = rp.permission_id
      where ur.user_id = p.id
    ), '[]'::jsonb),
    'student_id', (select id from public.students where profile_id = p.id),
    'lecturer_id', (select id from public.lecturers where profile_id = p.id)
  )
  from public.profiles p where p.id = (select auth.uid())
$$;

-- Student moves require manage permission over both the current and destination departments.
create or replace function public.update_student(p_id uuid, p_fields jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare
  s public.students;
  k text;
  v_department uuid;
  v_programme public.programmes;
  v_allowed text[] := array[
    'first_name','middle_name','last_name','gender','date_of_birth','phone','address',
    'department_id','programme_id','level','academic_status'
  ];
begin
  select * into s from public.students where id = p_id for update;
  if not found then raise exception 'Student not found'; end if;
  v_department := case when p_fields ? 'department_id' then (p_fields->>'department_id')::uuid else s.department_id end;
  if not public.has_permission('students.manage', s.department_id)
     or not public.has_permission('students.manage', v_department) then
    raise exception 'Not authorised' using errcode = '42501';
  end if;
  for k in select jsonb_object_keys(p_fields) loop
    if k <> all (v_allowed) then raise exception 'Field % cannot be changed here', k; end if;
  end loop;
  if p_fields ? 'first_name' and length(btrim(p_fields->>'first_name')) = 0 then raise exception 'First name is required'; end if;
  if p_fields ? 'last_name' and length(btrim(p_fields->>'last_name')) = 0 then raise exception 'Last name is required'; end if;
  if p_fields ? 'department_id' and not exists (
    select 1 from public.departments where id = v_department and is_active
  ) then raise exception 'Select an active department'; end if;

  select * into v_programme from public.programmes
  where id = case when p_fields ? 'programme_id' then (p_fields->>'programme_id')::uuid else s.programme_id end;
  if not found or v_programme.department_id <> v_department or not v_programme.is_active then
    raise exception 'Programme must be active and belong to the selected department';
  end if;

  update public.students set
    first_name = case when p_fields ? 'first_name' then btrim(p_fields->>'first_name') else first_name end,
    middle_name = case when p_fields ? 'middle_name' then nullif(btrim(p_fields->>'middle_name'), '') else middle_name end,
    last_name = case when p_fields ? 'last_name' then btrim(p_fields->>'last_name') else last_name end,
    gender = case when p_fields ? 'gender' then (p_fields->>'gender')::public.gender_type else gender end,
    date_of_birth = case when p_fields ? 'date_of_birth' then (p_fields->>'date_of_birth')::date else date_of_birth end,
    phone = case when p_fields ? 'phone' then nullif(btrim(p_fields->>'phone'), '') else phone end,
    address = case when p_fields ? 'address' then nullif(btrim(p_fields->>'address'), '') else address end,
    department_id = v_department,
    programme_id = case when p_fields ? 'programme_id' then (p_fields->>'programme_id')::uuid else programme_id end,
    level = case when p_fields ? 'level' then (p_fields->>'level')::smallint else level end,
    academic_status = case when p_fields ? 'academic_status' then (p_fields->>'academic_status')::public.student_status else academic_status end
  where id = p_id returning * into s;
  update public.profiles set first_name = s.first_name, last_name = s.last_name, phone = s.phone where id = s.profile_id;
end $$;

create or replace function public.update_lecturer(p_id uuid, p_fields jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare
  l public.lecturers;
  v_department uuid;
  k text;
  v_allowed text[] := array['title','employment_status','department_id'];
begin
  select * into l from public.lecturers where id = p_id for update;
  if not found then raise exception 'Lecturer not found'; end if;
  v_department := case when p_fields ? 'department_id' then (p_fields->>'department_id')::uuid else l.department_id end;
  if not public.has_permission('lecturers.manage', l.department_id)
     or not public.has_permission('lecturers.manage', v_department) then
    raise exception 'Not authorised' using errcode = '42501';
  end if;
  for k in select jsonb_object_keys(p_fields) loop
    if k <> all (v_allowed) then raise exception 'Field % cannot be changed here', k; end if;
  end loop;
  if p_fields ? 'department_id' and not exists (
    select 1 from public.departments where id = v_department and is_active
  ) then raise exception 'Select an active department'; end if;
  update public.lecturers set
    title = case when p_fields ? 'title' then nullif(btrim(p_fields->>'title'), '') else title end,
    employment_status = case when p_fields ? 'employment_status' then (p_fields->>'employment_status')::public.employment_status else employment_status end,
    department_id = v_department
  where id = p_id;
end $$;

create or replace function public.student_course_assignment_options(p_student uuid, p_semester uuid)
returns table(course_id uuid, code text, title text, credit_units numeric, selected boolean)
language plpgsql stable security definer set search_path = '' as $$
declare st public.students; v_sequence smallint; v_registration uuid;
begin
  select * into st from public.students where id = p_student;
  if not found then raise exception 'Student not found'; end if;
  if not (public.has_permission('students.read', st.department_id) or public.has_permission('students.manage', st.department_id))
     or not public.has_permission('registrations.manage', st.department_id) then
    raise exception 'Not authorised' using errcode = '42501';
  end if;
  select sequence into v_sequence from public.semesters where id = p_semester;
  if not found then raise exception 'Semester not found'; end if;
  perform public._assert_registration_open(p_semester);
  select id into v_registration from public.course_registrations
  where student_id = p_student and semester_id = p_semester;

  return query
    select c.id, c.code, c.title, c.credit_units,
      exists(select 1 from public.registration_items ri where ri.registration_id = v_registration and ri.course_id = c.id)
    from public.courses c
    where c.is_active and c.level <= st.level and c.semester_number = v_sequence
      and exists(select 1 from public.course_programmes cp where cp.course_id = c.id and cp.programme_id = st.programme_id)
      and not exists (
        select 1 from public.course_prerequisites cp
        where cp.course_id = c.id and not public._has_passed(p_student, cp.prerequisite_id)
      )
      and not (
        coalesce(public._setting_bool('registration.block_completed_courses'), false)
        and public._has_passed(p_student, c.id)
      )
    order by c.code;
end $$;

create or replace function public.assign_student_courses(p_student uuid, p_semester uuid, p_course_ids uuid[])
returns integer language plpgsql security definer set search_path = '' as $$
declare
  st public.students;
  v_registration public.course_registrations;
  v_credits numeric;
  v_count integer;
begin
  select * into st from public.students where id = p_student;
  if not found then raise exception 'Student not found'; end if;
  if not (public.has_permission('students.read', st.department_id) or public.has_permission('students.manage', st.department_id))
     or not public.has_permission('registrations.manage', st.department_id) then
    raise exception 'Not authorised' using errcode = '42501';
  end if;

  perform public._assert_registration_open(p_semester);
  v_credits := public._validate_registration(p_student, p_semester, p_course_ids, true);
  insert into public.course_registrations(student_id, semester_id)
  values (p_student, p_semester) on conflict (student_id, semester_id) do nothing;
  select * into v_registration from public.course_registrations
  where student_id = p_student and semester_id = p_semester for update;
  if v_registration.status = 'closed' then raise exception 'This registration is closed'; end if;
  if exists (
    select 1 from public.results r
    join public.registration_items ri on ri.id = r.registration_item_id
    where ri.registration_id = v_registration.id
  ) then raise exception 'Courses cannot be changed after results have been entered'; end if;

  update public.course_registrations set status = 'draft' where id = v_registration.id;
  delete from public.registration_items where registration_id = v_registration.id;
  insert into public.registration_items(registration_id, course_id, credit_units)
  select v_registration.id, c.id, c.credit_units
  from public.courses c where c.id = any(coalesce(p_course_ids, '{}'::uuid[]));
  get diagnostics v_count = row_count;

  update public.course_registrations set status = 'approved', total_credits = v_credits,
    submitted_at = coalesce(submitted_at, now()), reviewed_by = (select auth.uid()),
    reviewed_at = now(), review_comment = 'Course selection assigned by department'
  where id = v_registration.id;
  perform public._notify(
    (select profile_id from public.students where id = p_student),
    'registration', 'Courses assigned', 'Your course selection was assigned by your department.'
  );
  return v_count;
end $$;

revoke all on function public.grant_new_permissions_to_system_admin() from public, anon, authenticated;
revoke all on function public.set_hod_management_permission(text, boolean),
  public.get_hod_management_settings(), public.student_course_assignment_options(uuid, uuid),
  public.assign_student_courses(uuid, uuid, uuid[]),
  public.update_student(uuid, jsonb), public.update_lecturer(uuid, jsonb)
from public, anon;
grant execute on function public.set_hod_management_permission(text, boolean),
  public.get_hod_management_settings(), public.student_course_assignment_options(uuid, uuid),
  public.assign_student_courses(uuid, uuid, uuid[]),
  public.update_student(uuid, jsonb), public.update_lecturer(uuid, jsonb)
to authenticated;

-- HOD grants are disabled by default; only the System Admin settings RPC can enable them.


-- =====================================================================
-- 024_course_assignment_options.sql
-- =====================================================================
-- CampusFlow 024: show the course catalogue and explain student-specific assignment eligibility.
drop function public.student_course_assignment_options(uuid, uuid);

create function public.student_course_assignment_options(p_student uuid, p_semester uuid)
returns table(course_id uuid, code text, title text, credit_units numeric, selected boolean, eligible boolean, reason text)
language plpgsql stable security definer set search_path = '' as $$
declare
  st public.students;
  v_sequence smallint;
  v_registration uuid;
  v_block_completed boolean := coalesce(public._setting_bool('registration.block_completed_courses'), false);
begin
  select * into st from public.students where id = p_student;
  if not found then raise exception 'Student not found'; end if;
  if not (public.has_permission('students.read', st.department_id) or public.has_permission('students.manage', st.department_id))
     or not public.has_permission('registrations.manage', st.department_id) then
    raise exception 'Not authorised' using errcode = '42501';
  end if;

  select sequence into v_sequence from public.semesters where id = p_semester;
  if not found then raise exception 'Semester not found'; end if;
  perform public._assert_registration_open(p_semester);
  select id into v_registration from public.course_registrations
  where student_id = p_student and semester_id = p_semester;

  return query
    select c.id, c.code, c.title, c.credit_units,
      exists(select 1 from public.registration_items ri where ri.registration_id = v_registration and ri.course_id = c.id),
      (
        st.academic_status = 'active'
        and c.is_active
        and c.level <= st.level
        and c.semester_number = v_sequence
        and exists(select 1 from public.course_programmes cp where cp.course_id = c.id and cp.programme_id = st.programme_id)
        and not exists (
          select 1 from public.course_prerequisites cp
          where cp.course_id = c.id and not public._has_passed(p_student, cp.prerequisite_id)
        )
        and not (v_block_completed and public._has_passed(p_student, c.id))
      ),
      nullif(concat_ws('; ',
        case when st.academic_status <> 'active' then 'Student is not active' end,
        case when not c.is_active then 'Course is inactive' end,
        case when c.level > st.level then 'Course is above the student level' end,
        case when c.semester_number <> v_sequence then 'Course is for a different semester' end,
        case when not exists(select 1 from public.course_programmes cp where cp.course_id = c.id and cp.programme_id = st.programme_id)
          then 'Course is not mapped to the student programme' end,
        case when exists (
          select 1 from public.course_prerequisites cp
          where cp.course_id = c.id and not public._has_passed(p_student, cp.prerequisite_id)
        ) then 'Required prerequisite is not completed' end,
        case when v_block_completed and public._has_passed(p_student, c.id) then 'Course is already completed' end
      ), '')
    from public.courses c
    order by 6 desc, c.code;
end $$;

revoke all on function public.student_course_assignment_options(uuid, uuid) from public, anon;
grant execute on function public.student_course_assignment_options(uuid, uuid) to authenticated;

-- CampusFlow 025: finance units, scoped finance roles, non-student receipts,
-- expenses, refunds and approved adjustments. Academic departments are unchanged.

create table public.finance_units (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (code ~ '^[A-Z0-9][A-Z0-9_-]*$'),
  name text not null check (length(btrim(name)) > 0),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

insert into public.finance_units(code, name)
values ('STUDENT_ACCOUNTS', 'Student Accounts')
on conflict (code) do nothing;

alter table public.user_roles
  add column if not exists finance_unit_id uuid references public.finance_units(id) on delete restrict;
create index if not exists user_roles_finance_unit_idx on public.user_roles(finance_unit_id);

insert into public.roles(code, name, description) values
  ('finance_manager', 'Finance Manager', 'Institution-wide finance oversight and approvals'),
  ('finance_supervisor', 'Finance Supervisor', 'Unit-scoped finance operations and approvals'),
  ('finance_accountant', 'Finance Accountant', 'Unit-scoped invoices, receipts and expense requests'),
  ('finance_cashier', 'Finance Cashier / Junior Officer', 'Unit-scoped receipt recording'),
  ('finance_auditor', 'Finance Auditor', 'Read-only finance records and audit trail')
on conflict (code) do update set name = excluded.name, description = excluded.description;

insert into public.permissions(code, description) values
  ('finance.invoice.create', 'Create student fee invoices'),
  ('finance.payment.record', 'Record student fee payments'),
  ('finance.transaction.create', 'Record non-student receipts'),
  ('finance.expense.record', 'Submit expenses for approval'),
  ('finance.expense.approve', 'Approve or reject expenses'),
  ('finance.refund.request', 'Request refunds against recorded student payments'),
  ('finance.refund.approve', 'Approve or reject refunds'),
  ('finance.adjustment.request', 'Submit financial adjustments for approval'),
  ('finance.adjustment.approve', 'Approve or reject financial adjustments'),
  ('finance.transaction.read', 'Read finance transactions'),
  ('finance.audit.read', 'Read finance audit records'),
  ('finance.reports.view', 'View finance reports')
on conflict (code) do update set description = excluded.description;

insert into public.role_permissions(role_id, permission_id, scope, requires_policy_confirmation)
select r.id, p.id, 'global', false
from public.roles r
cross join public.permissions p
where r.code = 'finance_manager'
  and p.code in (
    'finance.read', 'finance.invoice.create', 'finance.payment.record', 'finance.transaction.create',
    'finance.expense.record', 'finance.expense.approve', 'finance.refund.request', 'finance.refund.approve',
    'finance.adjustment.request', 'finance.adjustment.approve', 'finance.transaction.read',
    'finance.audit.read', 'finance.reports.view'
  )
on conflict (role_id, permission_id) do update set scope = 'global', requires_policy_confirmation = false;

insert into public.role_permissions(role_id, permission_id, scope, requires_policy_confirmation)
select r.id, p.id, 'department', false
from public.roles r
cross join public.permissions p
where r.code = 'finance_supervisor'
  and p.code in (
    'finance.read', 'finance.invoice.create', 'finance.payment.record', 'finance.transaction.create',
    'finance.expense.record', 'finance.expense.approve', 'finance.refund.request', 'finance.refund.approve',
    'finance.adjustment.request', 'finance.transaction.read', 'finance.reports.view'
  )
on conflict (role_id, permission_id) do update set scope = 'department', requires_policy_confirmation = false;

insert into public.role_permissions(role_id, permission_id, scope, requires_policy_confirmation)
select r.id, p.id, 'department', false
from public.roles r
cross join public.permissions p
where r.code = 'finance_accountant'
  and p.code in (
    'finance.read', 'finance.invoice.create', 'finance.payment.record', 'finance.transaction.create',
    'finance.expense.record', 'finance.refund.request', 'finance.adjustment.request',
    'finance.transaction.read', 'finance.reports.view'
  )
on conflict (role_id, permission_id) do update set scope = 'department', requires_policy_confirmation = false;

insert into public.role_permissions(role_id, permission_id, scope, requires_policy_confirmation)
select r.id, p.id, 'department', false
from public.roles r
cross join public.permissions p
where r.code = 'finance_cashier'
  and p.code in ('finance.read', 'finance.payment.record', 'finance.transaction.create', 'finance.transaction.read')
on conflict (role_id, permission_id) do update set scope = 'department', requires_policy_confirmation = false;

insert into public.role_permissions(role_id, permission_id, scope, requires_policy_confirmation)
select r.id, p.id, 'department', false
from public.roles r
cross join public.permissions p
where r.code = 'finance_auditor'
  and p.code in ('finance.read', 'finance.transaction.read', 'finance.audit.read', 'finance.reports.view')
on conflict (role_id, permission_id) do update set scope = 'department', requires_policy_confirmation = false;

create or replace function public.get_my_context() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'user_id', p.id, 'email', p.email, 'first_name', p.first_name, 'last_name', p.last_name,
    'status', p.status, 'avatar_path', p.avatar_path,
    'roles', coalesce((
      select jsonb_agg(jsonb_build_object(
        'code', r.code, 'department_id', ur.department_id, 'finance_unit_id', ur.finance_unit_id
      ))
      from public.user_roles ur join public.roles r on r.id = ur.role_id where ur.user_id = p.id
    ), '[]'::jsonb),
    'permissions', coalesce((
      select jsonb_agg(distinct jsonb_build_object(
        'code', pm.code, 'scope', rp.scope,
        'department_id', case when rp.scope = 'global' or ur.finance_unit_id is not null then null else ur.department_id end,
        'finance_unit_id', case when rp.scope = 'department' then ur.finance_unit_id else null end
      ))
      from public.user_roles ur
      join public.role_permissions rp on rp.role_id = ur.role_id
      join public.permissions pm on pm.id = rp.permission_id
      where ur.user_id = p.id
    ), '[]'::jsonb),
    'student_id', (select id from public.students where profile_id = p.id),
    'lecturer_id', (select id from public.lecturers where profile_id = p.id)
  )
  from public.profiles p where p.id = (select auth.uid())
$$;

create or replace function public.finance_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select public.is_active_account() and exists (
    select 1 from public.user_roles ur
    join public.roles r on r.id = ur.role_id and r.code = 'system_admin'
    where ur.user_id = (select auth.uid())
  )
$$;

create or replace function public.has_finance_permission(p_code text, p_finance_unit uuid default null)
returns boolean language sql stable security definer set search_path = '' as $$
  select public.is_active_account() and exists (
    select 1
    from public.user_roles ur
    join public.roles r on r.id = ur.role_id
    join public.role_permissions rp on rp.role_id = ur.role_id
    join public.permissions p on p.id = rp.permission_id and p.code = p_code
    where ur.user_id = (select auth.uid())
      and (
        (rp.scope = 'global' and (ur.finance_unit_id is null or r.code = 'finance_manager'))
        or (rp.scope = 'department' and p_finance_unit is not null and ur.finance_unit_id = p_finance_unit)
      )
  )
$$;

revoke all on function public.finance_admin(), public.has_finance_permission(text, uuid) from public, anon;
grant execute on function public.finance_admin(), public.has_finance_permission(text, uuid) to authenticated;

create trigger trg_finance_units_touch before update on public.finance_units
  for each row execute function public.touch_updated_at();
create trigger trg_finance_units_audit after insert or update or delete on public.finance_units
  for each row execute function public.audit_row_change();

alter table public.fee_invoices
  add column if not exists finance_unit_id uuid references public.finance_units(id) on delete restrict;
update public.fee_invoices
set finance_unit_id = (select id from public.finance_units where code = 'STUDENT_ACCOUNTS')
where finance_unit_id is null;
alter table public.fee_invoices alter column finance_unit_id set not null;
create index if not exists fee_invoices_finance_unit_idx on public.fee_invoices(finance_unit_id);

create table public.finance_transactions (
  id uuid primary key default gen_random_uuid(),
  finance_unit_id uuid not null references public.finance_units(id) on delete restrict,
  kind text not null check (kind in ('receipt', 'expense', 'refund', 'adjustment')),
  direction text not null check (direction in ('inflow', 'outflow')),
  category text not null check (length(btrim(category)) > 0),
  description text not null check (length(btrim(description)) > 0),
  amount numeric(14,2) not null check (amount > 0),
  reference text not null unique check (length(btrim(reference)) > 0),
  related_payment_id uuid references public.payments(id) on delete restrict,
  status text not null check (status in ('pending_approval', 'approved', 'rejected')),
  created_by uuid not null references public.profiles(id) on delete restrict,
  created_at timestamptz not null default now(),
  decided_by uuid references public.profiles(id) on delete restrict,
  decided_at timestamptz,
  decision_note text,
  check (
    (kind = 'receipt' and direction = 'inflow')
    or (kind in ('expense', 'refund') and direction = 'outflow')
    or kind = 'adjustment'
  ),
  check ((kind = 'refund' and related_payment_id is not null) or (kind <> 'refund' and related_payment_id is null)),
  check (
    (kind = 'receipt' and status = 'approved' and decided_by is null and decided_at is null)
    or (kind <> 'receipt' and status = 'pending_approval' and decided_by is null and decided_at is null)
    or (kind <> 'receipt' and status in ('approved', 'rejected') and decided_by is not null and decided_at is not null)
  )
);
create index on public.finance_transactions(finance_unit_id, created_at desc);
create index on public.finance_transactions(related_payment_id) where related_payment_id is not null;

create function public.student_refunded_amount(p_invoice uuid)
returns numeric language sql stable security definer set search_path = '' as $$
  select coalesce(sum(ft.amount), 0)
  from public.finance_transactions ft
  join public.payments pay on pay.id = ft.related_payment_id
  join public.fee_invoices i on i.id = pay.invoice_id
  where pay.invoice_id = p_invoice and ft.kind = 'refund' and ft.status = 'approved'
    and public.is_active_account()
    and (
      i.student_id = public.current_student_id()
      or public.has_finance_permission('finance.read', i.finance_unit_id)
      or public.has_permission('finance.manage')
    )
$$;
revoke all on function public.student_refunded_amount(uuid) from public, anon;
grant execute on function public.student_refunded_amount(uuid) to authenticated;

alter table public.finance_units enable row level security;
alter table public.finance_transactions enable row level security;
revoke all on public.finance_units, public.finance_transactions from anon, authenticated;
grant select on public.finance_units, public.finance_transactions to authenticated;
grant insert, update on public.finance_units to authenticated;
create policy finance_units_read on public.finance_units for select to authenticated
  using (public.finance_admin() or public.has_finance_permission('finance.read', id));
create policy finance_units_manage on public.finance_units for all to authenticated
  using (public.finance_admin()) with check (public.finance_admin());
create policy finance_transactions_read on public.finance_transactions for select to authenticated
  using (public.is_active_account() and (
    public.has_finance_permission('finance.read', finance_unit_id)
    or public.has_permission('finance.manage')
  ));
create trigger trg_finance_transactions_audit after insert or update or delete on public.finance_transactions
  for each row execute function public.audit_row_change();

alter table public.fee_invoices enable row level security;
alter table public.payments enable row level security;
drop policy if exists inv_read on public.fee_invoices;
create policy inv_read on public.fee_invoices for select to authenticated using (
  public.is_active_account()
  and (student_id = public.current_student_id()
       or public.has_finance_permission('finance.read', finance_unit_id)
       or public.has_permission('finance.manage'))
);
drop policy if exists pay_read on public.payments;
create policy pay_read on public.payments for select to authenticated using (
  public.is_active_account()
  and (
    public.has_permission('finance.manage')
    or exists (
      select 1 from public.fee_invoices i
      where i.id = invoice_id and (
        i.student_id = public.current_student_id()
        or public.has_finance_permission('finance.read', i.finance_unit_id)
      )
    )
  )
);

drop view public.fee_statement;
create view public.fee_statement with (security_barrier = true) as
select i.id, i.student_id, s.student_number, i.finance_unit_id, i.description, i.amount, i.discount,
  i.due_date, p.paid - r.refunded as paid,
  i.amount - i.discount - p.paid + r.refunded as balance,
  case
    when i.amount - i.discount - p.paid + r.refunded <= 0 then 'Paid'
    when i.due_date < current_date then 'Overdue'
    when p.paid - r.refunded > 0 then 'Partially Paid'
    else 'Pending'
  end as status
from public.fee_invoices i
join public.students s on s.id = i.student_id
cross join lateral (
  select coalesce(sum(amount), 0) as paid from public.payments where invoice_id = i.id
) p
cross join lateral (
  select public.student_refunded_amount(i.id) as refunded
) r
where public.is_active_account()
  and (
    i.student_id = public.current_student_id()
    or public.has_finance_permission('finance.read', i.finance_unit_id)
    or public.has_permission('finance.manage')
  );
revoke all on public.fee_statement from anon, authenticated;
grant select on public.fee_statement to authenticated;

drop function public.create_invoice(text, uuid, text, numeric, date, numeric);
create function public.create_invoice(
  p_student_number text, p_semester uuid, p_description text, p_amount numeric,
  p_due date, p_discount numeric, p_finance_unit uuid
) returns uuid language plpgsql security definer set search_path = '' as $$
declare v_student uuid; v_id uuid;
begin
  if not public.is_active_account() then raise exception 'Not authorised' using errcode = '42501'; end if;
  if not exists (select 1 from public.finance_units where id = p_finance_unit and is_active) then
    raise exception 'Select an active Finance unit';
  end if;
  if not (
    public.has_finance_permission('finance.invoice.create', p_finance_unit)
    or public.has_permission('finance.manage')
  ) then raise exception 'Not authorised' using errcode = '42501'; end if;
  select id into v_student from public.students where student_number = btrim(p_student_number);
  if v_student is null then raise exception 'Student not found'; end if;
  if p_amount is null or p_amount <= 0 or coalesce(p_discount, 0) < 0 or coalesce(p_discount, 0) > p_amount then
    raise exception 'Enter a positive amount and a valid discount';
  end if;
  if length(btrim(coalesce(p_description, ''))) = 0 or p_due is null then
    raise exception 'Description and due date are required';
  end if;
  insert into public.fee_invoices(student_id, semester_id, finance_unit_id, description, amount, discount, due_date, created_by)
  values (v_student, p_semester, p_finance_unit, btrim(p_description), p_amount, coalesce(p_discount, 0), p_due, auth.uid())
  returning id into v_id;
  return v_id;
end $$;

create or replace function public.record_payment(p_invoice uuid, p_amount numeric, p_method text, p_reference text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_due numeric; v_unit uuid; v_paid numeric; v_id uuid;
begin
  if not public.is_active_account() then raise exception 'Not authorised' using errcode = '42501'; end if;
  select amount - discount, finance_unit_id into v_due, v_unit
  from public.fee_invoices where id = p_invoice for update;
  if not found then raise exception 'Invoice not found'; end if;
  if not (
    public.has_finance_permission('finance.payment.record', v_unit)
    or public.has_permission('finance.manage')
  ) then raise exception 'Not authorised' using errcode = '42501'; end if;
  if p_amount is null or p_amount <= 0 or length(btrim(coalesce(p_reference, ''))) = 0 then
    raise exception 'Enter a positive payment amount and receipt reference';
  end if;
  select coalesce(sum(amount), 0) into v_paid from public.payments where invoice_id = p_invoice;
  select v_paid - coalesce(sum(ft.amount), 0) into v_paid
  from public.finance_transactions ft
  join public.payments pay on pay.id = ft.related_payment_id
  where pay.invoice_id = p_invoice and ft.kind = 'refund' and ft.status = 'approved';
  if p_amount > v_due - v_paid then raise exception 'Payment exceeds balance'; end if;
  insert into public.payments(invoice_id, amount, method, reference, recorded_by)
  values (p_invoice, p_amount, p_method, btrim(p_reference), auth.uid()) returning id into v_id;
  return v_id;
end $$;

create function public.create_finance_transaction(
  p_kind text, p_finance_unit uuid, p_category text, p_description text,
  p_amount numeric, p_reference text, p_related_payment_reference text default null,
  p_direction text default 'outflow'
) returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid; v_payment uuid; v_payment_amount numeric; v_total_refunds numeric; v_payment_unit uuid;
        v_permission text; v_status text;
begin
  if not public.is_active_account() then raise exception 'Not authorised' using errcode = '42501'; end if;
  if not exists (select 1 from public.finance_units where id = p_finance_unit and is_active) then
    raise exception 'Select an active Finance unit';
  end if;
  if p_kind is null or p_kind not in ('receipt', 'expense', 'refund', 'adjustment') then raise exception 'Unsupported transaction type'; end if;
  if p_direction is null or p_direction not in ('inflow', 'outflow') then raise exception 'Unsupported transaction direction'; end if;
  if p_kind = 'receipt' and p_direction <> 'inflow' then raise exception 'Receipts must be recorded as inflows'; end if;
  if p_kind in ('expense', 'refund') and p_direction <> 'outflow' then raise exception 'Expenses and refunds must be recorded as outflows'; end if;
  v_permission := case p_kind
    when 'receipt' then 'finance.transaction.create'
    when 'expense' then 'finance.expense.record'
    when 'refund' then 'finance.refund.request'
    else 'finance.adjustment.request'
  end;
  if not (public.has_finance_permission(v_permission, p_finance_unit) or public.has_permission('finance.manage')) then
    raise exception 'Not authorised' using errcode = '42501';
  end if;
  if p_amount is null or p_amount <= 0
    or length(btrim(coalesce(p_category, ''))) = 0
    or length(btrim(coalesce(p_description, ''))) = 0
    or length(btrim(coalesce(p_reference, ''))) = 0 then
    raise exception 'Category, description, positive amount and reference are required';
  end if;

  if p_kind = 'refund' then
    select pay.id, pay.amount, i.finance_unit_id into v_payment, v_payment_amount, v_payment_unit
    from public.payments pay
    join public.fee_invoices i on i.id = pay.invoice_id
    where pay.reference = btrim(coalesce(p_related_payment_reference, ''))
    for update of pay;
    if v_payment is null then raise exception 'Original payment reference not found'; end if;
    if v_payment_unit <> p_finance_unit then raise exception 'Refund and payment must belong to the same Finance unit'; end if;
    select coalesce(sum(amount), 0) into v_total_refunds
    from public.finance_transactions
    where related_payment_id = v_payment and kind = 'refund' and status <> 'rejected';
    if p_amount > v_payment_amount - v_total_refunds then raise exception 'Refund exceeds the unrefunded payment amount'; end if;
  end if;

  v_status := case when p_kind = 'receipt' then 'approved' else 'pending_approval' end;
  insert into public.finance_transactions(
    finance_unit_id, kind, direction, category, description, amount, reference,
    related_payment_id, status, created_by
  ) values (
    p_finance_unit, p_kind, p_direction, btrim(p_category), btrim(p_description), p_amount,
    btrim(p_reference), v_payment, v_status, auth.uid()
  ) returning id into v_id;
  return v_id;
end $$;

create function public.approve_finance_transaction(p_transaction uuid, p_approve boolean, p_note text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_transaction public.finance_transactions; v_permission text;
begin
  if not public.is_active_account() then raise exception 'Not authorised' using errcode = '42501'; end if;
  if p_approve is null then raise exception 'An approval decision is required'; end if;
  select * into v_transaction from public.finance_transactions where id = p_transaction for update;
  if not found then raise exception 'Transaction not found'; end if;
  if v_transaction.status <> 'pending_approval' then raise exception 'This transaction has already been decided'; end if;
  v_permission := case v_transaction.kind
    when 'expense' then 'finance.expense.approve'
    when 'refund' then 'finance.refund.approve'
    else 'finance.adjustment.approve'
  end;
  if not (
    public.has_finance_permission(v_permission, v_transaction.finance_unit_id)
    or public.has_permission('finance.manage')
  ) then raise exception 'Not authorised' using errcode = '42501'; end if;
  if v_transaction.created_by = auth.uid() then raise exception 'You cannot approve your own transaction'; end if;
  if not p_approve and length(btrim(coalesce(p_note, ''))) = 0 then
    raise exception 'A reason is required when rejecting a transaction';
  end if;
  update public.finance_transactions
  set status = case when p_approve then 'approved' else 'rejected' end,
      decided_by = auth.uid(), decided_at = now(), decision_note = nullif(btrim(coalesce(p_note, '')), '')
  where id = p_transaction;
end $$;

create function public.list_finance_audit(p_finance_unit uuid default null, p_limit int default 100, p_offset int default 0)
returns table (
  id bigint, created_at timestamptz, actor_id uuid, actor_name text,
  action text, entity_table text, entity_id text, metadata jsonb, total bigint
)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_active_account() then raise exception 'Not authorised' using errcode = '42501'; end if;
  if p_finance_unit is null then
    if not public.has_finance_permission('finance.audit.read') and not public.has_permission('audit.view') then
      raise exception 'Not authorised' using errcode = '42501';
    end if;
  elsif not public.has_finance_permission('finance.audit.read', p_finance_unit) and not public.has_permission('audit.view') then
    raise exception 'Not authorised' using errcode = '42501';
  end if;
  p_limit := least(greatest(coalesce(p_limit, 100), 1), 100);
  p_offset := greatest(coalesce(p_offset, 0), 0);

  return query
    select a.id, a.created_at, a.actor_id,
      coalesce(nullif(btrim(pr.first_name || ' ' || pr.last_name), ''), 'System'),
      a.action, a.entity_table, a.entity_id, a.metadata, count(*) over ()
    from public.audit_logs a
    left join public.profiles pr on pr.id = a.actor_id
    where a.entity_table in ('finance_units', 'fee_invoices', 'payments', 'finance_transactions', 'user_roles')
      and (
        p_finance_unit is null
        or case a.entity_table
          when 'finance_units' then a.entity_id = p_finance_unit::text
          when 'fee_invoices' then coalesce(a.metadata->'new'->>'finance_unit_id', a.metadata->'old'->>'finance_unit_id') = p_finance_unit::text
          when 'finance_transactions' then coalesce(a.metadata->'new'->>'finance_unit_id', a.metadata->'old'->>'finance_unit_id') = p_finance_unit::text
          when 'payments' then exists (
            select 1 from public.fee_invoices i
            where i.id::text = coalesce(a.metadata->'new'->>'invoice_id', a.metadata->'old'->>'invoice_id')
              and i.finance_unit_id = p_finance_unit
          )
          when 'user_roles' then coalesce(a.metadata->'new'->>'finance_unit_id', a.metadata->'old'->>'finance_unit_id') = p_finance_unit::text
          else false
        end
      )
    order by a.created_at desc, a.id desc
    limit p_limit offset p_offset;
end $$;

revoke all on function public.create_invoice(text, uuid, text, numeric, date, numeric, uuid),
  public.record_payment(uuid, numeric, text, text),
  public.create_finance_transaction(text, uuid, text, text, numeric, text, text, text),
  public.approve_finance_transaction(uuid, boolean, text),
  public.list_finance_audit(uuid, int, int) from public, anon;
grant execute on function public.create_invoice(text, uuid, text, numeric, date, numeric, uuid),
  public.record_payment(uuid, numeric, text, text),
  public.create_finance_transaction(text, uuid, text, text, numeric, text, text, text),
  public.approve_finance_transaction(uuid, boolean, text),
  public.list_finance_audit(uuid, int, int) to authenticated;

create function public.create_finance_account(p_payload jsonb, p_password text, p_finance_unit uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_role text := p_payload->>'role'; v_role_id smallint; v_result jsonb; v_user uuid;
        v_payload jsonb;
begin
  if not public.finance_admin() or not public.has_permission('users.manage') then
    raise exception 'Only a System Administrator can create Finance accounts' using errcode = '42501';
  end if;
  if v_role is null or v_role not in ('finance_manager', 'finance_supervisor', 'finance_accountant', 'finance_cashier', 'finance_auditor') then
    raise exception 'Unsupported Finance role';
  end if;
  if not exists (select 1 from public.finance_units where id = p_finance_unit and is_active) then
    raise exception 'Select an active Finance unit';
  end if;
  v_payload := (p_payload - 'finance_unit_id') || jsonb_build_object('role', 'finance_officer', 'department_id', '');
  v_result := public.create_account(v_payload, p_password);
  v_user := (v_result->>'user_id')::uuid;
  select id into v_role_id from public.roles where code = v_role;
  update public.user_roles
  set role_id = v_role_id, finance_unit_id = p_finance_unit
  where user_id = v_user and role_id = (select id from public.roles where code = 'finance_officer')
  returning role_id into v_role_id;
  if not found then raise exception 'Could not assign the Finance role'; end if;
  return v_result;
end $$;

create function public.assign_finance_role(p_user uuid, p_role text, p_finance_unit uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_role_id smallint; v_id uuid;
begin
  if not public.finance_admin() or not public.has_permission('roles.assign') or not public.has_permission('users.manage') then
    raise exception 'Only a System Administrator can assign Finance roles' using errcode = '42501';
  end if;
  if p_role is null or p_role not in ('finance_manager', 'finance_supervisor', 'finance_accountant', 'finance_cashier', 'finance_auditor') then
    raise exception 'Unsupported Finance role';
  end if;
  if not exists (select 1 from public.profiles where id = p_user and status = 'active') then
    raise exception 'The account does not exist or is not active';
  end if;
  if not exists (select 1 from public.finance_units where id = p_finance_unit and is_active) then
    raise exception 'Select an active Finance unit';
  end if;
  select id into v_role_id from public.roles where code = p_role;
  if exists (
    select 1 from public.user_roles
    where user_id = p_user and role_id = v_role_id and finance_unit_id = p_finance_unit
  ) then raise exception 'The user already holds this role in that Finance unit'; end if;
  insert into public.user_roles(user_id, role_id, finance_unit_id, granted_by)
  values (p_user, v_role_id, p_finance_unit, auth.uid()) returning id into v_id;
  perform public._notify(p_user, 'system', 'Your Finance access was updated', 'A Finance role was assigned to your account.');
  return v_id;
end $$;

revoke all on function public.create_finance_account(jsonb, text, uuid),
  public.assign_finance_role(uuid, text, uuid) from public, anon;
grant execute on function public.create_finance_account(jsonb, text, uuid),
  public.assign_finance_role(uuid, text, uuid) to authenticated;

-- CampusFlow 026: scoped percentage grading, result snapshots and the default A-F scale.
begin;

alter table public.grading_scales
  add column pass_mark numeric(7,2),
  add column department_id uuid references public.departments(id) on delete restrict,
  add column programme_id uuid references public.programmes(id) on delete restrict,
  add column level smallint,
  add column score_basis text;

update public.grading_scales gs
   set pass_mark = coalesce((select min(gr.min_score) from public.grading_rules gr where gr.scale_id = gs.id and gr.is_pass), 40),
       score_basis = 'points';

alter table public.grading_scales
  alter column pass_mark set default 40,
  alter column pass_mark set not null,
  alter column score_basis set default 'percentage',
  alter column score_basis set not null,
  add constraint grading_scales_basis check (score_basis in ('percentage', 'points')),
  add constraint grading_scales_level check (level is null or level between 1 and 10),
  add constraint grading_scales_pass_mark check (pass_mark >= 0);

alter table public.grading_rules
  add column remark text not null default '';

alter table public.results
  add column maximum_score numeric(7,2),
  add column percentage_score numeric(5,2),
  add column remark text,
  add column is_pass boolean;

select set_config('campusflow.amendment', 'on', true);
update public.results r
   set maximum_score = coalesce(nullif(public._setting_num('results.max_ca_score') + public._setting_num('results.max_exam_score'), 0), 100);
update public.results
   set percentage_score = round(total_score * 100 / maximum_score, 2)
 where maximum_score > 0;
update public.results r
   set remark = case r.grade
       when 'A' then 'Excellent' when 'B' then 'Very Good' when 'C' then 'Good'
       when 'D' then 'Pass' when 'E' then 'Weak Pass' when 'F' then 'Fail' else '' end,
       is_pass = gr.is_pass
  from public.grading_rules gr
 where gr.scale_id = r.scale_id and gr.letter = r.grade;
select set_config('campusflow.amendment', 'off', true);
alter table public.results
  alter column maximum_score set default 100,
  alter column maximum_score set not null,
  add constraint results_maximum_score check (maximum_score > 0);

drop index if exists public.one_active_scale;

-- Existing configured scales retain their original raw-mark semantics and result snapshots.
update public.grading_scales set is_active = false where is_active;

insert into public.grading_scales
  (name, is_active, requires_policy_confirmation, pass_mark, score_basis)
values ('Default A-F Percentage Scale', false, false, 40, 'percentage')
on conflict (name) do nothing;

insert into public.grading_rules (scale_id, letter, min_score, max_score, grade_point, is_pass, remark)
select gs.id, v.letter, v.min_score, v.max_score, v.grade_point, v.is_pass, v.remark
  from public.grading_scales gs
 cross join (values
   ('A', 80.00::numeric, 100.00::numeric, 4.00::numeric, true,  'Excellent'),
   ('B', 70.00, 79.99, 3.00, true, 'Very Good'),
   ('C', 60.00, 69.99, 2.00, true, 'Good'),
   ('D', 50.00, 59.99, 1.00, true, 'Pass'),
   ('E', 40.00, 49.99, 0.50, true, 'Weak Pass'),
   ('F', 0.00, 39.99, 0.00, false, 'Fail')
 ) as v(letter, min_score, max_score, grade_point, is_pass, remark)
 where gs.name = 'Default A-F Percentage Scale'
   and not exists (select 1 from public.grading_rules r where r.scale_id = gs.id);

create unique index grading_scales_active_scope
  on public.grading_scales (
    coalesce(department_id::text, ''),
    coalesce(programme_id::text, ''),
    coalesce(level, -1)
  ) where is_active;

update public.grading_scales
   set is_active = true
 where name = 'Default A-F Percentage Scale'
   and exists (select 1 from public.grading_rules r where r.scale_id = grading_scales.id);

-- Rules remain immutable once active or used; draft scales cannot contain overlapping ranges.
create or replace function public.validate_grading_rule() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.letter !~ '^[A-F]$' then raise exception 'Grade letter must be A, B, C, D, E or F'; end if;
  if length(btrim(new.remark)) = 0 then raise exception 'A remark is required for every grade'; end if;
  if exists (
    select 1 from public.grading_rules r
     where r.scale_id = new.scale_id and r.id is distinct from new.id
       and new.min_score <= r.max_score and new.max_score >= r.min_score
  ) then raise exception 'Grading ranges cannot overlap'; end if;
  return new;
end $$;
create trigger trg_validate_grading_rule
  before insert or update on public.grading_rules
  for each row execute function public.validate_grading_rule();

create or replace function public.clear_draft_grade_snapshot() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.status = 'draft' and (old.status is distinct from new.status
      or old.ca_score is distinct from new.ca_score or old.exam_score is distinct from new.exam_score) then
    new.scale_id := null;
    new.percentage_score := null;
    new.grade := null;
    new.grade_point := null;
    new.remark := null;
    new.is_pass := null;
    new.maximum_score := coalesce(public._setting_num('results.max_ca_score') + public._setting_num('results.max_exam_score'), 100);
  end if;
  return new;
end $$;
create trigger trg_clear_draft_grade_snapshot
  before update on public.results
  for each row execute function public.clear_draft_grade_snapshot();

create or replace function public.validate_grading_scale_activation(p_scale uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare sc public.grading_scales; v_top numeric; prev numeric := -0.01; r record; v_specificity integer;
begin
  select * into sc from public.grading_scales where id = p_scale;
  if not found then raise exception 'Grading scale not found'; end if;
  if sc.programme_id is not null and not exists (
    select 1 from public.programmes p where p.id = sc.programme_id
      and (sc.department_id is null or p.department_id = sc.department_id)
      and (sc.level is null or sc.level <= p.max_level)
  ) then raise exception 'Programme, department and level scopes do not match'; end if;
  v_top := case when sc.score_basis = 'percentage' then 100
    else public._setting_num('results.max_ca_score') + public._setting_num('results.max_exam_score') end;
  if v_top is null or v_top <= 0 then raise exception 'Maximum scores must be configured first'; end if;
  if sc.pass_mark > v_top then raise exception 'The passing threshold cannot exceed the maximum score'; end if;
  v_specificity := ((sc.department_id is not null)::int + (sc.programme_id is not null)::int + (sc.level is not null)::int) * 10
    + (sc.programme_id is not null)::int * 3 + (sc.department_id is not null)::int * 2 + (sc.level is not null)::int;
  if exists (
    select 1 from public.grading_scales x
     where x.is_active and x.id <> p_scale
       and ((x.department_id is not null)::int + (x.programme_id is not null)::int + (x.level is not null)::int) * 10
         + (x.programme_id is not null)::int * 3 + (x.department_id is not null)::int * 2 + (x.level is not null)::int = v_specificity
       and (x.department_id is null or sc.department_id is null or x.department_id = sc.department_id)
       and (x.programme_id is null or sc.programme_id is null or x.programme_id = sc.programme_id)
       and (x.level is null or sc.level is null or x.level = sc.level)
       and not (x.department_id is not distinct from sc.department_id
         and x.programme_id is not distinct from sc.programme_id
         and x.level is not distinct from sc.level)
  ) then raise exception 'Another active scale with equal priority overlaps this scope'; end if;
  for r in select * from public.grading_rules where scale_id = p_scale order by min_score loop
    if r.letter !~ '^[A-F]$' then raise exception 'Grade letter must be A, B, C, D, E or F'; end if;
    if length(btrim(r.remark)) = 0 then raise exception 'A remark is required for every grade'; end if;
    if r.min_score <> prev + 0.01 then raise exception 'Grade boundaries have a gap or overlap at %', r.min_score; end if;
    if r.max_score > v_top then raise exception 'Grade boundary exceeds maximum score %', v_top; end if;
    if r.min_score < sc.pass_mark and r.max_score >= sc.pass_mark then
      raise exception 'A grade range cannot cross the minimum passing score'; end if;
    if r.is_pass is distinct from (r.min_score >= sc.pass_mark) then
      raise exception 'Pass status must match the minimum passing score of %', sc.pass_mark; end if;
    prev := r.max_score;
  end loop;
  if prev <> v_top then raise exception 'Grade boundaries must end at %', v_top; end if;
end $$;

create or replace function public.guard_grading_scale() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    if new.is_active then
      raise exception 'Activate grading scales through the grading settings' using errcode = '42501';
    end if;
    return new;
  end if;
  if tg_op = 'DELETE' then
    if old.is_active or exists (select 1 from public.results where scale_id = old.id) then
      raise exception 'An active or used grading scale cannot be deleted' using errcode = '42501';
    end if;
    return old;
  end if;
  if new.is_active is distinct from old.is_active then
    if not public.has_permission('grading.manage') then raise exception 'Not authorised' using errcode = '42501'; end if;
    if new.is_active then perform public.validate_grading_scale_activation(new.id); end if;
  end if;
  if (new.name, new.pass_mark, new.department_id, new.programme_id, new.level, new.score_basis)
       is distinct from
     (old.name, old.pass_mark, old.department_id, old.programme_id, old.level, old.score_basis)
     and (old.is_active or exists (select 1 from public.results where scale_id = old.id)) then
    raise exception 'An active or used grading scale cannot be edited; create a new scale' using errcode = '42501';
  end if;
  if new.programme_id is not null then
    if not exists (
      select 1 from public.programmes p
       where p.id = new.programme_id and (new.department_id is null or p.department_id = new.department_id)
         and (new.level is null or new.level <= p.max_level)
    ) then raise exception 'Programme, department and level scopes do not match'; end if;
  end if;
  return new;
end $$;
create trigger trg_guard_grading_scale
  before insert or update or delete on public.grading_scales
  for each row execute function public.guard_grading_scale();

create or replace function public.validate_grading_scale_scope() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.programme_id is not null and not exists (
    select 1 from public.programmes p
     where p.id = new.programme_id and (new.department_id is null or p.department_id = new.department_id)
       and (new.level is null or new.level <= p.max_level)
  ) then raise exception 'Programme, department and level scopes do not match'; end if;
  return new;
end $$;
create trigger trg_validate_grading_scale_scope
  before insert or update on public.grading_scales
  for each row execute function public.validate_grading_scale_scope();

create or replace function public.recalculate_scale_pass_flags() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.pass_mark is distinct from old.pass_mark then
    update public.grading_rules
       set is_pass = min_score >= new.pass_mark
     where scale_id = new.id and is_pass is distinct from (min_score >= new.pass_mark);
  end if;
  return new;
end $$;
create trigger trg_recalculate_scale_pass_flags
  after update of pass_mark on public.grading_scales
  for each row execute function public.recalculate_scale_pass_flags();

create or replace function public.resolve_grading_scale(p_student uuid)
returns uuid language plpgsql stable security definer set search_path = '' as $$
declare v_scale uuid; v_matches integer;
begin
  select gs.id into v_scale
    from public.grading_scales gs
    join public.students s on s.id = p_student
   where gs.is_active
     and (gs.department_id is null or gs.department_id = s.department_id)
     and (gs.programme_id is null or gs.programme_id = s.programme_id)
     and (gs.level is null or gs.level = s.level)
   order by (
     ((gs.department_id is not null)::int + (gs.programme_id is not null)::int + (gs.level is not null)::int) * 10
     + (gs.programme_id is not null)::int * 3 + (gs.department_id is not null)::int * 2 + (gs.level is not null)::int
   ) desc
   limit 1;
  if v_scale is null then raise exception 'No active grading scale matches this student'; end if;
  select count(*) into v_matches
    from public.grading_scales gs, public.grading_scales best
   where best.id = v_scale and gs.is_active
     and (gs.department_id is null or gs.department_id = (select department_id from public.students where id = p_student))
     and (gs.programme_id is null or gs.programme_id = (select programme_id from public.students where id = p_student))
     and (gs.level is null or gs.level = (select level from public.students where id = p_student))
     and (
       ((gs.department_id is not null)::int + (gs.programme_id is not null)::int + (gs.level is not null)::int) * 10
       + (gs.programme_id is not null)::int * 3 + (gs.department_id is not null)::int * 2 + (gs.level is not null)::int
     ) = (
       ((best.department_id is not null)::int + (best.programme_id is not null)::int + (best.level is not null)::int) * 10
       + (best.programme_id is not null)::int * 3 + (best.department_id is not null)::int * 2 + (best.level is not null)::int
     );
  if v_matches <> 1 then raise exception 'More than one equally specific active grading scale matches this student'; end if;
  return v_scale;
end $$;

create or replace function public.compute_grade_details(p_score numeric, p_scale uuid)
returns table (letter text, grade_point numeric, is_pass boolean, remark text)
language plpgsql stable security definer set search_path = '' as $$
declare v_count integer;
begin
  select count(*) into v_count from public.grading_rules r
   where r.scale_id = p_scale and p_score >= r.min_score and p_score <= r.max_score;
  if v_count <> 1 then
    raise exception 'Score % must match exactly one rule in grading scale %', p_score, p_scale using errcode = 'P0002';
  end if;
  return query select r.letter, r.grade_point, r.is_pass, r.remark
    from public.grading_rules r
   where r.scale_id = p_scale and p_score >= r.min_score and p_score <= r.max_score;
end $$;

create or replace function public.activate_grading_scale(p_scale uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare sc public.grading_scales;
begin
  if not public.has_permission('grading.manage') then raise exception 'Not authorised' using errcode = '42501'; end if;
  select * into sc from public.grading_scales where id = p_scale for update;
  if not found then raise exception 'Grading scale not found'; end if;
  update public.grading_scales
     set is_active = false
   where id <> p_scale and is_active
     and department_id is not distinct from sc.department_id
     and programme_id is not distinct from sc.programme_id
     and level is not distinct from sc.level;
  perform public.validate_grading_scale_activation(p_scale);
  update public.grading_scales
     set is_active = true, requires_policy_confirmation = false
   where id = p_scale;
end $$;

create or replace function public.deactivate_grading_scale(p_scale uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.has_permission('grading.manage') then raise exception 'Not authorised' using errcode = '42501'; end if;
  if not exists (select 1 from public.grading_scales where id = p_scale and is_active) then
    raise exception 'Active grading scale not found'; end if;
  update public.grading_scales set is_active = false where id = p_scale;
end $$;

create or replace function public.delete_grading_scale(p_scale uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.has_permission('grading.manage') then raise exception 'Not authorised' using errcode = '42501'; end if;
  if not exists (select 1 from public.grading_scales where id = p_scale) then raise exception 'Grading scale not found'; end if;
  if exists (select 1 from public.grading_scales where id = p_scale and is_active)
     or exists (select 1 from public.results where scale_id = p_scale) then
    raise exception 'An active or used grading scale cannot be deleted' using errcode = '42501';
  end if;
  delete from public.grading_rules where scale_id = p_scale;
  delete from public.grading_scales where id = p_scale;
end $$;

create or replace function public.submit_results(p_course uuid, p_semester uuid) returns integer
language plpgsql security definer set search_path = '' as $$
declare r public.results; g record; n integer := 0; v_deadline timestamptz; v_enrolled integer;
        v_max numeric; v_percentage numeric; v_grade_score numeric; v_scale uuid; v_basis text;
begin
  if not public.lecturer_teaches_course(p_course, p_semester) then raise exception 'Not assigned to this course' using errcode = '42501'; end if;
  select result_submission_deadline into v_deadline from public.semesters where id = p_semester;
  if v_deadline is not null and now() > v_deadline then raise exception 'Result submission deadline has passed'; end if;
  v_max := public._setting_num('results.max_ca_score') + public._setting_num('results.max_exam_score');
  if v_max is null or v_max <= 0 then raise exception 'Maximum scores must be configured first'; end if;
  select count(*) into v_enrolled from public.registration_items ri join public.course_registrations cr on cr.id = ri.registration_id
   where ri.course_id = p_course and cr.semester_id = p_semester and cr.status = 'approved';
  if v_enrolled = 0 or (select count(*) from public.results where course_id = p_course and semester_id = p_semester
        and ca_score is not null and exam_score is not null) <> v_enrolled then
    raise exception 'Scores must be completed for all % enrolled students', v_enrolled; end if;
  for r in select * from public.results where course_id = p_course and semester_id = p_semester and status in ('draft', 'rejected') for update loop
    v_scale := public.resolve_grading_scale(r.student_id);
    select score_basis into v_basis from public.grading_scales where id = v_scale;
    v_percentage := round(r.total_score * 100 / v_max, 2);
    v_grade_score := case when v_basis = 'percentage' then v_percentage else r.total_score end;
    select * into g from public.compute_grade_details(v_grade_score, v_scale);
    update public.results set scale_id = v_scale, maximum_score = v_max, percentage_score = v_percentage,
      grade = g.letter, grade_point = g.grade_point, remark = g.remark, is_pass = g.is_pass,
      status = 'submitted', submitted_at = now() where id = r.id;
    insert into public.result_approvals (result_id, action, actor_id) values (r.id, 'submitted', (select auth.uid()));
    n := n + 1;
  end loop;
  if n = 0 then raise exception 'Nothing to submit'; end if;
  perform public._notify(ur.user_id, 'results', 'Results submitted for review')
    from public.user_roles ur join public.roles ro on ro.id = ur.role_id and ro.code = 'hod'
    where ur.department_id = public.course_department(p_course);
  return n;
end $$;

create or replace function public.amend_result(p_result uuid, p_ca numeric, p_exam numeric, p_requested_by uuid, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare r public.results; g record; v_percentage numeric; v_grade_score numeric; v_basis text;
begin
  select * into r from public.results where id = p_result for update;
  if not found then raise exception 'Result not found'; end if;
  if not public.has_permission('results.amend', public.course_department(r.course_id)) then raise exception 'Not authorised' using errcode = '42501'; end if;
  if r.status <> 'published' then raise exception 'Only published results are amended here'; end if;
  if p_requested_by is null or p_requested_by = (select auth.uid()) then raise exception 'Requester and authoriser must be different people'; end if;
  if length(btrim(coalesce(p_reason, ''))) < 10 then raise exception 'A reason of at least 10 characters is required'; end if;
  if p_ca is null or p_exam is null or r.maximum_score <= 0 then raise exception 'Valid scores and the original maximum are required'; end if;
  v_percentage := round((p_ca + p_exam) * 100 / r.maximum_score, 2);
  select score_basis into v_basis from public.grading_scales where id = r.scale_id;
  v_grade_score := case when v_basis = 'percentage' then v_percentage else p_ca + p_exam end;
  select * into g from public.compute_grade_details(v_grade_score, r.scale_id);
  perform set_config('campusflow.amendment', 'on', true);
  update public.results set ca_score = p_ca, exam_score = p_exam, percentage_score = v_percentage,
    grade = g.letter, grade_point = g.grade_point, remark = g.remark, is_pass = g.is_pass where id = r.id;
  perform set_config('campusflow.amendment', 'off', true);
  insert into public.result_amendments (result_id, old_ca, old_exam, old_grade, new_ca, new_exam, new_grade, reason, requested_by, authorised_by)
    values (r.id, r.ca_score, r.exam_score, r.grade, p_ca, p_exam, g.letter, p_reason, p_requested_by, (select auth.uid()));
  perform public._notify((select profile_id from public.students where id = r.student_id), 'results', 'A published result was amended');
end $$;

create or replace function public._has_passed(p_student uuid, p_course uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.results r
    where r.student_id = p_student and r.course_id = p_course and r.status = 'published' and r.is_pass) $$;

create or replace function public.report_course_performance(p_semester uuid default null, p_department uuid default null, p_programme uuid default null, p_level smallint default null)
returns table (department text, course_code text, course_title text, semester text, session text, students int, mean_score numeric, min_score numeric, max_score numeric, pass_rate numeric)
language sql stable security definer set search_path = '' as $$
  select d.name, c.code, c.title, sem.name, a.name, count(*)::int,
         round(avg(r.percentage_score), 1), min(r.percentage_score), max(r.percentage_score),
         round(100.0 * count(*) filter (where r.is_pass) / count(*), 1)
  from public.results r join public.courses c on c.id = r.course_id join public.departments d on d.id = c.department_id
    join public.semesters sem on sem.id = r.semester_id join public.academic_sessions a on a.id = sem.session_id join public.students s on s.id = r.student_id
  where r.status = 'published' and (p_semester is null or r.semester_id = p_semester) and (p_department is null or c.department_id = p_department)
    and (p_programme is null or s.programme_id = p_programme) and (p_level is null or s.level = p_level)
    and c.department_id = any((select public.permitted_departments('reports.view'))::uuid[])
  group by d.name, c.code, c.title, sem.name, a.name, sem.start_date order by sem.start_date desc, c.code $$;

-- Scales and their rules are intentionally read-only to ordinary users and writable by grading managers.
revoke all on function public.validate_grading_scale_activation(uuid), public.resolve_grading_scale(uuid), public.compute_grade_details(numeric, uuid),
  public.deactivate_grading_scale(uuid), public.delete_grading_scale(uuid) from public, anon;
revoke all on function public.activate_grading_scale(uuid), public.deactivate_grading_scale(uuid),
  public.delete_grading_scale(uuid) from public, anon;
grant execute on function public.activate_grading_scale(uuid), public.deactivate_grading_scale(uuid),
  public.delete_grading_scale(uuid) to authenticated;

commit;
