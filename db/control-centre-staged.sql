-- Staged, additive migration. Apply only after security review. No administrator is provisioned here.
begin;
create schema rrta_control_private;
revoke all on schema rrta_control_private from public;
grant usage on schema rrta_control_private to authenticated;

create table rrta_control_private.admins (
  user_id uuid primary key references auth.users(id) on delete cascade,
  enabled boolean not null default true,
  created_at timestamptz not null default now()
);
create table rrta_control_private.events (
  id bigint generated always as identity primary key,
  actor_id uuid not null,
  action text not null,
  target_id uuid,
  session_id uuid,
  created_at timestamptz not null default now()
);
create index on rrta_control_private.events(created_at desc);
create unique index control_signin_once on rrta_control_private.events(actor_id,session_id) where action='Control centre sign-in';
create table rrta_control_private.policy_drafts (
  id text primary key,
  title text not null,
  body text not null,
  version integer not null default 1,
  updated_at timestamptz not null default now()
);
create table rrta_control_private.policy_revisions (
  policy_id text not null references rrta_control_private.policy_drafts(id),
  version integer not null,
  body text not null,
  saved_at timestamptz not null default now(),
  primary key(policy_id,version)
);
alter table rrta_control_private.policy_revisions enable row level security;
alter table rrta_control_private.admins enable row level security;
alter table rrta_control_private.events enable row level security;
alter table rrta_control_private.policy_drafts enable row level security;
revoke all on all tables in schema rrta_control_private from public, anon, authenticated;

-- A dedicated administrator uses a verified email, a permitted user UUID and an active session.
-- Membership is never read from editable user metadata or workforce roles.
create function rrta_control_private.entitled() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from rrta_control_private.admins a
    join auth.users u on u.id=a.user_id
    join auth.sessions s on s.user_id=u.id
    where a.user_id=auth.uid() and a.enabled
      and u.email_confirmed_at is not null
      and (u.banned_until is null or u.banned_until < now())
      and s.id::text=auth.jwt()->>'session_id'
      and (s.not_after is null or s.not_after > now())
  );
$$;
create function rrta_control_private.require_admin() returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if not rrta_control_private.entitled() or coalesce(auth.jwt()->>'aal','') <> 'aal2' then
    raise exception 'Control centre access denied' using errcode='42501';
  end if;
