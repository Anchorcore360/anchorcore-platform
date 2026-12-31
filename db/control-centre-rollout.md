# RRTA System Control Centre — staged release

The responsive admin page is at /control-centre/ on the existing web host. It is deliberately separate from the workforce UI and uses the current Supabase project, with a memory-only authentication session. Android, iOS, tablet and desktop can use the same browser interface. Native entry points are a subsequent release; do not pass authentication tokens in deep links.

## Rollout gate
- Review the existing auth signup trigger: `handle_new_user` currently reads the role from editable signup metadata. Verify public signup is disabled or replace the role default with a safe server-controlled value and regression-test existing registration before opening the new admin login.
- Review the migration in a non-production database, with test profiles, signed-in standard users, MFA AAL1 and AAL2, revoked membership, and deleted sessions. Ensure private schema is not exposed by PostgREST. Verify ordinary workforce permissions do not change and account setting buttons cannot target protected accounts.
- Run the SQL against the approved environment as an additive migration. No role or user is created by the migration. Use the established Supabase Auth administrator invite mechanism; never generate a password in source or share one through chat. Confirm the owner controls the email. The dedicated user should have no ordinary elevated workforce role. Verify it is absent from Academy/workforce operational directories or explicitly exclude it before onboarding.
- After verified account creation, grant membership by its verified auth UUID in the private admins table as a trusted database administrator. Never grant by frontend email matching, user metadata or public signup. No bootstrap administrator ID or email belongs in this public repository.
- Confirm the authenticator enrolment/challenge works on physical devices. Keep MFA recovery documented offline. Verify the admin user's access is revoked immediately by disabling membership, including on existing sessions.
- Stage deployment on the existing host, validate desktop/mobile views, then publish only after approval. Pin/check Supabase browser-library bytes; the page fails closed if the library or gated RPC fails.
- The user management switch mirrors the existing portal login flag and does not invalidate existing access tokens or establish universal backend blocking. Do not represent it as full account suspension. Full account lifecycle and server-side revocation need a reviewed common authorization standard.
- Activity uses existing audit records, the latest sign-in per workforce account, non-test learning assignment milestones and control centre actions. Date filtering uses Europe/London dates; the display is capped at the latest 1,000 events and reports the total before truncation. No new workforce tracking is installed. Complete historical sign-ins, app interaction tracking and retention policy remain separate steps.
- Report excludes test courses and uses UK dates; counts are per course assignment record. Provider totals deduplicate learner IDs separately for starts and completions across that provider’s courses; course details count unique starts per course. CSV files include the selected date range. These are not necessarily billable counts. Confirm ProTrainings contractual report fields before using externally.
- Policy drafts retain revisions with optimistic concurrency and show the latest 20 versions. They are separate and not automatically published or linked to first-login enforcement. Existing HR/IT approval process remains.
- Development contains links only, no embedded AI API, credentials, write privileges or deployment automation. Any live AI integration needs separate explicit consent for costs and data handling.

## Tests
`node --test tests/control-centre.test.mjs` covers 10 source-level safety invariants. Actual database execution, MFA, physical device visual tests and live deployment remain required before activation.

## Rollback
Remove the staged page and public RPC wrapper grants first if withdrawing access; disable administrator memberships. Keep audit history pending approved retention rather than deleting records. Existing workforce tables and authentication remain unchanged by initial migration.
