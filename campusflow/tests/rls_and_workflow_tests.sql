-- CampusFlow DB tests: role impersonation against real RLS. Run after migrations 001-007 on a SCRATCH database:
--   psql -v ON_ERROR_STOP=1 -d <scratch_db> -f tests/rls_and_workflow_tests.sql
-- Everything runs in one transaction and is rolled back. First failure aborts with a message.
begin;
create schema tests;
grant usage on schema tests to anon, authenticated;

create function tests.login(p_uid uuid) returns void language plpgsql as $$
begin reset role; perform set_config('request.jwt.claim.sub', p_uid::text, true); set local role authenticated; end $$;
create function tests.anon() returns void language plpgsql as $$
begin reset role; perform set_config('request.jwt.claim.sub', '', true); set local role anon; end $$;
create function tests.su() returns void language plpgsql as $$
begin reset role; perform set_config('request.jwt.claim.sub', '', true); end $$;
create function tests.eq(p_actual anyelement, p_expected anyelement, p_name text) returns void language plpgsql as $$
begin
  if p_actual is distinct from p_expected then raise exception 'FAIL: % (expected %, got %)', p_name, p_expected, p_actual; end if;
  raise notice 'PASS: %', p_name;
end $$;
-- Passes only if the statement raises an error whose message matches p_pattern.
create function tests.throws(p_sql text, p_pattern text, p_name text) returns void language plpgsql as $$
begin
  begin execute p_sql;
  exception when others then
    if sqlerrm ~* p_pattern then raise notice 'PASS: %', p_name; return; end if;
    raise exception 'FAIL: % (wrong error: %)', p_name, sqlerrm;
  end;
  raise exception 'FAIL: % (no error raised)', p_name;
end $$;
create function tests.affected(p_sql text) returns bigint language plpgsql as $$
declare n bigint; begin execute p_sql; get diagnostics n = row_count; return n; end $$;
grant execute on all functions in schema tests to anon, authenticated;

-- Fixtures (as superuser) ---------------------------------------------------
select tests.su();
insert into auth.users (id, email) select ('00000000-0000-0000-0000-0000000000' || n)::uuid, 'u' || n || '@t.test'
  from unnest(array['01','02','03','04','05','06','07','08']) n;
-- 01 sysadmin, 02 dept admin A, 03 HOD A, 04 HOD B, 05 lecturer L1 (assigned), 06 lecturer L2 (unassigned), 07 student S1, 08 student S2
insert into profiles (id, email, first_name, last_name, status)
  select id, email, 'U', right(id::text, 2), 'active' from auth.users;
insert into departments (id, code, name) values ('d0000000-0000-0000-0000-00000000000a','DEPA','Dept A'),('d0000000-0000-0000-0000-00000000000b','DEPB','Dept B');
insert into programmes (id, department_id, code, name, duration_years, max_level) values
 ('a0000000-0000-0000-0000-00000000000a','d0000000-0000-0000-0000-00000000000a','PA','Prog A',4,4),
 ('a0000000-0000-0000-0000-00000000000b','d0000000-0000-0000-0000-00000000000b','PB','Prog B',4,4);
insert into user_roles (user_id, role_id, department_id) values
 ('00000000-0000-0000-0000-000000000001',(select id from roles where code='system_admin'),null),
 ('00000000-0000-0000-0000-000000000002',(select id from roles where code='dept_admin'),'d0000000-0000-0000-0000-00000000000a'),
 ('00000000-0000-0000-0000-000000000003',(select id from roles where code='hod'),'d0000000-0000-0000-0000-00000000000a'),
 ('00000000-0000-0000-0000-000000000004',(select id from roles where code='hod'),'d0000000-0000-0000-0000-00000000000b'),
 ('00000000-0000-0000-0000-000000000005',(select id from roles where code='lecturer'),null),
 ('00000000-0000-0000-0000-000000000006',(select id from roles where code='lecturer'),null),
 ('00000000-0000-0000-0000-000000000007',(select id from roles where code='student'),null),
 ('00000000-0000-0000-0000-000000000008',(select id from roles where code='student'),null);
insert into lecturers (id, profile_id, staff_number, department_id) values
 ('e0000000-0000-0000-0000-000000000005','00000000-0000-0000-0000-000000000005','L1','d0000000-0000-0000-0000-00000000000a'),
 ('e0000000-0000-0000-0000-000000000006','00000000-0000-0000-0000-000000000006','L2','d0000000-0000-0000-0000-00000000000a');
insert into students (id, profile_id, student_number, first_name, last_name, date_of_birth, department_id, programme_id, level, admission_year) values
 ('50000000-0000-0000-0000-000000000007','00000000-0000-0000-0000-000000000007','S1','Stu','One','2004-01-01','d0000000-0000-0000-0000-00000000000a','a0000000-0000-0000-0000-00000000000a',1,2025),
 ('50000000-0000-0000-0000-000000000008','00000000-0000-0000-0000-000000000008','S2','Stu','Two','2004-02-02','d0000000-0000-0000-0000-00000000000b','a0000000-0000-0000-0000-00000000000b',1,2025);
insert into academic_sessions (id, name, start_date, end_date) values ('b0000000-0000-0000-0000-000000000001','2026/27','2026-09-01','2027-07-31');
insert into semesters (id, session_id, name, sequence, start_date, end_date, registration_opens_at, registration_closes_at)
  values ('c0000000-0000-0000-0000-000000000001','b0000000-0000-0000-0000-000000000001','Sem 1',1,'2026-09-01','2027-01-31', now() - interval '1 day', now() + interval '1 day');
insert into courses (id, code, title, credit_units, department_id, level, semester_number) values
 ('f0000000-0000-0000-0000-000000000101','C101','Intro',3,'d0000000-0000-0000-0000-00000000000a',1,1),
 ('f0000000-0000-0000-0000-000000000102','C102','Basics',3,'d0000000-0000-0000-0000-00000000000a',1,1),
 ('f0000000-0000-0000-0000-000000000103','C103','Advanced',3,'d0000000-0000-0000-0000-00000000000a',1,1);
insert into course_programmes select id, 'a0000000-0000-0000-0000-00000000000a' from courses;
insert into course_prerequisites values ('f0000000-0000-0000-0000-000000000103','f0000000-0000-0000-0000-000000000101');
insert into lecturer_courses (lecturer_id, course_id, semester_id)
  values ('e0000000-0000-0000-0000-000000000005','f0000000-0000-0000-0000-000000000101','c0000000-0000-0000-0000-000000000001');
update system_settings set value = v.val from (values
 ('registration.min_credits','3'::jsonb),('registration.max_credits','6'),('registration.approval_required','true'),
 ('registration.block_completed_courses','true'),('results.max_ca_score','40'),('results.max_exam_score','60'),
 ('gpa.calculation_method','"credit_weighted"')) v(k,val) where key = v.k;
insert into grading_scales (id, name) values ('90000000-0000-0000-0000-000000000001','Test scale');
insert into grading_rules (scale_id, letter, min_score, max_score, grade_point, is_pass) values
 ('90000000-0000-0000-0000-000000000001','F',0,49.99,0,false),('90000000-0000-0000-0000-000000000001','C',50,59.99,2,true),
 ('90000000-0000-0000-0000-000000000001','B',60,69.99,3,true),('90000000-0000-0000-0000-000000000001','A',70,100,4,true);

