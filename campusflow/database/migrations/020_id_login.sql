-- Additive: Student/Staff ID sign-in lookup with rate limiting. Callable by the Edge Function only.
create table public.login_attempts (id bigint generated always as identity primary key,
 identifier text not null, ip text not null, at timestamptz not null default now());
create index on public.login_attempts(identifier, at); create index on public.login_attempts(ip, at);
alter table public.login_attempts enable row level security;
revoke all on public.login_attempts from anon, authenticated;

create function public.resolve_login_id(p_identifier text, p_ip text)
returns text language plpgsql security definer set search_path = '' as $$
declare v_id text := upper(trim(p_identifier)); v_emails text[]; begin
 perform pg_advisory_xact_lock(hashtext(p_ip));
 delete from public.login_attempts where at < now() - interval '1 day';
 if (select count(*) from public.login_attempts where ip=p_ip and at > now()-interval '15 minutes') >= 30
 or (select count(*) from public.login_attempts where identifier=v_id and ip=p_ip and at > now()-interval '15 minutes') >= 5
 or (select count(*) from public.login_attempts where identifier=v_id and at > now()-interval '15 minutes') >= 50
 then raise exception 'rate_limited'; end if;
 insert into public.login_attempts(identifier, ip) values (v_id, p_ip);
 select array_agg(distinct p.email) into v_emails from public.profiles p where p.id in (
   select profile_id from public.students where upper(student_number)=v_id
   union select profile_id from public.lecturers where upper(staff_number)=v_id);
 if cardinality(v_emails)=1 then return v_emails[1]; end if;
 return null; end $$;
revoke all on function public.resolve_login_id(text,text) from public, anon, authenticated;
grant execute on function public.resolve_login_id(text,text) to service_role;
