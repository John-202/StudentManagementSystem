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
