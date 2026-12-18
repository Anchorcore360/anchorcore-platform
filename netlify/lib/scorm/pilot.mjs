// Pilot SCORM 1.2 playback service.
//
// Security model (see SCORM_PILOT_PLAYBACK.md):
//  * Content is served from a per-session capability URL. Every response
//    carries `Content-Security-Policy: sandbox ...` WITHOUT allow-same-origin,
//    so the package always runs in an opaque origin, even if the URL is opened
//    directly in a tab. It can never read RRTA localStorage (Supabase session),
//    cookies or the player page DOM.
//  * Resource loading is limited by CSP to this session's own content path plus
//    the exact HTTPS origins an administrator approved for the linked supplier.
//    Default deny: an unapproved package can contact no remote origin.
//  * The package talks to RRTA only through the injected SCORM API, which posts
//    to the player page over a nonce-checked MessageChannel. The player page
//    forwards commits with the administrator's own session, and the server
//    replays every value through the SCORM runtime before storing it.
//  * The learner identity is synthetic. Results are stored only in the pilot
//    tables, never in Supabase learning records, certificates or the matrix.
import { createHash, randomBytes } from 'node:crypto';
import { demoSlot, demoLearnerId, isDemoAttempt, assignedIdentity, isAssignedAttempt } from './demo-identity.mjs';
import { analysePackage } from './manifest.mjs';
import { readEntry, LIMITS } from './zip.mjs';
import { HttpError, PACKAGE_BUCKET } from './service.mjs';
import { allowedOriginsFor, normaliseOrigin } from './origins.mjs';
import { buildShim, buildReporter, validateSnapshot, finaliseAttempt } from './runtime12.mjs';

export const SESSION_TTL_MS = 3 * 60 * 60 * 1000;
export const CONTENT_PREFIX = '/api/scorm/pilot/content/';
export const REPORT_PREFIX = '/api/scorm/pilot/csp-report/';
export const SYNTHETIC_NAME = 'Pilot, Synthetic Learner';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TOKEN = /^[A-Za-z0-9_-]{43}$/;

const MIME = { html: 'text/html; charset=utf-8', htm: 'text/html; charset=utf-8', xhtml: 'application/xhtml+xml', js: 'text/javascript; charset=utf-8', mjs: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8', json: 'application/json', xml: 'application/xml', txt: 'text/plain; charset=utf-8', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', svg: 'image/svg+xml', webp: 'image/webp', ico: 'image/x-icon', mp3: 'audio/mpeg', m4a: 'audio/mp4', wav: 'audio/wav', ogg: 'audio/ogg', mp4: 'video/mp4', webm: 'video/webm', vtt: 'text/vtt', woff: 'font/woff', woff2: 'font/woff2', ttf: 'font/ttf', otf: 'font/otf', pdf: 'application/pdf', swf: 'application/octet-stream' };
const mimeFor = name => MIME[name.split('.').pop().toLowerCase()] || 'application/octet-stream';
const isHtml = name => /\.(?:html?|xhtml)$/i.test(name);
export const hashToken = t => createHash('sha256').update(String(t)).digest('hex');
const b64url = n => randomBytes(n).toString('base64url');

/** Resolve the optional dedicated sandbox origin. Must be a different host from the app. */
export function resolveSandboxOrigin(envValue, appOrigin) {
  if (!envValue) return null;
  let o; try { o = normaliseOrigin(envValue); } catch { return null; }
  if (new URL(o).host === new URL(appOrigin).host) return null; // never allow-same-origin on the app origin
  return o;
}

// Narrow compatibility exception for the supplier-authorised ProTrainings sample.
// This is a synthetic pilot only, on a separate content origin, with exactly
// the approved ProTrainings HTTPS origin. No policy changes for other packages.
// The outer iframe still denies downloads until the Academy admin opts in.
export function pilotDownloadsAvailable({ separateOrigin, allowed }) {
  return separateOrigin === true && Array.isArray(allowed) && allowed.length === 1 &&
    allowed[0] === 'https://www.protrainings.uk';
}

