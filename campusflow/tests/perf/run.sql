\timing on
\pset format unaligned
\pset tuples_only on
create or replace function pg_temp.as_user(p_email text) returns void language plpgsql as $$
begin reset role; perform set_config('request.jwt.claim.sub', (select id::text from profiles where email = p_email), false); set role authenticated; end $$;
\echo '--- STUDENT (own data)'
select pg_temp.as_user('user1@bench.test');
\echo 'Q1 student: select count(*) from results            (RLS only, no filter)'
select count(*) from results;
\echo 'Q2 student: dashboard myResults (no filter, order by)'
select id, total_score, grade from results order by published_at desc limit 50;
\echo 'Q3 student: calc_gpa'
select * from calc_gpa((select current_student_id()));
\echo 'Q4 student: select count(*) from students'
select count(*) from students;
\echo '--- LECTURER'
select pg_temp.as_user('user20001@bench.test');
\echo 'Q5 lecturer: lecturer_roster(one course)'
select count(*) from lecturer_roster((select course_id from lecturer_courses where lecturer_id = current_lecturer_id() limit 1), 'c0000000-0000-0000-0000-000000000001');
\echo 'Q6 lecturer: results for one course/semester (page query)'
select count(*) from results where course_id = (select course_id from lecturer_courses where lecturer_id = current_lecturer_id() limit 1) and semester_id = 'c0000000-0000-0000-0000-000000000001';
\echo 'Q7 lecturer: select count(*) from results (RLS only, no filter)'
select count(*) from results;
\echo '--- DEPARTMENT ADMIN (D01)'
select pg_temp.as_user('user20302@bench.test');
\echo 'Q8 dept admin: count(*) students'
select count(*) from students;
\echo 'Q9 dept admin: students page (search + order + limit)'
select id, student_number, last_name from students where last_name ilike '%smith1%' or first_name ilike '%smith1%' or student_number ilike '%smith1%' order by last_name, id limit 10;
\echo 'Q10 dept admin: count(*) course_registrations'
select count(*) from course_registrations;
\echo 'Q11 dept admin: report_population'
select count(*) from report_population();
\echo '--- HOD (D01)'
select pg_temp.as_user('user20303@bench.test');
\echo 'Q12 hod: result_batches'
select count(*) from result_batches();
\echo 'Q13 hod: report_course_performance'
select count(*) from report_course_performance();
\echo 'Q14 hod: report_gpa_distribution'
select count(*) from report_gpa_distribution();
\echo 'Q15 hod: count(*) results (RLS only)'
select count(*) from results;
\echo '--- SYSTEM ADMIN'
select pg_temp.as_user('user20301@bench.test');
\echo 'Q16 sysadmin: count(*) students'
select count(*) from students;
\echo 'Q17 sysadmin: report_population'
select count(*) from report_population();
\echo 'Q18 sysadmin: report_course_performance'
select count(*) from report_course_performance();
\echo 'Q19 sysadmin: report_gpa_distribution'
select count(*) from report_gpa_distribution();
\echo 'Q20 sysadmin: report_registrations'
select count(*) from report_registrations();
