-- DRAFT FOR ISOLATED TEST DATABASE. Do not apply to production before release review.
-- This file deliberately is not in an auto-applied migration directory.
-- Existing assignment/course/result rows are untouched. No learner access to these tables.
begin;
-- The live service_role has no direct write/locking privileges on legacy
-- course/certificate tables. Keep that restriction. Internal elevated routines
-- are narrow, non-exposed, owned by a trusted migration administrator and must
-- be tested under actual PostgREST service-role context before release.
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
 test_learner_id uuid references public.profiles(id) on delete restrict,
 workspace_trial boolean not null default false,
 licence_confirmed boolean not null default false,
 data_sharing_reviewed boolean not null default false,
 desktop_playback_verified boolean not null default false,
 android_playback_verified boolean not null default false,
 reporting_verified boolean not null default false,
 mastery_score numeric check (mastery_score between 0 and 100),
 provider_course_reference text,
 max_attempts integer not null default 1 check (max_attempts between 1 and 100),
 created_at timestamptz not null default now(),
 check (not enabled or (licence_confirmed and (test_learner_id is not null or (data_sharing_reviewed and desktop_playback_verified and android_playback_verified and reporting_verified))))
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
 and ((p.test_learner_id is null and coalesce(a->>'testCourse','false')='false') or (p.test_learner_id=(a->>'userId')::uuid and a->>'testCourse'='true'));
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

-- Explicit mapping from the online UUID course to the existing bigint catalogue.
-- Approval is a separate Academy review; this draft does not configure mappings.
create table public.rrta_scorm_certificate_mappings (
 publication_id uuid primary key references public.rrta_scorm_publications(id) on delete restrict,
 online_course_id uuid not null references public.online_courses(id) on delete restrict,
 catalogue_course_id bigint not null references public.courses(id) on delete restrict,
 -- Workforce mapping lives separately in public.online_course_compliance_links,
 -- configured by the Academy's Course Settings page.
 approved boolean not null default false,
 template_version text not null,
 approved_at timestamptz,
 check (not approved or approved_at is not null)
);
create table public.rrta_scorm_verified_completions (
 attempt_id uuid primary key references public.rrta_scorm_attempt_results(attempt_id) on delete restrict,
 assignment_id uuid not null unique,
 learner_id uuid not null,
 online_course_id uuid not null,
 publication_id uuid not null references public.rrta_scorm_certificate_mappings(publication_id) on delete restrict,
 catalogue_course_id bigint not null,
 supplier_id uuid not null,
 provider_record_id text not null check (length(provider_record_id) between 1 and 250),
 evidence_sha256 text not null check(evidence_sha256 ~ '^[a-f0-9]{64}$'),
 verified_score numeric check (verified_score between 0 and 100),
 verified_completed_at timestamptz not null,
 template_version text not null,
 recorded_at timestamptz not null default now(),
 unique (supplier_id,provider_record_id)
);
-- Pending work only, not an issued certificate. No legacy records written.
create table public.rrta_scorm_certificate_jobs (
 attempt_id uuid primary key references public.rrta_scorm_verified_completions(attempt_id) on delete restrict,
 assignment_id uuid not null unique,
 status text not null default 'pending' check (status in ('pending','issued','failed')),
 certificate_id bigint unique references public.certificates(id) on delete restrict,
 accreditation_catalog_id bigint references public.accreditation_catalog(id) on delete restrict,
 accreditation_name text,
 compliance_validity_months integer check (compliance_validity_months between 1 and 1200),
 compliance_link_updated_at timestamptz,
 accreditation_id bigint unique references public.accreditations(id) on delete restrict,
 check ((accreditation_catalog_id is null) = (accreditation_name is null)),
 check ((status='issued' and accreditation_catalog_id is not null) = (accreditation_id is not null)),
 supplier_id uuid,
 supplier_certificate_number text,
 course_title text,
 issue_date date,
 expiry_date date,
 object_key text,
 pdf_sha256 text check (pdf_sha256 ~ '^[a-f0-9]{64}$'),
 unique(supplier_id,supplier_certificate_number),
 created_at timestamptz not null default now(),
 check ((status = 'issued') = (certificate_id is not null)),
 check (status <> 'issued' or (supplier_id is not null and supplier_certificate_number is not null and course_title is not null and issue_date is not null and object_key is not null and pdf_sha256 is not null))
);
alter table public.rrta_scorm_certificate_mappings enable row level security;
alter table public.rrta_scorm_verified_completions enable row level security;
alter table public.rrta_scorm_certificate_jobs enable row level security;
revoke all on public.rrta_scorm_certificate_mappings, public.rrta_scorm_verified_completions, public.rrta_scorm_certificate_jobs from public, anon, authenticated, service_role;
grant select on public.rrta_scorm_certificate_mappings to service_role;
grant select, insert on public.rrta_scorm_verified_completions to service_role;
grant select, insert on public.rrta_scorm_certificate_jobs to service_role;
-- No direct updates through the service role; the private routine below owns issuance.