/** Content-Security-Policy for one pilot session. Origins are pre-validated exact HTTPS origins. */
export function buildCsp({ contentOrigin, token, appOrigin, allowed, separateOrigin, launchDocument = true }) {
  const base = `${contentOrigin}${CONTENT_PREFIX}${token}/`;
  const o = (allowed || []).join(' ');
  const downloads = pilotDownloadsAvailable({ separateOrigin, allowed });
  const src = (...extra) => [base, ...extra, o].filter(Boolean).join(' ');
  return [
    `sandbox allow-scripts allow-forms${separateOrigin ? ' allow-same-origin' : ''}${downloads ? ' allow-downloads' : ''}`,
    `default-src 'none'`,
    `script-src ${src("'unsafe-inline'", "'unsafe-eval'")}`,
    `style-src ${src("'unsafe-inline'")}`,
    `img-src ${src('data:', 'blob:')}`,
    `media-src ${src('data:', 'blob:')}`,
    `font-src ${src('data:')}`,
    `connect-src ${src()}`,
    `frame-src ${src()}`,
    `worker-src ${base} blob:`,
    `object-src 'none'`,
    `manifest-src 'none'`,
    `base-uri ${base}`,
    `form-action ${o || "'none'"}`,
    // Only the launch document is framed directly by the Academy player, so only it can carry
    // frame-ancestors: an opaque-origin parent never matches a source expression, which would
    // otherwise block the package's own nested local frames. Nested documents hold no nonce.
    ...(launchDocument ? [`frame-ancestors ${appOrigin}`] : separateOrigin ? [`frame-ancestors ${appOrigin} ${contentOrigin}`] : []),
    `report-uri ${contentOrigin}${REPORT_PREFIX}${token}`
  ].join('; ');
}

export function contentHeaders(name, csp) {
  return {
    'Content-Type': mimeFor(name),
    'Content-Security-Policy': csp,
    'Referrer-Policy': 'no-referrer',
    'X-Content-Type-Options': 'nosniff',
    'Cache-Control': 'private, no-store',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=(), serial=(), hid=(), clipboard-read=()',
    'Cross-Origin-Opener-Policy': 'same-origin'
  };
}

/** Insert a script as early as possible without changing the document mode. */
export function injectScript(html, code) {
  const tag = `<script data-rrta-scorm-pilot>${code.replace(/<\/script/gi, '<\\/script')}</script>`;
  const head = /<head\b[^>]*>/i.exec(html);
  if (head) return html.slice(0, head.index + head[0].length) + tag + html.slice(head.index + head[0].length);
  const root = /<html\b[^>]*>/i.exec(html);
  if (root) return html.slice(0, root.index + root[0].length) + tag + html.slice(root.index + root[0].length);
  const doctype = /^\s*<!doctype[^>]*>/i.exec(html);
  if (doctype) return doctype[0] + tag + html.slice(doctype[0].length);
  return tag + html;
}

/** Normalise a requested content path; returns null for anything outside the package. */
export function safeContentPath(raw) {
  if (typeof raw !== 'string' || raw.length > 1024) return null;
  const out = [];
  for (const seg of raw.split('/')) {
    let s; try { s = decodeURIComponent(seg); } catch { return null; }
    if (s === '' || s === '.') continue;
    if (s === '..' || s.includes('/') || s.includes('\\') || /[\u0000-\u001f]/.test(s)) return null;
    out.push(s);
  }
  return out.length ? out.join('/') : null;
}

async function mapLimit(items, n, fn) {
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => { while (i < items.length) { const it = items[i++]; await fn(it); } }));
}

/**
 * Make sure an immutable copy of the validated package exists in the pilot
 * content store, keyed by its SHA-256. Returns the snapshot index.
 */
export async function ensureSnapshot({ sb, contentStore, userId, pkg, expectedSha }) {
  const existing = await contentStore.get(`${expectedSha}/__index.json`, { type: 'json' }).catch(() => null);
  if (existing?.complete) return existing;
  const bytes = await sb.download(PACKAGE_BUCKET, `${userId}/${pkg}.zip`, LIMITS.maxCompressedBytes);
  const sha = createHash('sha256').update(bytes).digest('hex');
  if (sha !== expectedSha) throw new HttpError(409, 'package_changed', 'The stored ZIP no longer matches the validated package. Use Retry Validation before starting a pilot.');
  const { zip, report } = analysePackage(bytes);
  const entries = zip.entries.filter(e => !e.dir);
  await mapLimit(entries, 4, async e => { await contentStore.set(`${sha}/f/${e.name}`, readEntry(zip, e)); });
  const [launchPath, rest = ''] = report.launch_url.split('?');
  const index = {
    complete: true, sha256: sha, created_at: new Date().toISOString(),
    files: entries.map(e => e.name),
    launch_path: decodeURIComponent(launchPath.split('#')[0]),
    launch_query: report.launch_url.includes('?') ? rest : '',
    runtime: report.runtime || {}, dependency_scan: report.dependency_scan || null, title: report.title
  };
  await contentStore.setJSON(`${sha}/__index.json`, index);
  return index;
}

