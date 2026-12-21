// Shared test harness for the SCORM pilot/governance handlers: in-memory
// database, in-memory Blobs and a read-only fake Supabase client.
import { createHash } from 'node:crypto';
import { memoryRepo } from '../../netlify/lib/scorm/repo-memory.mjs';
import { pilotHandler, manageHandler } from '../../netlify/lib/scorm/handlers.mjs';
import { analysePackage } from '../../netlify/lib/scorm/manifest.mjs';
import { HttpError } from '../../netlify/lib/scorm/service.mjs';

export const USER = '11111111-2222-4333-8444-555555555555';
export const OTHER = '99999999-2222-4333-8444-555555555555';
export const PKG = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';
export const PKG2 = 'bbbbbbbb-bbbb-4ccc-8ddd-eeeeeeeeeeee';
export const APP = 'https://academy.rrta-pilot.co.uk';

export function memoryBlobs() {
  const m = new Map();
  return {
    m,
    async get(k, o = {}) { if (!m.has(k)) return null; const v = m.get(k); if (o.type === 'json') return JSON.parse(typeof v === 'string' ? v : Buffer.from(v).toString()); if (o.type === 'arrayBuffer') { const b = typeof v === 'string' ? Buffer.from(v) : Buffer.from(v); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); } return v; },
    async set(k, v) { m.set(k, v instanceof Uint8Array ? new Uint8Array(v) : v); },
    async setJSON(k, v, options = {}) { if (options.onlyIfNew && m.has(k)) return {modified:false}; m.set(k, JSON.stringify(v)); return {modified:true}; }
  };
}

/** Fake Supabase client: read-only storage. Any write attempt fails the test. */
export function fakeSupabase(zips) {
  const calls = [];
  return {
    calls,
    async download(bucket, p) { calls.push(['download', bucket, p]); const z = zips[p]; if (!z) throw new HttpError(404, 'zip_not_found', 'missing'); return z; },
    async upload() { throw new Error('pilot/governance code must never write to Supabase'); },
    async list(bucket, prefix) { calls.push(['list', bucket, prefix]); return Object.keys(zips).filter(k => k.startsWith(prefix + '/')).map(k => ({ name: k.split('/')[1], created_at: '2026-12-11T00:00:00Z', metadata: { size: zips[k].length } })); }
  };
}

export async function seedValidated(store, userId, pkg, zip) {
  const { report } = analysePackage(zip);
  const sha256 = createHash('sha256').update(zip).digest('hex');
  await store.setJSON(`${userId}/${pkg}`, { package: pkg, status: 'validated', validated: true, sha256, report, attempts: 1 });
  return sha256;
}

export function harness({ users = { t1: USER, t2: OTHER }, sandboxOriginEnv = '', previewSandbox = null, sampleDownload = null, sampleFetch } = {}) {
  const repo = memoryRepo(), store = memoryBlobs(), contentStore = memoryBlobs(), evidenceStore = memoryBlobs();
  const zips = {};
  const sb = fakeSupabase(zips);
  const authenticate = async req => {
    const t = /^Bearer (.+)$/.exec(req.headers.get('authorization') || '')?.[1];
    const id = users[t];
    if (!id) throw new HttpError(401, 'not_signed_in', 'Sign in.');
    return { sb, user: { id } };
  };
  const pilot = pilotHandler({ repo, store, contentStore, evidenceStore, authenticate, sandboxOriginEnv: previewSandbox?.sandboxOrigin || sandboxOriginEnv, previewSandbox, sampleDownload, sampleFetch });
  const manage = manageHandler({ repo, store, authenticate });
  const call = async (method, path, body, { token = 't1', origin = APP, headers = {} } = {}) => {
    const h = path.startsWith('/api/scorm/manage') ? manage : pilot;
    const res = await h(new Request(origin + path, { method, headers: { ...(token ? { authorization: 'Bearer ' + token } : {}), ...(body ? { 'content-type': 'application/json' } : {}), ...headers }, body: body ? JSON.stringify(body) : undefined }));
    const ct = res.headers.get('content-type') || '';
    return { status: res.status, headers: res.headers, data: ct.includes('json') ? await res.json() : await res.text() };
  };
  const handle = req => (new URL(req.url).pathname.startsWith('/api/scorm/manage') ? manage : pilot)(req);
  return { repo, store, contentStore, evidenceStore, zips, sb, call, handle };
}



