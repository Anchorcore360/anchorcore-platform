# Shared RRTA learner SCORM release — development checkpoint

**Not a production release.** The desktop and mobile branches now contain the shared learner-authorised SCORM 1.2 player drafts. No production schema, records, credentials, supplier approval settings, deployment, APK or OTA channel have been changed. Wesley confirmed licence authorisation for desktop and mobile use on 29 December 2026; actual supplier data-sharing terms, exact allowed origins, package mapping and playback/reporting evidence still require verification. The Academy synthetic pilot and publishing gate remain unchanged.

## Implemented on the development branches

- Existing Supabase learner identity, active account and assignment ownership checks.
- Separate hashed, expiring content and commit capabilities; pseudonymous learner data only on the isolated content host.
- Revision-conditional Supabase Data API storage adapter and **unapplied** SQL draft in `docs/scorm-learner-storage-draft.sql` (current state plus append-only final result metadata, transactional archive on close; SQL not executed).
- Existing Netlify package snapshot and supplier governance reused. Content denies wrong origins, expired or revoked sessions, missing files and path traversal.
- Registered Netlify learner status/launch/commit/content routes, explicitly disabled unless `RRTA_SCORM_LEARNER_ENABLED=true` and verified production deploy isolation exists. Do not enable the flag yet.
- Desktop launch uses current signed-in Supabase session, strict content-only guard/CSP verification and the existing MessageChannel. Ordered save queue retries identical messages without advancing on failure.
- Mobile candidate uses native Supabase authentication, first-party shell, separate shell capability, and native commit relay; no refresh token or actual user ID is passed into the supplier frame. Integrated into the assigned learning view on the mobile development branch. No native dependency additions.
- Explicit retry confirmation on desktop and native, preserves prior final results with configured limits (default one attempt until Academy policy is approved). Resume accounts for acknowledged session time once across device switches.
- Draft explicit online-course UUID to accreditation bigint mapping, independent supplier-evidence reconciliation contract and transactional, uniquely keyed certificate queue. No provider-specific adapter, durable verification repository or issuer is connected. Course-reported outcomes remain unverified; no official completions, certificates, matrix or manager records are written.

## Tests

`node --test tests/scorm-learner-*.test.mjs tests/scorm-pilot.test.mjs tests/scorm-production-sandbox.test.mjs`: 67 passed locally, including existing Academy regression tests, SCORM runtime, mock persistence/transport, content isolation, save retry and authentication. Desktop and mobile shell inline scripts parse. Native JSX was reviewed but not built, tested on-device or validated in Expo. No live provider package playback or database migration tests yet. Tests do not prove supplier reporting or certification.

## Release gates

1. Provision an isolated test database, apply reviewed draft through the existing migration process, retest RLS/atomic writes/rollback and GDPR retention. Keep secrets server-only; explicit `RRTA_SCORM_SUPABASE_URL`, `RRTA_SCORM_SUPABASE_PUBLISHABLE_KEY` and `RRTA_SCORM_STORAGE_SECRET` configuration are required. Do not use real learner records for pilot.
2. Test actual licensed ProTrainings package(s) under synthetic accounts in the existing Academy pilot player. Record confirmed exact supplier origins, data-sharing terms and supported SCORM version. Do not auto-approve scanned origins.
3. Add retained attempt history, retakes/review and robust handling of page reload, app background or close, offline recovery, expiry and device switches. Retry history and session carry-forward are now implemented and unit tested; database execution, end-to-end playback, offline/background recovery and retention remain unverified.
4. Verify the deployed content-only guard, browser and Android WebView launch, quiz/media, cross-device resume, finish, failing scores and network interruption. Compare provider results to RRTA test results.
5. Establish authoritative outcome verification and certificate issuance per `ONLINE_LEARNING_VERIFICATION_PLAN.md`. Online assignment/course IDs are UUIDs; certificate/course catalogue IDs are bigint. Explicit mapping, verification contract and idempotent queue are drafted; actual supplier evidence adapter, verification repository, transaction serialization against publication/mapping edits and certificate issuer are required. Test the draft in isolation before production. Review legacy direct writes and manager reporting before activating.
6. Only after gates pass, publish a single Android OTA preview through the existing channel/runtime, and promote the reviewed desktop release. Do not rebuild the APK unless a native dependency or runtime change actually requires it.

## Read-only live audit

On 29 December 2026 the existing storage contained eight staged ZIP objects and zero active non-test SCORM courses. These are not yet available to learners. Both development branches preserve the current production app.
