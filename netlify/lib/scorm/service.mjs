// Server-side SCORM staging validation service.
// Dependencies (fetch, status store, clock) are injected so the full flow can be
// regression-tested without network access or real learner data.
import { createHash } from 'node:crypto';
import { analysePackage } from './manifest.mjs';
import { ZipValidationError, LIMITS, readEntry } from './zip.mjs';

export const PACKAGE_BUCKET = 'scorm-packages';
export const STAGING_BUCKET = 'scorm-extracted-staging';
export const LOCK_MS = 2 * 60 * 1000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const MIME = { html: 'text/html', htm: 'text/html', js: 'text/javascript', css: 'text/css', json: 'application/json', xml: 'application/xml', xsd: 'application/xml', txt: 'text/plain', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', svg: 'image/svg+xml', webp: 'image/webp', mp3: 'audio/mpeg', mp4: 'video/mp4', vtt: 'text/vtt', woff: 'font/woff', woff2: 'font/woff2', ttf: 'font/ttf', pdf: 'application/pdf' };
const mimeFor = name => MIME[name.split('.').pop().toLowerCase()] || 'application/octet-stream';

export class HttpError extends Error {
  constructor(status, code, message) { super(message); this.status = status; this.code = code; }
}

const encodePath = p => p.split('/').map(encodeURIComponent).join('/');

export function createSupabase({ url, apiKey, token, fetchImpl = fetch }) {
  const headers = extra => ({ apikey: apiKey, Authorization: 'Bearer ' + token, ...extra });
  return {
    async getUser() {
      const r = await fetchImpl(`${url}/auth/v1/user`, { headers: headers() });
      if (!r.ok) return null;
      const u = await r.json().catch(() => null);
      return u && typeof u.id === 'string' && UUID.test(u.id) ? u : null;
    },
    async activeProfile(id) {
      const q=new URLSearchParams({select:'id,full_name',id:'eq.'+id,account_status:'eq.active',login_enabled:'eq.true',limit:'1'});
      const r=await fetchImpl(url+'/rest/v1/profiles?'+q,{headers:headers()});
      if(!r.ok)return null;return (await r.json())[0]||null;
    },
    async previewAssignments(learner,id) {
      const q=new URLSearchParams({select:'*',order:'created_at.desc',limit:'1000'});
      if(learner)q.set('learner_id','eq.'+learner);if(id)q.set('id','eq.'+id);
      const r=await fetchImpl(url+'/rest/v1/scorm_preview_assignments?'+q,{headers:headers()});
      if(!r.ok)throw new HttpError(502,'assignments_unavailable','Preview assignment storage unavailable.');
      return await r.json();
    },
    async insertPreviewAssignment(a) {
      const q=new URLSearchParams({on_conflict:'learner_id,package_id,package_sha256'});
      const r=await fetchImpl(url+'/rest/v1/scorm_preview_assignments?'+q,{method:'POST',headers:headers({'Content-Type':'application/json',Prefer:'resolution=ignore-duplicates,return=representation'}),body:JSON.stringify(a)});
      if(!r.ok)throw new HttpError(502,'assignment_failed','Could not save the preview assignment.');
      const result=await r.json();if(result[0])return result[0];
      return (await this.previewAssignments(a.learner_id)).find(x=>x.package_id===a.package_id&&x.package_sha256===a.package_sha256);
    },
    // Only the two catalogue tables needed for a staged mapping; never learner data.
    async integrationTarget(kind, id) {
      const targets = {
        online: { table: 'online_courses', select: 'id,title,provider', filter: 'is_active' },
        accreditation: { table: 'accreditation_catalog', select: 'id,module_code,description', filter: 'active' }
      };
      if (!Object.hasOwn(targets, kind)) throw new HttpError(400, 'invalid_target', 'Unknown catalogue type.');
      const t = targets[kind];
      const query = new URLSearchParams({ select: t.select, id: 'eq.' + id, [t.filter]: 'eq.true', limit: '1' });
      const r = await fetchImpl(`${url}/rest/v1/${t.table}?${query}`, { headers: headers() });
      if (!r.ok) throw new HttpError(502, 'catalogue_unavailable', 'Unable to verify catalogue access.');
      const rows = await r.json();
      return Array.isArray(rows) ? rows[0] || null : null;
    },
    async canManageAcademy() {
      const r = await fetchImpl(`${url}/rest/v1/rpc/can_manage_academy`, { method: 'POST', headers: headers({ 'Content-Type': 'application/json' }), body: '{}' });
      if (!r.ok) return false;
      return (await r.json().catch(() => null)) === true;
    },
    /**
     * Read a private object into a single buffer capped at maxBytes.
     * The cap is enforced before allocation (Content-Length) and while streaming,
     * so a missing or wrong length header can never trigger an oversized allocation.
     */
    async download(bucket, path, maxBytes) {
      const r = await fetchImpl(`${url}/storage/v1/object/authenticated/${bucket}/${encodePath(path)}`, { headers: headers() });
      if (r.status === 404 || r.status === 400) throw new HttpError(404, 'zip_not_found', 'The original ZIP was not found in private storage. Upload the package again.');
      if (r.status === 401 || r.status === 403) throw new HttpError(403, 'storage_denied', 'Private storage refused access to this package for your account.');
      if (!r.ok) throw new HttpError(502, 'storage_unavailable', `Private storage returned HTTP ${r.status}. Try Retry Validation again shortly.`);
      const declared = Number(r.headers.get('content-length'));
      if (Number.isFinite(declared) && declared > maxBytes) throw new HttpError(422, 'too_large', 'ZIP exceeds the 20 MiB compressed limit.');
      const chunks = []; let total = 0;
      const reader = r.body.getReader();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        total += value.byteLength;
        if (total > maxBytes) { await reader.cancel().catch(() => {}); throw new HttpError(422, 'too_large', 'ZIP exceeds the 20 MiB compressed limit.'); }
        chunks.push(value);
      }
      if (total === 0) throw new HttpError(422, 'empty_zip', 'The stored ZIP is empty. Upload the package again.');
      const out = new Uint8Array(total); let o = 0;
      for (const c of chunks) { out.set(c, o); o += c.byteLength; }
      return out;
    },
    async upload(bucket, path, bytes, contentType) {
      const r = await fetchImpl(`${url}/storage/v1/object/${bucket}/${encodePath(path)}`, {
        method: 'POST', headers: headers({ 'Content-Type': contentType, 'x-upsert': 'true', 'Cache-Control': 'no-store' }), body: bytes
      });
      if (!r.ok) {
        const body = await r.json().catch(() => ({}));
        throw new HttpError(502, 'extraction_failed', `Private staging storage refused a file (HTTP ${r.status}${body?.message ? ': ' + String(body.message).slice(0, 160) : ''}).`);
      }
    },
    async list(bucket, prefix) {
      const r = await fetchImpl(`${url}/storage/v1/object/list/${bucket}`, {
        method: 'POST', headers: headers({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ prefix, limit: 100, offset: 0, sortBy: { column: 'created_at', order: 'desc' } })
      });
      if (!r.ok) throw new HttpError(502, 'storage_unavailable', `Private storage listing returned HTTP ${r.status}.`);
      return (await r.json().catch(() => [])) || [];
    }
  };
}