-- 1. Anonymous ---------------------------------------------------------------
select tests.anon();
select tests.throws('select * from students', 'permission denied', 'anon cannot read students');
select tests.throws('select * from results', 'permission denied', 'anon cannot read results');
select tests.throws($$select public.calc_gpa('50000000-0000-0000-0000-000000000007')$$, 'permission denied', 'anon cannot call RPCs');

-- 2. Student isolation & write protection ---------------------------------------
select tests.login('00000000-0000-0000-0000-000000000007');
select tests.eq((select count(*) from students), 1::bigint, 'S1 sees only own student row');
select tests.eq((select count(*) from audit_logs), 0::bigint, 'student sees zero audit log rows');
select tests.throws($$insert into results (registration_item_id, student_id, course_id, semester_id) values (gen_random_uuid(), '50000000-0000-0000-0000-000000000007','f0000000-0000-0000-0000-000000000101','c0000000-0000-0000-0000-000000000001')$$, 'permission denied', 'student cannot insert results');
select tests.throws($$update course_registrations set status = 'approved'$$, 'permission denied', 'student cannot self-approve registration');
select tests.throws($$update students set level = 4$$, 'permission denied', 'student cannot edit academic record directly');
select tests.eq(tests.affected($$update system_settings set value = '99'$$), 0::bigint, 'student cannot change settings (0 rows)');

-- 3. Registration rules -----------------------------------------------------------
select tests.throws($$select public.save_registration_draft('c0000000-0000-0000-0000-000000000001', array['f0000000-0000-0000-0000-000000000101'::uuid,'f0000000-0000-0000-0000-000000000101'])$$, 'Duplicate', 'duplicate course rejected');
select tests.throws($$select public.save_registration_draft('c0000000-0000-0000-0000-000000000001', array['f0000000-0000-0000-0000-000000000103'::uuid])$$, 'prerequisite', 'unmet prerequisite rejected');
select tests.throws($$select public.save_registration_draft('c0000000-0000-0000-0000-000000000001', array['f0000000-0000-0000-0000-000000000101'::uuid,'f0000000-0000-0000-0000-000000000102','f0000000-0000-0000-0000-000000000103'])$$, 'prerequisite|Credit limit', 'over-limit/prereq rejected');
select tests.su(); update semesters set registration_closes_at = now() - interval '1 hour';
select tests.login('00000000-0000-0000-0000-000000000007');
select tests.throws($$select public.save_registration_draft('c0000000-0000-0000-0000-000000000001', array['f0000000-0000-0000-0000-000000000101'::uuid])$$, 'closed', 'registration outside window rejected');
select tests.su(); update semesters set registration_closes_at = now() + interval '1 day';
select tests.login('00000000-0000-0000-0000-000000000007');
select public.save_registration_draft('c0000000-0000-0000-0000-000000000001', array['f0000000-0000-0000-0000-000000000101'::uuid,'f0000000-0000-0000-0000-000000000102']);
select tests.eq((select total_credits from course_registrations), 6.0::numeric, 'draft saved with correct credit total');
select tests.eq(public.submit_registration('c0000000-0000-0000-0000-000000000001')::text, 'pending_approval', 'submit routes to pending_approval');
select tests.throws($$select public.save_registration_draft('c0000000-0000-0000-0000-000000000001', array['f0000000-0000-0000-0000-000000000101'::uuid])$$, 'locked', 'submitted registration is locked');
select tests.throws($$delete from registration_items$$, 'permission denied', 'student cannot edit items directly');

-- 4. Registration review & department scoping ---------------------------------------------
select tests.login('00000000-0000-0000-0000-000000000004'); -- HOD of other dept
select tests.eq((select count(*) from students where department_id = 'd0000000-0000-0000-0000-00000000000a'), 0::bigint, 'HOD B cannot see Dept A students');
select tests.throws($$select public.review_registration((select id from course_registrations limit 1), true)$$, 'not found|Not authorised', 'HOD B cannot review Dept A registration');
select tests.login('00000000-0000-0000-0000-000000000002'); -- Dept admin A
select tests.eq((select count(*) from students), 1::bigint, 'Dept admin A sees only Dept A students');
select public.review_registration((select id from course_registrations limit 1), true);
select tests.login('00000000-0000-0000-0000-000000000007');
select tests.eq((select status::text from course_registrations), 'approved', 'registration approved');
select tests.eq((select count(*) from notifications where read_at is null) > 0, true, 'student received notification');
select tests.throws($$update notifications set title = 'x'$$, 'permission denied', 'notification content is not editable');
update notifications set read_at = now();

-- 5. Results workflow -------------------------------------------------------------------------
select tests.login('00000000-0000-0000-0000-000000000006'); -- unassigned lecturer
select tests.throws($$select public.save_scores('f0000000-0000-0000-0000-000000000101','c0000000-0000-0000-0000-000000000001','[]')$$, 'Not assigned', 'unassigned lecturer blocked');
select tests.throws($$select * from public.lecturer_roster('f0000000-0000-0000-0000-000000000101','c0000000-0000-0000-0000-000000000001')$$, 'Not assigned', 'unassigned lecturer cannot read a roster');
select tests.eq((select count(*) from students), 0::bigint, 'unassigned lecturer sees no students');
select tests.login('00000000-0000-0000-0000-000000000005'); -- assigned lecturer
select tests.eq((select count(*) from students), 0::bigint, 'lecturers cannot read student records directly (PII)');
select tests.eq((select count(*) from public.lecturer_roster('f0000000-0000-0000-0000-000000000101','c0000000-0000-0000-0000-000000000001')), 1::bigint, 'assigned lecturer gets the enrolled student via the restricted roster');
select tests.eq((select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'students' and column_name in ('date_of_birth','address','phone')) > 0, true, 'sanity: those PII columns exist on students');
select tests.eq((select count(*) from pg_proc p where p.proname = 'lecturer_roster' and pg_get_function_result(p.oid) ~* '(date_of_birth|address|phone)'), 0::bigint, 'roster output has no PII columns');
select tests.eq(public.lecturer_student_count(), 1, 'lecturer student count');
select tests.throws(format($$select public.save_scores('f0000000-0000-0000-0000-000000000101','c0000000-0000-0000-0000-000000000001','[{"registration_item_id":"%s","ca":41,"exam":50}]')$$,
   (select ri.id from registration_items ri where ri.course_id='f0000000-0000-0000-0000-000000000101')), 'exceeds maximum', 'CA above maximum rejected');
select public.save_scores('f0000000-0000-0000-0000-000000000101','c0000000-0000-0000-0000-000000000001',
   format('[{"registration_item_id":"%s","ca":30,"exam":50}]', (select ri.id from registration_items ri where ri.course_id='f0000000-0000-0000-0000-000000000101'))::jsonb);
