-- CampusFlow 015: read-only audit viewer queries. Only holders of audit.view may call them; everyone else gets 42501.
-- Search text is LIKE-escaped; paging is capped at 100 rows; `total` is the unpaged match count.
create or replace function public.list_audit_logs(p_search text default null, p_action text default null, p_table text default null,
    p_from timestamptz default null, p_to timestamptz default null, p_limit int default 20, p_offset int default 0)
returns table (id bigint, created_at timestamptz, actor_id uuid, actor_name text, action text, entity_table text, entity_id text, reason text, metadata jsonb, total bigint)
language plpgsql stable security definer set search_path = '' as $$
declare v_like text;
begin
  if not public.has_permission('audit.view') then raise exception 'Not authorised' using errcode = '42501'; end if;
  p_limit := least(greatest(coalesce(p_limit, 20), 1), 100); p_offset := greatest(coalesce(p_offset, 0), 0);
  v_like := case when coalesce(btrim(p_search), '') = '' then null else '%' || replace(replace(replace(btrim(p_search), '\', '\\'), '%', '\%'), '_', '\_') || '%' end;
  return query
    select a.id, a.created_at, a.actor_id, coalesce(nullif(btrim(pr.first_name || ' ' || pr.last_name), ''), 'System'), a.action, a.entity_table, a.entity_id, a.reason, a.metadata, count(*) over ()
    from public.audit_logs a left join public.profiles pr on pr.id = a.actor_id
    where (p_action is null or a.action = p_action) and (p_table is null or a.entity_table = p_table)
      and (p_from is null or a.created_at >= p_from) and (p_to is null or a.created_at <= p_to)
      and (v_like is null or pr.first_name ilike v_like or pr.last_name ilike v_like or pr.email ilike v_like or a.entity_id ilike v_like)
    order by a.created_at desc, a.id desc limit p_limit offset p_offset;
end $$;

create or replace function public.audit_entity_tables() returns table (entity_table text)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.has_permission('audit.view') then raise exception 'Not authorised' using errcode = '42501'; end if;
  return query select distinct a.entity_table from public.audit_logs a order by 1;
end $$;

revoke execute on function public.list_audit_logs(text, text, text, timestamptz, timestamptz, int, int), public.audit_entity_tables() from public, anon;
grant  execute on function public.list_audit_logs(text, text, text, timestamptz, timestamptz, int, int), public.audit_entity_tables() to authenticated;
