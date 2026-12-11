// Run: node --test tests/
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createSupabase, authorise, resolvePackageId, validatePackage, listPackages, LOCK_MS, HttpError, STAGING_BUCKET } from '../netlify/lib/scorm/service.mjs';
import { analysePackage } from '../netlify/lib/scorm/manifest.mjs';
import { buildZip } from './helpers/zip-writer.mjs';
import { wrapperFiles } from './fixtures/scorm12-remote-wrapper.mjs';

const USER = '11111111-2222-4333-8444-555555555555';
const OTHER = '99999999-2222-4333-8444-555555555555';
const PKG = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';

function memoryStore() {
  const m = new Map();
  return { m, async get(k) { return m.has(k) ? JSON.parse(m.get(k)) : null; }, async setJSON(k, v) { m.set(k, JSON.stringify(v)); } };
}
function fakeSb({ zip, uploadFails = false, downloadError } = {}) {
  const uploads = [];
  let downloads = 0;
  return {
    uploads, get downloads() { return downloads; },
    async download(bucket, p) { downloads++; if (downloadError) throw downloadError; assert.equal(bucket, 'scorm-packages'); assert.equal(p, `${USER}/${PKG}.zip`); return zip; },
    async upload(bucket, p, bytes, type) { if (uploadFails) throw new HttpError(502, 'extraction_failed', 'Private staging storage refused a file (HTTP 403).'); uploads.push({ bucket, p, n: bytes.length, type }); },
    async list() { return [{ name: PKG + '.zip', created_at: '2026-12-01T00:00:00Z', metadata: { size: zip.length } }, { name: 'not-a-package.txt' }]; }
  };
}

test('authorisation: requires a valid session and can_manage_academy() === true', async () => {
  const mk = (userOk, rpc) => createSupabase({ url: 'https://sb.test', apiKey: 'k', token: 't'.repeat(30), fetchImpl: async (u) => {
    if (u.endsWith('/auth/v1/user')) return userOk ? Response.json({ id: USER }) : new Response('{}', { status: 401 });
    if (u.endsWith('/rpc/can_manage_academy')) return Response.json(rpc);
    throw Error('unexpected ' + u);
  } });
  await assert.rejects(authorise(mk(false, true)), e => e.status === 401);
  await assert.rejects(authorise(mk(true, false)), e => e.status === 403);
  await assert.rejects(authorise(mk(true, 'true')), e => e.status === 403);
  assert.equal((await authorise(mk(true, true))).id, USER);
});

test('package references are confined to the caller\'s own folder', () => {
  assert.equal(resolvePackageId({ package: PKG.toUpperCase() }, USER), PKG);
  assert.equal(resolvePackageId({ path: `${USER}/${PKG}.zip` }, USER), PKG);
  assert.throws(() => resolvePackageId({ path: `${OTHER}/${PKG}.zip` }, USER), e => e.status === 403);
  assert.throws(() => resolvePackageId({ path: `${USER}/../${PKG}.zip` }, USER), e => e.status === 403);
  assert.throws(() => resolvePackageId({ package: '../x' }, USER), e => e.status === 400);
  assert.throws(() => resolvePackageId({}, USER), e => e.status === 400);
});

test('storage read is capped while streaming even when Content-Length is missing or wrong', async () => {
  const big = new Uint8Array(1024);
  const stream = () => new ReadableStream({ start(c) { for (let i = 0; i < 30; i++) c.enqueue(big); c.close(); } });
  const sb = createSupabase({ url: 'https://sb.test', apiKey: 'k', token: 't', fetchImpl: async () => new Response(stream(), { headers: { 'content-length': '10' } }) });
  await assert.rejects(sb.download('scorm-packages', 'a/b.zip', 16 * 1024), e => e.code === 'too_large');
  const sb2 = createSupabase({ url: 'https://sb.test', apiKey: 'k', token: 't', fetchImpl: async () => new Response('x', { headers: { 'content-length': String(2 ** 40) } }) });
  await assert.rejects(sb2.download('scorm-packages', 'a/b.zip', 16 * 1024), e => e.code === 'too_large');
  const sb3 = createSupabase({ url: 'https://sb.test', apiKey: 'k', token: 't', fetchImpl: async () => new Response('nope', { status: 404 }) });
  await assert.rejects(sb3.download('scorm-packages', 'a/b.zip', 16 * 1024), e => e.code === 'zip_not_found');
  const sb4 = createSupabase({ url: 'https://sb.test', apiKey: 'k', token: 't', fetchImpl: async (u) => { assert.match(u, /object\/authenticated\/scorm-packages\/a\/b%20c\.zip$/); return new Response(stream()); } });
  assert.equal((await sb4.download('scorm-packages', 'a/b c.zip', 64 * 1024)).length, 30 * 1024);
});