select tests.throws($$select public.submit_results('f0000000-0000-0000-0000-000000000101','c0000000-0000-0000-0000-000000000001')$$, 'No active grading scale', 'submission blocked until scale is active');
select tests.login('00000000-0000-0000-0000-000000000001');
select public.activate_grading_scale('90000000-0000-0000-0000-000000000001');
select tests.eq((select count(*) from audit_logs) > 0, true, 'sysadmin can read audit logs');
select tests.throws($$update audit_logs set action = 'x'$$, 'permission denied', 'audit logs not updatable via API');
select tests.login('00000000-0000-0000-0000-000000000005');
select tests.eq(public.submit_results('f0000000-0000-0000-0000-000000000101','c0000000-0000-0000-0000-000000000001'), 1, 'lecturer submits results');
select tests.throws($$select public.publish_results('f0000000-0000-0000-0000-000000000101','c0000000-0000-0000-0000-000000000001')$$, 'Not authorised', 'lecturer cannot publish');
select tests.throws($$update results set ca_score = 40$$, 'permission denied', 'lecturer cannot edit results directly');
select tests.login('00000000-0000-0000-0000-000000000007');
select tests.eq((select count(*) from results), 0::bigint, 'student cannot see unpublished results');
select tests.login('00000000-0000-0000-0000-000000000004');
select tests.throws($$select public.review_results('f0000000-0000-0000-0000-000000000101','c0000000-0000-0000-0000-000000000001', true)$$, 'Not authorised', 'HOD B cannot review Dept A results');
select tests.login('00000000-0000-0000-0000-000000000003');
select tests.throws($$select public.review_results('f0000000-0000-0000-0000-000000000101','c0000000-0000-0000-0000-000000000001', false)$$, 'comment is required', 'rejection requires comment');
select tests.eq(public.review_results('f0000000-0000-0000-0000-000000000101','c0000000-0000-0000-0000-000000000001', true), 1, 'HOD approves');
select tests.eq(public.publish_results('f0000000-0000-0000-0000-000000000101','c0000000-0000-0000-0000-000000000001'), 1, 'HOD publishes');
select tests.login('00000000-0000-0000-0000-000000000007');
select tests.eq((select grade from results), 'A', 'student sees published grade A');
select tests.eq((select gpa from public.calc_gpa('50000000-0000-0000-0000-000000000007')), 4.00::numeric, 'GPA = 4.00 (credit-weighted)');
select tests.throws($$select * from public.calc_gpa('50000000-0000-0000-0000-000000000008')$$, 'Not authorised', 'student cannot read another student GPA');
select tests.eq((select count(*) from result_approvals), 0::bigint, 'student cannot read approval history');

-- 6. Immutability & amendment --------------------------------------------------------------------
select tests.su();
select tests.throws($$update results set ca_score = 10$$, 'immutable', 'published result immutable even for superuser');
select tests.login('00000000-0000-0000-0000-000000000003');
select tests.throws($$select public.amend_result((select id from results), 20, 30, '00000000-0000-0000-0000-000000000003', 'Marks recheck approved by exams board')$$, 'different people', 'amendment needs separate requester');
select tests.throws($$select public.amend_result((select id from results), 20, 30, '00000000-0000-0000-0000-000000000005', 'short')$$, 'reason', 'amendment needs reason');
select public.amend_result((select id from results), 20, 30, '00000000-0000-0000-0000-000000000005', 'Marks recheck approved by exams board');
select tests.eq((select count(*) from result_amendments), 1::bigint, 'amendment recorded');
select tests.login('00000000-0000-0000-0000-000000000007');
select tests.eq((select grade from results), 'C', 'amended grade recomputed from frozen scale');
select tests.su();
select tests.eq((select count(*) from audit_logs where entity_table = 'results' and action = 'update') > 0, true, 'result changes audited');

-- 7. Context, provisioning, storage (migration 008) --------------------------------------------------
select tests.login('00000000-0000-0000-0000-000000000007');
select tests.eq((public.get_my_context()->>'student_id') is not null, true, 'context exposes student_id');
select tests.eq(public.get_my_context()->'roles'->0->>'code', 'student', 'context exposes verified role');
select tests.throws($$select public.provision_user(gen_random_uuid(), gen_random_uuid(), '{}')$$, 'permission denied', 'browser roles cannot call provision_user');
select tests.throws($$select public.set_my_avatar('00000000-0000-0000-0000-000000000008/x.png')$$, 'Invalid avatar path', 'avatar path must be own folder');
select public.set_my_avatar('00000000-0000-0000-0000-000000000007/avatar.png');
insert into storage.objects (bucket_id, name, owner) values ('avatars', '00000000-0000-0000-0000-000000000007/avatar.png', '00000000-0000-0000-0000-000000000007');
select tests.throws($$insert into storage.objects (bucket_id, name) values ('avatars', '00000000-0000-0000-0000-000000000008/evil.png')$$, 'row-level security', 'cannot upload into another user folder');
select tests.anon();
select tests.throws($$select public.get_my_context()$$, 'permission denied', 'anon cannot read context');

select tests.su();
insert into auth.users (id, email) values ('00000000-0000-0000-0000-000000000011', 'new1@t.test'), ('00000000-0000-0000-0000-000000000012', 'new2@t.test'),
  ('00000000-0000-0000-0000-000000000013', 'new3@t.test'), ('00000000-0000-0000-0000-000000000014', 'new4@t.test');
select tests.throws($$select public.provision_user('00000000-0000-0000-0000-000000000011','00000000-0000-0000-0000-000000000002',
  '{"role":"student","first_name":"N","last_name":"One","department_id":"d0000000-0000-0000-0000-00000000000a","student":{"date_of_birth":"2005-05-05","programme_id":"a0000000-0000-0000-0000-00000000000a","level":1,"admission_year":2026}}')$$,
  'not configured', 'student ID generation refuses when format unset');
update system_settings set value = '"CF{YYYY}{SEQ:5}"' where key = 'student.id_format';
select tests.eq(public.provision_user('00000000-0000-0000-0000-000000000011','00000000-0000-0000-0000-000000000002',
  '{"role":"student","first_name":"N","last_name":"One","department_id":"d0000000-0000-0000-0000-00000000000a","student":{"date_of_birth":"2005-05-05","programme_id":"a0000000-0000-0000-0000-00000000000a","level":1,"admission_year":2026}}')->>'identifier',
  'CF202600001', 'dept admin provisions student with generated ID');
select tests.eq(public.provision_user('00000000-0000-0000-0000-000000000012','00000000-0000-0000-0000-000000000002',
  '{"role":"student","first_name":"N","last_name":"Two","department_id":"d0000000-0000-0000-0000-00000000000a","student":{"date_of_birth":"2005-05-05","programme_id":"a0000000-0000-0000-0000-00000000000a","level":1,"admission_year":2026}}')->>'identifier',
  'CF202600002', 'ID sequence increments');
select tests.throws($$select public.provision_user('00000000-0000-0000-0000-000000000013','00000000-0000-0000-0000-000000000002',
  '{"role":"student","first_name":"N","last_name":"X","department_id":"d0000000-0000-0000-0000-00000000000b","student":{"date_of_birth":"2005-05-05","programme_id":"a0000000-0000-0000-0000-00000000000b","level":1,"admission_year":2026}}')$$,
  'Not authorised', 'dept admin cannot provision into another department');