export async function authorise(sb) {
  const user = await sb.getUser();
  if (!user) throw new HttpError(401, 'not_signed_in', 'Sign in to the Academy again; your session has expired.');
  if (!(await sb.canManageAcademy())) throw new HttpError(403, 'forbidden', 'Academy administrator access is required.');
  return user;
}

/** Accept either {package:"<uuid>"} or the legacy {path:"<uid>/<uuid>.zip"}; the owner is always the caller. */
export function resolvePackageId(body, userId) {
  let id = typeof body?.package === 'string' ? body.package : '';
  if (!id && typeof body?.path === 'string') {
    const m = /^([0-9a-f-]{36})\/([0-9a-f-]{36})\.zip$/i.exec(body.path);
    if (!m || m[1].toLowerCase() !== userId.toLowerCase()) throw new HttpError(403, 'forbidden_path', 'Packages can only be validated from your own private staging folder.');
    id = m[2];
  }
  if (!UUID.test(id)) throw new HttpError(400, 'invalid_package', 'Invalid package reference.');
  return id.toLowerCase();
}

const statusKey = (userId, pkg) => `${userId}/${pkg}`;

async function mapLimit(items, n, fn) {
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => { while (i < items.length) { const it = items[i++]; await fn(it); } }));
}

export async function validatePackage({ sb, store, userId, pkg, now = () => Date.now(), log = () => {} }) {
  const key = statusKey(userId, pkg);
  const previous = await store.get(key, { type: 'json' }).catch(() => null);
  const t = now();
  if (previous?.status === 'validating' && t - Date.parse(previous.started_at) < LOCK_MS) {
    throw new HttpError(409, 'in_progress', 'Validation is already running for this package. Wait a minute, then refresh.');
  }
  const attempt = (previous?.attempts || 0) + 1;
  const base = { package: pkg, attempts: attempt, first_seen_at: previous?.first_seen_at || new Date(t).toISOString() };
  await store.setJSON(key, { ...previous, ...base, status: 'validating', started_at: new Date(t).toISOString(), updated_at: new Date(t).toISOString() });

  const finish = async record => {
    const full = { ...base, ...record, updated_at: new Date(now()).toISOString() };
    await store.setJSON(key, full);
    return full;
  };

  let bytes;
  try {
    bytes = await sb.download(PACKAGE_BUCKET, `${userId}/${pkg}.zip`, LIMITS.maxCompressedBytes);
  } catch (err) {
    const e = err instanceof HttpError ? err : new HttpError(502, 'storage_unavailable', 'Private storage could not be read. Try Retry Validation again shortly.');
    await finish({ status: 'failed', validated: false, error_code: e.code, error: e.message });
    throw e;
  }
  const sha256 = createHash('sha256').update(bytes).digest('hex');

  // Idempotent retry: an unchanged ZIP that already validated and extracted is not re-processed.
  if (previous?.status === 'validated' && previous.sha256 === sha256 && previous.extracted === true) {
    const { started_at, ...kept } = previous;
    const rec = await finish({ ...kept, status: 'validated' });
    return { ...rec, already_validated: true };
  }

  let analysis;
  try {
    analysis = analysePackage(bytes);
  } catch (err) {
    if (err instanceof ZipValidationError) {
      const rec = await finish({ status: 'failed', validated: false, sha256, zip_bytes: bytes.length, error_code: err.code, error: err.message, error_detail: err.detail });
      throw Object.assign(new HttpError(422, err.code, err.message), { record: rec });
    }
    log('unexpected validator error', err?.name, err?.message);
    const rec = await finish({ status: 'failed', validated: false, sha256, zip_bytes: bytes.length, error_code: 'validator_error', error: 'The validator hit an unexpected error. Use Retry Validation; if it repeats, report the package reference.' });
    throw Object.assign(new HttpError(500, 'validator_error', rec.error), { record: rec });
  }

  const { zip, report } = analysis;
  try {
    const entries = zip.entries.filter(e => !e.dir);
    await mapLimit(entries, 4, async e => {
      await sb.upload(STAGING_BUCKET, `${userId}/${pkg}/${e.name}`, readEntry(zip, e), mimeFor(e.name));
    });
  } catch (err) {
    const e = err instanceof HttpError ? err : new HttpError(502, 'extraction_failed', 'Private extraction failed. Use Retry Validation.');
    const rec = await finish({ status: 'failed', validated: false, package_checks_passed: true, extracted: false, sha256, zip_bytes: bytes.length, report, error_code: e.code, error: e.message + ' The package itself passed validation; Retry Validation re-runs extraction without re-uploading.' });
    throw Object.assign(new HttpError(e.status, e.code, rec.error), { record: rec });
  }

  return finish({ status: 'validated', validated: true, package_checks_passed: true, extracted: true, sha256, zip_bytes: bytes.length, report, error_code: null, error: null, validated_at: new Date(now()).toISOString() });
}

export async function listPackages({ sb, store, userId }) {
  const objects = await sb.list(PACKAGE_BUCKET, userId);
  const out = [];
  for (const o of objects) {
    const m = /^([0-9a-f-]{36})\.zip$/i.exec(o?.name || '');
    if (!m || !UUID.test(m[1])) continue;
    const pkg = m[1].toLowerCase();
    const rec = await store.get(statusKey(userId, pkg), { type: 'json' }).catch(() => null);
    out.push({ package: pkg, uploaded_at: o.created_at || null, zip_bytes: o.metadata?.size ?? null, ...publicRecord(rec) });
  }
  return out;
}

/** Fields returned to the browser. No learner or employee data is ever stored here. */
export function publicRecord(rec) {
  if (!rec) return { status: 'unknown' };
  const { sha256, first_seen_at, ...rest } = rec;
  return rest;
}

