-- Run only as a trusted DB administrator. Synthetic, non-deliverable test records
-- are transaction-local; this is not an Auth account provisioning mechanism.
begin;
do $$
declare
  reserved_id uuid:=gen_random_uuid(); ordinary_id uuid:=gen_random_uuid(); sid uuid:=gen_random_uuid();
  reserved_email text:='rrta-control-test-'||reserved_id::text||'@example.invalid';
  ordinary_email text:='rrta-workforce-test-'||ordinary_id::text||'@example.invalid';
begin
  insert into rrta_control_private.reserved_accounts(email) values(reserved_email);
  insert into auth.users(id,email,raw_user_meta_data,email_confirmed_at,created_at,updated_at)
    values(reserved_id,reserved_email,'{"role":"learner"}'::jsonb,now(),now(),now());
  insert into auth.users(id,email,raw_user_meta_data,email_confirmed_at,created_at,updated_at)
    values(ordinary_id,ordinary_email,'{"full_name":"Rollback-only fixture"}'::jsonb,now(),now(),now());
  if not exists(select 1 from rrta_control_private.reserved_accounts where email=reserved_email and bound_user_id=reserved_id) then raise exception 'Reservation was not bound'; end if;
  if exists(select 1 from public.profiles where id=reserved_id) then raise exception 'Control account acquired workforce profile'; end if;
  if not exists(select 1 from public.profiles where id=ordinary_id and role='learner') then raise exception 'Ordinary creation path changed'; end if;
  begin
    insert into public.profiles(id,email,full_name) values(reserved_id,reserved_email,'Should be rejected');
    raise exception 'Reserved profile insert incorrectly succeeded';
  exception when insufficient_privilege then null;
  end;
  insert into auth.sessions(id,user_id,created_at,updated_at,aal) values(sid,reserved_id,now(),now(),'aal2');
  perform set_config('request.jwt.claims',jsonb_build_object('sub',reserved_id,'session_id',sid,'aal','aal2','role','authenticated')::text,true);
  perform set_config('request.jwt.claim.sub',reserved_id::text,true);
end $$;
set local role authenticated;
do $$ begin
  if public.rrta_control_entitled() then raise exception 'Reservation alone granted access'; end if;
  begin perform public.rrta_control_read('overview'); raise exception 'Unapproved read succeeded'; exception when insufficient_privilege then null; end;
end $$;
reset role;
insert into rrta_control_private.admins(user_id) values(auth.uid());
set local role authenticated;
do $$ begin
  if not public.rrta_control_entitled() then raise exception 'Approved reserved administrator not recognised'; end if;
  if not (public.rrta_control_read('overview') ? 'accounts') then raise exception 'Admin overview failed'; end if;
  perform set_config('request.jwt.claims',jsonb_set(auth.jwt(),'{aal}','"aal1"')::text,true);
  begin perform public.rrta_control_read('overview'); raise exception 'MFA bypass'; exception when insufficient_privilege then null; end;
end $$;
reset role;
rollback;
select 'passed: separate identity, ordinary registration, profile guard, no automatic grant, approved admin, MFA' as result;
