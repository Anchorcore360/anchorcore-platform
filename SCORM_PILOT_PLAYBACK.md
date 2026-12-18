# RRTA Academy — secure third-party SCORM 1.2 pilot playback

Status: **pilot only**. Synthetic learner, separate pilot results, no publishing, no live assignments, no official results, certificates, compliance or matrix changes.

## What exists

| Page | Purpose |
| --- | --- |
| `scorm-upload.html` | Upload and validate a ZIP (unchanged). |
| `scorm-review.html` | Staged packages, Retry Validation, RAPID preview (unchanged). The browser-local "Assign to myself (pilot)" buttons are replaced by **Open secure pilot**. |
| `scorm-manage.html` | Rename, archive/restore, duplicate detection (SHA-256), supplier link, dependency scan, publishing gate, deletion request. |
| `scorm-suppliers.html` | Supplier approval and the exact-origin allowlist. |
| `scorm-pilot.html` | Isolated SCORM 1.2 player with live state, runtime-blocked origins and pilot attempt history. |

Every page requires the existing Academy admin check (`can_manage_academy()`), in the browser and again on the server for every API call.

## Isolation model

1. **Opaque-origin sandbox (default).** Package files are served by `/api/scorm/pilot/content/<session-token>/…` from an immutable snapshot keyed by SHA-256 in Netlify Blobs. Every response carries `Content-Security-Policy: sandbox allow-scripts allow-forms`, and the player iframe uses the same flags. `allow-same-origin` is never used on the Academy origin, so the package runs in an opaque origin even if the URL is opened directly. It cannot read RRTA localStorage (the Supabase session), cookies, the player page's DOM or its scripts. This is verified in real Chromium.
2. **Per-session CSP, default deny.** Scripts, styles, images, media, fonts, fetch/XHR and frames may load only from that session's own content path, plus the exact HTTPS origins approved for the linked, approved supplier. Other Academy endpoints (for example `/api/scorm/manage/…`) are blocked. `form-action 'none'` applies unless an origin is approved, `object-src 'none'` always applies, and only the Academy may frame the launch page. Violations are reported (origin and directive only, never full URLs) and shown as **Blocked at runtime**.
3. **SCORM API bridge.** A synchronous SCORM 1.2 API (`window.API`) is injected as the first script of the launch page. It sends a single nonce-bearing hello to the player. The player accepts it only from the exact iframe window, with origin `null` (or the configured sandbox origin), the right channel and the session nonce, and then hands over a private `MessageChannel` port. Port messages are schema-checked: type, sequence number, `cmi.*` key pattern, sizes and no extra fields. The player forwards them with the admin's own session. The server replays every value through the same SCORM runtime, so forged values such as `cmi.core.student_name` are rejected (HTTP 422), and replayed sequence numbers are ignored.
4. **No proxy, no credential flow.** No endpoint fetches arbitrary URLs. Nothing sent into the frame contains tokens, user IDs or employee data. `Referrer-Policy: no-referrer` is set on all content.
5. **Synthetic identity.** `cmi.core.student_id` is a random `PILOT-XXXXXXXX` value and `student_name` is `Pilot, Synthetic Learner`.

### Where the pilot can be tested (Agent Runner previews cannot frame it)

Netlify **Agent Runner** previews (`agent-<id>--rrtalearningplatform.netlify.app` and their deploy permalinks `<deploy-id>--rrtalearningplatform.netlify.app`) have a platform header, `Content-Security-Policy: frame-ancestors https://*.netlify.com`, added to every response. That includes static files and function responses. It **replaces** the content CSP the pilot function sets; it is not added alongside it. As a result:

- the browser refuses to show the content inside the Academy's own player ("Framing '…' violates … frame-ancestors https://*.netlify.com");
- the `sandbox` and default-deny directives would not reach the browser.

Application configuration cannot override this header. Production, `main--…` and **Git-built Deploy Previews** (`deploy-preview-<PR number>--rrtalearningplatform.netlify.app`) do not get it.

