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
