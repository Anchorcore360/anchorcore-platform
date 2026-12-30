create table public.rrta_scorm_test_documents (
 assignment_id uuid primary key references public.online_course_assignments(id) on delete cascade,
 learner_id uuid not null references public.profiles(id) on delete cascade,
 course_id uuid not null references public.online_courses(id) on delete cascade,
 certificate_number text not null check (certificate_number ~ '^[0-9]{1,40}$'),
 recipient_name text not null check (recipient_name = 'RRTA LEARNER'),
 issue_date date not null,
 renewal_date date check (renewal_date is null or renewal_date >= issue_date),
 pdf_sha256 text not null check (pdf_sha256 ~ '^[a-f0-9]{64}$'),
 pdf_base64 text not null check (length(pdf_base64) between 28 and 1400000 and left(pdf_base64,7) = 'JVBERi0'),
 recorded_at timestamptz not null default now()
);
alter table public.rrta_scorm_test_documents enable row level security;
revoke all on public.rrta_scorm_test_documents from public,anon,authenticated,service_role;
grant select on public.rrta_scorm_test_documents to authenticated;
grant select on public.rrta_scorm_test_documents to service_role;
create index rrta_scorm_test_documents_learner_idx on public.rrta_scorm_test_documents(learner_id);
create policy rrta_scorm_test_documents_view_own on public.rrta_scorm_test_documents for select to authenticated
using (
 learner_id=(select auth.uid())
 and exists (select 1 from public.profiles p where p.id=learner_id and p.account_status='active' and p.login_enabled is distinct from false and p.must_change_password is distinct from true)
 and exists (select 1 from public.online_course_assignments a join public.online_courses c on c.id=a.course_id where a.id=assignment_id and a.learner_id=rrta_scorm_test_documents.learner_id and a.course_id=rrta_scorm_test_documents.course_id and c.is_test=true and c.is_active=true and c.slug ~ '^rrta-scorm-pilot-[0-9a-f-]{36}$')
);
comment on table public.rrta_scorm_test_documents is 'Private pilot evidence only, not a qualification, matrix record or verified certificate. Small test PDF only; production documents belong in private scanned object storage.';