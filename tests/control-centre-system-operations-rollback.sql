begin;
do $$ declare s record;
begin
  select a.user_id,sess.id session_id into s from rrta_control_private.admins a join auth.sessions sess on sess.user_id=a.user_id join auth.users u on u.id=a.user_id
  where a.enabled and u.email_confirmed_at is not null and (sess.not_after is null or sess.not_after>now()) limit 1;
  if not found then raise exception 'No existing valid administrator session for simulated test'; end if;
  perform set_config('request.jwt.claims',jsonb_build_object('sub',s.user_id,'session_id',s.session_id,'aal','aal1','role','authenticated')::text,true);
  perform set_config('request.jwt.claim.sub',s.user_id::text,true);
  if has_function_privilege('anon','public.rrta_control_system_health()','EXECUTE') or has_function_privilege('anon','public.rrta_control_work_items()','EXECUTE') or has_function_privilege('anon','public.rrta_control_save_work_item(uuid,text,text,text,text,text,integer)','EXECUTE') or has_table_privilege('authenticated','rrta_control_private.work_items','SELECT,INSERT,UPDATE,DELETE') then raise exception 'Unexpected grants'; end if;
end $$;
set local role authenticated;
do $$ begin
  begin perform public.rrta_control_system_health(); raise exception 'AAL1 health read allowed'; exception when insufficient_privilege then null; end;
  begin perform public.rrta_control_work_items(); raise exception 'AAL1 roadmap read allowed'; exception when insufficient_privilege then null; end;
  begin perform public.rrta_control_save_work_item(null,'Test','','Security','High','Planned',0); raise exception 'AAL1 write allowed'; exception when insufficient_privilege then null; end;
end $$;
reset role;
select set_config('request.jwt.claims',jsonb_set(auth.jwt(),'{aal}','"aal2"')::text,true) is not null;
set local role authenticated;
do $$ declare d jsonb; id uuid;
begin
  d:=public.rrta_control_system_health(); if d->>'database'<>'Responding' or (d->>'private_table_issues')::int<>0 then raise exception 'Health check failed'; end if;
  id:=public.rrta_control_save_work_item(null,'Rollback-only test','','Security','High','Planned',0);
  perform public.rrta_control_save_work_item(id,'Rollback-only test updated','','Security','Medium','Ready to test',1);
  d:=public.rrta_control_work_items();if not exists(select 1 from jsonb_array_elements(d->'items') x where x->>'id'=id::text and x->>'version'='2' and x->>'status'='Ready to test') then raise exception 'Update missing';end if;
  begin perform public.rrta_control_save_work_item(id,'Stale','','Security','High','Planned',1); raise exception 'Stale edit allowed' using errcode='22000'; exception when raise_exception then null; end;
  begin perform public.rrta_control_save_work_item(null,'Invalid','','Security','Invalid','Planned',0); raise exception 'Invalid priority allowed' using errcode='22000'; exception when raise_exception then null; end;
end $$;
reset role;
select set_config('request.jwt.claims',jsonb_set(auth.jwt(),'{sub}','"00000000-0000-0000-0000-000000000000"')::text,true) is not null;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000000',true) is not null;
set local role authenticated;
do $$ begin
  begin perform public.rrta_control_system_health(); raise exception 'Nonmember health read allowed'; exception when insufficient_privilege then null; end;
  begin perform public.rrta_control_work_items(); raise exception 'Nonmember roadmap read allowed'; exception when insufficient_privilege then null; end;
  begin perform public.rrta_control_save_work_item(null,'Test','','Security','High','Planned',0); raise exception 'Nonmember write allowed'; exception when insufficient_privilege then null; end;
end $$;
reset role;
rollback;
select 'passed: anonymous denied, AAL1 denied, AAL2 health/read/create/update, stale/invalid edits denied, non-member denied' as result;