select tests.throws($$select public.provision_user('00000000-0000-0000-0000-000000000013','00000000-0000-0000-0000-000000000002',
  '{"role":"system_admin","first_name":"N","last_name":"X"}')$$, 'Not authorised', 'dept admin cannot create administrators');
select tests.throws($$select public.provision_user('00000000-0000-0000-0000-000000000013','00000000-0000-0000-0000-000000000002',
  '{"role":"lecturer","first_name":"N","last_name":"L","department_id":"d0000000-0000-0000-0000-00000000000a"}')$$, 'not configured', 'lecturer ID generation refuses when format unset');
select tests.eq((select count(*) from profiles where id in ('00000000-0000-0000-0000-000000000013')), 0::bigint, 'failed provisioning leaves no partial rows');
select tests.eq(public.provision_user('00000000-0000-0000-0000-000000000014','00000000-0000-0000-0000-000000000001',
  '{"role":"system_admin","first_name":"New","last_name":"Admin"}')->>'user_id', '00000000-0000-0000-0000-000000000014', 'sysadmin provisions another admin');

-- 8. Admin RPCs (migration 009) ---------------------------------------------------------------------------------
select tests.login('00000000-0000-0000-0000-000000000002'); -- dept admin A
select public.update_student('50000000-0000-0000-0000-000000000007', '{"phone":"+232 76 000111","middle_name":"Q","level":2}');
select tests.eq((select phone from students where id = '50000000-0000-0000-0000-000000000007'), '+232 76 000111', 'dept admin edits own-department student');
select tests.throws($$select public.update_student('50000000-0000-0000-0000-000000000007', '{"department_id":"d0000000-0000-0000-0000-00000000000b"}')$$, 'cannot be changed', 'department change refused');
select tests.throws($$select public.update_student('50000000-0000-0000-0000-000000000007', '{"first_name":"  "}')$$, 'First name is required', 'blank required field refused');
select tests.throws($$select public.update_student('50000000-0000-0000-0000-000000000008', '{"phone":"+232 1"}')$$, 'Not authorised', 'dept admin cannot edit other department student');
select tests.throws($$select public.update_student('50000000-0000-0000-0000-000000000007', '{"level":9}')$$, 'exceeds programme maximum', 'level above programme maximum refused');
select tests.eq((select phone from profiles where id = '00000000-0000-0000-0000-000000000007'), '+232 76 000111', 'profile phone synced atomically');
select public.set_account_status('00000000-0000-0000-0000-000000000007', 'suspended');
select tests.su();
select tests.eq((select status::text from profiles where id = '00000000-0000-0000-0000-000000000007'), 'suspended', 'dept admin suspends own-department student');
select tests.eq(public.current_student_id() is null, true, 'sanity: helper needs a login');
select tests.login('00000000-0000-0000-0000-000000000007');
select tests.eq(public.current_student_id() is null, true, 'suspended student loses student identity in RLS helpers');
select tests.eq((select count(*) from students), 0::bigint, 'suspended student can no longer read student rows via helper-based access');
select tests.login('00000000-0000-0000-0000-000000000002');
select tests.throws($$select public.set_account_status('00000000-0000-0000-0000-000000000008', 'suspended')$$, 'Not authorised', 'dept admin cannot suspend other department student');
select tests.throws($$select public.set_account_status('00000000-0000-0000-0000-000000000001', 'suspended')$$, 'Not authorised', 'dept admin cannot suspend an administrator');
select tests.throws($$select public.set_account_status('00000000-0000-0000-0000-000000000002', 'suspended')$$, 'own account', 'cannot suspend yourself');
select tests.login('00000000-0000-0000-0000-000000000001');
select tests.throws($$select public.set_account_status('00000000-0000-0000-0000-000000000011', 'pending')$$, 'active or suspended', 'status limited to active/suspended');
select public.set_account_status('00000000-0000-0000-0000-000000000007', 'active');
select tests.eq((select status::text from profiles where id = '00000000-0000-0000-0000-000000000007'), 'active', 'sysadmin reactivates');
select tests.su();
select tests.throws($$select public.set_account_status('00000000-0000-0000-0000-000000000014', 'suspended')$$, 'own account|Not authorised', 'service context has no actor');

-- 9. Configuration rules (migration 010) ---------------------------------------------------------------------------
select tests.login('00000000-0000-0000-0000-000000000002'); -- dept admin A
select tests.eq(public.upsert_course(null, '{"code":" c201 ","title":"Data Structures","credit_units":3,"department_id":"d0000000-0000-0000-0000-00000000000a","level":2,"semester_number":1,"course_type":"elective"}',
   array['a0000000-0000-0000-0000-00000000000a'::uuid], array['f0000000-0000-0000-0000-000000000101'::uuid]) is not null, true, 'dept admin creates course with programme + prerequisite');
