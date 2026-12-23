# RRTA Certificate Organiser — test readiness (23 December 2026)

## Scope
Reproduce the full Anchor Core 360 Certificate Organiser workflow inside RRTA, without changing Anchor Core or importing live RRTA records during testing.

## Required functional checks
- Upload individual PDFs/JPGs/PNGs and ZIP batches (including malformed and duplicate files); retain originals.
- Prepare images: orientation, crop, split, contrast, manual undo and restore.
- Extract learner name, awarding body, certificate number, qualification(s), issue/expiry dates, SWQR units and their individual expiries; flag missing/uncertain values instead of inventing them.
- Suggest front/back pairs using provider, registration number and side; reject conflicting learner identities; require manual confirmation.
- Suggest near-duplicate learner identities but never silently merge people; identify repeated certificates.
- Allow corrections, approval and rejection, and export ZIP, CSV and XLSX with rejected/unresolved records listed.
- In RRTA, map approved records to a specific employee ID, catalogue qualification ID and evidence attachment; no matching solely by display name.

## Safety gates before live integration
1. Run Anchor Core unit tests and RRTA tests; record outcomes.
2. Test only synthetic or fully anonymised certificates until processing destinations, permissions and retention are reviewed.
3. Validate role-based access and Supabase storage policies before allowing uploads of real employee certificates.
4. Preview/staging must not write to production employee, qualification, certificate or matrix tables.
5. Import requires explicit approval, duplicate check and a rollback/audit strategy; re-import must be idempotent.
6. Confirm correct matrix status and evidence links for multiple qualifications and unit-specific expiry dates.
7. Verify failure/cancel/retry behaviour, large batches and mobile display.

## Current verification
The Anchor Core reference repository contains a browser-based organiser. RRTA has a different application structure. Feature parity, passing tests, deployment and production integration are **not yet verified**. This document is a checklist, not a claim that implementation is complete.
