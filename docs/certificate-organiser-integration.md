# RRTA Certificate & Card Reader — integration
Added the browser-local Anchor Core preparation, read/review, grouping, merge, and export workflows as a separate RRTA-branded workspace, opened from Operational Compliance > Bulk Certificate Upload > Certificate & Card Reader. Anchor Core's source repository is unchanged. External OCR, personal cloud history and cloud mapping storage are not included. Original files remain in the session; export ZIP preserves source originals, including the originals behind merged evidence.

The organiser sends confirmed records and prepared evidence to the existing RRTA review queue in memory. Each row still needs a manually selected employee ID and explicit final approval. Recognised unique catalogue IDs may be suggested, never ambiguous matches. Existing duplicate/evidence checks, trainer access, database flows and import actions remain in charge. Preview-host transfers cannot approve or write staged rows. Existing original uploader is unchanged for other records. No real employee files or database rows were used in development tests.

## Verification
- Anchor Core reference tests: 59/59.
- Synthetic bridge tests: 5/5 (identity selection, qualification ambiguity, per-unit dates, duplicate transfer, preview no-import).
- Syntax checks of new modules and updated uploader passed.
- Local browser integration could not run because Chromium's binary is missing in the execution environment. CDN OCR/PDF dependency loading, visual browser review, live permissions/storage policy review, and real end-to-end import/matrix verification remain to be tested by authorised staff using synthetic files first.
- The existing RRTA uploader remains a fallback. No RLS/storage policies changed. Import relies on pre-existing permission controls; use a synthetic test employee and approved synthetic evidence before processing employee files.