-- Serialize infrequent publication and mapping edits with verification.
-- Statement-level lock is acquired before any rows are modified. All writers
-- must keep these triggers enabled. No additional write grants are needed.
create function public.rrta_scorm_lock_config() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
 perform pg_catalog.pg_advisory_xact_lock(728091437561032::bigint);
 return null;
end;
$$;
revoke all on function public.rrta_scorm_lock_config() from public, anon, authenticated;
create trigger rrta_scorm_lock_publication before insert or update or delete or truncate
on public.rrta_scorm_publications for each statement execute function public.rrta_scorm_lock_config();
create trigger rrta_scorm_lock_mapping before insert or update or delete or truncate
on public.rrta_scorm_certificate_mappings for each statement execute function public.rrta_scorm_lock_config();
-- Requires the separately applied Academy compliance settings migration.
create trigger rrta_scorm_lock_compliance_link before insert or update or delete or truncate
on public.online_course_compliance_links for each statement execute function public.rrta_scorm_lock_config();

-- Recheck matching identity/configuration within the insertion transaction.
-- A uniquely keyed job cannot be duplicated by concurrent workers.
-- Evidence authentication itself is the separately reviewed provider adapter.
create function rrta_scorm_private.queue_verified_certificate() returns trigger
language plpgsql security definer set search_path = '' as $$
declare approved_catalog bigint; approved_name text; approved_months integer; link_version timestamptz;
begin
 if current_setting('role',true) is distinct from 'service_role' then raise exception 'Service role required'; end if;
 perform pg_catalog.pg_advisory_xact_lock(728091437561032::bigint);
 select l.accreditation_catalog_id,l.accreditation_name,l.validity_months,l.updated_at into approved_catalog,approved_name,approved_months,link_version from public.rrta_scorm_attempt_results a
 join public.rrta_scorm_publications p on p.id=a.publication_id
 join public.rrta_scorm_certificate_mappings m on m.publication_id=p.id
 join public.online_course_assignments x on x.id=a.assignment_id
 join public.online_courses o on o.id=x.course_id
 join public.courses c on c.id=m.catalogue_course_id
 left join public.online_course_compliance_links l on l.course_id=o.id and l.enabled
 where a.attempt_id=new.attempt_id and a.assignment_id=new.assignment_id
 and a.learner_id=new.learner_id and a.course_id=new.online_course_id
 and a.reported_status in ('passed','completed')
 and a.reported_score is not distinct from new.verified_score
 and new.verified_completed_at between a.started_at and a.finished_at + interval '5 minutes'
 and new.verified_completed_at <= now()
 and p.id=new.publication_id and p.course_id=a.course_id and p.sha256=a.package_sha256
 and p.supplier_id=new.supplier_id and p.enabled
 and (p.mastery_score is null or new.verified_score >= p.mastery_score)
 and m.approved and m.online_course_id=a.course_id and m.catalogue_course_id=new.catalogue_course_id
 and m.template_version=new.template_version
 and x.learner_id=a.learner_id and x.course_id=a.course_id
 and o.is_active and not o.is_test and c.active
 and p.test_learner_id is null and not p.workspace_trial
 for share of x,o,c;
 if not found then raise exception 'Verified SCORM completion association mismatch'; end if;
 insert into public.rrta_scorm_certificate_jobs(attempt_id,assignment_id,accreditation_catalog_id,accreditation_name,compliance_validity_months,compliance_link_updated_at)
 values(new.attempt_id,new.assignment_id,approved_catalog,approved_name,approved_months,link_version);
 return new;
