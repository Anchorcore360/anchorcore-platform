# Shared RRTA learner SCORM release — development checkpoint

**Not a production release.** This branch adds a learner-authorised SCORM 1.2 runtime and authenticated read-only Supabase adapter. The Academy synthetic pilot remains separate and the existing publishing gate is unchanged.

## Tested core
- Existing Supabase user identity and active learner access, assignment ownership and course visibility.
- A publication must point to an immutable package hash, current approved supplier and evidence of licence, data-sharing terms, desktop/android compatibility and reporting tests.
- A server-owned attempt and expiring session; new login replaces the old session capability.
- SCORM 1.2 initialization, progress snapshots, suspend/resume, reported scores, sequence checking, duplicate retry, atomic compare-and-swap storage contract.
- No third-party course receives Supabase credentials or an actual learner ID. The external identity is pseudonymous.
- Reported outcomes are not independent proof and cannot mint certificates.
- Local targeted test command: `node --test tests/scorm-learner-auth.test.mjs tests/scorm-learner-runtime.test.mjs` (19 tests passing with mocked auth/storage and real RRTA SCORM shim).

## Remaining implementation and acceptance checks
1. Durable private attempt storage with atomic CAS and retained attempt history. Prefer the existing Supabase system as the system of record; no production schema or policy changes have been made. Review the migration, access controls, retention, audit trail and rollback before applying to an isolated test project.
2. Shared trusted player shell for desktop and mobile. Reuse the pilot content-only origin, immutable snapshots, strict CSP/guard/nonce, MessageChannel and per-session content capability. Keep API bearer credentials outside the course frame. Never use an arbitrary course launch URL, the admin pilot endpoint, or a refresh token passed to mobile WebView. Mobile must use its existing authenticated native session; screen-switch/finish/exit must wait for acknowledged saves, including network retry.
3. Retake/review attempts without overwriting previous passes. Correctly handle missing or invalid values, offline interruptions and device switches. Verify SCORM 1.2 supported package variants; SCORM 2004 is out of scope unless separately implemented and tested.
4. Map an approved, licensed staged ZIP to a distinct active online course version and approve exact supplier origins. Exercise the real ZIP under synthetic accounts on desktop and Android (start, media/quiz, suspend, resume on another device, finish, failure and retry). Verify content-origin isolation and cross-user access denial. Never enable all packages based on a synthetic fixture.
5. Add verified completion, provider evidence and certificate issuance per `ONLINE_LEARNING_VERIFICATION_PLAN.md`. Online assignment/course IDs are UUIDs; existing certificate/course catalogue IDs are bigint. Use an explicit approved mapping or online-specific relation and idempotent issuance. Review legacy direct-write restrictions before making completion authoritative. Preserve existing records.
6. Deploy only after the integration and permission tests pass; keep existing preview OTA channel/runtime and publish once for the Android test. No native dependency changes in this checkpoint. Dashboard preparation is in rrta-mobile branch `feature/mobile-learning-scorm-preparation`.

## Live audit (read-only)
On 29 December 2026 the existing storage contained eight staged ZIP objects and zero active non-test SCORM 1.2 courses. The actual publication and provider approvals must be reviewed before release; no live rows, credentials, policies, or deployment settings were changed.