select tests.eq((select code from courses where title = 'Data Structures'), 'C201', 'course code normalised to upper case');
select tests.eq((select count(*) from course_prerequisites where course_id = (select id from courses where code = 'C201')), 1::bigint, 'prerequisite stored');
select tests.throws($$select public.upsert_course(null, '{"code":"C201","title":"Dup","credit_units":3,"department_id":"d0000000-0000-0000-0000-00000000000a","level":1,"semester_number":1}', null, null)$$, 'already exists', 'duplicate course code gives a friendly error');
select tests.throws($$select public.upsert_course(null, '{"code":"X1","title":"Other dept","credit_units":3,"department_id":"d0000000-0000-0000-0000-00000000000b","level":1,"semester_number":1}', null, null)$$, 'Not authorised', 'dept admin cannot create in another department');
select tests.throws($$select public.upsert_course(null, '{"code":"X2","title":"Zero","credit_units":0,"department_id":"d0000000-0000-0000-0000-00000000000a","level":1,"semester_number":1}', null, null)$$, 'courses_credit|check', 'non-positive credit units rejected');
select tests.throws($$select public.upsert_course((select id from courses where code='C101'), '{"department_id":"d0000000-0000-0000-0000-00000000000b"}', null, null)$$, 'another department', 'course cannot change department');
select tests.throws($$select public.upsert_course((select id from courses where code='C101'), '{"id":"x"}', null, null)$$, 'cannot be set', 'unknown field refused');
select tests.throws($$select public.upsert_course((select id from courses where code='C101'), '{}', null, array[(select id from courses where code='C101')])$$, 'own prerequisite', 'self prerequisite refused');
select tests.throws($$select public.upsert_course((select id from courses where code='C101'), '{}', null, array[(select id from courses where code='C201')])$$, 'Circular', 'prerequisite cycle refused');
select tests.throws($$select public.upsert_course((select id from courses where code='C101'), '{}', array[gen_random_uuid()], null)$$, 'do not exist', 'unknown programme refused');
select public.upsert_course((select id from courses where code='C201'), '{"is_active":false}', null, null);
select tests.eq((select is_active from courses where code='C201'), false, 'course deactivated instead of deleted');
select tests.throws($$delete from courses where code = 'C201'$$, 'permission denied', 'courses cannot be deleted through the API');
select tests.login('00000000-0000-0000-0000-000000000001'); -- sysadmin
select tests.throws($$update system_settings set value = '-1' where key = 'registration.min_credits'$$, 'non-negative', 'negative credit setting rejected');
select tests.throws($$update system_settings set value = '2' where key = 'registration.max_credits'$$, 'below minimum', 'max below min rejected');
select tests.throws($$update system_settings set value = '"nope"' where key = 'student.id_format'$$, '\{SEQ', 'id format must contain {SEQ:n}');
select tests.throws($$update system_settings set value = '"mean"' where key = 'gpa.calculation_method'$$, 'Unsupported GPA', 'unsupported GPA method rejected');
select tests.throws($$update system_settings set value = '"yes"' where key = 'registration.approval_required'$$, 'true or false', 'boolean setting type enforced');
update system_settings set value = '8' where key = 'registration.max_credits';
select tests.eq((select updated_by from system_settings where key = 'registration.max_credits'), '00000000-0000-0000-0000-000000000001'::uuid, 'setting change stamped with actor');
update system_settings set value = 'null'::jsonb where key = 'institution.name';
select tests.eq((select value is null from system_settings where key = 'institution.name'), true, 'JSON null stored as not-configured');
select tests.throws($$insert into grading_rules (scale_id, letter, min_score, max_score, grade_point, is_pass) values ('90000000-0000-0000-0000-000000000001','Z',0,1,0,false)$$, 'active or used', 'rules of an active/used scale are frozen');
select tests.throws($$delete from grading_rules where scale_id = '90000000-0000-0000-0000-000000000001'$$, 'active or used', 'rules of an active/used scale cannot be deleted');
select public.activate_grading_scale('90000000-0000-0000-0000-000000000001');
insert into grading_rules (scale_id, letter, min_score, max_score, grade_point, is_pass) select id, 'P', 0, 100, 1, true from grading_scales where name = 'Unconfigured scale';
select tests.eq((select count(*) from grading_rules r join grading_scales s on s.id = r.scale_id where s.name = 'Unconfigured scale'), 1::bigint, 'rules of a draft scale are editable');
select tests.throws($$insert into semesters (session_id, name, sequence, start_date, end_date) values ('b0000000-0000-0000-0000-000000000001','Bad',2,'2026-01-01','2026-12-31')$$, 'within the academic session', 'semester must sit inside its session');

-- 10. Assignments (migration 011) --------------------------------------------------------------------------------------
select tests.login('00000000-0000-0000-0000-000000000002'); -- dept admin A
select tests.eq(public.assign_lecturer('e0000000-0000-0000-0000-000000000006','f0000000-0000-0000-0000-000000000102','c0000000-0000-0000-0000-000000000001') is not null, true, 'dept admin assigns lecturer to a course');
select tests.throws($$select public.assign_lecturer('e0000000-0000-0000-0000-000000000006','f0000000-0000-0000-0000-000000000102','c0000000-0000-0000-0000-000000000001')$$, 'already assigned', 'duplicate assignment refused');
select tests.throws($$insert into lecturer_courses (lecturer_id, course_id, semester_id) values ('e0000000-0000-0000-0000-000000000006','f0000000-0000-0000-0000-000000000103','c0000000-0000-0000-0000-000000000001')$$, 'permission denied', 'direct lecturer_courses writes are blocked');
select tests.throws($$select public.assign_lecturer('e0000000-0000-0000-0000-000000000006','f0000000-0000-0000-0000-000000000001','c0000000-0000-0000-0000-000000000001')$$, 'Course not found', 'unknown course refused');
select tests.throws($$select public.unassign_lecturer((select id from lecturer_courses where course_id = 'f0000000-0000-0000-0000-000000000101'))$$, 'Results already exist', 'assignment with results cannot be removed');
select public.unassign_lecturer((select id from lecturer_courses where course_id = 'f0000000-0000-0000-0000-000000000102'));
select tests.eq((select count(*) from lecturer_courses where course_id = 'f0000000-0000-0000-0000-000000000102'), 0::bigint, 'assignment without results can be removed');
select tests.login('00000000-0000-0000-0000-000000000003'); -- HOD A
select tests.throws($$select public.assign_lecturer('e0000000-0000-0000-0000-000000000006','f0000000-0000-0000-0000-000000000102','c0000000-0000-0000-0000-000000000001')$$, 'Not authorised', 'HOD cannot assign lecturers');
select tests.su(); update lecturers set employment_status = 'terminated' where id = 'e0000000-0000-0000-0000-000000000006';
select tests.login('00000000-0000-0000-0000-000000000002');
select tests.throws($$select public.assign_lecturer('e0000000-0000-0000-0000-000000000006','f0000000-0000-0000-0000-000000000102','c0000000-0000-0000-0000-000000000001')$$, 'active employment', 'inactive lecturer cannot be assigned');
select tests.throws($$select public.assign_role('00000000-0000-0000-0000-000000000006', 'dept_admin', 'd0000000-0000-0000-0000-00000000000b')$$, 'Not authorised', 'dept admin cannot assign roles');
select tests.login('00000000-0000-0000-0000-000000000001'); -- sysadmin
select tests.throws($$select public.assign_role('00000000-0000-0000-0000-000000000006', 'student')$$, 'Unsupported role', 'student role cannot be assigned manually');
select tests.throws($$select public.assign_role('00000000-0000-0000-0000-000000000006', 'hod', null)$$, 'department is required', 'department required for HOD');
select tests.throws($$select public.assign_role('00000000-0000-0000-0000-000000000006', 'hod', 'd0000000-0000-0000-0000-00000000000b')$$, 'already has a Head', 'one HOD per department');
select tests.eq(public.assign_role('00000000-0000-0000-0000-000000000006', 'dept_admin', 'd0000000-0000-0000-0000-00000000000b') is not null, true, 'sysadmin appoints a department administrator');
select tests.throws($$select public.assign_role('00000000-0000-0000-0000-000000000006', 'dept_admin', 'd0000000-0000-0000-0000-00000000000b')$$, 'already holds', 'duplicate role refused');
select tests.login('00000000-0000-0000-0000-000000000006');
select tests.eq((select count(*) from students where department_id = 'd0000000-0000-0000-0000-00000000000b'), 1::bigint, 'new department admin gains scoped access immediately');
select tests.login('00000000-0000-0000-0000-000000000001');
select public.revoke_role((select ur.id from user_roles ur join roles r on r.id = ur.role_id where ur.user_id = '00000000-0000-0000-0000-000000000006' and r.code = 'dept_admin'));
select tests.eq((select count(*) from user_roles ur join roles r on r.id = ur.role_id where ur.user_id = '00000000-0000-0000-0000-000000000006' and r.code = 'dept_admin'), 0::bigint, 'role revoked');
select tests.throws($$select public.revoke_role((select ur.id from user_roles ur join roles r on r.id = ur.role_id where ur.user_id = '00000000-0000-0000-0000-000000000007' and r.code = 'student'))$$, 'follow the person', 'base student role cannot be revoked');
select tests.throws($$select public.revoke_role((select ur.id from user_roles ur join roles r on r.id = ur.role_id where ur.user_id = '00000000-0000-0000-0000-000000000001' and r.code = 'system_admin'))$$, 'own administrator role', 'cannot revoke own admin role');
select tests.throws($$insert into user_roles (user_id, role_id) values ('00000000-0000-0000-0000-000000000006', 1)$$, 'permission denied', 'direct user_roles writes are blocked');

