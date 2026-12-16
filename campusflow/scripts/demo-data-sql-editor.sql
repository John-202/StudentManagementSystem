-- DEMO DATA: fills every dashboard with realistic sample data so you can see the system working. DEVELOPMENT / STAGING ONLY.
-- Order: 1) database/all-in-one.sql  2) database/seed/dev_seed_sql_editor.sql  3) create the 5 demo users in Authentication (auto-confirm):
--          admin@campusflow.demo  deptadmin@campusflow.demo  hod@campusflow.demo  lecturer@campusflow.demo  student@campusflow.demo
--        4) run this file. Safe to re-run (skips if already loaded). Delete the demo users and data before any real use.
do $$
declare
  v_dept uuid := (select id from public.departments where code = 'CSC'); v_math uuid := (select id from public.departments where code = 'MTH');
  v_prog uuid := (select id from public.programmes where code = 'BSC-CSC'); v_progm uuid := (select id from public.programmes where code = 'BSC-MTH');
  v_sem uuid := (select id from public.semesters where is_active limit 1); v_scale uuid := (select id from public.grading_scales where is_active limit 1);
  c1 uuid := (select id from public.courses where code = 'CSC101'); c2 uuid := (select id from public.courses where code = 'CSC102'); c3 uuid := (select id from public.courses where code = 'CSC201');
  rec record; v_uid uuid; v_admin uuid; v_hod uuid; v_lec uuid; v_lec_profile uuid; v_reg uuid; v_item uuid; v_res uuid; v_st uuid; v_ann public.announcements; v_total numeric; g record;
  v_first text[] := array['Amina','Brian','Chloe','Daniel','Esther','Farid','Grace','Henry','Isla','Jamal','Kara','Liam'];
  v_last  text[] := array['Mensah','Okafor','Bangura','Conteh','Diallo','Kamara','Sesay','Turay','Koroma','Jalloh','Fofanah','Bah'];
  i int; v_ca numeric; v_ex numeric; v_status public.registration_status;
