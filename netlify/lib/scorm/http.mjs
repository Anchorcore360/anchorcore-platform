// Shared request helpers for the Academy SCORM functions.
import { createSupabase, authorise, HttpError } from './service.mjs';

// Public project URL and publishable (browser) key, already shipped in the Academy pages.
const DEFAULT_SUPABASE_URL = 'https://qgbpotjqggeodxqcwkgj.supabase.co';
const DEFAULT_PUBLISHABLE_KEY = 'sb_publishable_J1yPM1Hi7INCX2m7rp3PdA_JdQ46FRS';

export const json = (status, body) => new Response(JSON.stringify(body), {
  status,
  headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer' }
});

/** Authenticate the caller's own Supabase session and require can_manage_academy(). */
export async function signedIn(req) {
  const token = /^Bearer ([A-Za-z0-9._-]{20,4096})$/.exec(req.headers.get('authorization') || '')?.[1];
  if (!token) throw new HttpError(401, 'not_signed_in', 'Sign in to the Academy first.');
  const sb = createSupabase({ url: process.env.SUPABASE_URL || DEFAULT_SUPABASE_URL, apiKey: process.env.SUPABASE_PUBLISHABLE_KEY || DEFAULT_PUBLISHABLE_KEY, token });
  const user = await sb.getUser();
  if(!user)throw new HttpError(401,"not_signed_in","Sign in to the Academy first.");
  return { sb, user };
}

export async function academyAdmin(req) { const auth=await signedIn(req);if(!await auth.sb.canManageAcademy())throw new HttpError(403,"forbidden","Academy administrator access is required.");return auth; }

export async function readJson(req, max = 512 * 1024) {
  const len = Number(req.headers.get('content-length') || 0);
  if (len > max) throw new HttpError(413, 'too_large', 'Request too large.');
  const text = await req.text();
  if (text.length > max) throw new HttpError(413, 'too_large', 'Request too large.');
  try { return JSON.parse(text); } catch { throw new HttpError(400, 'invalid_json', 'Request body must be JSON.'); }
}

/** Reject cross-site browser requests to state-changing admin routes. */
export function requireSameOrigin(req) {
  const origin = req.headers.get('origin');
  if (origin && origin !== new URL(req.url).origin) throw new HttpError(403, 'cross_origin', 'Cross-origin requests are not allowed.');
}

export function errorResponse(err, tag) {
  if (err instanceof HttpError) {
    if (err.status >= 500) console.error(tag, err.code, err.message);
    return json(err.status, { ok: false, error_code: err.code, error: err.message, ...(err.extra || {}) });
  }
  console.error(tag, 'unexpected', err?.name, err?.message);
  return json(500, { ok: false, error_code: 'server_error', error: 'The SCORM service hit an unexpected error. Try again.' });
}

