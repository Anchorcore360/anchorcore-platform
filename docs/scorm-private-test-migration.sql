-- Private Academy learner playback only. Additive schema; no changes to workforce,
-- existing assignments, training matrices, or certificate records. General release
-- requires a separate migration to relax the private-publication constraint.
begin;
create schema rrta_scorm_private;
revoke all on schema rrta_scorm_private from public,anon,authenticated,service_role;
grant usage on schema rrta_scorm_private to service_role;
create table public.rrta_scorm_publications (
 id uuid primary key default gen_random_uuid(),
 course_id uuid not null references public.online_courses(id) on delete restrict,
 package_id uuid not null,
 supplier_id uuid not null,
 sha256 text not null check (sha256 ~ '^[a-f0-9]{64}$'),
 enabled boolean not null default false,
 test_learner_id uuid not null references public.profiles(id) on delete restrict,
 licence_confirmed boolean not null default false,
 data_sharing_reviewed boolean not null default false,
 desktop_playback_verified boolean not null default false,
 android_playback_verified boolean not null default false,
 reporting_verified boolean not null default false,
 mastery_score numeric check (mastery_score between 0 and 100),
 provider_course_reference text,
 max_attempts integer not null default 1 check (max_attempts between 1 and 100),
 created_at timestamptz not null default now(),
 check (not enabled or (licence_confirmed and data_sharing_reviewed))
);
create unique index rrta_scorm_one_enabled_publication on public.rrta_scorm_publications(course_id) where enabled;
create table public.rrta_scorm_runtime_states (
 assignment_id uuid primary key references public.online_course_assignments(id) on delete cascade,
 revision integer not null check (revision > 0),
 content_hash text not null unique check (content_hash ~ '^[a-f0-9]{64}$'),
 state jsonb not null,
 updated_at timestamptz not null default now(),
 check (jsonb_typeof(state) = 'object'),
 check ((state->>'assignmentId') is not null and (state->>'assignmentId') = assignment_id::text),
 check ((state->>'revision') is not null and (state->>'revision') = revision::text),
 check ((state->'session'->>'contentHash') is not null and (state->'session'->>'contentHash') = content_hash)
);
-- Append-only final result metadata, not supplier-verified results. No CMI
-- responses, tokens, names or session capabilities retained in this history.
-- Keep independent of assignment cascade; define retention/erasure before launch.
create table public.rrta_scorm_attempt_results (
 attempt_id uuid primary key,
 assignment_id uuid not null,
 learner_id uuid not null,
 course_id uuid not null,
 publication_id uuid not null references public.rrta_scorm_publications(id) on delete restrict,
 package_sha256 text not null check (package_sha256 ~ '^[a-f0-9]{64}$'),
 attempt_number integer not null check (attempt_number between 1 and 100),
 external_learner_id text not null,
 reported_status text not null check (reported_status in ('passed','failed','completed','incomplete','browsed','not attempted')),
 reported_score numeric,
 total_time text not null,
 started_at timestamptz not null,
 finished_at timestamptz not null,
 finish_digest text not null check (finish_digest ~ '^[a-f0-9]{64}$'),
 recorded_at timestamptz not null default now(),
 unique (assignment_id, attempt_number),
 check (finished_at >= started_at)
);
alter table public.rrta_scorm_attempt_results enable row level security;
revoke all on public.rrta_scorm_attempt_results from public, anon, authenticated, service_role;
grant select, insert on public.rrta_scorm_attempt_results to service_role;

-- Non-exposed fixed-search-path trigger, no callable public RPC. Recording is in
-- the same transaction as CAS; an insert failure rolls back the state update.
create function rrta_scorm_private.record_final_attempt() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
 a jsonb := new.state;
 b jsonb;
 max_allowed integer;
