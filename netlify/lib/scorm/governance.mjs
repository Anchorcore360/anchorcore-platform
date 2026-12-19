// Academy SCORM governance: supplier approval, exact-origin allowlist,
// staged package management (rename / archive / duplicate detection),
// publishing gate and deletion requests.
//
// Hard rules enforced here:
//  * Scanned hosts are never approved automatically. An origin is only
//    allowed after an administrator types it, gives a justification, and the
//    supplier itself is approved. There is no "approve all scanned" path.
//  * Publishing is disabled in code (PUBLISHING_ENABLED = false). The checklist
//    records evidence, but no request can publish, assign or write official
//    learning records.
//  * Deletion is deferred: RRTA cannot yet prove from this service that a staged
//    ZIP is not referenced by an existing Supabase course/assignment, so delete
//    requests are checked, recorded and refused.
import { createHash } from 'node:crypto';
import { HttpError, PACKAGE_BUCKET, LOCK_MS } from './service.mjs';
import { normaliseOrigin, OriginError } from './origins.mjs';
import { analysePackage } from './manifest.mjs';
import { LIMITS } from './zip.mjs';
import { attemptSummary } from './pilot.mjs';

export const PUBLISHING_ENABLED = false;
export const PUBLISH_CHECKS = Object.freeze({
  real_playback_verified: 'The real supplier package has played end to end in the isolated pilot player (initialise, progress, suspend/resume, commit, finish).',
  supplier_data_agreed: 'Supplier data-sharing terms reviewed: exactly what learner data the supplier receives and where it is processed.',
  licensing_verified: 'Licence confirmed for RRTA employee use (seats, term, permitted hosting/wrapping).',
  completion_reporting_verified: 'Completion, score and time reporting compared against the supplier\'s own records for the same synthetic attempt.'
});
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const cleanText = (v, max) => String(v ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
const requirePkg = pkg => { if (!UUID.test(pkg || '')) throw new HttpError(400, 'invalid_package', 'Invalid package reference.'); return pkg.toLowerCase(); };

function publicSupplier(s, origins = []) {
  if (!s) return null;
  return { id: s.id, name: s.name, status: s.status, data_sharing_reviewed: !!s.data_sharing_reviewed, licensing_confirmed: !!s.licensing_confirmed, notes: s.notes || '', approved_by: s.approved_by, approved_at: s.approved_at, updated_at: s.updated_at, origins: origins.filter(o => o.supplier_id === s.id).map(o => ({ id: o.id, origin: o.origin, status: o.status, justification: o.justification, added_by: o.added_by, added_at: o.added_at, revoked_at: o.revoked_at })) };
}

// ---------- suppliers ----------

export async function listSuppliers({ repo }) {
  const [suppliers, origins] = await Promise.all([repo.listSuppliers(), repo.listOrigins()]);
  return suppliers.map(s => publicSupplier(s, origins));
}

export async function createSupplier({ repo, user, body }) {
  const name = cleanText(body?.name, 120);
  if (name.length < 2) throw new HttpError(400, 'invalid_name', 'Enter the supplier name.');
  const existing = (await repo.listSuppliers()).find(s => s.name.toLowerCase() === name.toLowerCase());
  if (existing) throw new HttpError(409, 'duplicate_supplier', 'A supplier with that name already exists.');
  const s = await repo.createSupplier({ name, notes: cleanText(body?.notes, 2000), status: 'pending', created_by: user.id });
  await repo.audit(user.id, 'supplier_created', 'supplier', s.id, { name });
  return publicSupplier(s);
}

export async function updateSupplier({ repo, user, body }) {
  const s = await repo.getSupplier(body?.supplier_id);
  if (!s) throw new HttpError(404, 'not_found', 'Supplier not found.');
  const patch = { updated_by: user.id };
  for (const k of ['data_sharing_reviewed', 'licensing_confirmed']) if (typeof body[k] === 'boolean') patch[k] = body[k];
  if (typeof body.notes === 'string') patch.notes = cleanText(body.notes, 2000);
  // Withdrawing the data-sharing review suspends an approved supplier immediately.
  if (patch.data_sharing_reviewed === false && s.status === 'approved') patch.status = 'suspended';
  const updated = await repo.updateSupplier(s.id, patch);
  await repo.audit(user.id, 'supplier_updated', 'supplier', s.id, { ...patch, updated_by: undefined });
  return publicSupplier(updated, await repo.listOrigins(s.id));
}

export async function setSupplierStatus({ repo, user, body }) {
  const s = await repo.getSupplier(body?.supplier_id);
  if (!s) throw new HttpError(404, 'not_found', 'Supplier not found.');
  const status = body?.status;
  if (!['approved', 'sample_pilot', 'suspended', 'pending'].includes(status)) throw new HttpError(400, 'invalid_status', 'Unknown supplier status.');
  if (status === 'approved') {
    if (!s.data_sharing_reviewed) throw new HttpError(409, 'data_sharing_not_reviewed', 'Record that the supplier\'s data-sharing terms have been reviewed before approving it.');
    if (cleanText(body?.confirm, 40).toUpperCase() !== 'APPROVE') throw new HttpError(400, 'confirmation_required', 'Type APPROVE to confirm supplier approval for pilot playback.');
  }
  const sampleEvidence = cleanText(body?.sample_evidence, 500);
  if (status === 'sample_pilot') {
    if (cleanText(body?.confirm, 40).toUpperCase() !== 'APPROVE SAMPLE' || body?.confirm_sample_only !== true || sampleEvidence.length < 15) throw new HttpError(400, 'sample_permission_required', 'Record the supplier-provided sample permission and explicitly confirm synthetic-only testing.');
    if (s.status === 'approved') throw new HttpError(409, 'already_reviewed', 'This supplier already has reviewed pilot approval. Suspend it before changing the approval basis.');
  }
  const patch = { status, updated_by: user.id };
  if (status === 'approved' || status === 'sample_pilot') Object.assign(patch, { approved_by: user.id, approved_at: new Date() });
  const updated = await repo.updateSupplier(s.id, patch);
  await repo.audit(user.id, 'supplier_status_' + status, 'supplier', s.id, status === 'sample_pilot' ? { sample_evidence: sampleEvidence, synthetic_only: true } : {});
  return publicSupplier(updated, await repo.listOrigins(s.id));
}

export async function addSupplierOrigin({ repo, user, body }) {
  const s = await repo.getSupplier(body?.supplier_id);
  if (!s) throw new HttpError(404, 'not_found', 'Supplier not found.');
  let origin;
  try { origin = normaliseOrigin(body?.origin); } catch (e) { if (e instanceof OriginError) throw new HttpError(400, 'invalid_origin', e.message); throw e; }
  const justification = cleanText(body?.justification, 500);
  if (justification.length < 10) throw new HttpError(400, 'justification_required', 'Explain why this exact origin is needed (for example, "course player iframe confirmed by supplier on <date>").');
  const sampleOnly = s.status === 'sample_pilot';
  if (sampleOnly) {
    if (body?.confirm_sample_exact !== true) throw new HttpError(400, 'confirmation_required', 'Confirm the origin belongs to the supplier and was observed in the supplied sample at runtime. Synthetic test only.');
  } else if (body?.confirm_exact !== true) throw new HttpError(400, 'confirmation_required', 'Confirm that this exact origin was verified with the supplier.');
  const o = await repo.addOrigin({ supplier_id: s.id, origin, justification, added_by: user.id, status: sampleOnly ? 'sample_approved' : 'approved' });
  await repo.audit(user.id, sampleOnly ? 'supplier_sample_origin_approved' : 'supplier_origin_approved', 'supplier', s.id, { origin, justification, synthetic_only: sampleOnly });
  return { origin: o.origin, id: o.id, status: o.status };
}

export async function revokeSupplierOrigin({ repo, user, body }) {
  const o = await repo.getOrigin(Number(body?.origin_id));
  if (!o) throw new HttpError(404, 'not_found', 'Origin not found.');
  const r = await repo.revokeOrigin(o.id, user.id);
  await repo.audit(user.id, 'supplier_origin_revoked', 'supplier', o.supplier_id, { origin: o.origin });
  return { origin: r.origin, status: r.status };
}

// ---------- staged packages ----------

/** Register the caller's staged ZIPs and return management data, including duplicate detection by SHA-256. */
export async function listManagedPackages({ sb, store, repo, user }) {
  const objects = await sb.list(PACKAGE_BUCKET, user.id);
  const suppliers = new Map((await repo.listSuppliers()).map(s => [s.id, s]));
  // Pass 1: register every staged ZIP so duplicate detection sees all of them.
  const staged = [];
  for (const o of objects) {
    const m = /^([0-9a-f-]{36})\.zip$/i.exec(o?.name || '');
    if (!m || !UUID.test(m[1])) continue;
    const pkg = m[1].toLowerCase();
    const status = await store.get(`${user.id}/${pkg}`, { type: 'json' }).catch(() => null);
    let rec = await repo.getPackage(pkg);
    if (rec && rec.owner_id !== user.id) continue;
    if (!rec || (status?.sha256 && rec.sha256 !== status.sha256)) {
      const changed = rec && status?.sha256 && rec.sha256 !== status.sha256;
      rec = await repo.upsertPackage({ package_id: pkg, owner_id: user.id, sha256: status?.sha256 || rec?.sha256 || null, display_name: rec?.display_name || status?.report?.title || '', ...(changed ? { dependency_scan: null, runtime_info: null } : {}) });
    }
    staged.push({ o, pkg, status, rec });
  }
  // Pass 2: build the management view.
  const out = [];
  for (const { o, pkg, status, rec } of staged) {
    const dupes = rec.sha256 ? (await repo.packagesBySha(rec.sha256)).filter(d => d.package_id !== pkg) : [];
    const attempts = await repo.listAttempts(user.id, pkg);
    const supplier = rec.supplier_id ? suppliers.get(rec.supplier_id) : null;
    out.push({
      package: pkg,
      display_name: rec.display_name || status?.report?.title || 'SCORM package',
      original_title: status?.report?.title || null,
      uploaded_at: o.created_at || null,
      zip_bytes: o.metadata?.size ?? status?.zip_bytes ?? null,
      validation_status: status?.status || 'unknown',
      archived: !!rec.archived, archived_at: rec.archived_at,
      fingerprint: rec.sha256 ? rec.sha256.slice(0, 12) : null,
      duplicates: dupes.map(d => ({ package: d.package_id, mine: d.owner_id === user.id, archived: !!d.archived, display_name: d.owner_id === user.id ? d.display_name : null })),
      supplier: supplier ? { id: supplier.id, name: supplier.name, status: supplier.status } : null,
      dependency_scan: rec.dependency_scan || status?.report?.dependency_scan || null,
      dependency_scan_current: !!rec.dependency_scan,
      launch_url: status?.report?.launch_url || null,
      publishing: publishingState(rec, attempts),
      integration_draft: integrationDraft(rec),
      pilot: { attempts: attempts.length, latest: attemptSummary(attempts[0]) }
    });
  }
  return out;
}

async function ownedRecord(repo, store, user, pkg) {
  const status = await store.get(`${user.id}/${pkg}`, { type: 'json' }).catch(() => null);
  let rec = await repo.getPackage(pkg);
  if (rec && rec.owner_id !== user.id) throw new HttpError(403, 'forbidden', 'This package belongs to another administrator\'s staging folder.');
  if (!rec) {
    if (!status) throw new HttpError(404, 'not_found', 'No staged package with that reference exists in your private staging folder.');
    rec = await repo.upsertPackage({ package_id: pkg, owner_id: user.id, sha256: status.sha256 || null, display_name: status.report?.title || '' });
  }
  return { rec, status };
}

export async function renamePackage({ repo, store, user, body }) {
  const pkg = requirePkg(body?.package);
  const name = cleanText(body?.display_name, 160);
  if (name.length < 2) throw new HttpError(400, 'invalid_name', 'Enter a display name of at least two characters.');
  const { rec } = await ownedRecord(repo, store, user, pkg);
  await repo.upsertPackage({ package_id: pkg, display_name: name });
  await repo.audit(user.id, 'package_renamed', 'package', pkg, { from: rec.display_name, to: name });
  return { package: pkg, display_name: name, note: 'Display name only. The ZIP, manifest title and any course records are unchanged.' };
}

export async function archivePackage({ repo, store, user, body }) {
  const pkg = requirePkg(body?.package);
  const archived = body?.archived === true;
  const { status } = await ownedRecord(repo, store, user, pkg);
  if (archived && body?.old_validation_only === true) {
    const state = status?.status || 'unknown';
    const eligible = ['unknown', 'failed'].includes(state) || (state === 'validating' && Date.now() - Date.parse(status.started_at) >= LOCK_MS);
    if (!eligible || (await repo.listAttempts(user.id, pkg)).length) throw new HttpError(409, 'archive_not_pending', 'This package has a completed or active validation, or a pilot attempt. Refresh and use Package management if needed.');
  }
  await repo.upsertPackage({ package_id: pkg, archived, archived_by: archived ? user.id : null, archived_at: archived ? new Date() : null });
  await repo.audit(user.id, archived ? 'package_archived' : 'package_restored', 'package', pkg, {});
  return { package: pkg, archived };
}

export async function linkSupplier({ repo, store, user, body }) {
  const pkg = requirePkg(body?.package);
  await ownedRecord(repo, store, user, pkg);
  let supplierId = null;
  if (body?.supplier_id) {
    const s = await repo.getSupplier(body.supplier_id);
    if (!s) throw new HttpError(404, 'not_found', 'Supplier not found.');
    supplierId = s.id;
  }
  await repo.upsertPackage({ package_id: pkg, supplier_id: supplierId });
  await repo.audit(user.id, 'package_supplier_linked', 'package', pkg, { supplier_id: supplierId });
  return { package: pkg, supplier_id: supplierId, note: 'Linking a supplier does not approve any origin. Only origins approved on an approved supplier are allowed during pilot playback.' };
}

export async function rescanPackage({ sb, repo, store, user, body }) {
  const pkg = requirePkg(body?.package);
  const { status } = await ownedRecord(repo, store, user, pkg);
  if (status?.status !== 'validated') throw new HttpError(409, 'not_validated', 'Validate the package before scanning dependencies.');
  const bytes = await sb.download(PACKAGE_BUCKET, `${user.id}/${pkg}.zip`, LIMITS.maxCompressedBytes);
  const sha = createHash('sha256').update(bytes).digest('hex');
  if (status.sha256 && sha !== status.sha256) throw new HttpError(409, 'package_changed', 'The stored ZIP changed since validation. Use Retry Validation first.');
  const { report } = analysePackage(bytes);
  await repo.upsertPackage({ package_id: pkg, sha256: sha, dependency_scan: report.dependency_scan, runtime_info: report.runtime });
  await repo.audit(user.id, 'package_dependencies_scanned', 'package', pkg, { summary: report.dependency_scan.summary });
  return { package: pkg, dependency_scan: report.dependency_scan, runtime: report.runtime };
}

// ---------- publishing gate ----------

export function publishingState(rec, attempts = []) {
  const checks = rec?.publish_checks || {};
  const items = Object.entries(PUBLISH_CHECKS).map(([key, label]) => ({ key, label, checked: !!checks[key]?.checked, by: checks[key]?.by || null, at: checks[key]?.at || null, note: checks[key]?.note || '' }));
  const finishedPilot = attempts.some(a => a.closed && a.finished_at && a.commit_count > 0);
  const blockers = [];
  if (!PUBLISHING_ENABLED) blockers.push('Publishing is disabled in this release. A reviewed code change is required to enable it after the checks below are verified.');
  for (const i of items) if (!i.checked) blockers.push('Not yet verified: ' + i.label);
  if (!finishedPilot) blockers.push('No finished pilot attempt has been recorded for this package.');
  const draft = integrationDraft(rec);
  if (!draft?.online_course_id || !draft?.accreditation_catalog_id) blockers.push('An explicit online course and accreditation catalogue mapping is required.');
  blockers.push('A verified supplier result and original certificate retrieval mechanism must be integrated before automatic compliance records are enabled.');
  return { enabled: false, publishing_available: PUBLISHING_ENABLED, items, evidence: { finished_pilot_attempt: finishedPilot }, blockers };
}

// This is a private, fingerprint-bound configuration draft, not a published mapping.
// The matrix is backed by accreditation_catalog; online_courses uses a UUID.
// Never infer one from the other, nor write learner data from this preparation flow.
export function integrationDraft(rec) {
  const d = rec?.publish_checks?.integration_draft;
  if (!d || !rec.sha256 || d.package_sha256 !== rec.sha256 || d.supplier_id !== rec.supplier_id) return null;
  return d;
}

export async function saveIntegrationDraft({ repo, store, sb, user, body }) {
  const pkg = requirePkg(body?.package);
  const { rec, status } = await ownedRecord(repo, store, user, pkg);
  if (rec.archived || status?.status !== 'validated' || !rec.sha256 || status.sha256 !== rec.sha256 || !rec.supplier_id) {
    throw new HttpError(409, 'not_ready', 'Validate the package, link its supplier and ensure it is not archived before preparing a mapping.');
  }
  const title = cleanText(body?.title, 160);
  if (title.length < 2) throw new HttpError(400, 'invalid_title', 'Enter a course title.');
  const onlineId = String(body?.online_course_id || '').toLowerCase();
  const accreditationId = String(body?.accreditation_catalog_id || '');
  if (onlineId && !UUID.test(onlineId)) throw new HttpError(400, 'invalid_online_id', 'Choose a valid online course.');
  if (accreditationId && !/^[1-9][0-9]{0,18}$/.test(accreditationId)) throw new HttpError(400, 'invalid_accreditation_id', 'Choose a valid accreditation.');
  const [online, accreditation] = await Promise.all([
    onlineId ? sb.integrationTarget('online', onlineId) : null,
    accreditationId ? sb.integrationTarget('accreditation', accreditationId) : null
  ]);
  if ((onlineId && !online) || (accreditationId && !accreditation)) throw new HttpError(400, 'catalogue_target_missing', 'Selected catalogue item is unavailable or inactive.');
  const d = {
    state: 'draft', package_sha256: rec.sha256, supplier_id: rec.supplier_id, title,
    online_course_id: onlineId || null, online_course_title: online?.title || null,
    accreditation_catalog_id: accreditationId || null, accreditation_title: accreditation?.description || null,
    certificate_source: 'supplier_original', verification: 'supplier_confirmation_required',
    updated_at: new Date().toISOString(), updated_by: user.id
  };
  await repo.upsertPackage({ package_id: pkg, publish_checks: { ...(rec.publish_checks || {}), integration_draft: d } });
  await repo.audit(user.id, 'integration_draft_saved', 'package', pkg, { online_course_id: d.online_course_id, accreditation_catalog_id: d.accreditation_catalog_id });
  return { draft: d, publishing_enabled: false };
}

export async function setPublishCheck({ repo, store, user, body }) {
  const pkg = requirePkg(body?.package);
  const key = body?.item;
  if (!Object.hasOwn(PUBLISH_CHECKS, key)) throw new HttpError(400, 'invalid_item', 'Unknown publishing check.');
  const { rec } = await ownedRecord(repo, store, user, pkg);
  const note = cleanText(body?.note, 500);
  const checked = body?.checked === true;
  if (checked && note.length < 10) throw new HttpError(400, 'evidence_required', 'Record the evidence for this check (at least a short note).');
  const checks = { ...(rec.publish_checks || {}), [key]: { checked, by: user.id, at: new Date().toISOString(), note } };
  const updated = await repo.upsertPackage({ package_id: pkg, publish_checks: checks });
  await repo.audit(user.id, 'publish_check_' + (checked ? 'set' : 'cleared'), 'package', pkg, { item: key, note });
  return publishingState(updated, await repo.listAttempts(user.id, pkg));
}

export async function requestPublish({ repo, store, user, body }) {
  const pkg = requirePkg(body?.package);
  const { rec } = await ownedRecord(repo, store, user, pkg);
  const state = publishingState(rec, await repo.listAttempts(user.id, pkg));
  await repo.audit(user.id, 'publish_refused', 'package', pkg, { blockers: state.blockers.length });
  throw Object.assign(new HttpError(423, 'publishing_disabled', 'Publishing is gated. No course, assignment, result or certificate has been created.'), { extra: { publishing: state } });
}

// ---------- deletion (deferred) ----------

/**
 * Evaluate a delete request. Always refused in this release: a staged ZIP may be
 * referenced from Supabase course records that this service cannot fully see
 * under row-level security, so safe deletion cannot be guaranteed.
 */
export async function requestDelete({ repo, store, user, body, sb }) {
  const pkg = requirePkg(body?.package);
  const { rec } = await ownedRecord(repo, store, user, pkg);
  if (cleanText(body?.confirm, 80) !== `DELETE ${pkg.slice(0, 8)}`) throw new HttpError(400, 'confirmation_required', `Type DELETE ${pkg.slice(0, 8)} to confirm.`);
  const checks = [
    { check: 'Requested by an Academy administrator', passed: true },
    { check: 'Package is in your own private staging folder', passed: true },
    { check: 'Package is archived first', passed: !!rec.archived },
    { check: 'Publishing never enabled for this package', passed: true },
    { check: 'Not referenced by any published course or live assignment (online_courses / online_course_assignments)', passed: false, detail: 'Cannot be proven: course and assignment records live in Supabase under row-level security, and no package-to-course reference column exists yet. A server-side check with full visibility is required.' }
  ];
  await repo.audit(user.id, 'delete_deferred', 'package', pkg, { checks: checks.map(c => [c.check, c.passed]) });
  throw Object.assign(new HttpError(409, 'deletion_deferred', 'Deletion is deferred: safe deletion cannot be guaranteed yet. Archive the package instead; nothing has been deleted.'), { extra: { checks } });
}