The player now fails closed. Before framing, it fetches the launch document with `HEAD` and compares the CSP header with the exact policy the server issued for the session (`expected_launch_csp`). If they differ, it does not start and shows the header it received. The injected SCORM API and nested-page reporter also stop the document immediately if it is running with a real origin while opaque-origin mode is expected. So opening a content URL on a host that strips the sandbox header never runs package scripts against the Academy origin.

**To test playback:** open the pull request for the change, wait for the Git-built Deploy Preview to finish, sign in there, and open the secure pilot from Staged courses. Staged packages and validation status are shared across deploys, so the already-validated package should be listed. The pilot database is a separate branch for each preview, so pilot attempt history starts empty there.

### Optional: separate sandbox origin (stronger, for packages that need storage/cookies)

Some supplier players break without `localStorage` or cookies, which the opaque sandbox removes. To give them a real but separate origin:

1. Add a domain alias to this Netlify project on a **different registrable domain** from the Academy (for example `scorm-sandbox.rrta-content.co.uk`, not a sub-domain of the Academy domain), and provision its HTTPS certificate.
2. Make the alias serve **only** pilot content by adding this rule above the other redirects in `netlify.toml` (replace the host):
   ```toml
   [[redirects]]
     from = "https://scorm-sandbox.rrta-content.co.uk/api/scorm/pilot/*"
     to = "/api/scorm/pilot/:splat"
     status = 200
     force = true
   [[redirects]]
     from = "https://scorm-sandbox.rrta-content.co.uk/*"
     to = "/404"
     status = 404
     force = true
   ```
   After deploying, check with `curl -I https://<sandbox-host>/portal.html` (must be 404) and `curl -I https://<sandbox-host>/scorm-pilot.html` (must be 404).
3. Set the environment variable `SCORM_SANDBOX_ORIGIN=https://scorm-sandbox.rrta-content.co.uk` for the deploy contexts you are testing.

With this set, content is served only on that host (the Academy host returns 404), the iframe gets `allow-same-origin` on the sandbox host only, and the bridge pins messages to that exact origin. The server refuses to enable this if the value equals the Academy host. Never sign in to the Academy on the sandbox host.

## Supplier approval (admin steps)

1. **Upload and validate** the supplier ZIP (`scorm-upload.html`). Confirm it shows VALIDATED.
2. **Package management → Remote dependencies → Rescan.** Read the classification:
   - *Runtime dependency*: loaded by script/iframe/img/link/media, CSS `url()`/`@import`, fetch/XHR, or a URL constant later assigned to `.src` or `location`.
   - *Possible*: a URL in a string or config value whose use cannot be determined.
   - *Reference only*: comments, licence headers or plain links. For example, `eligrey.com` (FileSaver.js licence), `github.com` and `peter.michaux.ca` are typical reference-only hosts. They are never approved.
3. **Open secure pilot with no supplier linked.** Everything remote is blocked. The **Blocked at runtime** list is the authoritative set of origins the package actually tried to contact.
4. **Ask the supplier in writing** to confirm the exact origins their player needs, what learner data they receive (the SCORM API exposes learner name and ID), where it is processed, and that wrapping in RRTA's player is licensed. Do not send real employee data.
5. **Suppliers page:** add the supplier, tick *Data-sharing terms reviewed* (and *Licence confirmed* when it is), then **Approve for pilot** (type `APPROVE`).
6. Add each confirmed **exact origin** (for example `https://www.protrainings.uk` only if the supplier confirms it), with a justification and the exact-origin confirmation. Wildcards, plain HTTP, paths, IP addresses and internal hosts are rejected.
7. **Package management:** link the package to the supplier.
8. **Open secure pilot** again. Run through: initialise → progress → suspend (exit) → **Relaunch (resume)** → confirm the bookmark and suspend data are restored → complete → check status and score in the side panel and attempt history. Compare with the supplier's own reporting for the synthetic attempt.
9. Record evidence on the publishing checklist. Publishing stays disabled; see blockers below.

Revoking an origin, suspending the supplier, or un-ticking the data-sharing review (which automatically suspends the supplier) removes access for every new pilot session. All approvals and changes are written to `scorm_audit_log`.

## Pilot data

Pilot data is stored in Netlify Database tables `scorm_pilot_sessions` and `scorm_pilot_attempts` (marked `is_pilot = true`), separately from Supabase. The LMS rules follow SCORM 1.2:

