-- Preview-only registration tied to existing login IDs. No live learning or compliance writes.
create table if not exists public.scorm_preview_assignments (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles(id),
  learner_id uuid not null references public.profiles(id),
  package_id uuid not null,
  package_sha256 text not null check (package_sha256 ~ '^[a-f0-9]{64}$'),
  course_title text not null check (length(course_title) between 1 and 300),
  created_at timestamptz not null default now(),
  unique (learner_id, package_id, package_sha256)
);
alter table public.scorm_preview_assignments enable row level security;
revoke all on public.scorm_preview_assignments from public, anon, authenticated;
grant select, insert on public.scorm_preview_assignments to authenticated;
create policy scoped_preview_assignment_read on public.scorm_preview_assignments
  for select to authenticated
  using (learner_id = (select auth.uid()) or (select public.can_manage_academy()));
create policy academy_preview_assignment_create on public.scorm_preview_assignments
  for insert to authenticated
  with check (
    owner_id = (select auth.uid()) and (select public.can_manage_academy())
    and exists (select 1 from public.profiles p where p.id=learner_id and p.account_status='active' and p.login_enabled=true)
  );
