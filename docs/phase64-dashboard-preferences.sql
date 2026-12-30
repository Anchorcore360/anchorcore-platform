create table public.rrta_dashboard_preferences (
 user_id uuid not null references public.profiles(id) on delete cascade,
 scope text not null check(scope in ('personal','academy')),
 shortcuts text[] not null default '{}'::text[] check(cardinality(shortcuts)<=12 and array_position(shortcuts,null) is null and shortcuts <@ array['notifications','accreditations','compliance','upload','card','profile','bookings','messages','requests','learning','evidence','announcements','team','companyMatrix','jobRoleMatrix','academy','home','people','trainingNeeds','scanCard','diary','records','more','capture','bulkCapture','profilePhoto','renewals','manageUsers','search','trainingHistory']::text[]),
 layout text not null default 'tiles' check(layout in ('tiles','list')),
 updated_at timestamptz not null default now(),
 primary key(user_id,scope)
);
alter table public.rrta_dashboard_preferences enable row level security;
revoke all on public.rrta_dashboard_preferences from public,anon,authenticated;
grant select on public.rrta_dashboard_preferences to authenticated;
grant insert(user_id,scope,shortcuts,layout) on public.rrta_dashboard_preferences to authenticated;
grant update(user_id,scope,shortcuts,layout) on public.rrta_dashboard_preferences to authenticated;
create policy dashboard_preferences_read on public.rrta_dashboard_preferences for select to authenticated using (user_id=(select auth.uid()) and exists(select 1 from public.profiles p where p.id=(select auth.uid()) and p.account_status='active' and p.login_enabled is distinct from false and p.must_change_password is distinct from true) and (scope='personal' or (public.can_manage_academy((select auth.uid())) and exists(select 1 from public.portal_access a where a.user_id=(select auth.uid()) and a.academy_admin))));
create policy dashboard_preferences_insert on public.rrta_dashboard_preferences for insert to authenticated with check (user_id=(select auth.uid()) and exists(select 1 from public.profiles p where p.id=(select auth.uid()) and p.account_status='active' and p.login_enabled is distinct from false and p.must_change_password is distinct from true) and (scope='personal' or (public.can_manage_academy((select auth.uid())) and exists(select 1 from public.portal_access a where a.user_id=(select auth.uid()) and a.academy_admin))));
create policy dashboard_preferences_update on public.rrta_dashboard_preferences for update to authenticated using (user_id=(select auth.uid()) and exists(select 1 from public.profiles p where p.id=(select auth.uid()) and p.account_status='active' and p.login_enabled is distinct from false and p.must_change_password is distinct from true) and (scope='personal' or (public.can_manage_academy((select auth.uid())) and exists(select 1 from public.portal_access a where a.user_id=(select auth.uid()) and a.academy_admin)))) with check (user_id=(select auth.uid()) and exists(select 1 from public.profiles p where p.id=(select auth.uid()) and p.account_status='active' and p.login_enabled is distinct from false and p.must_change_password is distinct from true) and (scope='personal' or (public.can_manage_academy((select auth.uid())) and exists(select 1 from public.portal_access a where a.user_id=(select auth.uid()) and a.academy_admin))));
create function rrta_mobile_private.dashboard_preferences_updated() returns trigger language plpgsql set search_path='' as $$begin new.updated_at=clock_timestamp();return new;end$$;
revoke all on function rrta_mobile_private.dashboard_preferences_updated() from public,anon,authenticated;
create trigger dashboard_preferences_updated before update on public.rrta_dashboard_preferences for each row execute function rrta_mobile_private.dashboard_preferences_updated();