function syntheticId() { return 'PILOT-' + randomBytes(4).toString('hex').toUpperCase(); }

export function attemptSummary(a) {
  if (!a) return null;
  return { id: a.id, attempt_no: a.attempt_no, is_pilot: true, official: false, synthetic_learner_id: a.synthetic_learner_id, synthetic_learner_name: a.synthetic_learner_name, lesson_status: a.lesson_status, score_raw: a.score_raw, lesson_location: a.lesson_location, exit_mode: a.exit_mode, total_time: a.total_time, has_suspend_data: (a.cmi_values || []).some(([k, v]) => k === 'cmi.suspend_data' && v), suspend_data_bytes: ((a.cmi_values || []).find(([k]) => k === 'cmi.suspend_data')?.[1] || '').length, interactions_recorded: (a.interactions || []).reduce((n, s) => n + (s.values?.length || 0), 0), session_count: a.session_count, commit_count: a.commit_count, closed: a.closed, started_at: a.started_at, updated_at: a.updated_at, finished_at: a.finished_at };
}

export async function createPilotSession({ sb, store, contentStore, repo, user, pkg, appOrigin, sandboxOrigin = null, demoAttemptId = null, assigned = null, now = () => Date.now() }) {
  if (!UUID.test(pkg || '')) throw new HttpError(400, 'invalid_package', 'Invalid package reference.');
  const packageOwner = assigned?.owner_id || user.id;
  const status = await store.get(`${packageOwner}/${pkg}`, { type: 'json' }).catch(() => null);
  if (!status) throw new HttpError(404, 'not_found', 'No validated package with that reference exists in your private staging folder.');
  if (status.status !== 'validated' || !status.sha256) throw new HttpError(409, 'not_validated', 'This package has not passed validation. Use Retry Validation first.');
  let record = await repo.getPackage(pkg);
  if (record && record.owner_id !== packageOwner) throw new HttpError(403, 'forbidden', 'This package belongs to another administrator\'s staging folder.');
  if (record?.archived) throw new HttpError(409, 'archived', 'This package is archived. Restore it before starting a pilot.');
  if(assigned && (assigned.learner_id!==user.id || assigned.package_id!==pkg || assigned.package_sha256!==status.sha256))throw new HttpError(403,"wrong_assignment","Assignment does not match this learner and version.");
  const index = assigned ? await contentStore.get(status.sha256+"/__index.json",{type:"json"}) : await ensureSnapshot({ sb, contentStore, userId: user.id, pkg, expectedSha: status.sha256 });
  if(!index?.complete)throw new HttpError(409,"snapshot_missing","Ask Academy to prepare this course again.");
  if (!assigned && (!record || !record.dependency_scan)) {
    record = await repo.upsertPackage({ package_id: pkg, owner_id: user.id, sha256: status.sha256, display_name: record?.display_name || status.report?.title || '', dependency_scan: index.dependency_scan, runtime_info: index.runtime });
  }
  let allowed = [];
  if (record.supplier_id) {
    const supplier = await repo.getSupplier(record.supplier_id);
    allowed = allowedOriginsFor({ supplier, origins: await repo.listOrigins(record.supplier_id) });
  }
  const attempts = await repo.listAttempts(user.id, pkg);
  let attempt;
  if (assigned) {
    const identity=assignedIdentity(assigned);
    attempt=attempts.find(a=>a.synthetic_learner_id===identity);
    if(attempt && ["passed","completed"].includes(attempt.lesson_status)&&attempt.commit_count>0)throw new HttpError(409,"assignment_finished","This assigned course is complete. Return to My Learning for your result.");
    if(!attempt || attempt.closed)attempt=await repo.createAttempt({owner_id:user.id,package_id:pkg,attempt_no:(attempts[0]?.attempt_no||0)+1,synthetic_learner_id:identity,synthetic_learner_name:SYNTHETIC_NAME});
  } else if (demoAttemptId!==null) {
    if(!Number.isSafeInteger(demoAttemptId)||demoAttemptId<1||demoAttemptId>2147483647)throw new HttpError(400,'invalid_assignment','Choose a valid pilot assignment.');
    attempt=await repo.getAttempt(demoAttemptId);
    const slot=demoSlot(attempt?.synthetic_learner_id);
    if(!attempt||!slot||attempt.owner_id!==user.id||attempt.package_id!==pkg||attempt.is_pilot!==true||attempt.synthetic_learner_id!==demoLearnerId(user.id,pkg,status.sha256,slot))throw new HttpError(404,'assignment_not_found','Pilot assignment not found for this validated package.');
    if(attempt.closed)throw new HttpError(409,'assignment_finished','This test assignment has finished. Open its saved result in the pilot matrix.');
  } else {
    attempt=attempts.find(a=>!isDemoAttempt(a)&&!isAssignedAttempt(a));
    if (!attempt || attempt.closed) attempt=await repo.createAttempt({owner_id:user.id,package_id:pkg,attempt_no:(attempts[0]?.attempt_no||0)+1,synthetic_learner_id:syntheticId(),synthetic_learner_name:SYNTHETIC_NAME});
  }
  attempt = await repo.updateAttempt(attempt.id, { session_count: (attempt.session_count || 0) + 1 });
  const token = b64url(32), nonce = b64url(24);
  const contentOrigin = sandboxOrigin || appOrigin;
  const expires = new Date(now() + SESSION_TTL_MS);
  const session = await repo.createSession({ token_hash: hashToken(token), owner_id: user.id, package_id: pkg, attempt_id: attempt.id, sha256: status.sha256, launch_path: index.launch_path, launch_query: index.launch_query, allowed_origins: allowed, app_origin: appOrigin, bridge_nonce: nonce, expires_at: expires, last_seq: 0 });
  await repo.audit(user.id, 'pilot_session_started', 'package', pkg, { session_id: session.id, attempt_no: attempt.attempt_no, allowed_origins: allowed, sandbox: sandboxOrigin ? 'separate-origin' : 'opaque-origin' });
  const launchPath = index.launch_path.split('/').map(encodeURIComponent).join('/');
  return {
    session_id: session.id, token, nonce, expires_at: expires.toISOString(),
    launch_url: `${contentOrigin}${CONTENT_PREFIX}${token}/${launchPath}${index.launch_query ? '?' + index.launch_query : ''}`,
    content_origin: contentOrigin,
    sandbox_mode: sandboxOrigin ? 'separate-origin' : 'opaque-origin',
    // Messages from an opaque-origin document always carry origin "null".
    expected_message_origin: sandboxOrigin || 'null',
    // The exact policy the launch document must arrive with. The player refuses to frame the
    // content if the header it receives differs (e.g. a host replaced it with its own CSP).
    expected_launch_csp: buildCsp({ contentOrigin, token, appOrigin, allowed, separateOrigin: !!sandboxOrigin, launchDocument: true }),
    iframe_sandbox: sandboxOrigin ? 'allow-scripts allow-forms allow-same-origin' : 'allow-scripts allow-forms',
    downloads_available: pilotDownloadsAvailable({ separateOrigin: !!sandboxOrigin, allowed }),
    allowed_origins: allowed,
    learner: { id: attempt.synthetic_learner_id, name: attempt.synthetic_learner_name, synthetic: true },
    attempt: attemptSummary(attempt),
    title: record.display_name || index.title || 'SCORM package',
    pilot: true, official: false
  };
}

