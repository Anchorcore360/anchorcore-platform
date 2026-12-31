-- Add-only operations workspace. No workforce data, credentials or deployment settings are changed.
begin;
create table rrta_control_private.work_items (
  id uuid primary key default gen_random_uuid(),
  title text not null check(length(btrim(title)) between 1 and 120),
  description text not null check(length(description)<=2000),
  category text not null check(category in ('Security','Mobile','Website','Learning','Infrastructure','Policy')),
  priority text not null check(priority in ('High','Medium','Low')),
  status text not null check(status in ('Planned','In progress','Waiting','Ready to test','Complete')),
  version integer not null default 1,
  updated_at timestamptz not null default now()
);
alter table rrta_control_private.work_items enable row level security;
revoke all on rrta_control_private.work_items from public,anon,authenticated;
create index work_items_updated on rrta_control_private.work_items(updated_at desc);
create function rrta_control_private.work_items_list() returns jsonb
language plpgsql security definer set search_path='' as $$
declare result jsonb;
begin
  perform rrta_control_private.require_admin();
  select jsonb_build_object('total',(select count(*) from rrta_control_private.work_items),
    'items',coalesce((select jsonb_agg(to_jsonb(t) order by updated_at desc,id)
      from (select id,title,description,category,priority,status,version,updated_at
        from rrta_control_private.work_items order by updated_at desc,id limit 500)t),'[]'::jsonb)) into result;
  return result;
end;
$$;
create function rrta_control_private.save_work_item(p_id uuid,p_title text,p_description text,p_category text,p_priority text,p_status text,p_version integer) returns uuid
language plpgsql security definer set search_path='' as $$
declare saved uuid;
begin
  perform rrta_control_private.require_admin();
  if p_title is null or length(btrim(p_title)) not between 1 and 120 or p_description is null or length(p_description)>2000
     or p_category is null or p_category not in ('Security','Mobile','Website','Learning','Infrastructure','Policy')
     or p_priority is null or p_priority not in ('High','Medium','Low')
     or p_status is null or p_status not in ('Planned','In progress','Waiting','Ready to test','Complete') then
    raise exception 'Invalid development item';
  end if;
  if p_id is null then
    if p_version is distinct from 0 then raise exception 'Invalid new item version'; end if;
    insert into rrta_control_private.work_items(title,description,category,priority,status) values(btrim(p_title),p_description,p_category,p_priority,p_status) returning id into saved;
  else
    update rrta_control_private.work_items set title=btrim(p_title),description=p_description,category=p_category,priority=p_priority,status=p_status,version=version+1,updated_at=now()
      where id=p_id and version=p_version returning id into saved;
    if saved is null then raise exception 'Work item has changed; refresh and retry'; end if;
  end if;
  insert into rrta_control_private.events(actor_id,action,target_id) values(auth.uid(),case when p_id is null then 'Development item created' else 'Development item updated' end,saved);
  return saved;
end;
$$;
create function rrta_control_private.system_health() returns jsonb
language plpgsql security definer set search_path='' as $$
declare result jsonb;
begin
  perform rrta_control_private.require_admin();
  select jsonb_build_object(
    'checked_at',now(),
    'database','Responding',
    'private_tables',(select count(*) from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid=c.relnamespace where n.nspname='rrta_control_private' and c.relkind='r'),
    'private_table_issues',(select count(*) from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid=c.relnamespace where n.nspname='rrta_control_private' and c.relkind='r' and
       (not c.relrowsecurity or has_table_privilege('anon',c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') or has_table_privilege('authenticated',c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER'))),
    'enabled_admins',(select count(*) from rrta_control_private.admins where enabled),
    'pending_password_changes',(select count(*) from public.profiles p join auth.users u on u.id=p.id where p.must_change_password is true),
    'audit_events_7d',(select count(*) from rrta_control_private.events where created_at>=now()-interval '7 days'),
    'open_items',(select count(*) from rrta_control_private.work_items where status<>'Complete')
  ) into result;
  return result;
end;
$$;
create function public.rrta_control_work_items() returns jsonb language sql security invoker set search_path='' as $$ select rrta_control_private.work_items_list() $$;
create function public.rrta_control_save_work_item(p_id uuid,p_title text,p_description text,p_category text,p_priority text,p_status text,p_version integer) returns uuid language sql security invoker set search_path='' as $$ select rrta_control_private.save_work_item(p_id,p_title,p_description,p_category,p_priority,p_status,p_version) $$;
create function public.rrta_control_system_health() returns jsonb language sql security invoker set search_path='' as $$ select rrta_control_private.system_health() $$;
revoke all on function rrta_control_private.work_items_list(),rrta_control_private.save_work_item(uuid,text,text,text,text,text,integer),rrta_control_private.system_health(),public.rrta_control_work_items(),public.rrta_control_save_work_item(uuid,text,text,text,text,text,integer),public.rrta_control_system_health() from public,anon,authenticated;
grant execute on function rrta_control_private.work_items_list(),rrta_control_private.save_work_item(uuid,text,text,text,text,text,integer),rrta_control_private.system_health(),public.rrta_control_work_items(),public.rrta_control_save_work_item(uuid,text,text,text,text,text,integer),public.rrta_control_system_health() to authenticated;
-- Initial development roadmap, not a claim that the integrations are complete.
insert into rrta_control_private.work_items(title,description,category,priority,status) values
('Administrator sign-in and MFA','Complete real-device password setup and authenticator verification.','Security','High','Waiting'),
('Workforce temporary passwords','Review staged first-login flow, verify server enforcement and session revocation before enabling issuance.','Security','High','In progress'),
('Branded authentication email','Verify sending domain and custom SMTP with the authorised DNS owner. Test delivery before rollout.','Infrastructure','High','Waiting'),
('ProTrainings reporting','Confirm provider reporting fields and reconcile starts/completions before sending reports.','Learning','High','Planned'),
('Mobile release validation','Check Android tablet styling, notification stability and iPhone parity on physical devices.','Mobile','High','Ready to test'),
('Backup and restore readiness','Confirm backup schedule and retention, then document and test a safe restoration procedure.','Infrastructure','High','Planned'),
('Policy acceptance','Review workforce terms and privacy notices; link approved versions to acceptance records.','Policy','High','Planned'),
('Security monitoring and audit','Review existing advisor findings and log coverage; agree proportionate retention.','Security','High','In progress'),
('Release inventory','Record supported app versions, website deployments and release test evidence.','Website','Medium','Planned');
commit;