end;
$$;
create function rrta_control_private.read_section(p_section text, p_from date, p_to date) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare result jsonb; period_start timestamptz; period_end timestamptz;
begin
  perform rrta_control_private.require_admin();
  if p_section in ('usage','learning') then
    if p_from is null or p_to is null or p_to < p_from or p_to-p_from > 366 then
      raise exception 'Choose a valid reporting period of no more than 367 days';
    end if;
    period_start := p_from::timestamp at time zone 'Europe/London';
    period_end := (p_to+1)::timestamp at time zone 'Europe/London';
  end if;
  if p_section='overview' then
    select jsonb_build_object(
      'accounts',(select count(*) from public.profiles p join auth.users u on u.id=p.id),
      'signed_in_30d',(select count(*) from auth.users u join public.profiles p on p.id=u.id where u.last_sign_in_at >= now()-interval '30 days' and not exists(select 1 from rrta_control_private.admins a where a.user_id=u.id)),
      'login_enabled',(select count(*) from public.profiles p join auth.users u on u.id=p.id where p.login_enabled is true),
      'learning_assignments',(select count(*) from public.online_course_assignments a join public.online_courses c on c.id=a.course_id where c.is_test is false),
      'audit_events',(select count(*) from rrta_control_private.events),
      'existing_audit_events',(select count(*) from public.audit_log),
      'policy_drafts',(select count(*) from rrta_control_private.policy_drafts)
    ) into result;
  elsif p_section='users' then
    select coalesce(jsonb_agg(to_jsonb(t) order by t.full_name,t.id),'[]'::jsonb) into result from (
      select p.id,p.full_name,p.email,p.portal_access_role as access_role,p.account_status,p.login_enabled,coalesce(nullif(ec.company_name,''),p.organisation) as organisation,p.worker_type,u.last_sign_in_at,
        (p.id=auth.uid() or exists(select 1 from rrta_control_private.admins a where a.user_id=p.id)
          or coalesce(p.permission_level,'') <> 'standard'
          or exists(select 1 from public.portal_access pa where pa.user_id=p.id and (pa.academy_admin or pa.manage_users or pa.compliance_all))
          or coalesce(p.role,'') not in ('learner')
          or coalesce(p.portal_access_role,'') not in ('operative','operator','manager')) as protected
      from public.profiles p join auth.users u on u.id=p.id left join public.external_customers ec on ec.id=p.company_id
      where not exists(select 1 from rrta_control_private.admins ad where ad.user_id=p.id) order by p.full_name,p.id limit 1000
    ) t;
  elsif p_section='usage' then
    with activity as (
      select e.action,coalesce(p.full_name,'Administrator') as actor,e.created_at,'Control centre'::text as source
      from rrta_control_private.events e left join public.profiles p on p.id=e.actor_id
      where e.created_at >= period_start and e.created_at < period_end
      union all
      select l.action,coalesce(p.full_name,'System'),l.created_at,'Existing audit log'
      from public.audit_log l left join public.profiles p on p.id=l.actor_id
      where l.created_at >= period_start and l.created_at < period_end
      union all
      select 'Latest account sign-in',coalesce(p.full_name,'Workforce account'),u.last_sign_in_at,'Authentication'
      from auth.users u join public.profiles p on p.id=u.id
      where u.last_sign_in_at >= period_start and u.last_sign_in_at < period_end
        and not exists(select 1 from rrta_control_private.admins ad where ad.user_id=u.id)
      union all
      select v.action,coalesce(p.full_name,'Learner'),v.event_at,'Online learning'
      from public.online_course_assignments a join public.online_courses c on c.id=a.course_id
      left join public.profiles p on p.id=a.learner_id
      cross join lateral (values ('Learning assigned',a.created_at),('Learning started',a.started_at),('Learning completed',a.completed_at)) v(action,event_at)
      where c.is_test is false and v.event_at >= period_start and v.event_at < period_end
    )
    select jsonb_build_object('total',(select count(*) from activity),
      'events',coalesce((select jsonb_agg(to_jsonb(t) order by t.created_at desc) from (select * from activity order by created_at desc,action,actor limit 1000) t),'[]'::jsonb)) into result;
  elsif p_section='learning' then
    with records as (
      select c.id,c.title,coalesce(nullif(trim(c.provider),''),'Unspecified') as provider,c.external_course_reference,
        a.id as assignment_id,a.learner_id,
        a.created_at >= period_start and a.created_at < period_end as assigned,
        a.started_at >= period_start and a.started_at < period_end as started,
        a.completed_at >= period_start and a.completed_at < period_end as completed
      from public.online_courses c left join public.online_course_assignments a on a.course_id=c.id
      where c.is_test is false
    ), courses as (
      select id,title,provider,external_course_reference,
        count(assignment_id) filter(where assigned) as assigned,
        count(assignment_id) filter(where started) as started,
        count(assignment_id) filter(where completed) as completed,
        count(distinct learner_id) filter(where started) distinct_learners_started
      from records group by id,title,provider,external_course_reference
    ), providers as (
      select provider,count(assignment_id) filter(where assigned) as assigned,
        count(assignment_id) filter(where started) as started,
        count(assignment_id) filter(where completed) as completed,
        count(distinct learner_id) filter(where started) distinct_learners_started,
        count(distinct learner_id) filter(where completed) distinct_learners_completed
      from records group by provider
    )
    select jsonb_build_object('courses',coalesce((select jsonb_agg(to_jsonb(c) order by provider,title) from courses c),'[]'::jsonb),
      'providers',coalesce((select jsonb_agg(to_jsonb(p) order by provider) from providers p),'[]'::jsonb)) into result;
  elsif p_section='policies' then
    select coalesce(jsonb_agg(to_jsonb(t) order by t.title),'[]'::jsonb) into result from (
      select d.id,d.title,d.body,d.version,d.updated_at,
        coalesce((select jsonb_agg(to_jsonb(h) order by h.version desc) from
          (select version,body,saved_at from rrta_control_private.policy_revisions r where r.policy_id=d.id order by version desc limit 20) h),'[]'::jsonb) as history
      from rrta_control_private.policy_drafts d
    ) t;
  else raise exception 'Unknown section';
  end if;
  return result;
