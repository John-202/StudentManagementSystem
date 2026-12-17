-- Invited accounts stay 'pending' until the person sets a password. Existing accounts are not changed.
create function public.hold_invited_profile() returns trigger language plpgsql security definer set search_path = '' as $$
begin
 if exists(select 1 from auth.users u where u.id=new.id and u.invited_at is not null and coalesce(u.encrypted_password,'')='')
 then new.status := 'pending'; end if;
 return new; end $$;
create trigger trg_hold_invited before insert on public.profiles for each row execute function public.hold_invited_profile();

-- Fires on the auth server's own write, so the browser cannot activate itself. Suspended accounts stay suspended.
create function public.activate_on_password() returns trigger language plpgsql security definer set search_path = '' as $$
begin
 update public.profiles set status='active', updated_at=now() where id=new.id and status='pending';
 return new; end $$;
create trigger trg_activate_on_password after update of encrypted_password on auth.users
 for each row when (coalesce(old.encrypted_password,'')='' and coalesce(new.encrypted_password,'')<>'')
 execute function public.activate_on_password();
revoke all on function public.hold_invited_profile(), public.activate_on_password() from public, anon, authenticated;
