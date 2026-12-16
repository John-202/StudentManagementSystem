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
