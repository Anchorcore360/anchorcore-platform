# RRTA: verified online learning → company compliance

## Intended production workflow
The Academy publishes actual licensed supplier courses for staff, not private tests. A staff member completes an assigned course once, and the independently verified supplier result and original certificate update their learning assignment and workforce accreditation in one transaction. The employee, subcontractor, manager, group, training-needs, qualification wallet and QR views already consume the workforce accreditation table (subject to normal visibility rules). There is no duplicate manual upload or change to primary/secondary role definitions.

## Mapping policy
The online UUID, legacy course bigint and accreditation catalogue bigint are distinct identifiers. The Academy must explicitly approve each mapping against the exact supplier course/version and certificate evidence; no title substring matching or blanket award. Examples of existing active workforce catalogue targets to review:
- COSHH Awareness (344), matching the COSHH compliance requirement.
- Abrasive Wheel (7), using approved display/equivalence name Abrasive Wheels, not a practical cutting qualification.
- Manual Handling (353), matching Manual Handling.
- Asbestos Awareness (44), matching Asbestos Awareness.
- EFAW (162), only for Academy-approved EFAW LMS evidence; retain the EFAW LMS label and do not represent it as full FAW or practical-only evidence.
- Full First Aid at Work requires independently approved practical/full qualification evidence, not online awareness or an EFAW-only completion. This online pathway deliberately refuses full FAW.

Each mapped record requires the genuine certificate issue date and an approved expiry date; do not invent validity periods. Older/expired records remain available; existing current evidence and job-role requirements are not overwritten.

## Implemented in the non-deployed SCORM schema draft
- Optional explicit workforce mapping, snapshotted on the verified certificate job, checked again during issuance.
- Same scanned PDF copied to the existing private learner-documents bucket under its authenticated learner prefix, alongside the private supplier certificate archive. No public URL.
- Atomic accreditation insertion/reuse, certificate issuance and assignment completion. A mismatch, missing private PDF, disabled mapping, missing expiry or unresolved workforce identity fails closed. Exact replay does not write a second record.
- Existing test-only courses excluded and full FAW / EFAW LMS distinction retained. Unit tests exercise mapped PDF storage and rejection; PostgreSQL draft is not yet executed against a full isolated database.

## Remaining production release work, not done
On 30 December 2026 live database audit found three enabled private publications (AED Cabinet Installation, Appointed Persons in the Workplace Level 2, Silica and Dust Awareness); all lack recorded desktop, Android and reporting verification flags. No verified production SCORM result or certificate tables exist yet and the private certificate bucket is not provisioned. Eight staged ZIPs exist; only three have private course rows. The listed COSHH, Abrasive Wheels, Manual Handling and EFAW courses are not present as published online courses. Do not infer names for the other ZIPs.

To release real courses, validate and publish the staged packages through Academy (including the exact licensed version and reporting/playback checks), create actual approved catalogue mappings, connect the supplier evidence/PDF adapter and its private storage scanning implementation (including putPrivateVerifiedAccreditationPdf), test the schema and RLS in isolation, then publish staff assignments. Do not flip false verification flags or treat a private test as an earned qualification. No live schema, staff records or publication flags were modified by this change.

## Shared workspace testing (user clarified the entire RRTA site is a test workspace)
The actual assignable course catalogue may be populated with distinct shared-workspace publications for already enabled, licensed packages. These are normal Academy assignments with server-scoped SCORM runtime and course-reported learning progress. The supplier approval, exact version, ownership, secure isolated content and bounded runtime gates remain; official certificate eligibility stays false until independent evidence is connected. Private attempts and prior evidence are retained separately. No false playback or reporting verification flags are set. This does not create accreditation or QR evidence from test completion.