- `entry` is `ab-initio`, `resume` or `""`.
- If the SCO sets no status, finish records `completed`.
- The manifest mastery score decides `passed`/`failed`.
- `session_time` is added to `total_time`.
- `exit = suspend` keeps the attempt open for resume.
- **Reset pilot attempts** closes open attempts. It affects pilot data only.

## Package management rules

- **Rename** changes the display name only. The ZIP, manifest and any course records are untouched.
- **Archive** hides a package and blocks pilot launches. It is reversible, and nothing is deleted.
- **Duplicates** are identified by identical SHA-256 across all staged packages. Names in another administrator's folder are not disclosed.
- **Deletion is deferred.** A request requires typing `DELETE <first 8 characters>`, is checked and audited, and is then refused with the reasons. Safe deletion cannot yet be guaranteed: courses and assignments live in Supabase under row-level security, and there is no package-to-course reference column. Archive instead.
- **Publishing** is disabled in code (`PUBLISHING_ENABLED = false`). The checklist records evidence for real playback, supplier data terms, licensing and completion reporting. The publish request always returns 423, and no course, assignment, result or certificate is created.

## Blockers before any live use

1. The real ProTrainings packages and endpoints have not been exercised. Only synthetic packages and a mock cross-origin supplier were tested. The live Silica and Dust Awareness ZIPs must go through the steps above.
2. Supplier written confirmation of required origins, data received and licence is outstanding.
3. A remote supplier player that needs its own cookies or storage may not work in the opaque sandbox. If so, set up the separate sandbox origin above.
4. An approved framed origin can load further resources under its own policy. It still runs sandboxed with no RRTA access, and receives only the synthetic identity.
5. Only the launch document gets the SCORM API. Packages whose SCO is a nested local frame that looks up `window.parent.API` will not find it under the opaque sandbox.
6. Client-reported SCORM completion is not independently verified evidence (see `ONLINE_LEARNING_VERIFICATION_PLAN.md`). An official completion path, certificate mapping and safe deletion check remain future, separately reviewed work.

## Tests

- `npm test`: unit and integration tests covering origins, dependency classification, the SCORM 1.2 runtime, bridge validation, CSP, content serving, the session/commit/resume/finish flow, adversarial commits, supplier governance, package management, publishing and deletion gates, separate-origin mode, and page regressions.
- `npm run test:browser`: real Chromium. Needs Playwright, for example `npm i --prefix /tmp/pw playwright` and `npx --prefix /tmp/pw playwright install chromium`, then `PLAYWRIGHT_DIR=/tmp/pw/node_modules`. It covers:
  - the full pilot with resume;
  - sandbox isolation probes;
  - direct navigation and frame-ancestors;
  - a forged handshake and a package that steals its own nonce;
  - a mock supplier that is denied until approved and then cannot reach the parent;
  - mobile layout;
  - the management pages.

## Supplier-provided sample permission (synthetic pilot only)

An administrator may use **Approve sample test only** when the supplier has supplied a sample specifically for LMS testing. Record the permission and type `APPROVE SAMPLE`. This leaves employee data-sharing and commercial licence reviews unchanged. For each exact HTTPS origin, verify supplier ownership and that the supplied sample actually requests it at runtime; record the evidence and confirm the sample-only origin. These origins are tagged `sample_approved`, usable only with a `sample_pilot` supplier, and are not promoted when the supplier receives reviewed approval. No publishing or official record creation is enabled. Do not approve any unrelated origin; suspend the supplier or revoke the origin to block new pilot sessions.

## Git preview: exact-origin compatibility test
The explicitly selected SCORM sample-pilot branch builds an isolated preview pair using the normal PR alias for the Academy and that particular deployment's immutable permalink for content. The permalink is **not a login address**; the generated Edge guard returns 404 for every route except scoped pilot content and CSP reporting, strips credentials, and marks guarded responses. The player checks the portal refusal and the exact content CSP before framing. The two Netlify hosts have distinct origins and separate cookie scopes; only the wrapper's synthetic-session cookies can be shared. No permanent domain or production configuration is changed. Do not reuse the test guard as a production configuration without a separate review. Full supplier playback is still to be tested.
