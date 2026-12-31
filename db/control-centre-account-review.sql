-- Add-only account readiness view; no account creation, reset or permission changes.
begin;
create function rrta_control_private.account_review() returns jsonb
language plpgsql security definer set search_path='' as $$
declare result jsonb;
begin
  perform rrta_control_private.require_admin();
  with accounts as (
    select a || jsonb_build_object(
       'login_email', u.email,
       'email_matches', lower(btrim(coalesce(u.email,'')))=lower(btrim(coalesce(p.email,''))),
       'email_confirmed',u.email_confirmed_at is not null,
       'must_change_password',p.must_change_password is true,
       'auth_blocked',u.banned_until is not null and u.banned_until>now()
    ) as item
    from jsonb_array_elements(rrta_control_private.read_section('users',null,null)) a
    join public.profiles p on p.id=(a->>'id')::uuid
    join auth.users u on u.id=p.id
  ), unlinked as (
    select p.id,p.full_name,p.status,ec.company_name as organisation,
      coalesce(nullif(btrim(p.email),''),nullif(btrim(p.work_email),''),nullif(btrim(p.personal_email),'')) is not null as has_contact_email
    from public.people p
    left join public.external_customers ec on ec.id=p.default_company_id
    left join auth.users u on u.id=p.profile_id
    where u.id is null
      and not exists(select 1 from rrta_control_private.reserved_accounts r
        where r.bound_user_id=p.profile_id or r.email in (lower(btrim(p.email)),lower(btrim(p.work_email)),lower(btrim(p.personal_email))))
  )
  select jsonb_build_object(
    'accounts',coalesce((select jsonb_agg(item order by item->>'full_name',item->>'id') from accounts),'[]'::jsonb),
    'unlinked',coalesce((select jsonb_agg(to_jsonb(t) order by t.full_name,t.id) from (select * from unlinked order by full_name,id limit 1000)t),'[]'::jsonb),
    'account_total',(select count(*) from public.profiles p join auth.users u on u.id=p.id where not exists(select 1 from rrta_control_private.admins a where a.user_id=p.id)),
    'unlinked_total',(select count(*) from unlinked)
  ) into result;
  return result;
end;
$$;
create function public.rrta_control_account_review() returns jsonb
language sql security invoker set search_path='' as $$ select rrta_control_private.account_review() $$;
revoke all on function public.rrta_control_account_review(),rrta_control_private.account_review() from public,anon,authenticated;
grant execute on function public.rrta_control_account_review(),rrta_control_private.account_review() to authenticated;
commit;