async function loadSession(repo, token, now) {
  if (!TOKEN.test(token || '')) return null;
  const s = await repo.getSessionByTokenHash(hashToken(token));
  if (!s || s.ended_at || new Date(s.expires_at).getTime() <= now()) return null;
  return s;
}

function plain(status, text, csp) {
  return { status, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'Content-Security-Policy': csp || "sandbox; default-src 'none'; frame-ancestors 'none'" }, body: text };
}

function initialCmi(attempt, runtime) {
  const neverLaunched = (attempt.commit_count || 0) === 0 && (attempt.session_count || 0) <= 1;
  return {
    student_id: attempt.synthetic_learner_id, student_name: attempt.synthetic_learner_name,
    credit: 'credit', lesson_mode: 'normal',
    entry: neverLaunched ? 'ab-initio' : attempt.exit_mode === 'suspend' ? 'resume' : '',
    total_time: attempt.total_time,
    launch_data: runtime?.launch_data || '', mastery_score: runtime?.mastery_score || '',
    max_time_allowed: runtime?.max_time_allowed || '', time_limit_action: runtime?.time_limit_action || '',
    values: attempt.cmi_values || []
  };
}

/**
 * Serve one file of a pilot session. Returns { status, headers, body }.
 * `requestOrigin` is the origin the request arrived on.
 */
