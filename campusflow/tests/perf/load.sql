set session_replication_role = replica;   -- bulk load: skip audit/guard triggers (superuser also bypasses RLS)
\timing off
insert into departments (id, code, name) select gen_random_uuid(), 'D'||lpad(g::text,2,'0'), 'Department '||g from generate_series(1,10) g;
insert into programmes (id, department_id, code, name, duration_years, max_level)
  select gen_random_uuid(), d.id, 'P'||g||'-'||p, 'Programme '||g||'-'||p, 4, 4 from (select id, row_number() over (order by code) g from departments) d, generate_series(1,4) p;
insert into academic_sessions (id, name, start_date, end_date, is_active) values ('b0000000-0000-0000-0000-000000000001', '2026/27', '2026-09-01', '2027-07-31', true);
insert into semesters (id, session_id, name, sequence, start_date, end_date, is_active, registration_opens_at, registration_closes_at)
  values ('c0000000-0000-0000-0000-000000000001', 'b0000000-0000-0000-0000-000000000001', 'Semester 1', 1, '2026-09-01', '2027-01-31', true, now() - interval '1 day', now() + interval '30 days');
insert into courses (id, code, title, credit_units, department_id, level, semester_number)
  select gen_random_uuid(), 'C'||d.g||lpad(c::text,3,'0'), 'Course '||c, 3, d.id, ((c-1)%4)+1, 1 from (select id, row_number() over (order by code) g from departments) d, generate_series(1,30) c;
create temp table cr as select c.id, c.department_id, c.level, row_number() over (partition by c.department_id, c.level order by c.code) rn from courses c;
insert into course_programmes select c.id, (select p.id from programmes p where p.department_id = c.department_id order by p.code limit 1) from courses c;
-- users
create temp table u as select gen_random_uuid() id, g rn from generate_series(1, 20000 + 300 + 20) g;
insert into auth.users (id, email) select id, 'user'||rn||'@bench.test' from u;
insert into profiles (id, email, first_name, last_name, status) select id, 'user'||rn||'@bench.test', (array['Ann','Bo','Cy','Di','Ed','Flo'])[1+rn%6], (array['Smith','Jones','Bee','Khan','Kamara','Conteh','Turay'])[1+rn%7]||rn, 'active' from u;
create temp table dep as select id, row_number() over (order by code) g from departments;
create temp table pr as select id, department_id, row_number() over (partition by department_id order by code) n from programmes;
insert into students (id, profile_id, student_number, first_name, last_name, date_of_birth, department_id, programme_id, level, admission_year)
  select gen_random_uuid(), u.id, 'S'||lpad(u.rn::text,6,'0'), 'F'||u.rn, p.last_name, '2004-01-01', d.id, (select pr.id from pr where pr.department_id = d.id and pr.n = 1+u.rn%4), 1+u.rn%4, 2025
  from u join profiles p on p.id = u.id join dep d on d.g = 1+u.rn%10 where u.rn <= 20000;
insert into lecturers (id, profile_id, staff_number, department_id) select gen_random_uuid(), u.id, 'L'||u.rn, d.id from u join dep d on d.g = 1+u.rn%10 where u.rn > 20000 and u.rn <= 20300;
insert into course_registrations (id, student_id, semester_id, status, total_credits, submitted_at) select gen_random_uuid(), s.id, 'c0000000-0000-0000-0000-000000000001', 'approved', 18, now() from students s;
insert into registration_items (id, registration_id, course_id, credit_units)
  select gen_random_uuid(), r.id, cr.id, 3 from course_registrations r join students s on s.id = r.student_id join cr on cr.department_id = s.department_id and cr.level = s.level and cr.rn <= 6;
insert into grading_scales (id, name, is_active, requires_policy_confirmation) values ('90000000-0000-0000-0000-000000000001', 'Bench', true, false);
insert into grading_rules (scale_id, letter, min_score, max_score, grade_point, is_pass) values ('90000000-0000-0000-0000-000000000001','F',0,49.99,0,false),('90000000-0000-0000-0000-000000000001','C',50,59.99,2,true),('90000000-0000-0000-0000-000000000001','B',60,69.99,3,true),('90000000-0000-0000-0000-000000000001','A',70,100,4,true);
insert into results (id, registration_item_id, student_id, course_id, semester_id, scale_id, ca_score, exam_score, grade, grade_point, status, published_at)
  select gen_random_uuid(), ri.id, r.student_id, ri.course_id, r.semester_id, '90000000-0000-0000-0000-000000000001', t.ca, t.ex,
         case when t.ca+t.ex>=70 then 'A' when t.ca+t.ex>=60 then 'B' when t.ca+t.ex>=50 then 'C' else 'F' end, case when t.ca+t.ex>=70 then 4 when t.ca+t.ex>=60 then 3 when t.ca+t.ex>=50 then 2 else 0 end, 'published', now()
  from registration_items ri join course_registrations r on r.id = ri.registration_id, lateral (select (random()*40)::numeric(5,2) ca, (random()*60)::numeric(5,2) ex) t;
insert into lecturer_courses (lecturer_id, course_id, semester_id)
  select l.id, c.id, 'c0000000-0000-0000-0000-000000000001'
  from (select id, department_id, row_number() over (partition by department_id order by staff_number) n, count(*) over (partition by department_id) k from lecturers) l
  join (select id, department_id, row_number() over (partition by department_id order by code) n from courses) c on c.department_id = l.department_id and l.n = 1 + (c.n % l.k);
update system_settings set value = 'null' where false;
insert into user_roles (user_id, role_id, department_id) select u.id, (select id from roles where code='student'), null from u where u.rn <= 20000;
insert into user_roles (user_id, role_id, department_id) select u.id, (select id from roles where code='lecturer'), null from u where u.rn > 20000 and u.rn <= 20300;
-- 3 staff users: sysadmin (rn 20301), dept admin D01 (20302), HOD D01 (20303)
insert into user_roles (user_id, role_id, department_id) select u.id, (select id from roles where code='system_admin'), null from u where u.rn = 20301;
insert into user_roles (user_id, role_id, department_id) select u.id, (select id from roles where code='dept_admin'), (select id from dep where g=1) from u where u.rn = 20302;
insert into user_roles (user_id, role_id, department_id) select u.id, (select id from roles where code='hod'), (select id from dep where g=1) from u where u.rn = 20303;
update system_settings set value = '"credit_weighted"' where key = 'gpa.calculation_method';
analyze;
select 'students', count(*) from students union all select 'items', count(*) from registration_items union all select 'results', count(*) from results union all select 'lecturer_courses', count(*) from lecturer_courses;
