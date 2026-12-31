-- Baseline migration test only; after control-centre-admin-isolation.sql use control-centre-isolation-rollback.sql.
-- Run only as trusted database administrator on an empty control-centre membership table. All test changes are rolled back. Simulated JWT claims are not a real MFA challenge.
begin;
do $$
declare s record;
begin
  select a.id as session_id,a.user_id into s from auth.sessions a join auth.users u on u.id=a.user_id
    where u.email_confirmed_at is not null and (u.banned_until is null or u.banned_until<now()) and (a.not_after is null or a.not_after>now()) limit 1;
  if not found then raise exception 'No active confirmed session available for simulated test'; end if;
  perform set_config('request.jwt.claims',jsonb_build_object('sub',s.user_id,'session_id',s.session_id,'aal','aal2','role','authenticated')::text,true);
  perform set_config('request.jwt.claim.sub',s.user_id::text,true);
end $$;
set local role authenticated;
do $$
begin
  if public.rrta_control_entitled() then raise exception 'Non-admin admitted'; end if;
  begin perform public.rrta_control_read('overview'); raise exception 'Non-admin read succeeded'; exception when insufficient_privilege then null; end;
  begin perform public.rrta_control_set_login(auth.uid(),false); raise exception 'Non-admin write succeeded'; exception when insufficient_privilege then null; end;
  begin perform public.rrta_control_save_policy('acceptable-use','test',1); raise exception 'Non-admin policy write succeeded'; exception when insufficient_privilege then null; end;
  begin perform public.rrta_control_log_access(); raise exception 'Non-admin audit write succeeded'; exception when insufficient_privilege then null; end;
end $$;
reset role;
insert into rrta_control_private.admins(user_id) values (auth.uid());
do $$ begin perform set_config('request.jwt.claims',jsonb_set(auth.jwt(),'{aal}','"aal1"')::text,true); end $$;
set local role authenticated;
do $$ begin
  if not public.rrta_control_entitled() then raise exception 'Valid membership not recognised'; end if;
  begin perform public.rrta_control_read('overview'); raise exception 'AAL1 read succeeded'; exception when insufficient_privilege then null; end;
end $$;
reset role;
do $$ begin perform set_config('request.jwt.claims',jsonb_set(auth.jwt(),'{aal}','"aal2"')::text,true); end $$;
set local role authenticated;
do $$ declare v jsonb;
begin
  v:=public.rrta_control_read('overview'); if not (v ? 'accounts') then raise exception 'Overview response invalid'; end if;
  v:=public.rrta_control_read('users'); if jsonb_typeof(v)<>'array' then raise exception 'Users response invalid'; end if;
  v:=public.rrta_control_read('usage',current_date-30,current_date); if not (v ? 'events') then raise exception 'Usage response invalid'; end if;
  v:=public.rrta_control_read('learning',current_date-30,current_date); if not (v ? 'providers' and v ? 'courses') then raise exception 'Learning response invalid'; end if;
  v:=public.rrta_control_read('policies'); if jsonb_array_length(v)<>4 then raise exception 'Policy response invalid'; end if;
  perform public.rrta_control_save_policy('acceptable-use','Rollback-only validation',1);
  v:=public.rrta_control_read('policies');
  if not exists(select 1 from jsonb_array_elements(v) x where x->>'id'='acceptable-use' and x->>'version'='2' and jsonb_array_length(x->'history')=2) then raise exception 'Policy revision test failed'; end if;
  perform public.rrta_control_log_access(); perform public.rrta_control_log_access();
  begin perform public.rrta_control_set_login(auth.uid(),false); raise exception 'Self-change incorrectly succeeded'; exception when raise_exception then if sqlerrm<>'Protected account' then raise; end if; end;
end $$;
reset role;
do $$ begin
  if (select count(*) from rrta_control_private.events where action='Control centre sign-in')<>1 then raise exception 'Sign-in deduplication failed'; end if;
end $$;
update rrta_control_private.admins set enabled=false where user_id=auth.uid();
set local role authenticated;
do $$ begin
  if public.rrta_control_entitled() then raise exception 'Revoked member still entitled'; end if;
  begin perform public.rrta_control_read('overview'); raise exception 'Revoked member read succeeded'; exception when insufficient_privilege then null; end;
end $$;
reset role;
rollback;
select 'passed: non-admin denial; AAL1 denial; simulated AAL2 sections; history; protected account; deduplication; revocation; rollback' as result;
