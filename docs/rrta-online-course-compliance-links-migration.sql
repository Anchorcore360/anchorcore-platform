begin;
create table public.online_course_compliance_links (
 course_id uuid primary key references public.online_courses(id) on delete restrict,
 accreditation_catalog_id bigint references public.accreditation_catalog(id) on delete restrict,
 enabled boolean not null default false,
 validity_months integer check (validity_months between 1 and 1200),
 accreditation_name text,
 updated_at timestamptz not null default now(),
 updated_by uuid references public.profiles(id) on delete set null,
 check (not enabled or accreditation_catalog_id is not null),
 check ((accreditation_catalog_id is null)=(accreditation_name is null))
);
create index online_course_compliance_accreditation_idx on public.online_course_compliance_links(accreditation_catalog_id);
alter table public.online_course_compliance_links enable row level security;
revoke all on public.online_course_compliance_links from public,anon,authenticated,service_role;
grant select,insert,update on public.online_course_compliance_links to authenticated;
grant select on public.online_course_compliance_links to service_role;
create function public.rrta_stamp_online_compliance_link()
returns trigger language plpgsql security invoker set search_path='' as $$
declare k text; d text;
begin
 if not exists(select 1 from public.online_courses c where c.id=new.course_id and c.is_active and not c.is_test)
 then raise exception 'Select an active online course'; end if;
 if tg_op='UPDATE' and new.course_id is distinct from old.course_id then raise exception 'Cannot change the linked course'; end if;
 if new.accreditation_catalog_id is not null then
   select a.module_code,a.description into k,d from public.accreditation_catalog a
    where a.id=new.accreditation_catalog_id and (a.active or not new.enabled);
   if not found then raise exception 'Select an active accreditation'; end if;
   new.accreditation_name=case
     when upper(trim(coalesce(k,'')))='EFAW' then 'EFAW LMS'
     when upper(trim(coalesce(k,'')))='ABRASIVE WHEEL' then 'Abrasive Wheels'
     else coalesce(nullif(trim(k),''),nullif(trim(d),'')) end;
   if new.accreditation_name is null then raise exception 'Accreditation name missing'; end if;
 else new.accreditation_name=null;
 end if;
 new.updated_at=clock_timestamp();
 new.updated_by=auth.uid();
 return new;
end;
$$;
revoke all on function public.rrta_stamp_online_compliance_link() from public,anon,authenticated,service_role;
create trigger rrta_stamp_online_compliance_link before insert or update on public.online_course_compliance_links
for each row execute function public.rrta_stamp_online_compliance_link();
create policy "Academy read online compliance settings"
on public.online_course_compliance_links for select to authenticated
using ((select public.is_trainer()) and exists(select 1 from public.profiles p where p.id=(select auth.uid()) and p.account_status='active' and p.login_enabled is distinct from false and p.must_change_password is distinct from true and lower(coalesce(p.organisational_access_role,''))<>'external' and lower(coalesce(p.portal_access_role,''))<>'external'));
create policy "Academy create online compliance settings"
on public.online_course_compliance_links for insert to authenticated
with check ((select public.is_trainer()) and updated_by=(select auth.uid()) and exists(select 1 from public.profiles p where p.id=(select auth.uid()) and p.account_status='active' and p.login_enabled is distinct from false and p.must_change_password is distinct from true and lower(coalesce(p.organisational_access_role,''))<>'external' and lower(coalesce(p.portal_access_role,''))<>'external'));
create policy "Academy update online compliance settings"
on public.online_course_compliance_links for update to authenticated
using ((select public.is_trainer()) and exists(select 1 from public.profiles p where p.id=(select auth.uid()) and p.account_status='active' and p.login_enabled is distinct from false and p.must_change_password is distinct from true and lower(coalesce(p.organisational_access_role,''))<>'external' and lower(coalesce(p.portal_access_role,''))<>'external'))
with check ((select public.is_trainer()) and updated_by=(select auth.uid()) and exists(select 1 from public.profiles p where p.id=(select auth.uid()) and p.account_status='active' and p.login_enabled is distinct from false and p.must_change_password is distinct from true and lower(coalesce(p.organisational_access_role,''))<>'external' and lower(coalesce(p.portal_access_role,''))<>'external'));
comment on table public.online_course_compliance_links is 'Academy opt-in mapping for verified online certificate issuance. No existing certificate or score is changed by editing this table.';
commit;