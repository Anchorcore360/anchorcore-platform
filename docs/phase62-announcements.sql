create schema if not exists rrta_mobile_private;
create table public.academy_announcements (
 id uuid primary key default gen_random_uuid(),
 title text not null check(char_length(btrim(title)) between 1 and 120),
 body text not null check(char_length(btrim(body)) between 1 and 4000),
 audience text not null check(audience in ('everyone','staff','subcontractors','managers','contract','role')),
 audience_value text not null default '',
 pinned boolean not null default false,
 published_by uuid not null references public.profiles(id),
 published_at timestamptz not null default now(),
 check ((audience in ('contract','role') and length(audience_value) between 1 and 100) or (audience not in ('contract','role') and audience_value=''))
);
create table public.academy_announcement_recipients (
 announcement_id uuid not null references public.academy_announcements(id) on delete cascade,
 user_id uuid not null references public.profiles(id),
 recipient_name text not null,
 read_at timestamptz,
 primary key(announcement_id,user_id)
);
create index academy_ann_recipient_user_idx on public.academy_announcement_recipients(user_id,announcement_id);
alter table public.academy_announcements enable row level security;
alter table public.academy_announcement_recipients enable row level security;
revoke all on public.academy_announcements,public.academy_announcement_recipients from public,anon,authenticated;
grant select on public.academy_announcements,public.academy_announcement_recipients to authenticated;
grant insert(title,body,audience,audience_value,pinned) on public.academy_announcements to authenticated;
grant update(read_at) on public.academy_announcement_recipients to authenticated;
create policy announcement_read on public.academy_announcements for select to authenticated using (exists(select 1 from public.profiles p where p.id=(select auth.uid()) and p.account_status='active' and p.login_enabled is distinct from false and p.must_change_password is distinct from true) and ((exists(select 1 from public.profiles p where p.id=(select auth.uid()) and p.account_status='active' and p.login_enabled is distinct from false and p.must_change_password is distinct from true) and public.can_manage_academy((select auth.uid())) and exists(select 1 from public.portal_access a where a.user_id=(select auth.uid()) and a.academy_admin)) or exists(select 1 from public.academy_announcement_recipients r where r.announcement_id=id and r.user_id=(select auth.uid()))));
create policy announcement_publish on public.academy_announcements for insert to authenticated with check ((exists(select 1 from public.profiles p where p.id=(select auth.uid()) and p.account_status='active' and p.login_enabled is distinct from false and p.must_change_password is distinct from true) and public.can_manage_academy((select auth.uid())) and exists(select 1 from public.portal_access a where a.user_id=(select auth.uid()) and a.academy_admin)) and published_by=(select auth.uid()));
create policy announcement_recipient_read on public.academy_announcement_recipients for select to authenticated using (exists(select 1 from public.profiles p where p.id=(select auth.uid()) and p.account_status='active' and p.login_enabled is distinct from false and p.must_change_password is distinct from true) and (user_id=(select auth.uid()) or (exists(select 1 from public.profiles p where p.id=(select auth.uid()) and p.account_status='active' and p.login_enabled is distinct from false and p.must_change_password is distinct from true) and public.can_manage_academy((select auth.uid())) and exists(select 1 from public.portal_access a where a.user_id=(select auth.uid()) and a.academy_admin))));
create policy announcement_mark_read on public.academy_announcement_recipients for update to authenticated using (exists(select 1 from public.profiles p where p.id=(select auth.uid()) and p.account_status='active' and p.login_enabled is distinct from false and p.must_change_password is distinct from true) and user_id=(select auth.uid()) and read_at is null) with check (exists(select 1 from public.profiles p where p.id=(select auth.uid()) and p.account_status='active' and p.login_enabled is distinct from false and p.must_change_password is distinct from true) and user_id=(select auth.uid()));
create function rrta_mobile_private.announcement_prepare() returns trigger language plpgsql set search_path='' as $$begin
 new.published_by=auth.uid();new.published_at=clock_timestamp();new.title=btrim(new.title);new.body=btrim(new.body);return new;
end$$;
create function rrta_mobile_private.announcement_distribute() returns trigger language plpgsql security definer set search_path='' as $$begin
 if auth.uid() is null or not ((exists(select 1 from public.profiles p where p.id=(select auth.uid()) and p.account_status='active' and p.login_enabled is distinct from false and p.must_change_password is distinct from true) and public.can_manage_academy((select auth.uid())) and exists(select 1 from public.portal_access a where a.user_id=(select auth.uid()) and a.academy_admin))) then raise exception 'Academy publishing permission required' using errcode='42501';end if;
 insert into public.academy_announcement_recipients(announcement_id,user_id,recipient_name)
 select new.id,p.id,coalesce(nullif(btrim(concat_ws(' ',p.forename,p.surname)),''),nullif(btrim(p.full_name),''),'RRTA user')
 from public.profiles p join public.portal_access a on a.user_id=p.id
 where p.account_status='active' and p.login_enabled is distinct from false and p.must_change_password is distinct from true
 and (a.learner_portal or a.workforce_manager or a.academy_admin)
 and not exists(select 1 from public.people pe where pe.profile_id=p.id and pe.status in ('inactive','archived'))
 and (new.audience='everyone'
 or (new.audience='managers' and lower(coalesce(p.organisational_access_role,p.portal_access_role,'')) in ('manager','supervisor','operations_manager'))
 or (new.audience='staff' and exists(select 1 from public.people pe join public.person_relationships pr on pr.person_id=pe.id where pe.profile_id=p.id and pe.status='active' and pr.active and pr.relationship_type='rrt_direct_staff'))
 or (new.audience='subcontractors' and exists(select 1 from public.people pe join public.person_relationships pr on pr.person_id=pe.id where pe.profile_id=p.id and pe.status='active' and pr.active and pr.relationship_type='rrt_subcontractor'))
 or (new.audience in ('role','contract') and exists(select 1 from public.people pe join public.person_job_roles pj on pj.person_id=pe.id join public.job_roles j on j.id=pj.job_role_id where pe.profile_id=p.id and pe.status='active' and j.active and ((new.audience='role' and j.id::text=new.audience_value) or (new.audience='contract' and new.audience_value=any(j.contract_brands))))));
 if not found then raise exception 'No active portal accounts match this audience' using errcode='22023';end if;
 return new;
end$$;
create function rrta_mobile_private.announcement_read_time() returns trigger language plpgsql set search_path='' as $$begin new.read_at=coalesce(old.read_at,clock_timestamp());return new;end$$;
revoke all on function rrta_mobile_private.announcement_prepare(),rrta_mobile_private.announcement_distribute(),rrta_mobile_private.announcement_read_time() from public,anon,authenticated;
create trigger announcement_prepare before insert on public.academy_announcements for each row execute function rrta_mobile_private.announcement_prepare();
create trigger announcement_distribute after insert on public.academy_announcements for each row execute function rrta_mobile_private.announcement_distribute();
create trigger announcement_read_time before update on public.academy_announcement_recipients for each row execute function rrta_mobile_private.announcement_read_time();
