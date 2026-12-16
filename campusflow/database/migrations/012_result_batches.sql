-- CampusFlow 012: per-course/semester result batches for reviewers (HOD / publishers). Drafts are never exposed to reviewers.
create or replace function public.result_batches()
returns table (course_id uuid, course_code text, course_title text, department_id uuid, semester_id uuid, semester_name text, session_name text,
               submitted int, approved int, rejected int, published int, total int)
language sql stable security definer set search_path = '' as $$
  select c.id, c.code, c.title, c.department_id, s.id, s.name, a.name,
         (count(*) filter (where r.status = 'submitted'))::int, (count(*) filter (where r.status = 'approved'))::int,
         (count(*) filter (where r.status = 'rejected'))::int, (count(*) filter (where r.status = 'published'))::int, count(*)::int
  from public.results r
  join public.courses c on c.id = r.course_id
  join public.semesters s on s.id = r.semester_id
  join public.academic_sessions a on a.id = s.session_id
  where r.status <> 'draft'
    and (public.has_permission('results.review', c.department_id) or public.has_permission('results.publish', c.department_id))
  group by c.id, c.code, c.title, c.department_id, s.id, s.name, a.name, s.start_date
  order by s.start_date desc, c.code $$;
revoke execute on function public.result_batches() from public, anon;
grant  execute on function public.result_batches() to authenticated;
