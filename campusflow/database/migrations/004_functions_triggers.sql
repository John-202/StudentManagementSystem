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