-- 11. Result batches (migration 012) ------------------------------------------------------------------------------------
select tests.login('00000000-0000-0000-0000-000000000003'); -- HOD A
select tests.eq((select count(*) from public.result_batches()), 1::bigint, 'HOD A sees the course/semester batch');
select tests.eq((select published from public.result_batches()), 1, 'batch counts published results');
select tests.login('00000000-0000-0000-0000-000000000004'); -- HOD B
select tests.eq((select count(*) from public.result_batches()), 0::bigint, 'HOD of another department sees no batches');
select tests.login('00000000-0000-0000-0000-000000000005'); -- lecturer
select tests.eq((select count(*) from public.result_batches()), 0::bigint, 'lecturers get no reviewer batches');
select tests.login('00000000-0000-0000-0000-000000000007'); -- student
select tests.eq((select count(*) from public.result_batches()), 0::bigint, 'students get no reviewer batches');
select tests.anon();
select tests.throws($$select * from public.result_batches()$$, 'permission denied', 'anon cannot call result_batches');

-- 12. Announcements (migration 013) --------------------------------------------------------------------------------------
select tests.su(); create temp table _n (k text primary key, v bigint); grant all on _n to authenticated;
select tests.login('00000000-0000-0000-0000-000000000002'); -- dept admin A
select public.save_announcement(null, '{"title":"Exam timetable","body":"Exams start on Monday.","department_id":"d0000000-0000-0000-0000-00000000000a","level":2}');
select tests.eq((select status::text from announcements where title = 'Exam timetable'), 'draft', 'new announcement is a draft');
select tests.throws($$select public.save_announcement(null, '{"title":"All","body":"x"}')$$, 'Not authorised', 'dept admin cannot post institution-wide');
select tests.throws($$select public.save_announcement(null, '{"title":"X","body":"x","department_id":"d0000000-0000-0000-0000-00000000000b"}')$$, 'Not authorised', 'dept admin cannot post to another department');
select tests.throws($$select public.save_announcement(null, '{"title":"X","body":"x","department_id":"d0000000-0000-0000-0000-00000000000a","programme_id":"a0000000-0000-0000-0000-00000000000b"}')$$, 'does not belong', 'programme must belong to the department');
select tests.throws($$select public.save_announcement(null, '{"title":"X","body":"x","programme_id":"a0000000-0000-0000-0000-00000000000a"}')$$, 'Not authorised|Choose a department', 'programme needs a department');
select tests.throws($$select public.save_announcement(null, '{"title":"X","body":"x","department_id":"d0000000-0000-0000-0000-00000000000a","expires_at":"2001-01-01T00:00:00Z"}')$$, 'future', 'expiry must be in the future');
select tests.throws($$insert into announcements (title, body, created_by) values ('x','y','00000000-0000-0000-0000-000000000002')$$, 'permission denied', 'direct announcement writes are blocked');
select tests.su(); insert into _n select 's1_before', count(*) from notifications where user_id = '00000000-0000-0000-0000-000000000007' and category = 'announcement';
insert into _n select 's2_before', count(*) from notifications where user_id = '00000000-0000-0000-0000-000000000008' and category = 'announcement';
select tests.login('00000000-0000-0000-0000-000000000007');
select tests.eq((select count(*) from announcements where title = 'Exam timetable'), 0::bigint, 'students cannot see drafts');
select tests.login('00000000-0000-0000-0000-000000000002');
select tests.eq(public.publish_announcement((select id from announcements where title = 'Exam timetable'))::text, 'published', 'publish now');
select tests.throws($$select public.save_announcement((select id from announcements where title = 'Exam timetable'), '{"title":"Changed"}')$$, 'Only drafts', 'published announcements cannot be edited');
-- (S1 was promoted to level 2 in section 8, so a level-2 target matches and a level-1 target would not)
select tests.login('00000000-0000-0000-0000-000000000007');
select tests.eq((select count(*) from announcements where title = 'Exam timetable'), 1::bigint, 'targeted student sees the announcement');
select tests.eq(announcement_visible('d0000000-0000-0000-0000-00000000000a', null, 1::smallint), false, 'level-1 target is hidden from a level-2 student');
select tests.eq((select count(*) from notifications where category = 'announcement') - (select v from _n where k = 's1_before'), 1::bigint, 'targeted student received exactly one notification');
select tests.login('00000000-0000-0000-0000-000000000008');
select tests.eq((select count(*) from announcements where title = 'Exam timetable'), 0::bigint, 'other-department student does not see it');
select tests.eq((select count(*) from notifications where category = 'announcement') - (select v from _n where k = 's2_before'), 0::bigint, 'other-department student gets no notification');
select tests.login('00000000-0000-0000-0000-000000000001'); -- sysadmin: global + scheduled
select public.save_announcement(null, '{"title":"Campus closed","body":"Public holiday."}');
select tests.eq(public.publish_announcement((select id from announcements where title = 'Campus closed'), now() + interval '2 days')::text, 'scheduled', 'future publish time schedules');
select tests.login('00000000-0000-0000-0000-000000000008');
select tests.eq((select count(*) from announcements where title = 'Campus closed'), 0::bigint, 'scheduled announcements are not visible early');
select tests.su(); update announcements set publish_at = now() - interval '1 minute' where title = 'Campus closed';
select tests.login('00000000-0000-0000-0000-000000000008');
select tests.eq((select count(*) from announcements where title = 'Campus closed'), 1::bigint, 'scheduled announcement becomes visible when due');
select tests.eq(public.release_due_announcements(), 1, 'release_due fans out once');
select tests.eq(public.release_due_announcements(), 0, 'release_due is idempotent');
select tests.eq((select count(*) from notifications where title = 'Campus closed'), 1::bigint, 'recipient got one notification for the global announcement');
select tests.login('00000000-0000-0000-0000-000000000002');
select public.archive_announcement((select id from announcements where title = 'Exam timetable'));
select tests.throws($$select public.archive_announcement((select id from announcements where title = 'Exam timetable'))$$, 'Already archived', 'cannot archive twice');
select tests.throws($$select public.archive_announcement((select id from announcements where title = 'Campus closed'))$$, 'Not authorised', 'dept admin cannot archive a global announcement');
select tests.login('00000000-0000-0000-0000-000000000007');
select tests.eq((select count(*) from announcements where title = 'Exam timetable'), 0::bigint, 'archived announcements disappear from the feed');
select tests.anon();
select tests.throws($$select public.release_due_announcements()$$, 'permission denied', 'anon cannot call announcement RPCs');