begin
 if current_setting('role',true) is distinct from 'service_role' then raise exception 'Service role required'; end if;
 if not exists (
  select 1 from public.online_course_assignments x
  where x.id = new.assignment_id and x.learner_id = (a->>'userId')::uuid and x.course_id = (a->>'courseId')::uuid
 ) then raise exception 'SCORM assignment association mismatch'; end if;
 select p.max_attempts into max_allowed from public.rrta_scorm_publications p
 where p.id = (a->>'publicationId')::uuid and p.course_id = (a->>'courseId')::uuid
 and p.sha256 = a->>'sha256' and p.enabled
 and p.test_learner_id=(a->>'userId')::uuid and a->>'testCourse'='true';
 if max_allowed is null then raise exception 'SCORM publication is not enabled'; end if;
 if tg_op = 'INSERT' then
  if new.revision <> 1 or (a->>'attemptNumber')::integer is distinct from 1 or a->>'closed' is distinct from 'false' then
   raise exception 'Invalid initial SCORM attempt';
  end if;
  return new;
 end if;
 b := old.state;
 if new.revision <> old.revision + 1 or
    (a->>'userId',a->>'assignmentId',a->>'courseId',a->>'publicationId',a->>'sha256',a->>'externalLearnerId')
    is distinct from
    (b->>'userId',b->>'assignmentId',b->>'courseId',b->>'publicationId',b->>'sha256',b->>'externalLearnerId') then
  raise exception 'Invalid SCORM state revision or identity';
 end if;
 if b->>'closed' = 'true' then
  if a->>'attemptId' is not distinct from b->>'attemptId'
     or b->>'reportedStatus' not in ('failed','incomplete')
     or a->>'closed' is distinct from 'false'
     or (a->>'attemptNumber')::integer is distinct from ((b->>'attemptNumber')::integer + 1)
     or (a->>'attemptNumber')::integer > max_allowed
     or not exists (select 1 from public.rrta_scorm_attempt_results r where r.attempt_id = (b->>'attemptId')::uuid)
  then raise exception 'Closed SCORM attempt cannot be changed'; end if;
  return new;
 end if;
 if (a->>'attemptId',a->>'attemptNumber',a->>'startedAt') is distinct from (b->>'attemptId',b->>'attemptNumber',b->>'startedAt') then
  raise exception 'Open SCORM attempt identity cannot change';
 end if;
 if a->>'closed' = 'true' then
  insert into public.rrta_scorm_attempt_results(
   attempt_id,assignment_id,learner_id,course_id,publication_id,package_sha256,
   attempt_number,external_learner_id,reported_status,reported_score,total_time,started_at,finished_at,finish_digest
  ) values (
   (a->>'attemptId')::uuid,new.assignment_id,(a->>'userId')::uuid,(a->>'courseId')::uuid,
   (a->>'publicationId')::uuid,a->>'sha256',(a->>'attemptNumber')::integer,a->>'externalLearnerId',
   a->>'reportedStatus',nullif(a->>'reportedScore','')::numeric,a->>'totalTime',
   (a->>'startedAt')::timestamptz,(a->>'finishedAt')::timestamptz,a->'session'->>'lastDigest'
  );
 end if;
 return new;
end;
$$;
revoke all on function rrta_scorm_private.record_final_attempt() from public, anon, authenticated, service_role;
create trigger rrta_scorm_record_final_attempt before insert or update on public.rrta_scorm_runtime_states
for each row execute function rrta_scorm_private.record_final_attempt();
alter table public.rrta_scorm_publications enable row level security;
alter table public.rrta_scorm_runtime_states enable row level security;
revoke all on public.rrta_scorm_publications, public.rrta_scorm_runtime_states from public, anon, authenticated, service_role;
grant select on public.rrta_scorm_publications to service_role;
grant select, insert, update on public.rrta_scorm_runtime_states to service_role;
-- certificate mapping. Exact origins remain governed by the server-side supplier approval. A service-only invoker wrapper delegates to a narrow
-- definer routine because service_role cannot insert legacy catalogue rows.
create function rrta_scorm_private.assign_internal_test(
 p_actor uuid,p_package uuid,p_supplier uuid,p_sha text,p_title text,p_provider text
) returns table(course_id uuid,assignment_id uuid)
language plpgsql security definer set search_path = '' as $$
declare cid uuid; aid uuid; pid uuid; current_pub public.rrta_scorm_publications%rowtype;
begin
 if current_setting('role',true) is distinct from 'service_role' then raise exception 'Service role required'; end if;
 if p_actor is null or p_package is null or p_supplier is null or p_sha is null or p_sha !~ '^[a-f0-9]{64}$'
 or p_title is null or length(p_title) not between 1 and 160 or p_title ~ '[[:cntrl:]]'
 or p_provider is null or length(p_provider) not between 1 and 120 or p_provider ~ '[[:cntrl:]]'
 then raise exception 'Invalid package metadata'; end if;
 if not exists(select 1 from public.profiles p where p.id=p_actor and p.account_status='active'
    and p.login_enabled is true and p.must_change_password is not true
    and (p.permission_level='super_user' or exists(select 1 from public.portal_access a where a.user_id=p_actor and a.academy_admin is true)))
 then raise exception 'Active Academy administrator required'; end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_package::text,0));
 select c.id into cid from public.online_courses c where c.slug='rrta-scorm-pilot-'||p_package::text;
 if cid is null then
  insert into public.online_courses(slug,title,provider,description,scorm_version,launch_url,certificate_mode,self_enrolment,is_test,is_active)
  values('rrta-scorm-pilot-'||p_package::text,p_title||' (internal test)',p_provider,'Private Academy playback test — not a certificate or competency record.','1.2','scorm-mobile-shell.html','none',false,true,true)
  returning id into cid;
  insert into public.rrta_scorm_publications(course_id,package_id,supplier_id,sha256,enabled,licence_confirmed,data_sharing_reviewed,test_learner_id,max_attempts)
  values(cid,p_package,p_supplier,p_sha,true,true,true,p_actor,3) returning id into pid;
 else
  select * into current_pub from public.rrta_scorm_publications p where p.course_id=cid and p.enabled;
  if not found or not current_pub.licence_confirmed or not current_pub.data_sharing_reviewed or current_pub.package_id<>p_package or current_pub.supplier_id<>p_supplier or current_pub.sha256<>p_sha
    or current_pub.test_learner_id is distinct from p_actor or not exists(select 1 from public.online_courses c where c.id=cid and c.is_test and c.is_active and not c.self_enrolment)
  then raise exception 'Existing test publication does not match'; end if;
 end if;
 insert into public.online_course_assignments(course_id,learner_id,assigned_by)
 values(cid,p_actor,p_actor) on conflict on constraint online_course_assignments_course_id_learner_id_key do nothing;
 select a.id into strict aid from public.online_course_assignments a where a.course_id=cid and a.learner_id=p_actor;
 return query select cid,aid;
