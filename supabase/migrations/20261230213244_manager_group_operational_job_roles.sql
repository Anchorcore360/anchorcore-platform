alter table public.manager_working_groups add column group_role_id bigint references public.job_roles(id) on delete set null;
create or replace function rrta_mobile_private.manager_group_role_reference() returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
 if auth.uid() is null or not exists(
 select 1 from public.profiles p left join public.portal_access a on a.user_id=p.id
 where p.id=auth.uid() and p.account_status='active' and p.login_enabled is distinct from false
 and p.must_change_password is distinct from true
 and lower(coalesce(p.organisational_access_role,''))<>'external'
 and lower(coalesce(p.portal_access_role,''))<>'external'
 and (a.learner_portal is true or p.permission_level='super_user' or lower(p.role)='learner')
 and (lower(coalesce(p.organisational_access_role,p.portal_access_role,'')) in ('manager','supervisor','operations_manager') or a.workforce_manager is true)
 ) then raise exception 'Manager workforce access required' using errcode='42501'; end if;
 return jsonb_build_object(
 'roles',coalesce((select jsonb_agg(jsonb_build_object('id',r.id,'name',r.name,'division',r.division,'entry_type',r.entry_type) order by r.name) from public.job_roles r where r.active),'[]'::jsonb),
 'items',coalesce((select jsonb_agg(jsonb_build_object('id',i.id,'name',i.name,'category',i.category)) from public.compliance_items i where i.active and i.name !~* '^((DL)[[:space:]:-]+)?(driving|driver.?s?)[[:space:]]+licen[cs]e'),'[]'::jsonb),
 'requirements',coalesce((select jsonb_agg(jsonb_build_object('job_role_id',q.job_role_id,'compliance_item_id',q.compliance_item_id,'status',q.status,'evidence_route',to_jsonb(q)->>'evidence_route')) from public.job_role_requirements q join public.job_roles r on r.id=q.job_role_id and r.active join public.compliance_items i on i.id=q.compliance_item_id and i.active where i.name !~* '^((DL)[[:space:]:-]+)?(driving|driver.?s?)[[:space:]]+licen[cs]e'),'[]'::jsonb)
 );
end $$;
revoke all on function rrta_mobile_private.manager_group_role_reference() from public,anon;
grant execute on function rrta_mobile_private.manager_group_role_reference() to authenticated;
create or replace function public.rrta_manager_group_role_reference() returns jsonb
language sql stable security invoker set search_path='' as $$ select rrta_mobile_private.manager_group_role_reference(); $$;
revoke all on function public.rrta_manager_group_role_reference() from public,anon;
grant execute on function public.rrta_manager_group_role_reference() to authenticated;