test('validate: wrapper package validates and extracts privately to the caller\'s folder', async () => {
  const zip = buildZip(wrapperFiles());
  const sb = fakeSb({ zip }), store = memoryStore();
  const rec = await validatePackage({ sb, store, userId: USER, pkg: PKG });
  assert.equal(rec.status, 'validated');
  assert.equal(rec.validated, true);
  assert.equal(rec.report.file_count, 20);
  assert.equal(sb.uploads.length, 20);
  assert.ok(sb.uploads.every(u => u.bucket === STAGING_BUCKET && u.p.startsWith(`${USER}/${PKG}/`)));
  assert.ok(sb.uploads.some(u => u.p.endsWith('/imsmanifest.xml')));
});

test('retry is idempotent: unchanged validated ZIP is not re-extracted', async () => {
  const zip = buildZip(wrapperFiles());
  const sb = fakeSb({ zip }), store = memoryStore();
  await validatePackage({ sb, store, userId: USER, pkg: PKG });
  const again = await validatePackage({ sb, store, userId: USER, pkg: PKG });
  assert.equal(again.already_validated, true);
  assert.equal(again.status, 'validated');
  assert.equal(sb.uploads.length, 20);
});

test('failed validation is recorded with an actionable code, and retry after a fix succeeds', async () => {
  const store = memoryStore();
  const bad = buildZip([{ name: 'course/imsmanifest.xml', data: '<manifest/>' }]);
  await assert.rejects(validatePackage({ sb: fakeSb({ zip: bad }), store, userId: USER, pkg: PKG }), e => e.status === 422 && e.code === 'missing_manifest' && /sub-folder/.test(e.message));
  const failed = await store.get(`${USER}/${PKG}`);
  assert.equal(failed.status, 'failed');
  assert.equal(failed.attempts, 1);
  const rec = await validatePackage({ sb: fakeSb({ zip: buildZip(wrapperFiles()) }), store, userId: USER, pkg: PKG });
  assert.equal(rec.status, 'validated');
  assert.equal(rec.attempts, 2);
  assert.equal(rec.error, null);
});

test('extraction failure keeps package-check result and is retryable', async () => {
  const store = memoryStore(), zip = buildZip(wrapperFiles());
  await assert.rejects(validatePackage({ sb: fakeSb({ zip, uploadFails: true }), store, userId: USER, pkg: PKG }), e => e.code === 'extraction_failed');
  const rec = await store.get(`${USER}/${PKG}`);
  assert.equal(rec.status, 'failed');
  assert.equal(rec.package_checks_passed, true);
  assert.match(rec.error, /Retry Validation/);
  const ok = await validatePackage({ sb: fakeSb({ zip }), store, userId: USER, pkg: PKG });
  assert.equal(ok.status, 'validated');
});

test('concurrent validation is refused while a recent run holds the lock; stale lock is taken over', async () => {
  const store = memoryStore(), zip = buildZip(wrapperFiles());
  let t = Date.parse('2026-12-11T10:00:00Z');
  await store.setJSON(`${USER}/${PKG}`, { status: 'validating', started_at: new Date(t).toISOString(), attempts: 1 });
  await assert.rejects(validatePackage({ sb: fakeSb({ zip }), store, userId: USER, pkg: PKG, now: () => t + 1000 }), e => e.status === 409);
  const rec = await validatePackage({ sb: fakeSb({ zip }), store, userId: USER, pkg: PKG, now: () => t + LOCK_MS + 1 });
  assert.equal(rec.status, 'validated');
});

test('storage errors are recorded as failed with a clear message', async () => {
  const store = memoryStore();
  await assert.rejects(validatePackage({ sb: fakeSb({ downloadError: new HttpError(404, 'zip_not_found', 'The original ZIP was not found in private storage. Upload the package again.') }), store, userId: USER, pkg: PKG }), e => e.status === 404);
  assert.equal((await store.get(`${USER}/${PKG}`)).error_code, 'zip_not_found');
});

test('listing returns only the caller\'s packages with status and no fingerprint', async () => {
  const store = memoryStore(), zip = buildZip(wrapperFiles());
  await validatePackage({ sb: fakeSb({ zip }), store, userId: USER, pkg: PKG });
  const list = await listPackages({ sb: fakeSb({ zip }), store, userId: USER });
  assert.equal(list.length, 1);
  assert.equal(list[0].status, 'validated');
  assert.equal(list[0].sha256, undefined);
});

test('existing in-repo SCORM demo course validates as a local (non-remote) package', () => {
  const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'scorm-test-course');
  const zip = buildZip(fs.readdirSync(dir).map(n => ({ name: n, data: fs.readFileSync(path.join(dir, n)) })));
  const { report } = analysePackage(zip);
  assert.equal(report.launch_resource, 'index.html');
  assert.equal(report.remote_content_wrapper, false);
});
