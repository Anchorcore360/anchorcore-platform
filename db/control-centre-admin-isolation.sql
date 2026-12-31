-- Additive control-only onboarding. No email addresses, passwords or memberships are seeded.
begin;
create table rrta_control_private.reserved_accounts (
  email text primary key check (email=lower(btrim(email)) and length(email) between 3 and 320),
  bound_user_id uuid unique references auth.users(id) on delete set null,
  reserved_at timestamptz not null default now()
);
alter table rrta_control_private.reserved_accounts enable row level security;
revoke all on rrta_control_private.reserved_accounts from public,anon,authenticated;

-- Preserve the existing ordinary workforce creation path. Only a trusted private
-- reservation (never client metadata) selects the control-only route.
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  if exists(select 1 from rrta_control_private.reserved_accounts r where r.email=lower(btrim(new.email))) then
    update rrta_control_private.reserved_accounts r set bound_user_id=new.id
    where r.email=lower(btrim(new.email)) and r.bound_user_id is null;
    if not found then raise exception 'Control account is already reserved'; end if;
    return new;
  end if;
  insert into public.profiles (id,full_name,email,role,organisation)
  values (new.id,coalesce(new.raw_user_meta_data ->> 'full_name','New User'),
    new.email,coalesce(new.raw_user_meta_data ->> 'role','learner'),
    coalesce(new.raw_user_meta_data ->> 'organisation','RRTA'));
  return new;
end;
$$;

-- Prevent subsequent imports or manually-created profiles for a reserved Auth identity.
create function rrta_control_private.reject_workforce_profile()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  if exists(select 1 from rrta_control_private.reserved_accounts r where r.bound_user_id=new.id) then
    raise exception 'This identity is reserved for the system control centre' using errcode='42501';
  end if;
  return new;
end;
$$;
revoke all on function rrta_control_private.reject_workforce_profile() from public,anon,authenticated;
create trigger rrta_control_no_workforce_profile
before insert or update of id on public.profiles
for each row execute function rrta_control_private.reject_workforce_profile();

-- Membership and reservation must both be present. Confirm the reserved email
-- still belongs to the same verified Auth identity, and reject workforce profiles.
create or replace function rrta_control_private.entitled() returns boolean
language sql stable security definer set search_path='' as $$
  select exists(
    select 1 from rrta_control_private.admins a
    join rrta_control_private.reserved_accounts r on r.bound_user_id=a.user_id
    join auth.users u on u.id=a.user_id and lower(btrim(u.email))=r.email
    join auth.sessions s on s.user_id=u.id
    where a.user_id=auth.uid() and a.enabled and u.email_confirmed_at is not null
      and not u.is_anonymous and (u.banned_until is null or u.banned_until<now())
      and s.id::text=auth.jwt()->>'session_id'
      and (s.not_after is null or s.not_after>now())
      and not exists(select 1 from public.profiles p where p.id=u.id)
  );
$$;
revoke all on function rrta_control_private.entitled() from public,anon,authenticated;
grant execute on function rrta_control_private.entitled() to authenticated;
-- Ensure this remains deny-by-default before activation.
do $$
begin
  if exists(select 1 from rrta_control_private.admins) then raise exception 'Unexpected existing membership; review before migration'; end if;
  if not (select relrowsecurity from pg_class where oid='rrta_control_private.reserved_accounts'::regclass)
    or has_table_privilege('authenticated','rrta_control_private.reserved_accounts','SELECT,INSERT,UPDATE,DELETE')
    or has_table_privilege('anon','rrta_control_private.reserved_accounts','SELECT,INSERT,UPDATE,DELETE') then
    raise exception 'Reservation protection missing';
  end if;
end $$;
commit;