end;
$$;
create function rrta_control_private.set_login(p_user uuid,p_enabled boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform rrta_control_private.require_admin();
  if p_enabled is null or p_user is null or p_user=auth.uid() or exists(select 1 from rrta_control_private.admins where user_id=p_user) then raise exception 'Protected account'; end if;
  -- Only ordinary existing workforce login switches, never role escalation or admin accounts.
  update public.profiles p set login_enabled=p_enabled
  where p.id=p_user and p.role='learner' and p.permission_level='standard'
    and p.portal_access_role in ('operative','operator','manager')
    and not exists(select 1 from public.portal_access pa where pa.user_id=p.id and (pa.academy_admin or pa.manage_users or pa.compliance_all))
    and exists(select 1 from auth.users u where u.id=p.id)
    and p.login_enabled is distinct from p_enabled;
  if not found then raise exception 'Account protected, unavailable or unchanged'; end if;
  insert into rrta_control_private.events(actor_id,action,target_id) values(auth.uid(),case when p_enabled then 'Portal login enabled' else 'Portal login disabled' end,p_user);
end;
$$;
create function rrta_control_private.save_policy(p_id text,p_body text,p_version integer) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform rrta_control_private.require_admin();
  if length(trim(coalesce(p_body,''))) not between 1 and 12000 then raise exception 'Draft must contain 1–12000 characters'; end if;
  update rrta_control_private.policy_drafts set body=p_body,version=version+1,updated_at=now() where id=p_id and version=p_version;
  if not found then raise exception 'Draft has changed; refresh and try again'; end if;
  insert into rrta_control_private.policy_revisions(policy_id,version,body) select id,version,body from rrta_control_private.policy_drafts where id=p_id;
  insert into rrta_control_private.events(actor_id,action) values(auth.uid(),'Policy draft saved');
end;
$$;
create function rrta_control_private.log_access() returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform rrta_control_private.require_admin();
  insert into rrta_control_private.events(actor_id,action,session_id) values(auth.uid(),'Control centre sign-in',(auth.jwt()->>'session_id')::uuid) on conflict do nothing;
end;
$$;

-- Exposed wrappers are invoker functions. Privileged functions live outside the exposed schema.
create function public.rrta_control_entitled() returns boolean language sql stable security invoker set search_path='' as $$ select rrta_control_private.entitled() $$;
create function public.rrta_control_read(p_section text,p_from date default null,p_to date default null) returns jsonb language sql security invoker set search_path='' as $$ select rrta_control_private.read_section(p_section,p_from,p_to) $$;
create function public.rrta_control_set_login(p_user uuid,p_enabled boolean) returns void language sql security invoker set search_path='' as $$ select rrta_control_private.set_login(p_user,p_enabled) $$;
create function public.rrta_control_save_policy(p_id text,p_body text,p_version integer) returns void language sql security invoker set search_path='' as $$ select rrta_control_private.save_policy(p_id,p_body,p_version) $$;
create function public.rrta_control_log_access() returns void language sql security invoker set search_path='' as $$ select rrta_control_private.log_access() $$;
revoke all on all functions in schema rrta_control_private from public,anon,authenticated;
grant execute on function rrta_control_private.entitled(),rrta_control_private.read_section(text,date,date),rrta_control_private.set_login(uuid,boolean),rrta_control_private.save_policy(text,text,integer),rrta_control_private.log_access() to authenticated;
revoke all on function public.rrta_control_entitled(),public.rrta_control_read(text,date,date),public.rrta_control_set_login(uuid,boolean),public.rrta_control_save_policy(text,text,integer),public.rrta_control_log_access() from public,anon,authenticated;
grant execute on function public.rrta_control_entitled(),public.rrta_control_read(text,date,date),public.rrta_control_set_login(uuid,boolean),public.rrta_control_save_policy(text,text,integer),public.rrta_control_log_access() to authenticated;
insert into rrta_control_private.policy_drafts(id,title,body) values
('acceptable-use','Acceptable use','Draft for HR and IT review. Use RRTA only for authorised work. Keep credentials private; share accreditations responsibly with legitimate partners or governance bodies.'),
('privacy','Privacy and data handling','Draft for HR and IT review. Limit access to necessary workforce information. Do not upload home addresses or driving licences. Certificates may contain dates of birth.'),
('retention','Audit and retention','Draft for HR and IT review. Record proportionate administrative activity; confirm retention periods and authorised recipients before activation.'),
('incident','Security and incident response','Draft for HR and IT review. Report suspicious access promptly. Do not share passwords, codes, or sensitive data in development requests.');
insert into rrta_control_private.policy_revisions(policy_id,version,body,saved_at) select id,version,body,updated_at from rrta_control_private.policy_drafts;
-- Verify denial-by-default and the privilege boundaries before commit.
do $test$
begin
  if exists(select 1 from rrta_control_private.admins) then raise exception 'Unexpected administrator membership'; end if;
  if has_function_privilege('anon','public.rrta_control_read(text,date,date)','EXECUTE') or
     has_function_privilege('anon','public.rrta_control_entitled()','EXECUTE') or
     has_function_privilege('anon','public.rrta_control_log_access()','EXECUTE') or
     has_function_privilege('anon','public.rrta_control_set_login(uuid,boolean)','EXECUTE') or
     has_function_privilege('anon','public.rrta_control_save_policy(text,text,integer)','EXECUTE') then
    raise exception 'Anonymous RPC grant detected';
  end if;
  if exists(select 1 from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='rrta_control_private' and c.relkind='r' and (not c.relrowsecurity or has_table_privilege('authenticated',c.oid,'SELECT,INSERT,UPDATE,DELETE') or has_table_privilege('anon',c.oid,'SELECT,INSERT,UPDATE,DELETE'))) then
    raise exception 'Private table protection missing';
  end if;
end
$test$;
commit;