begin
  if v_dept is null or v_sem is null or v_scale is null or c1 is null then raise exception 'Run database/seed/dev_seed_sql_editor.sql first.'; end if;
  if exists (select 1 from public.students where student_number = 'DEV20260001') then raise notice 'Demo data already loaded; nothing to do.'; return; end if;

  -- 1. The five demo accounts -------------------------------------------------------------------------------------------------
  for rec in select * from (values ('admin@campusflow.demo', 'Alex', 'Admin', 'system_admin'), ('deptadmin@campusflow.demo', 'Dana', 'Departments', 'dept_admin'), ('hod@campusflow.demo', 'Harper', 'Head', 'hod'),
                                   ('lecturer@campusflow.demo', 'Lee', 'Lecturer', 'lecturer'), ('student@campusflow.demo', 'Sam', 'Student', 'student')) v(email, first, last, role) loop
    select id into v_uid from auth.users where lower(email) = rec.email limit 1;
    if v_uid is null then raise notice 'Skipping %: create this user in Authentication first.', rec.email; continue; end if;
    insert into public.profiles (id, email, first_name, last_name, status) values (v_uid, rec.email, rec.first, rec.last, 'active') on conflict (id) do nothing;
    insert into public.user_roles (user_id, role_id, department_id) select v_uid, r.id, case when rec.role in ('dept_admin', 'hod') then v_dept end from public.roles r where r.code = rec.role on conflict do nothing;
    if rec.role = 'system_admin' then v_admin := v_uid; elsif rec.role = 'hod' then v_hod := v_uid; end if;
    if rec.role = 'lecturer' then
      v_lec_profile := v_uid;
      insert into public.lecturers (profile_id, staff_number, title, department_id) values (v_uid, 'DEVSTF001', 'Dr.', v_dept) on conflict (profile_id) do nothing;
    elsif rec.role = 'student' then
      insert into public.students (profile_id, student_number, first_name, last_name, gender, date_of_birth, department_id, programme_id, level, admission_year, phone)
        values (v_uid, 'DEV20260001', rec.first, rec.last, 'undisclosed', '2006-03-14', v_dept, v_prog, 1, 2026, '+000 00 000000') on conflict (profile_id) do nothing;
    end if;
  end loop;
  v_admin := coalesce(v_admin, (select ur.user_id from public.user_roles ur join public.roles r on r.id = ur.role_id and r.code = 'system_admin' limit 1));
  select id into v_lec from public.lecturers where staff_number = 'DEVSTF001';
  if v_lec is not null then
    insert into public.lecturer_courses (lecturer_id, course_id, semester_id) select v_lec, c, v_sem from unnest(array[c1, c2, c3]) c on conflict do nothing;
  end if;

  -- 2. Twelve more students WITHOUT logins (so charts have shape). Optional: skipped if this project's auth.users has a different shape.
  begin
    for i in 1..12 loop
      v_uid := gen_random_uuid();
      insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at, raw_app_meta_data, raw_user_meta_data)
        values ('00000000-0000-0000-0000-000000000000', v_uid, 'authenticated', 'authenticated', format('demo.student%s@campusflow.demo', lpad(i::text, 2, '0')), '', now(), now(), now(), '{"provider":"email","providers":["email"]}', '{}');
      insert into public.profiles (id, email, first_name, last_name, status) values (v_uid, format('demo.student%s@campusflow.demo', lpad(i::text, 2, '0')), v_first[i], v_last[i], case when i = 12 then 'suspended' else 'active' end::public.account_status);
      insert into public.user_roles (user_id, role_id) select v_uid, id from public.roles where code = 'student';
      insert into public.students (profile_id, student_number, first_name, last_name, gender, date_of_birth, department_id, programme_id, level, admission_year, academic_status)
        values (v_uid, format('DEV2026%s', lpad((i + 1)::text, 4, '0')), v_first[i], v_last[i], (array['female', 'male'])[1 + i % 2]::public.gender_type, '2005-06-01',
                case when i % 4 = 0 then v_math else v_dept end, case when i % 4 = 0 then v_progm else v_prog end, 1 + i % 3, 2025 + i % 2, case when i = 11 then 'deferred' else 'active' end::public.student_status);
    end loop;
  exception when others then raise notice 'Skipped the optional extra demo students (%).', sqlerrm; end;

  -- 3. Registrations for the CSC students at level 1-2 (approved / pending / rejected / draft) ----------------------------------
  i := 0;
  for rec in select s.id sid, s.profile_id pid, s.student_number num from public.students s where s.department_id = v_dept order by s.student_number loop
    i := i + 1;
    v_status := case when i <= 6 then 'approved' when i <= 8 then 'pending_approval' when i = 9 then 'rejected' else 'draft' end;
    insert into public.course_registrations (student_id, semester_id, status, total_credits) values (rec.sid, v_sem, 'draft', 6) on conflict (student_id, semester_id) do nothing returning id into v_reg;
    if v_reg is null then continue; end if;
    insert into public.registration_items (registration_id, course_id, credit_units) values (v_reg, c1, 3), (v_reg, c2, 3);
    update public.course_registrations set status = v_status, submitted_at = case when v_status <> 'draft' then now() - make_interval(hours => i) end,
      reviewed_by = case when v_status in ('approved', 'rejected') then v_hod end, reviewed_at = case when v_status in ('approved', 'rejected') then now() end,
      review_comment = case when v_status = 'rejected' then 'Please confirm the course load with your advisor.' end where id = v_reg;
    v_reg := null;
  end loop;

  -- 4. Results: CSC101 published, CSC102 submitted (waiting for the HOD) ------------------------------------------------------
  i := 0;
  for rec in select ri.id item, cr.student_id sid, ri.course_id cid from public.registration_items ri join public.course_registrations cr on cr.id = ri.registration_id
             where cr.semester_id = v_sem and cr.status = 'approved' and ri.course_id in (c1, c2) order by cr.student_id, ri.course_id loop
    i := i + 1; v_ca := 18 + (i * 7) % 22; v_ex := 20 + (i * 13) % 40; v_total := v_ca + v_ex;
    select * into g from public.compute_grade(v_total, v_scale);
    insert into public.results (registration_item_id, student_id, course_id, semester_id, ca_score, exam_score, entered_by) values (rec.item, rec.sid, rec.cid, v_sem, v_ca, v_ex, v_lec_profile) returning id into v_res;
    update public.results set status = 'submitted', scale_id = v_scale, grade = g.letter, grade_point = g.grade_point, submitted_at = now() - interval '3 days' where id = v_res;
    insert into public.result_approvals (result_id, action, actor_id, created_at) select v_res, 'submitted', v_lec_profile, now() - interval '3 days' where v_lec_profile is not null;
    if rec.cid = c1 then
      update public.results set status = 'approved' where id = v_res;
      update public.results set status = 'published', published_at = now() - interval '1 day' where id = v_res;
      insert into public.result_approvals (result_id, action, actor_id, created_at) select v_res, a, v_hod, now() - interval '2 days' from unnest(array['approved', 'published']) a where v_hod is not null;
      select profile_id into v_uid from public.students where id = rec.sid; perform public._notify(v_uid, 'results', 'Results published', 'CSC101 results are now available.');
    end if;
  end loop;

  -- 5. Announcements (published, with notifications) ------------------------------------------------------------------------------
  if v_admin is not null then
    insert into public.announcements (title, body, status, department_id, publish_at, created_by) values ('Welcome to CampusFlow (demo)', E'This is sample data.\nExplore each role''s dashboard from the sign-in page.', 'published', null, now() - interval '2 hours', v_admin) returning * into v_ann; perform public._fan_out_announcement(v_ann);
    insert into public.announcements (title, body, status, department_id, level, publish_at, created_by) values ('Computer Science: lab safety briefing', 'All level 1 students attend the briefing before the first practical.', 'published', v_dept, 1, now() - interval '1 hour', v_admin) returning * into v_ann; perform public._fan_out_announcement(v_ann);
  end if;
  raise notice 'Demo data loaded.';
end $$;
