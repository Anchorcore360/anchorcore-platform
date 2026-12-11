// Academy-only SCORM 1.2 staging validator.
//   POST /api/scorm/validate   { package: "<uuid>" } or legacy { path: "<uid>/<uuid>.zip" }
//        Validates (or re-validates) a privately stored ZIP. Safe to repeat.
//   GET  /api/scorm/packages   Lists the caller's privately staged ZIPs with validation status.
// Authorization is the caller's own Supabase session plus the existing
// can_manage_academy() check; storage access uses that same session, so
// Supabase storage policies keep applying. Nothing is published, assigned or
// executed, and no learner or compliance records are read or written.
import { getStore } from '@netlify/blobs';
import { createSupabase, authorise, resolvePackageId, validatePackage, listPackages, publicRecord, HttpError } from '../lib/scorm/service.mjs';

// Public project URL and publishable (browser) key, already shipped in the Academy pages.
const DEFAULT_SUPABASE_URL = 'https://qgbpotjqggeodxqcwkgj.supabase.co';
const DEFAULT_PUBLISHABLE_KEY = 'sb_publishable_J1yPM1Hi7INCX2m7rp3PdA_JdQ46FRS';

const json = (status, body) => new Response(JSON.stringify(body), {
  status,
  headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' }
});

export default async (req) => {
  try {
    const auth = req.headers.get('authorization') || '';
    const token = /^Bearer ([A-Za-z0-9._-]{20,4096})$/.exec(auth)?.[1];
    if (!token) return json(401, { validated: false, error_code: 'not_signed_in', error: 'Sign in to the Academy first.' });
    const sb = createSupabase({
      url: process.env.SUPABASE_URL || DEFAULT_SUPABASE_URL,
      apiKey: process.env.SUPABASE_PUBLISHABLE_KEY || DEFAULT_PUBLISHABLE_KEY,
      token
    });
    const user = await authorise(sb);
    const store = getStore({ name: 'scorm-validation-status', consistency: 'strong' });
    const route = new URL(req.url).pathname.replace(/\/+$/, '');

    if (route.endsWith('/packages')) {
      if (req.method !== 'GET') return json(405, { error: 'GET required.' });
      return json(200, { packages: await listPackages({ sb, store, userId: user.id }) });
    }
    if (req.method !== 'POST') return json(405, { error: 'POST required.' });
    const len = Number(req.headers.get('content-length') || 0);
    if (len > 4096) return json(413, { error: 'Request too large.' });
    const body = await req.json().catch(() => null);
    const pkg = resolvePackageId(body, user.id);
    const record = await validatePackage({ sb, store, userId: user.id, pkg, log: (...a) => console.error('[scorm-validate]', pkg, ...a) });
    const r = publicRecord(record);
    // Backwards-compatible top-level fields used by the upload page.
    return json(200, { ...r, file_count: r.report?.file_count, launch_resource: r.report?.launch_resource });
  } catch (err) {
    if (err instanceof HttpError) {
      if (err.status >= 500) console.error('[scorm-validate]', err.code, err.message);
      return json(err.status, { validated: false, error_code: err.code, error: err.message, ...(err.record ? publicRecord(err.record) : {}) });
    }
    console.error('[scorm-validate] unexpected', err?.name, err?.message);
    return json(500, { validated: false, error_code: 'server_error', error: 'Validation service error. Use Retry Validation.' });
  }
};

export const config = { path: ['/api/scorm/validate', '/api/scorm/packages'] };