export async function serveContent({ repo, contentStore, token, path, requestOrigin, sandboxOrigin = null, now = () => Date.now() }) {
  const session = await loadSession(repo, token, now);
  if (!session) return plain(404, 'This pilot session has expired or does not exist. Start a new pilot from the Academy.');
  if (sandboxOrigin ? requestOrigin !== sandboxOrigin : requestOrigin !== session.app_origin) return plain(404, 'Not found.');
  const name = safeContentPath(path);
  if (!name) return plain(404, 'Not found.');
  const csp = buildCsp({ contentOrigin: requestOrigin, token, appOrigin: session.app_origin, allowed: session.allowed_origins, separateOrigin: !!sandboxOrigin, launchDocument: name === session.launch_path });
  const data = await contentStore.get(`${session.sha256}/f/${name}`, { type: 'arrayBuffer' }).catch(() => null);
  if (!data) return plain(404, 'Not found.', csp);
  let body = new Uint8Array(data);
  if (isHtml(name)) {
    let html = new TextDecoder('utf-8').decode(body);
    if (name === session.launch_path) {
      const attempt = await repo.getAttempt(session.attempt_id);
      const index = await contentStore.get(`${session.sha256}/__index.json`, { type: 'json' }).catch(() => null);
      html = injectScript(html, buildShim({ nonce: session.bridge_nonce, initial: initialCmi(attempt, index?.runtime), opaque: !sandboxOrigin }));
    } else {
      html = injectScript(html, buildReporter({ opaque: !sandboxOrigin }));
    }
    body = new TextEncoder().encode(html);
  }
  return { status: 200, headers: contentHeaders(name, csp), body };
}

/** Record a CSP violation (origin and directive only) against the session. */
export async function recordCspReport({ repo, token, report, now = () => Date.now() }) {
  const session = await loadSession(repo, token, now);
  if (!session) return false;
  const blocked = String(report?.blocked || '').slice(0, 300);
  let origin = blocked;
  try { origin = new URL(blocked).origin; } catch { origin = /^(inline|eval|data|blob|self)$/.test(blocked) ? blocked : blocked ? 'other' : 'unknown'; }
  const directive = String(report?.directive || '').replace(/[^a-z-]/g, '').slice(0, 40);
  const list = Array.isArray(session.csp_reports) ? session.csp_reports : [];
  const hit = list.find(r => r.origin === origin && r.directive === directive);
  if (hit) { if (hit.count < 1e6) hit.count++; }
  else if (list.length < 50) list.push({ origin, directive, count: 1, first_seen: new Date(now()).toISOString() });
  await repo.updateSession(session.id, { csp_reports: list });
  return true;
}

const MAX_COMMIT_VALUES = 4000;