end;
$$;
revoke all on function rrta_scorm_private.queue_verified_certificate() from public, anon, authenticated, service_role;
create trigger rrta_scorm_queue_verified_certificate after insert on public.rrta_scorm_verified_completions
for each row execute function rrta_scorm_private.queue_verified_certificate();

alter table public.rrta_scorm_publications enable row level security;
alter table public.rrta_scorm_runtime_states enable row level security;
revoke all on public.rrta_scorm_publications, public.rrta_scorm_runtime_states from public, anon, authenticated, service_role;
grant select on public.rrta_scorm_publications to service_role;
grant select, insert, update on public.rrta_scorm_runtime_states to service_role;
-- Restricted read models preserve bigint precision without granting users
-- access to supplier evidence or runtime state. PostgreSQL 15+ required.
create view public.rrta_scorm_mapping_read with (security_invoker=true) as
select publication_id,online_course_id,catalogue_course_id::text as catalogue_course_id,approved,template_version
from public.rrta_scorm_certificate_mappings;
create view public.rrta_scorm_verified_read with (security_invoker=true) as
select v.attempt_id,v.assignment_id,v.learner_id,v.online_course_id,v.publication_id,
 v.catalogue_course_id::text as catalogue_course_id,v.supplier_id,v.provider_record_id,
 v.evidence_sha256,v.verified_score,v.verified_completed_at,v.template_version,j.status as certificate_job,j.certificate_id::text as certificate_id,
 j.accreditation_catalog_id::text as accreditation_catalog_id,j.accreditation_name,j.compliance_validity_months,j.accreditation_id::text as accreditation_id
from public.rrta_scorm_verified_completions v join public.rrta_scorm_certificate_jobs j using(attempt_id);
-- Transactional certificate record linking. No public file URL: a separately
-- authorized download service must check ownership and issue a short-lived URL.
-- The server verifies provider evidence and scans/stores the exact PDF first.
create function rrta_scorm_private.finalize_certificate(
 p_attempt_id uuid,p_certificate_number text,p_issue_date date,p_expiry_date date,p_object_key text,p_pdf_sha256 text
) returns table(certificate_id text,certificate_job text)
language plpgsql security definer set search_path = '' as $$
declare j public.rrta_scorm_certificate_jobs%rowtype;
 v public.rrta_scorm_verified_completions%rowtype;
 issued_id bigint;
 issued_course_title text;
 issuer text;
 workforce_id uuid;
 accreditation_path text;
 accreditation_row bigint;
 accreditation_expiry date;
 existing_count integer;
 catalogue_code text;
 catalogue_description text;
