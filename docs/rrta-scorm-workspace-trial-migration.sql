alter table public.rrta_scorm_publications add column workspace_trial boolean not null default false;
alter table public.rrta_scorm_publications add constraint rrta_scorm_workspace_trial_scope check (not workspace_trial or (test_learner_id is null and licence_confirmed and data_sharing_reviewed));
CREATE OR REPLACE FUNCTION rrta_scorm_private.record_final_attempt()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
 a jsonb := new.state;
 b jsonb;
 max_allowed integer;
 is_trial boolean;
begin
 if current_setting('role',true) is distinct from 'service_role' then raise exception 'Service role required'; end if;
 if not exists (
  select 1 from public.online_course_assignments x
  where x.id = new.assignment_id and x.learner_id = (a->>'userId')::uuid and x.course_id = (a->>'courseId')::uuid
 ) then raise exception 'SCORM assignment association mismatch'; end if;
 select p.max_attempts,p.workspace_trial into max_allowed,is_trial from public.rrta_scorm_publications p
 where p.id = (a->>'publicationId')::uuid and p.course_id = (a->>'courseId')::uuid
 and p.sha256 = a->>'sha256' and p.enabled
 and (p.test_learner_id=(a->>'userId')::uuid or (p.workspace_trial and p.test_learner_id is null and p.licence_confirmed and p.data_sharing_reviewed)) and a->>'testCourse'='true';
 if max_allowed is null then raise exception 'SCORM publication is not enabled'; end if;
 if tg_op = 'INSERT' then
  if new.revision <> 1 or (a->>'attemptNumber')::integer is distinct from 1 or a->>'closed' is distinct from 'false' then
   raise exception 'Invalid initial SCORM attempt';
  end if;
  if is_trial then
   update public.online_course_assignments set status='in_progress',started_at=coalesce(started_at,now()),last_launched_at=now(),updated_at=now()
   where id=new.assignment_id and status='not_started';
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
  if is_trial then
   update public.online_course_assignments set status=case when a->>'reportedStatus' in ('completed','passed') then 'completed' when a->>'reportedStatus'='failed' then 'failed' else 'in_progress' end,
   progress=case when a->>'reportedStatus' in ('completed','passed') then 100 else progress end,
   score=nullif(a->>'reportedScore','')::numeric,
   completed_at=case when a->>'reportedStatus' in ('completed','passed') then (a->>'finishedAt')::timestamptz else null end,
   updated_at=now()
   where id=new.assignment_id;
  end if;
 end if;
 return new;
end;
$function$
;
