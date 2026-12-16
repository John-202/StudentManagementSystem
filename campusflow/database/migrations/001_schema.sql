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
