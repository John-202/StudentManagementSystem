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
