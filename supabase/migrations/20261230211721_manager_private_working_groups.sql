create table public.manager_working_groups (
 id uuid primary key default gen_random_uuid(),
 owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
 name text not null check (char_length(btrim(name)) between 1 and 120),
 member_ids text[] not null default '{}',
 updated_at timestamptz not null default now()
);
create index manager_working_groups_owner_idx on public.manager_working_groups(owner_id);
alter table public.manager_working_groups enable row level security;
revoke all on public.manager_working_groups from anon, authenticated;
grant select,insert,update,delete on public.manager_working_groups to authenticated;
create policy "Managers own private working groups" on public.manager_working_groups for all to authenticated
using (owner_id=(select auth.uid()) and exists(select 1 from public.profiles p where p.id=(select auth.uid()) and p.account_status='active' and p.login_enabled is distinct from false and p.must_change_password is distinct from true and lower(coalesce(p.organisational_access_role,''))<>'external' and lower(coalesce(p.portal_access_role,''))<>'external' and (lower(coalesce(p.organisational_access_role,p.portal_access_role,'')) in ('manager','supervisor','operations_manager') or exists(select 1 from public.portal_access pa where pa.user_id=p.id and pa.workforce_manager is true))))
with check (owner_id=(select auth.uid()) and exists(select 1 from public.profiles p where p.id=(select auth.uid()) and p.account_status='active' and p.login_enabled is distinct from false and p.must_change_password is distinct from true and lower(coalesce(p.organisational_access_role,''))<>'external' and lower(coalesce(p.portal_access_role,''))<>'external' and (lower(coalesce(p.organisational_access_role,p.portal_access_role,'')) in ('manager','supervisor','operations_manager') or exists(select 1 from public.portal_access pa where pa.user_id=p.id and pa.workforce_manager is true))));
