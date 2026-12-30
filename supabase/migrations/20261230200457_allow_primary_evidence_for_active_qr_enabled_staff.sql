-- Only active, QR-enabled staff may expose their existing primary certificate via the original token gate.
-- Preserve exact owner check, active account restrictions, archived/superseded checks, storage object existence.
CREATE OR REPLACE FUNCTION public.get_public_learner_verification(p_token uuid, p_include_expired boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select jsonb_build_object(
    'learner', jsonb_build_object(
      'full_name', p.full_name,
      'forename', p.forename,
      'surname', p.surname,
      'employee_number', p.employee_number,
      'organisation', p.organisation,
      'job_title', case when p.role='learner' then p.job_title else null end,
      'account_status', p.account_status,
      'has_photo', (p.photo_path is not null),
      'primary_job_role', case when p.role='learner' then (
        select jr.name from public.profile_job_roles pjr
        join public.job_roles jr on jr.id=pjr.job_role_id
        where pjr.profile_id=p.id and pjr.is_primary=true limit 1
      ) else null end,
      'secondary_job_role', case when p.role='learner' then (
        select jr.name from public.profile_job_roles pjr
        join public.job_roles jr on jr.id=pjr.job_role_id
        where pjr.profile_id=p.id and coalesce(pjr.is_primary,false)=false limit 1
      ) else null end
    ),
    'accreditations', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'id', a.id,
          'module_no', a.accreditation_name,
          'module', coalesce(c.description,a.accreditation_name),
          'awarding_body', a.awarding_body,
          'certificate_number', case when p.role='learner' then a.certificate_number else null end,
          'issue_date', a.issue_date,
          'expiry_date', a.expiry_date,
          'has_certificate', (a.certificate_url is not null and exists (select 1 from storage.objects o where o.bucket_id='learner-documents' and o.name=a.certificate_url)),
          'status', case
            when p.role<>'learner' and a.status='expired' then 'expired'
            when a.expiry_date is null then 'valid'
            when a.expiry_date < current_date then 'expired'
            when a.expiry_date <= current_date + 30 then 'expiring'
            else 'valid'
          end
        )
        order by a.expiry_date nulls last, a.accreditation_name
      )
      from public.accreditations a
      left join public.accreditation_catalog c on c.id=a.accreditation_catalog_id
      where a.learner_id=p.id
        and a.archived_at is null
        and a.superseded_by is null
        and (p.role='learner' or coalesce(a.status,'') in ('current','expired','valid','expiring'))
        and (p_include_expired or ((p.role='learner' or a.status<>'expired') and (a.expiry_date is null or a.expiry_date >= current_date)))
    ), '[]'::jsonb)
  )
  from public.profiles p
  where p.verification_token=p_token
    and (p.role='learner' or rrta_mobile_private.staff_card_enabled(p.id))
    and p.account_status='active'
    and p.archived_at is null
    and p.employment_status='active'
    and p.login_enabled is true
  limit 1;
$function$
;

CREATE OR REPLACE FUNCTION public.get_public_verification_asset(p_token uuid, p_accreditation_id bigint DEFAULT NULL::bigint)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'storage'
AS $function$ declare v_profile public.profiles%rowtype; v_path text; v_bucket text; v_obj uuid; begin select * into v_profile from public.profiles where verification_token=p_token and (role='learner' or rrta_mobile_private.staff_card_enabled(id)) and account_status='active' and archived_at is null and employment_status='active' and login_enabled is true limit 1; if v_profile.id is null then return null; end if; if p_accreditation_id is null then v_path:=v_profile.photo_path; v_bucket:='learner-photos'; else select certificate_url into v_path from public.accreditations where learner_id=v_profile.id and id=p_accreditation_id and archived_at is null and superseded_by is null and (v_profile.role='learner' or coalesce(status,'') in ('current','expired','valid','expiring')) limit 1; v_bucket:='learner-documents'; end if; if v_path is not null then select id into v_obj from storage.objects where bucket_id=v_bucket and name=v_path limit 1; end if; return jsonb_build_object('profile_id',v_profile.id,'path',v_path,'bucket',v_bucket,'object_exists',(v_obj is not null)); end $function$
;