begin
 if current_setting('role',true) is distinct from 'service_role' then raise exception 'Service role required'; end if;
 if p_certificate_number is null or length(p_certificate_number) not between 1 and 250
 or p_certificate_number ~ '[[:cntrl:]]' or p_pdf_sha256 is null or p_pdf_sha256 !~ '^[a-f0-9]{64}$'
 or p_object_key is distinct from ('scorm/'||p_attempt_id::text||'/'||p_pdf_sha256||'.pdf')
 or p_issue_date is null or p_issue_date > current_date or p_expiry_date < p_issue_date
 then raise exception 'Invalid certificate metadata'; end if;
 perform pg_catalog.pg_advisory_xact_lock(728091437561032::bigint);
 select * into j from public.rrta_scorm_certificate_jobs q where q.attempt_id=p_attempt_id for update;
 if not found then raise exception 'Certificate job not found'; end if;
 select * into strict v from public.rrta_scorm_verified_completions q where q.attempt_id=p_attempt_id;
 if j.status='issued' then
  if j.supplier_certificate_number is distinct from p_certificate_number or j.object_key is distinct from p_object_key
   or j.pdf_sha256 is distinct from p_pdf_sha256 or not exists(
    select 1 from public.certificates c where c.id=j.certificate_id and c.issue_date=p_issue_date
     and c.expiry_date is not distinct from p_expiry_date
   ) then raise exception 'Certificate replay mismatch'; end if;
  return query select j.certificate_id::text,j.status; return;
 end if;
 if p_issue_date < (v.verified_completed_at at time zone 'UTC')::date then raise exception 'Certificate predates completion'; end if;
 select c.title,o.provider into issued_course_title,issuer from public.rrta_scorm_publications p
 join public.rrta_scorm_certificate_mappings m on m.publication_id=p.id
 join public.online_course_assignments x on x.id=v.assignment_id
 join public.online_courses o on o.id=x.course_id
 join public.courses c on c.id=m.catalogue_course_id
 left join public.online_course_compliance_links l on l.course_id=o.id and l.enabled
 where p.id=v.publication_id and p.enabled and p.supplier_id=v.supplier_id
 and m.approved and m.online_course_id=v.online_course_id and m.catalogue_course_id=v.catalogue_course_id
 and m.template_version=v.template_version and x.learner_id=v.learner_id and x.course_id=v.online_course_id
 and o.is_active and not o.is_test and c.active and p.test_learner_id is null and not p.workspace_trial
 and l.accreditation_catalog_id is not distinct from j.accreditation_catalog_id
 and l.accreditation_name is not distinct from j.accreditation_name
 and l.validity_months is not distinct from j.compliance_validity_months
 and l.updated_at is not distinct from j.compliance_link_updated_at
 for update of x for share of o,c;
 if not found then raise exception 'Certificate assignment association mismatch'; end if;
 -- Only explicitly Academy-approved mapping can satisfy a workforce qualification.
 -- The same scanned PDF also lives in the existing private learner document bucket
 -- with the owner prefix used by desktop, mobile and QR certificate viewers.
 if j.accreditation_catalog_id is not null then
  select a.module_code,a.description into catalogue_code,catalogue_description
  from public.accreditation_catalog a where a.id=j.accreditation_catalog_id and a.active for share;
  if not found then raise exception 'Accreditation mapping inactive'; end if;
  -- Online-only evidence cannot imply a full First Aid at Work qualification.
  if upper(coalesce(catalogue_code,'')||' '||coalesce(catalogue_description,'')||' '||j.accreditation_name) ~ '(^|[^A-Z])(FAW|FIRST AID AT WORK)([^A-Z]|$)'
     and upper(coalesce(catalogue_code,'')) <> 'EFAW'
  then raise exception 'Full First Aid requires a separately approved practical qualification'; end if;
  if upper(coalesce(catalogue_code,''))='EFAW' and j.accreditation_name <> 'EFAW LMS'
  then raise exception 'Online EFAW evidence must retain its delivery route'; end if;
  accreditation_expiry := p_expiry_date;
  if j.compliance_validity_months is not null then
   accreditation_expiry := least(p_expiry_date,(p_issue_date + pg_catalog.make_interval(months=>j.compliance_validity_months))::date);
  end if;
  if accreditation_expiry is null then raise exception 'Mapped accreditation needs an approved expiry date'; end if;
  select p.id into strict workforce_id from public.people p where p.profile_id=v.learner_id;
  accreditation_path := v.learner_id::text||'/online-learning/'||p_attempt_id::text||'/'||p_pdf_sha256||'.pdf';
  if not exists(select 1 from storage.objects s where s.bucket_id='learner-documents' and s.name=accreditation_path)
  then raise exception 'Private accreditation PDF not stored'; end if;
  -- Never overwrite an independently uploaded record or revive an archived record.
  select count(*),min(a.id) into existing_count,accreditation_row from public.accreditations a
  where (a.learner_id=v.learner_id or a.person_id=workforce_id)
  and a.accreditation_catalog_id=j.accreditation_catalog_id
  and lower(trim(a.awarding_body))=lower(trim(issuer))
  and a.certificate_number=p_certificate_number;
  if existing_count>1 then raise exception 'Duplicate accreditation evidence needs Academy review'; end if;
  if existing_count=1 then
   if not exists(select 1 from public.accreditations a where a.id=accreditation_row and a.issue_date=p_issue_date
      and a.expiry_date is not distinct from accreditation_expiry and a.archived_at is null and a.superseded_by is null
      and a.status<>'archived' and a.accreditation_name=j.accreditation_name and a.certificate_url is not null and trim(a.certificate_url)<>'')
   then raise exception 'Existing accreditation needs Academy review'; end if;
  else
   insert into public.accreditations(learner_id,person_id,accreditation_catalog_id,accreditation_name,
    awarding_body,certificate_number,issue_date,expiry_date,certificate_url,status)
   values(v.learner_id,workforce_id,j.accreditation_catalog_id,j.accreditation_name,issuer,
    p_certificate_number,p_issue_date,accreditation_expiry,accreditation_path,
    case when accreditation_expiry<current_date then 'expired'
         when accreditation_expiry<=current_date+90 then 'expiring' else 'current' end)
   returning id into accreditation_row;
  end if;
 end if;
 -- Certificate and accreditation issuance and the learning matrix update are atomic.
 -- Certificate PDF access uses a private object key, never a public URL.
 insert into public.certificates(learner_id,course_id,certificate_number,issue_date,expiry_date,file_url)
 values(v.learner_id,v.catalogue_course_id,p_certificate_number,p_issue_date,p_expiry_date,null)
 returning id into issued_id;
 update public.rrta_scorm_certificate_jobs q
 set status='issued',certificate_id=issued_id,accreditation_id=accreditation_row,supplier_id=v.supplier_id,
 supplier_certificate_number=p_certificate_number,course_title=issued_course_title,issue_date=p_issue_date,expiry_date=p_expiry_date,object_key=p_object_key,pdf_sha256=p_pdf_sha256
 where q.attempt_id=p_attempt_id;
 update public.online_course_assignments x set status='completed',progress=100,score=v.verified_score,
  completed_at=v.verified_completed_at,updated_at=now()
 where x.id=v.assignment_id and x.learner_id=v.learner_id and x.course_id=v.online_course_id;
 if not found then raise exception 'Learning assignment missing'; end if;
 return query select issued_id::text,'issued'::text;
