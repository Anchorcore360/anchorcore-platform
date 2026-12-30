-- Store a non-destructive per-page clockwise offset, shared across clients.
create table public.rrta_document_rotations (
 document_path text not null check (length(document_path) between 1 and 1024),
 page integer not null check (page between 1 and 10000),
 rotation integer not null check (rotation in (0,90,180,270)),
 primary key (document_path,page)
);
alter table public.rrta_document_rotations enable row level security;
revoke all on public.rrta_document_rotations from public,anon,authenticated;
grant select,insert,update on public.rrta_document_rotations to authenticated;
create policy "Read rotations of accessible accreditation evidence"
 on public.rrta_document_rotations for select to authenticated
 using (
 exists(select 1 from public.profiles p where p.id=auth.uid() and coalesce(p.account_status,'active')='active' and p.login_enabled and not p.must_change_password)
 and exists(select 1 from public.accreditations a where a.certificate_url=document_path or a.supporting_documents @> jsonb_build_array(jsonb_build_object('path',document_path)))
 );
create policy "Academy insert linked evidence rotations"
 on public.rrta_document_rotations for insert to authenticated
 with check (
 public.is_trainer()
 and exists(select 1 from public.profiles p where p.id=auth.uid() and coalesce(p.account_status,'active')='active' and p.login_enabled and not p.must_change_password)
 and exists(select 1 from public.accreditations a where a.certificate_url=document_path or a.supporting_documents @> jsonb_build_array(jsonb_build_object('path',document_path)))
 );
create policy "Academy update linked evidence rotations"
 on public.rrta_document_rotations for update to authenticated
 using (
 public.is_trainer()
 and exists(select 1 from public.profiles p where p.id=auth.uid() and coalesce(p.account_status,'active')='active' and p.login_enabled and not p.must_change_password)
 and exists(select 1 from public.accreditations a where a.certificate_url=document_path or a.supporting_documents @> jsonb_build_array(jsonb_build_object('path',document_path)))
 )
 with check (
 public.is_trainer()
 and exists(select 1 from public.profiles p where p.id=auth.uid() and coalesce(p.account_status,'active')='active' and p.login_enabled and not p.must_change_password)
 and exists(select 1 from public.accreditations a where a.certificate_url=document_path or a.supporting_documents @> jsonb_build_array(jsonb_build_object('path',document_path)))
 );