-- 13. Reports (migration 014) ----------------------------------------------------------------------------------------------
select tests.login('00000000-0000-0000-0000-000000000003'); -- HOD A
select tests.eq((select count(*) from public.report_course_performance()), 1::bigint, 'HOD sees performance for own department');
select tests.eq((select students from public.report_course_performance()), 1, 'performance counts published results only');
select tests.eq((select mean_score from public.report_course_performance()), 50.0::numeric, 'mean uses the amended score');
select tests.eq((select pass_rate from public.report_course_performance()), 100.0::numeric, 'pass rate comes from the scale''s pass flag');
select tests.eq((select count(*) from public.report_course_performance(p_level => 1::smallint)), 0::bigint, 'student-level filter applies');
select tests.eq((select count(*) from public.report_course_performance(p_level => 2::smallint)), 1::bigint, 'student-level filter matches');
select tests.eq((select grade from public.report_grade_distribution()), 'C', 'grade distribution');
select tests.eq((select count(*) from public.report_result_status() where published = 1), 1::bigint, 'result status counts');
select tests.eq((select count(distinct department) from public.report_population()), 1::bigint, 'HOD population report limited to own department');
select tests.eq((select sum(registrations) from public.report_registrations() where status = 'approved')::int, 1, 'registration stats');
select tests.eq((select total_credits from public.report_registrations() where status = 'approved'), 6::numeric, 'registration credit totals');
select tests.eq((select enrolled from public.report_lecturer_assignments() where course_code = 'C101'), 1, 'lecturer assignment report counts enrolled students');
select tests.eq((select sum(students) from public.report_gpa_distribution())::int, 1, 'GPA distribution counts each student once');
select tests.eq((select students from public.report_gpa_distribution() where band_min = 2), 1, 'GPA 2.00 on a 4.00 scale falls in the 2.00-3.00 band');
select tests.eq((select count(*) from public.report_gpa_distribution()), 4::bigint, 'GPA distribution always returns four bands');
select tests.login('00000000-0000-0000-0000-000000000004'); -- HOD B
select tests.eq((select count(*) from public.report_course_performance()), 0::bigint, 'other-department HOD sees no performance rows');
select tests.eq((select count(*) from public.report_result_status()), 0::bigint, 'other-department HOD sees no result-status rows');
select tests.eq((select count(distinct department) from public.report_population()), 1::bigint, 'other-department HOD sees only their own population');
select tests.eq((select count(*) from public.report_registrations()), 0::bigint, 'other-department HOD sees no registrations');
select tests.login('00000000-0000-0000-0000-000000000001'); -- sysadmin
select tests.eq((select count(distinct department) from public.report_population()), 2::bigint, 'sysadmin sees every department');
select tests.eq((select count(*) from public.report_course_performance()), 1::bigint, 'sysadmin sees institution-wide performance');
select tests.login('00000000-0000-0000-0000-000000000007'); -- student
select tests.eq((select count(*) from public.report_population()), 0::bigint, 'students get no population data');
select tests.eq((select count(*) from public.report_course_performance()), 0::bigint, 'students get no performance data');
select tests.eq((select sum(students) from public.report_gpa_distribution()), null::bigint, 'students get no GPA distribution rows');
select tests.login('00000000-0000-0000-0000-000000000005'); -- lecturer
select tests.eq((select count(*) from public.report_lecturer_assignments()), 0::bigint, 'lecturers get no staff reports');
select tests.anon();
select tests.throws($$select * from public.report_population()$$, 'permission denied', 'anon cannot run reports');

-- 14. Audit viewer (migration 015) ----------------------------------------------------------------------------------------
select tests.login('00000000-0000-0000-0000-000000000001'); -- sysadmin
select tests.eq((select count(*) from public.list_audit_logs()) > 0, true, 'sysadmin can list audit logs');
select tests.eq((select max(total) from public.list_audit_logs()) >= (select count(*) from public.list_audit_logs()), true, 'total is the unpaged match count');
select tests.eq((select count(*) from public.list_audit_logs(p_limit => 2)), 2::bigint, 'page size is honoured');
select tests.eq((select count(*) from public.list_audit_logs(p_limit => 100000)) <= 100, true, 'page size is capped at 100');
select tests.eq((select count(*) from public.list_audit_logs(p_table => 'results', p_action => 'update')) > 0, true, 'table + action filters');
select tests.eq((select count(*) from public.list_audit_logs(p_table => 'results') where entity_table <> 'results'), 0::bigint, 'table filter excludes other tables');
select tests.eq((select count(*) from public.list_audit_logs(p_from => now() + interval '1 day')), 0::bigint, 'date filter');
select tests.eq((select count(*) from public.list_audit_logs(p_search => 'U')) > 0, true, 'actor search matches names');
select tests.eq((select count(*) from public.list_audit_logs(p_search => '%')), 0::bigint, 'LIKE wildcards in search are escaped, not interpreted');
select tests.eq((select count(*) from public.list_audit_logs() where actor_name = 'System') > 0, true, 'system-originated events are labelled');
select tests.eq((select metadata ? 'old' from public.list_audit_logs(p_table => 'results', p_action => 'update', p_limit => 1)), true, 'metadata carries before/after');
select tests.eq((select count(*) from public.list_audit_logs(p_offset => 1000000)), 0::bigint, 'offset beyond the end is empty');
select tests.eq((select count(*) from public.audit_entity_tables() where entity_table = 'results'), 1::bigint, 'entity table list');
select tests.login('00000000-0000-0000-0000-000000000003'); -- HOD
select tests.throws($$select * from public.list_audit_logs()$$, 'Not authorised', 'HOD cannot read the audit log');
select tests.throws($$select * from public.audit_entity_tables()$$, 'Not authorised', 'HOD cannot list audited tables');
select tests.login('00000000-0000-0000-0000-000000000007'); -- student
select tests.throws($$select * from public.list_audit_logs()$$, 'Not authorised', 'student cannot read the audit log');
select tests.anon();
select tests.throws($$select * from public.list_audit_logs()$$, 'permission denied', 'anon cannot call the audit viewer');

