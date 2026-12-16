-- CampusFlow 013: announcement lifecycle (draft -> scheduled/published -> archived) with audience fan-out to notifications.
revoke insert, update on public.announcements from authenticated;   -- all writes go through the RPCs below
create trigger trg_audit after insert or update or delete on public.announcements for each row execute function public.audit_row_change();

-- Audience mirrors announcement_visible(): students are filtered by department/programme/level; lecturers and staff by department only.
create or replace function public._fan_out_announcement(a public.announcements) returns integer
language plpgsql security definer set search_path = '' as $$
declare n integer;
begin
  insert into public.notifications (user_id, category, title, body, link)
  select distinct u.uid, 'announcement'::public.notification_category, a.title, left(a.body, 200), 'announcements.html'
  from (
    select s.profile_id uid from public.students s join public.profiles p on p.id = s.profile_id and p.status = 'active'
     where s.academic_status = 'active' and (a.department_id is null or s.department_id = a.department_id)
       and (a.programme_id is null or s.programme_id = a.programme_id) and (a.level is null or s.level = a.level)
    union
    select l.profile_id from public.lecturers l join public.profiles p on p.id = l.profile_id and p.status = 'active'
     where l.employment_status = 'active' and (a.department_id is null or l.department_id = a.department_id)
    union
    select ur.user_id from public.user_roles ur join public.roles r on r.id = ur.role_id and r.code <> 'student'
      join public.profiles p on p.id = ur.user_id and p.status = 'active'
     where a.department_id is null or ur.department_id is null or ur.department_id = a.department_id
  ) u;
  get diagnostics n = row_count;
  return n;
end $$;

create or replace function public.save_announcement(p_id uuid, p_fields jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare old public.announcements; v_dept uuid; v_prog uuid; v_level smallint; v_id uuid; k text; v_expires timestamptz;
        v_allowed text[] := array['title', 'body', 'department_id', 'programme_id', 'level', 'expires_at'];
begin
  for k in select jsonb_object_keys(p_fields) loop if k <> all (v_allowed) then raise exception 'Field % cannot be set', k; end if; end loop;
  if p_id is not null then
    select * into old from public.announcements where id = p_id for update;
    if not found then raise exception 'Announcement not found'; end if;
    if old.status not in ('draft', 'scheduled') then raise exception 'Only drafts and scheduled announcements can be edited'; end if;
  end if;
  v_dept  := case when p_fields ? 'department_id' then nullif(p_fields->>'department_id', '')::uuid else old.department_id end;
  v_prog  := case when p_fields ? 'programme_id'  then nullif(p_fields->>'programme_id', '')::uuid  else old.programme_id end;
  v_level := case when p_fields ? 'level' then nullif(p_fields->>'level', '')::smallint else old.level end;
  v_expires := case when p_fields ? 'expires_at' then nullif(p_fields->>'expires_at', '')::timestamptz else old.expires_at end;
  if not public.has_permission('announcements.manage', v_dept) then raise exception 'Not authorised' using errcode = '42501'; end if;
  if p_id is not null and not public.has_permission('announcements.manage', old.department_id) then raise exception 'Not authorised' using errcode = '42501'; end if;
  if v_prog is not null then
    if v_dept is null then raise exception 'Choose a department when targeting a programme'; end if;
    if not exists (select 1 from public.programmes where id = v_prog and department_id = v_dept) then raise exception 'The programme does not belong to that department'; end if;
  end if;
  if v_level is not null and v_level not between 1 and 10 then raise exception 'Level must be between 1 and 10'; end if;
  if p_fields ? 'title' and length(btrim(p_fields->>'title')) = 0 then raise exception 'Title is required'; end if;
  if p_fields ? 'body' and length(btrim(p_fields->>'body')) = 0 then raise exception 'Message is required'; end if;
  if v_expires is not null and v_expires <= now() then raise exception 'The expiry must be in the future'; end if;
  if p_id is null then
    insert into public.announcements (title, body, department_id, programme_id, level, expires_at, created_by)
      values (btrim(p_fields->>'title'), btrim(p_fields->>'body'), v_dept, v_prog, v_level, v_expires, (select auth.uid())) returning id into v_id;
  else
    v_id := p_id;
    update public.announcements set title = coalesce(btrim(p_fields->>'title'), title), body = coalesce(btrim(p_fields->>'body'), body),
      department_id = v_dept, programme_id = v_prog, level = v_level, expires_at = v_expires where id = v_id;
  end if;
  return v_id;
end $$;

-- p_publish_at null/past = publish now; future = schedule (released by release_due_announcements()).
create or replace function public.publish_announcement(p_id uuid, p_publish_at timestamptz default null) returns public.announcement_status
language plpgsql security definer set search_path = '' as $$
declare a public.announcements; v_new public.announcement_status;
begin
  select * into a from public.announcements where id = p_id for update;
  if not found then raise exception 'Announcement not found'; end if;
  if not public.has_permission('announcements.manage', a.department_id) then raise exception 'Not authorised' using errcode = '42501'; end if;
  if a.status not in ('draft', 'scheduled') then raise exception 'Only drafts and scheduled announcements can be published'; end if;
  if a.expires_at is not null and a.expires_at <= coalesce(p_publish_at, now()) then raise exception 'The announcement would expire before it is published'; end if;
  if p_publish_at is null or p_publish_at <= now() then
    update public.announcements set status = 'published', publish_at = now() where id = p_id returning * into a;
    perform public._fan_out_announcement(a); v_new := 'published';
  else
    update public.announcements set status = 'scheduled', publish_at = p_publish_at where id = p_id; v_new := 'scheduled';
  end if;
  return v_new;
end $$;

create or replace function public.archive_announcement(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare a public.announcements;
begin
  select * into a from public.announcements where id = p_id for update;
  if not found then raise exception 'Announcement not found'; end if;
  if not public.has_permission('announcements.manage', a.department_id) then raise exception 'Not authorised' using errcode = '42501'; end if;
  if a.status = 'archived' then raise exception 'Already archived'; end if;
  update public.announcements set status = 'archived' where id = p_id;
end $$;

-- Idempotent and safe for any signed-in user to call; production should also schedule it (pg_cron, every minute).
create or replace function public.release_due_announcements() returns integer
language plpgsql security definer set search_path = '' as $$
declare a public.announcements; n integer := 0;
begin
  for a in select * from public.announcements where status = 'scheduled' and publish_at <= now() for update skip locked loop
    update public.announcements set status = 'published' where id = a.id returning * into a;
    perform public._fan_out_announcement(a); n := n + 1;
  end loop;
  return n;
end $$;

revoke execute on function public._fan_out_announcement(public.announcements) from public, anon, authenticated;
revoke execute on function public.save_announcement(uuid, jsonb), public.publish_announcement(uuid, timestamptz), public.archive_announcement(uuid), public.release_due_announcements() from public, anon;
grant  execute on function public.save_announcement(uuid, jsonb), public.publish_announcement(uuid, timestamptz), public.archive_announcement(uuid), public.release_due_announcements() to authenticated;