end;
$$;
revoke all on function rrta_scorm_private.finalize_certificate(uuid,text,date,date,text,text) from public,anon,authenticated,service_role;
grant execute on function rrta_scorm_private.finalize_certificate(uuid,text,date,date,text,text) to service_role;
-- The only exposed RPC is invoker-security and executable by service_role.
create function public.rrta_scorm_finalize_certificate(
 p_attempt_id uuid,p_certificate_number text,p_issue_date date,p_expiry_date date,p_object_key text,p_pdf_sha256 text
) returns table(certificate_id text,certificate_job text)
language sql security invoker set search_path = '' as $$
 select * from rrta_scorm_private.finalize_certificate(p_attempt_id,p_certificate_number,p_issue_date,p_expiry_date,p_object_key,p_pdf_sha256)
$$;
revoke all on function public.rrta_scorm_finalize_certificate(uuid,text,date,date,text,text) from public,anon,authenticated,service_role;
grant execute on function public.rrta_scorm_finalize_certificate(uuid,text,date,date,text,text) to service_role;

revoke all on public.rrta_scorm_mapping_read,public.rrta_scorm_verified_read from public,anon,authenticated,service_role;
grant select on public.rrta_scorm_mapping_read,public.rrta_scorm_verified_read to service_role;
-- Profile display uses the issued certificate snapshot, even if the course
-- is subsequently retired. The server scopes every lookup to the authorized
-- profile; object paths and hashes are never returned by the list API.
create view public.rrta_scorm_profile_certificates with (security_invoker=true) as
select v.learner_id,j.attempt_id,j.certificate_id::text as certificate_id,
 j.course_title,j.supplier_certificate_number as certificate_number,j.issue_date,j.expiry_date,
 j.object_key,j.pdf_sha256
from public.rrta_scorm_certificate_jobs j join public.rrta_scorm_verified_completions v using(attempt_id)
where j.status='issued';
revoke all on public.rrta_scorm_profile_certificates from public,anon,authenticated,service_role;
grant select on public.rrta_scorm_profile_certificates to service_role;
-- Private Academy self-assignment. No provider API or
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
  if not found or current_pub.package_id<>p_package or current_pub.supplier_id<>p_supplier or current_pub.sha256<>p_sha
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
), verified as (
 select v.online_course_id,count(*) as verified from public.rrta_scorm_verified_completions v group by v.online_course_id
)
select c.id as course_id,c.title,c.provider,c.is_test,coalesce(a.assigned,0) as assigned,coalesce(s.launched,0) as launched,
 coalesce(f.completed_reported,0) as completed_reported,coalesce(s.attempts,0) as attempts,coalesce(v.verified,0) as verified
from public.online_courses c
left join assigned a on a.course_id=c.id left join started s on s.course_id=c.id
left join completed f on f.course_id=c.id left join verified v on v.online_course_id=c.id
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
