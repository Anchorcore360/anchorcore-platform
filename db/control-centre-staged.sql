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
  created_at timestamptz not null default now()
);
create index on rrta_control_private.events(created_at desc);
create table rrta_control_private.policy_drafts (
  id text primary key,
  title text not null,
  body text not null,
  version integer not null default 1,
  updated_at timestamptz not null default now()
);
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
declare result jsonb;
begin
  perform rrta_control_private.require_admin();
  if p_section='overview' then
    select jsonb_build_object(
      'accounts',(select count(*) from public.profiles p join auth.users u on u.id=p.id),
      'login_enabled',(select count(*) from public.profiles p join auth.users u on u.id=p.id where p.login_enabled is true),
      'learning_assignments',(select count(*) from public.online_course_assignments a join public.online_courses c on c.id=a.course_id where c.is_test is false),
      'audit_events',(select count(*) from rrta_control_private.events),
      'existing_audit_events',(select count(*) from public.audit_log),
      'policy_drafts',(select count(*) from rrta_control_private.policy_drafts)
    ) into result;
  elsif p_section='users' then
    select coalesce(jsonb_agg(to_jsonb(t) order by t.full_name,t.id),'[]'::jsonb) into result from (
      select p.id,p.full_name,p.email,p.portal_access_role as access_role,p.account_status,p.login_enabled,
        (p.id=auth.uid() or exists(select 1 from rrta_control_private.admins a where a.user_id=p.id)
          or coalesce(p.permission_level,'') in ('super_user','admin')
          or coalesce(p.role,'') not in ('learner')
          or coalesce(p.portal_access_role,'') not in ('operative','operator','manager')) as protected
      from public.profiles p join auth.users u on u.id=p.id order by p.full_name,p.id limit 1000
    ) t;
  elsif p_section='usage' then
    select coalesce(jsonb_agg(to_jsonb(t) order by t.created_at desc),'[]'::jsonb) into result from (
      select e.action,coalesce(p.full_name,'Administrator') as actor,e.created_at,'Control centre'::text as source
      from rrta_control_private.events e left join public.profiles p on p.id=e.actor_id
      union all
      select l.action,coalesce(p.full_name,'System') as actor,l.created_at,'Existing audit log'::text as source
      from public.audit_log l left join public.profiles p on p.id=l.actor_id
      order by created_at desc limit 200
    ) t;
  elsif p_section='learning' then
    if p_from is null or p_to is null or p_to < p_from or p_to-p_from > 366 then
      raise exception 'Choose a valid reporting period of no more than 367 days';
    end if;
    select coalesce(jsonb_agg(to_jsonb(t) order by t.provider,t.title),'[]'::jsonb) into result from (
      select c.title,c.provider,c.external_course_reference,
        count(a.id) filter(where a.created_at >= p_from::timestamp at time zone 'Europe/London' and a.created_at < (p_to+1)::timestamp at time zone 'Europe/London') assigned,
        count(a.id) filter(where a.started_at >= p_from::timestamp at time zone 'Europe/London' and a.started_at < (p_to+1)::timestamp at time zone 'Europe/London') as started,
        count(a.id) filter(where a.completed_at >= p_from::timestamp at time zone 'Europe/London' and a.completed_at < (p_to+1)::timestamp at time zone 'Europe/London') completed,
        count(distinct a.learner_id) filter(where a.started_at >= p_from::timestamp at time zone 'Europe/London' and a.started_at < (p_to+1)::timestamp at time zone 'Europe/London') distinct_learners_started
      from public.online_courses c left join public.online_course_assignments a on a.course_id=c.id
      where c.is_test is false group by c.id,c.title,c.provider,c.external_course_reference
    ) t;
  elsif p_section='policies' then
    select coalesce(jsonb_agg(to_jsonb(t) order by t.title),'[]'::jsonb) into result from (
      select id,title,body,version,updated_at from rrta_control_private.policy_drafts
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
  insert into rrta_control_private.events(actor_id,action) values(auth.uid(),'Policy draft saved');
end;
$$;
create function rrta_control_private.log_access() returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform rrta_control_private.require_admin();
  insert into rrta_control_private.events(actor_id,action) values(auth.uid(),'Control centre sign-in');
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
commit;
