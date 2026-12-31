-- Testing uses simulated JWT claims with a real session ID; never reads passwords or changes a workforce account.
begin;
do $$ declare s record;
begin
  select a.user_id,sess.id as session_id into s from rrta_control_private.admins a join auth.sessions sess on sess.user_id=a.user_id join auth.users u on u.id=a.user_id
  where a.enabled and u.email_confirmed_at is not null and (sess.not_after is null or sess.not_after>now()) limit 1;
  if not found then raise exception 'No valid admin session for test'; end if;
  perform set_config('request.jwt.claims',jsonb_build_object('sub',s.user_id,'session_id',s.session_id,'aal','aal1','role','authenticated')::text,true);
  perform set_config('request.jwt.claim.sub',s.user_id::text,true);
  if has_function_privilege('anon','public.rrta_control_account_review()','EXECUTE') then raise exception 'anonymous grant'; end if;
end $$;
set local role authenticated;
do $$ begin
  begin perform public.rrta_control_account_review(); raise exception 'AAL1 read allowed'; exception when insufficient_privilege then null; end;
end $$;
reset role;
select set_config('request.jwt.claims',jsonb_set(auth.jwt(),'{aal}','"aal2"')::text,true) is not null as simulated;
set local role authenticated;
do $$ declare d jsonb;
begin
  d:=public.rrta_control_account_review();
  if jsonb_typeof(d->'accounts')<>'array' or jsonb_typeof(d->'unlinked')<>'array' then raise exception 'Invalid directory response'; end if;
  if exists(select 1 from jsonb_array_elements(d->'accounts') a where not (a ? 'email_confirmed' and a ? 'must_change_password' and a ? 'protected')) then raise exception 'Missing account fields'; end if;
  if exists(select 1 from jsonb_array_elements(d->'accounts') a where a->>'id'=auth.uid()::text) then raise exception 'Admin included'; end if;
  if exists(select 1 from jsonb_array_elements(d->'unlinked') a where a ? 'email' or a ? 'personal_email' or a ? 'work_email') then raise exception 'Excess contact information'; end if;
end $$;
reset role;
select set_config('request.jwt.claims',jsonb_set(auth.jwt(),'{sub}','"00000000-0000-0000-0000-000000000000"')::text,true) is not null as simulated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000000',true) is not null as simulated;
set local role authenticated;
do $$ begin
  begin perform public.rrta_control_account_review(); raise exception 'Non-member read allowed'; exception when insufficient_privilege then null; end;
end $$;
reset role;
rollback;
select 'passed: anonymous access denied, AAL1 denied, simulated AAL2 review, protected account excluded, minimal fields, non-member denied' as result;