-- 15. Security hardening (migration 016) --------------------------------------------------------------------------------------
select tests.login('00000000-0000-0000-0000-000000000007'); -- any signed-in user
select tests.throws($$select public._notify('00000000-0000-0000-0000-000000000008', 'system', 'Phish', 'click here')$$, 'permission denied', 'internal _notify is not callable from the API');
select tests.throws($$select public._has_passed('00000000-0000-0000-0000-000000000008'::uuid, 'f0000000-0000-0000-0000-000000000101'::uuid)$$, 'permission denied', '_has_passed is not callable from the API');
select tests.throws($$select public._validate_registration('50000000-0000-0000-0000-000000000008', 'c0000000-0000-0000-0000-000000000001', '{}', false)$$, 'permission denied', '_validate_registration is not callable from the API');
select tests.throws($$select * from public.compute_grade(50, '90000000-0000-0000-0000-000000000001')$$, 'permission denied', 'compute_grade is not callable from the API');
select tests.login('00000000-0000-0000-0000-000000000002'); -- dept admin A
select tests.throws($$update students set profile_id = '00000000-0000-0000-0000-000000000001' where id = '50000000-0000-0000-0000-000000000007'$$, 'permission denied', 'cannot repoint a student record at another account');
select tests.throws($$insert into students (profile_id, student_number, first_name, last_name, date_of_birth, department_id, programme_id, level, admission_year) values ('00000000-0000-0000-0000-000000000001','X','a','b','2000-01-01','d0000000-0000-0000-0000-00000000000a','a0000000-0000-0000-0000-00000000000a',1,2025)$$, 'permission denied', 'students cannot be inserted directly');
select tests.throws($$update lecturers set profile_id = '00000000-0000-0000-0000-000000000001'$$, 'permission denied', 'lecturer identity columns are not directly updatable');
select tests.eq(tests.affected($$update lecturers set title = 'Prof.' where id = 'e0000000-0000-0000-0000-000000000005'$$), 1::bigint, 'permitted lecturer fields remain editable');
select tests.throws($$update courses set title = 'x'$$, 'permission denied', 'courses are written through upsert_course only');
select tests.throws($$delete from course_programmes$$, 'permission denied', 'course links are written through upsert_course only');
select tests.login('00000000-0000-0000-0000-000000000001'); -- sysadmin
select tests.throws($$update roles set name = 'x'$$, 'permission denied', 'role catalogue is static');
select public.set_account_status('00000000-0000-0000-0000-000000000007', 'suspended'); select public.set_account_status('00000000-0000-0000-0000-000000000007', 'active');
select tests.eq((select count(*) from public.list_audit_logs(p_table => 'profiles', p_action => 'update')) >= 2, true, 'account status changes are audited');
select tests.eq((select count(*) from public.list_audit_logs(p_table => 'course_programmes') where entity_id is null), 0::bigint, 'link-table audit rows carry a composite key');
select tests.eq((select count(*) from public.list_audit_logs(p_table => 'registration_items')) > 0, true, 'registration contents are audited');
select tests.su();
select tests.eq((select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('public', p.oid, 'execute'))), 0::bigint, 'no public function is executable by anon or PUBLIC');

-- 16. Dashboards (migration 018) ---------------------------------------------------------------------------------------------
select tests.login('00000000-0000-0000-0000-000000000001'); -- sysadmin
select tests.eq((select (public.dashboard_admin()->'counts'->>'students')::int), (select count(*)::int from students), 'admin dashboard: student count');
select tests.eq((select (public.dashboard_admin()->'counts'->>'accounts')::int), (select count(*)::int from profiles), 'admin dashboard: account count');
select tests.eq((select public.dashboard_admin()->'accounts_by_status' ? 'active'), true, 'admin dashboard: accounts by status');
select tests.eq((select jsonb_array_length(public.dashboard_admin()->'recent_activity')) > 0, true, 'admin dashboard: recent activity from the audit log');
select tests.eq((select jsonb_array_length(public.dashboard_admin()->'students_by_department')), 2, 'admin dashboard: students by department');
select tests.login('00000000-0000-0000-0000-000000000003'); -- HOD A
select tests.throws($$select public.dashboard_admin()$$, 'Not authorised', 'HOD cannot load the admin dashboard');
select tests.eq((select (public.dashboard_department()->'counts'->>'students')::int), (select count(*)::int from students where department_id = 'd0000000-0000-0000-0000-00000000000a'), 'department dashboard: only own department students');
select tests.eq((select public.dashboard_department()->'departments'->>0), 'Dept A', 'department dashboard: department names');
select tests.eq((select (public.dashboard_department()->'performance'->>'pass_rate')::numeric), 100.0, 'department dashboard: pass rate');
select tests.eq((select (public.dashboard_department()->'results'->>'published')::int), 1, 'department dashboard: result status counts');
select tests.eq((select jsonb_array_length(public.dashboard_department()->'recent_result_events')) > 0, true, 'department dashboard: recent result events');
select tests.login('00000000-0000-0000-0000-000000000004'); -- HOD B
select tests.eq((select (public.dashboard_department()->'counts'->>'students')::int), 1, 'other-department HOD sees only their own count');
select tests.eq((select jsonb_array_length(public.dashboard_department()->'recent_result_events')), 0, 'other-department HOD sees no result events');
select tests.login('00000000-0000-0000-0000-000000000001');
select tests.eq((select jsonb_array_length(public.dashboard_department()->'departments')), 2, 'a global holder sees all departments on the department dashboard');
select tests.login('00000000-0000-0000-0000-000000000005'); -- lecturer L1
select tests.eq((select jsonb_array_length(public.dashboard_lecturer()->'assignments')) >= 1, true, 'lecturer dashboard: assignments');
select tests.eq((select (a->>'enrolled')::int from jsonb_array_elements(public.dashboard_lecturer()->'assignments') a where a->>'code' = 'C101'), 1, 'lecturer dashboard: enrolled students per course');
select tests.eq((select (a->'results'->>'published')::int from jsonb_array_elements(public.dashboard_lecturer()->'assignments') a where a->>'code' = 'C101'), 1, 'lecturer dashboard: result status per course');
select tests.eq((select jsonb_array_length(public.dashboard_lecturer()->'recent_events')) > 0, true, 'lecturer dashboard: recent events');
select tests.throws($$select public.dashboard_department()$$, 'Not authorised', 'lecturer cannot load the department dashboard');
select tests.login('00000000-0000-0000-0000-000000000007'); -- student S1
select tests.eq((select public.dashboard_student()->'registration'->>'status'), 'approved', 'student dashboard: registration status');
select tests.eq((select (public.dashboard_student()->'registration'->>'total_credits')::numeric), 6::numeric, 'student dashboard: registered credits');
select tests.eq((select jsonb_array_length(public.dashboard_student()->'registration'->'courses')), 2, 'student dashboard: registered courses');
select tests.eq((select public.dashboard_student()->'recent_results'->0->>'grade'), 'C', 'student dashboard: recent published result (amended grade)');
select tests.eq((select (public.dashboard_student()->'gpa'->>'cumulative')::numeric), 2.00, 'student dashboard: CGPA');
select tests.eq((select public.dashboard_student()->'recent_results'->0 ? 'ca_score'), false, 'student dashboard: result components are not exposed');
select tests.throws($$select public.dashboard_lecturer()$$, 'Not authorised', 'student cannot load the lecturer dashboard');
select tests.throws($$select public.dashboard_department()$$, 'Not authorised', 'student cannot load the department dashboard');
select tests.login('00000000-0000-0000-0000-000000000008'); -- student S2 (no registration)
select tests.eq((select public.dashboard_student()->'registration' is null or public.dashboard_student()->'registration' = 'null'::jsonb), true, 'student dashboard: no registration yet');
select tests.eq((select public.dashboard_student()->'recent_results'), '[]'::jsonb, 'student dashboard: another student sees none of S1''s results');
select tests.anon();
select tests.throws($$select public.dashboard_student()$$, 'permission denied', 'anon cannot load dashboards');
select tests.eq(has_function_privilege('authenticated', 'public._active_semester_json()', 'execute'), false, 'internal dashboard helper is not API-callable');
rollback;
