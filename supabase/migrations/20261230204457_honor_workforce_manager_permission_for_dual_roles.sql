-- Honor explicit workforce manager permission for dual-role accounts; keep assigned-team filters unchanged.
CREATE OR REPLACE FUNCTION rrta_mobile_private.workforce_snapshot(p_scope text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  caller uuid := auth.uid();
  caller_role text;
  caller_manager boolean;
  result jsonb;
begin
  if caller is null or p_scope is null or p_scope not in ('own','team','all') then
    raise exception 'Workforce access denied' using errcode='42501';
  end if;
  select lower(coalesce(p.organisational_access_role,p.portal_access_role,''))  , coalesce(pa.workforce_manager,false) into caller_role, caller_manager
  from public.profiles p left join public.portal_access pa on pa.user_id=p.id
  where p.id=caller and p.account_status='active' and p.login_enabled is distinct from false
    and p.must_change_password is distinct from true
    and lower(coalesce(p.organisational_access_role,''))<>'external'
    and lower(coalesce(p.portal_access_role,''))<>'external'
    and (pa.learner_portal is true or p.permission_level='super_user' or lower(p.role)='learner');
  if not found or (p_scope<>'own' and caller_role not in ('manager','supervisor','operations_manager') and not caller_manager) then
    raise exception 'Workforce access denied' using errcode='42501';
  end if;
  with eligible as (
    select pe.id as person_id, pe.profile_id,
      coalesce(nullif(pe.full_name,''),pf.full_name,'Workforce member') as name,
      coalesce(pe.employee_number,pf.employee_number,'') as employee_number,
      coalesce(pe.job_title,pf.job_title,'') as job_title,
      coalesce(ec.company_name,pf.organisation,'Company not available') as company,
      case when ec.is_rrt_subcontractor or exists(select 1 from public.person_relationships r where r.person_id=pe.id and r.active and r.relationship_type='rrt_subcontractor') then 'Subcontractor'
           when ec.is_internal_rrt or exists(select 1 from public.person_relationships r where r.person_id=pe.id and r.active and r.relationship_type='rrt_direct_staff') then 'Staff member'
           else 'Other workforce' end as workforce_type,
      coalesce(pe.operational_matrix_enabled,true) as operational_enabled,
      coalesce(pe.learning_matrix_enabled,true) and pe.profile_id is not null as learning_enabled,
      (pf.id is not null and pf.account_status='active') as has_active_profile,
      (exists(select 1 from public.person_relationships r where r.person_id=pe.id and r.active
          and r.relationship_type<>'rrta_external_delegate'
          and (r.manager_profile_id=caller or exists(select 1 from public.people mp where mp.id=r.manager_person_id and mp.profile_id=caller and mp.status='active')))
       or (pe.profile_id is null and caller in (pe.manager_2_id,pe.manager_3_id))
       or (pf.account_status='active' and (pf.manager_2_id=caller or pf.manager_3_id=caller or
          (pf.manager_1_id=caller and not exists(select 1 from public.person_relationships r where r.person_id=pe.id and r.active and (r.manager_profile_id is not null or r.manager_person_id is not null)))))) as is_team
    from public.people pe
    left join public.profiles pf on pf.id=pe.profile_id
    left join public.external_customers ec on ec.id=pe.default_company_id
    where pe.status='active' and lower(coalesce(pe.person_type,''))<>'external'
      and not exists(select 1 from public.person_relationships r where r.person_id=pe.id and r.active and r.relationship_type='rrta_external_delegate'
        and not exists(select 1 from public.person_relationships wr where wr.person_id=pe.id and wr.active and wr.relationship_type in ('rrt_direct_staff','rrt_subcontractor')))
      and (pf.id is null or (pf.account_status='active' and lower(coalesce(pf.organisational_access_role,''))<>'external' and lower(coalesce(pf.portal_access_role,''))<>'external'))
  ), scoped as (
    select * from eligible e where (p_scope='own' and e.profile_id=caller)
      or (p_scope='team' and e.is_team and e.profile_id is distinct from caller)
      or p_scope='all'
    union all
    select null::uuid,pf.id,coalesce(pf.full_name,'Workforce member'),coalesce(pf.employee_number,''),coalesce(pf.job_title,''),coalesce(pf.organisation,'Company not available'),'Other workforce',true,true,true,true
    from public.profiles pf
    where pf.account_status='active' and lower(coalesce(pf.organisational_access_role,''))<>'external' and lower(coalesce(pf.portal_access_role,''))<>'external'
      and not exists(select 1 from public.people pe where pe.profile_id=pf.id)
      and ((p_scope='own' and pf.id=caller) or (p_scope='team' and pf.id<>caller and caller in (pf.manager_1_id,pf.manager_2_id,pf.manager_3_id)))
  ), role_links as (
    select coalesce(s.profile_id,s.person_id) as profile_id, r.job_role_id, bool_or(r.is_primary) as is_primary
    from scoped s join lateral (
      select pr.job_role_id,pr.is_primary from public.profile_job_roles pr where pr.profile_id=s.profile_id
      union all select pp.job_role_id,pp.is_primary from public.person_job_roles pp where pp.person_id=s.person_id
    ) r on true group by coalesce(s.profile_id,s.person_id),r.job_role_id
  ), required_roles as (
    select distinct job_role_id from role_links
  ), requirements as (
    select j.job_role_id,j.compliance_item_id,j.status from public.job_role_requirements j join required_roles rr on rr.job_role_id=j.job_role_id
  ), acc as (
    select distinct a.id,a.person_id,a.learner_id,a.accreditation_name,a.accreditation_catalog_id,a.issue_date,a.expiry_date,a.created_at,a.primary_selected_at,
      -- Expose only evidence classification markers used by the desktop rules, never a storage path.
      concat_ws(' ',
        case when regexp_replace(upper(coalesce(a.certificate_url,'')),'[^A-Z0-9]+',' ','g') ~ '(^| )FIRST AID LEVEL 1( |$)' then 'FIRST AID LEVEL 1' end,
        case when regexp_replace(upper(coalesce(a.certificate_url,'')),'[^A-Z0-9]+',' ','g') ~ '(^| )LEVEL 1( |$)' then 'LEVEL 1' end,
        case when regexp_replace(upper(coalesce(a.certificate_url,'')),'[^A-Z0-9]+',' ','g') ~ '(^| )FIRST AID LEVEL 2( |$)' then 'FIRST AID LEVEL 2' end,
        case when regexp_replace(upper(coalesce(a.certificate_url,'')),'[^A-Z0-9]+',' ','g') ~ '(^| )ONLINE ONLY( |$)' then 'ONLINE ONLY' end) as certificate_url
    from public.accreditations a join scoped s on a.person_id=s.person_id or a.learner_id=s.profile_id
    where a.archived_at is null and a.superseded_by is null and coalesce(a.status,'')<>'archived'
  )
  select jsonb_build_object(
    'people',coalesce((select jsonb_agg(to_jsonb(s) order by s.name,s.person_id,s.profile_id) from scoped s),'[]'::jsonb),
    'profileRoles',coalesce((select jsonb_agg(to_jsonb(r)) from role_links r),'[]'::jsonb),
    'roles',coalesce((select jsonb_agg(jsonb_build_object('id',r.id,'name',r.name,'division',r.division)) from public.job_roles r join required_roles rr on rr.job_role_id=r.id where r.active),'[]'::jsonb),
    'items',coalesce((select jsonb_agg(jsonb_build_object('id',i.id,'name',i.name)) from public.compliance_items i where i.active and (i.id in(select compliance_item_id from requirements) or upper(i.name) ~ '^SA00[26]([^A-Z0-9]|$)')),'[]'::jsonb),
    'requirements',coalesce((select jsonb_agg(to_jsonb(r)) from requirements r),'[]'::jsonb),
    'accreditations',coalesce((select jsonb_agg(to_jsonb(a)) from acc a),'[]'::jsonb),
    'learning',coalesce((select jsonb_agg(jsonb_build_object('profile_id',s.profile_id,'outstanding',(
      select count(*) from public.online_course_assignments a join public.online_courses c on c.id=a.course_id
      where a.learner_id=s.profile_id and c.is_active and not coalesce(c.is_test,false) and coalesce(a.status,'') not in ('completed','passed'))))
      from scoped s where s.learning_enabled),'[]'::jsonb)
  ) into result;
  return result;
end;
$function$;

CREATE OR REPLACE FUNCTION public.is_manager_of(target_profile uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
select auth.uid() is not null and exists(select 1 from public.profiles manager join public.profiles staff on staff.id=target_profile where manager.id=auth.uid() and manager.account_status='active' and manager.login_enabled is distinct from false and (lower(coalesce(manager.organisational_access_role,manager.portal_access_role,'')) in ('supervisor','manager','operations_manager') or (manager.must_change_password is distinct from true and lower(coalesce(manager.organisational_access_role,''))<>'external' and lower(coalesce(manager.portal_access_role,''))<>'external' and exists(select 1 from public.portal_access pa where pa.user_id=manager.id and pa.workforce_manager is true))) and staff.id<>manager.id and (manager.id in (staff.manager_2_id,staff.manager_3_id) or coalesce((select rel.manager_profile_id from public.people person join public.person_relationships rel on rel.person_id=person.id where person.profile_id=staff.id and rel.active and rel.manager_profile_id is not null order by rel.updated_at desc nulls last limit 1),staff.manager_1_id)=manager.id));
$function$;