/** Persist a commit/finish relayed by the player page (admin-authenticated). */
export async function commitPilot({ repo, user, body, now = () => Date.now() }) {
  const token = body?.token, msg = body?.message;
  if (!TOKEN.test(token || '') || !msg || typeof msg !== 'object') throw new HttpError(400, 'invalid_request', 'Invalid pilot commit.');
  const session = await repo.getSessionByTokenHash(hashToken(token));
  if (!session) throw new HttpError(404, 'session_not_found', 'Pilot session not found.');
  if (session.owner_id !== user.id) throw new HttpError(403, 'forbidden', 'This pilot session belongs to another administrator.');
  if (session.ended_at) throw new HttpError(409, 'session_ended', 'This pilot session has finished. Start a new pilot session to continue.');
  // Allow a short grace period so a final commit at expiry is not lost.
  if (new Date(session.expires_at).getTime() + 10 * 60 * 1000 <= now()) throw new HttpError(410, 'session_expired', 'This pilot session has expired. Start a new pilot session.');
  const type = msg.type;
  if (type === 'csp') { await recordCspReport({ repo, token, report: msg, now }); return { ok: true }; }
  const seq = Number(msg.seq);
  if (!['initialize', 'commit', 'finish'].includes(type) || !Number.isInteger(seq) || seq < 1 || seq > 1e7) throw new HttpError(400, 'invalid_message', 'Unsupported pilot message.');
  const attempt = await repo.getAttempt(session.attempt_id);
  if (!attempt || attempt.owner_id !== user.id) throw new HttpError(404, 'attempt_not_found', 'Pilot attempt not found.');
  if (seq <= (session.last_seq || 0)) return { ok: true, duplicate: true, attempt: attemptSummary(attempt) };
  if (attempt.closed) throw new HttpError(409, 'attempt_closed', 'This pilot attempt is already finished.');
  await repo.updateSession(session.id, { last_seq: seq });
  if (type === 'initialize') return { ok: true, attempt: attemptSummary(attempt) };
  const values = msg.values;
  if (!Array.isArray(values) || values.length > MAX_COMMIT_VALUES) throw new HttpError(422, 'invalid_cmi', 'Too many CMI values.');
  const checked = validateSnapshot(values);
  if (!checked.ok) throw new HttpError(422, 'invalid_cmi', checked.error);
  const get = checked.get;
  const persistent = checked.values.filter(([k]) => !k.startsWith('cmi.interactions.'));
  const interactionValues = checked.values.filter(([k]) => k.startsWith('cmi.interactions.'));
  const interactions = (attempt.interactions || []).filter(s => s.session_id !== session.id);
  if (interactionValues.length) interactions.push({ session_id: session.id, values: interactionValues });
  const patch = {
    cmi_values: persistent, interactions,
    lesson_status: get('cmi.core.lesson_status'), score_raw: get('cmi.core.score.raw'),
    lesson_location: get('cmi.core.lesson_location'), exit_mode: get('cmi.core.exit'),
    commit_count: (attempt.commit_count || 0) + 1
  };
  if (type === 'finish') {
    const index = { mastery: null };
    const record = await repo.getPackage(session.package_id);
    index.mastery = record?.runtime_info?.mastery_score ?? '';
    const fin = finaliseAttempt({ get, totalTime: attempt.total_time, masteryScore: index.mastery, credit: 'credit' });
    patch.lesson_status = fin.lesson_status;
    patch.total_time = fin.total_time;
    if (patch.exit_mode !== 'suspend') { patch.closed = true; patch.finished_at = new Date(now()); }
    await repo.updateSession(session.id, { ended_at: new Date(now()) });
  }
  const updated = await repo.updateAttempt(attempt.id, patch);
  if (type === 'finish') await repo.audit(user.id, 'pilot_attempt_finished', 'package', session.package_id, { attempt_no: attempt.attempt_no, lesson_status: patch.lesson_status, score_raw: patch.score_raw, exit: patch.exit_mode });
  return { ok: true, attempt: attemptSummary(updated) };
}

export async function pilotOverview({ repo, user, pkg, token, now = () => Date.now() }) {
  if (!UUID.test(pkg || '')) throw new HttpError(400, 'invalid_package', 'Invalid package reference.');
  const attempts = (await repo.listAttempts(user.id, pkg)).filter(a=>!isAssignedAttempt(a)).map(attemptSummary);
  let csp = null;
  if (token) {
    const s = TOKEN.test(token) ? await repo.getSessionByTokenHash(hashToken(token)) : null;
    if (s && s.owner_id === user.id && s.package_id === pkg) csp = { reports: s.csp_reports || [], allowed_origins: s.allowed_origins || [], expires_at: s.expires_at, ended_at: s.ended_at };
  }
  return { pilot: true, official: false, attempts, session: csp };
}

export async function resetPilot({ repo, user, pkg }) {
  if (!UUID.test(pkg || '')) throw new HttpError(400, 'invalid_package', 'Invalid package reference.');
  for(const attempt of await repo.listAttempts(user.id,pkg))if(!attempt.closed&&!isDemoAttempt(attempt)&&!isAssignedAttempt(attempt))await repo.updateAttempt(attempt.id,{closed:true});
  await repo.audit(user.id, 'pilot_attempt_reset', 'package', pkg, {});
  return { ok: true };
}