end;
$$;
revoke all on function rrta_scorm_private.assign_internal_test(uuid,uuid,uuid,text,text,text) from public,anon,authenticated,service_role;
grant execute on function rrta_scorm_private.assign_internal_test(uuid,uuid,uuid,text,text,text) to service_role;
create function public.rrta_scorm_assign_internal_test(p_actor uuid,p_package uuid,p_supplier uuid,p_sha text,p_title text,p_provider text)
returns table(course_id uuid,assignment_id uuid) language sql security invoker set search_path='' as $$
 select * from rrta_scorm_private.assign_internal_test(p_actor,p_package,p_supplier,p_sha,p_title,p_provider)
$$;
revoke all on function public.rrta_scorm_assign_internal_test(uuid,uuid,uuid,text,text,text) from public,anon,authenticated,service_role;
grant execute on function public.rrta_scorm_assign_internal_test(uuid,uuid,uuid,text,text,text) to service_role;
-- Counts are grouped by course, calculated from actual internal assignments and
-- retained runtime results, not browser counters or supplier certificates.
-- The legacy tables deliberately deny service_role SELECT; expose only aggregated
-- counts via a private fixed-search-path routine, never learner records.
create function rrta_scorm_private.internal_usage()
returns table(course_id uuid,title text,provider text,is_test boolean,assigned bigint,launched bigint,completed_reported bigint,attempts bigint,verified bigint)
language plpgsql security definer set search_path='' as $$
begin
 if current_setting('role',true) is distinct from 'service_role' then raise exception 'Service role required'; end if;
 return query
with assigned as (
 select a.course_id,count(*) as assigned from public.online_course_assignments a group by a.course_id
), started as (
 select a.course_id,count(*) as launched,sum((s.state->>'attemptNumber')::integer) as attempts
 from public.rrta_scorm_runtime_states s join public.online_course_assignments a on a.id=s.assignment_id group by a.course_id
), completed as (
 select r.course_id,count(distinct r.assignment_id) filter(where r.reported_status in ('passed','completed')) as completed_reported
 from public.rrta_scorm_attempt_results r group by r.course_id
)
select c.id as course_id,c.title,c.provider,c.is_test,coalesce(a.assigned,0) as assigned,coalesce(s.launched,0) as launched,
 coalesce(f.completed_reported,0) as completed_reported,coalesce(s.attempts,0) as attempts,0::bigint as verified
from public.online_courses c
left join assigned a on a.course_id=c.id left join started s on s.course_id=c.id
left join completed f on f.course_id=c.id
where exists(select 1 from public.rrta_scorm_publications p where p.course_id=c.id)
order by c.title,c.id limit 1000;
end; $$;
revoke all on function rrta_scorm_private.internal_usage() from public,anon,authenticated,service_role;
grant execute on function rrta_scorm_private.internal_usage() to service_role;
create function public.rrta_scorm_internal_usage()
returns table(course_id uuid,title text,provider text,is_test boolean,assigned bigint,launched bigint,completed_reported bigint,attempts bigint,verified bigint)
language sql security invoker set search_path='' as $$ select * from rrta_scorm_private.internal_usage() $$;
revoke all on function public.rrta_scorm_internal_usage() from public,anon,authenticated,service_role;
grant execute on function public.rrta_scorm_internal_usage() to service_role;
commit;
