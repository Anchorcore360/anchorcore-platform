-- DRAFT FOR ISOLATED TEST DATABASE. Do not apply to production before release review.
-- This file deliberately is not in an auto-applied migration directory.
-- Existing assignment/course/result rows are untouched. No learner access to these tables.
begin;
create table public.rrta_scorm_publications (
 id uuid primary key default gen_random_uuid(),
 course_id uuid not null references public.online_courses(id) on delete restrict,
 package_id uuid not null,
 supplier_id uuid not null,
 sha256 text not null check (sha256 ~ '^[a-f0-9]{64}$'),
 enabled boolean not null default false,
 licence_confirmed boolean not null default false,
 data_sharing_reviewed boolean not null default false,
 desktop_playback_verified boolean not null default false,
 android_playback_verified boolean not null default false,
 reporting_verified boolean not null default false,
 mastery_score numeric check (mastery_score between 0 and 100),
 created_at timestamptz not null default now(),
 check (not enabled or (licence_confirmed and data_sharing_reviewed and desktop_playback_verified and android_playback_verified and reporting_verified))
);
create unique index rrta_scorm_one_enabled_publication on public.rrta_scorm_publications(course_id) where enabled;
create table public.rrta_scorm_runtime_states (
 assignment_id uuid primary key references public.online_course_assignments(id) on delete cascade,
 revision integer not null check (revision > 0),
 content_hash text not null unique check (content_hash ~ '^[a-f0-9]{64}$'),
 state jsonb not null,
 updated_at timestamptz not null default now(),
 check (jsonb_typeof(state) = 'object'),
 check ((state->>'assignmentId') is not null and (state->>'assignmentId') = assignment_id::text),
 check ((state->>'revision') is not null and (state->>'revision') = revision::text),
 check ((state->'session'->>'contentHash') is not null and (state->'session'->>'contentHash') = content_hash)
);
alter table public.rrta_scorm_publications enable row level security;
alter table public.rrta_scorm_runtime_states enable row level security;
revoke all on public.rrta_scorm_publications, public.rrta_scorm_runtime_states from public, anon, authenticated, service_role;
grant select on public.rrta_scorm_publications to service_role;
grant select, insert, update on public.rrta_scorm_runtime_states to service_role;
commit;

