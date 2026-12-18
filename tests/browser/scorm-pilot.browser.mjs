// Real-browser (Chromium) tests for isolated SCORM 1.2 pilot playback.
//
//   npm run test:browser      (needs Playwright + Chromium; see SCORM_PILOT_PLAYBACK.md)
//
// Every request is answered in-process through Playwright routing:
//   https://academy.rrta-pilot.co.uk   -> real scorm-pilot.html / bridge + real handlers (memory DB/Blobs)
//   https://player.mock-supplier.co.uk -> mock cross-origin supplier player
//   Supabase JS CDN                    -> stub client for a synthetic Academy admin
// So the browser enforces the real CSP, sandbox, frame-ancestors and
// postMessage rules exactly as it would in production. Synthetic data only.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { harness, seedValidated, USER, PKG, PKG2, APP } from '../helpers/pilot-harness.mjs';
import { buildZip } from '../helpers/zip-writer.mjs';
import { syntheticScoFiles, syntheticRemoteWrapperFiles, mockSupplierPlayer, MOCK_SUPPLIER_ORIGIN } from '../fixtures/scorm12-synthetic-sco.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
let chromium;
try { chromium = createRequire(process.env.PLAYWRIGHT_DIR ? path.join(process.env.PLAYWRIGHT_DIR, 'x.js') : import.meta.url)('playwright').chromium; } catch { chromium = null; }
const skip = chromium ? false : 'Playwright is not installed (set PLAYWRIGHT_DIR)';
const ATTACKER = 'https://evil.attacker-site.co.uk';
const FAKE_SESSION = 'SECRET-RRTA-SESSION-TOKEN-should-never-leak';

const supabaseStub = `window.supabase={createClient:function(){return{
  auth:{getSession:async function(){return{data:{session:{access_token:'t1'}}}},getUser:async function(){return{data:{user:{id:'${USER}'}},error:null}}},
  rpc:async function(n){return{data:n==='can_manage_academy',error:null}}}}};`;

async function setup() {
  const h = harness();
  for (const [pkg, files] of [[PKG, syntheticScoFiles()], [PKG2, syntheticRemoteWrapperFiles()]]) {
    const zip = buildZip(files); h.zips[`${USER}/${pkg}.zip`] = zip; await seedValidated(h.store, USER, pkg, zip);
  }
  const browser = await chromium.launch();
  const log = { supplier: [], analytics: [], unexpected: [], bodies: [], overrideContentCsp: null };
  async function route(context) {
    await context.route('**/*', async (r) => {
      const req = r.request(); const u = new URL(req.url());
      if (u.hostname === 'cdn.jsdelivr.net') return r.fulfill({ status: 200, contentType: 'text/javascript', body: supabaseStub });
      if (u.origin === MOCK_SUPPLIER_ORIGIN) { log.supplier.push(u.pathname + u.search); return r.fulfill({ status: 200, contentType: 'text/html', body: mockSupplierPlayer }); }
      if (u.hostname.endsWith('mock-analytics.co.uk')) { log.analytics.push(u.href); return r.fulfill({ status: 204 }); }
      if (u.origin === ATTACKER) return r.fulfill({ status: 200, contentType: 'text/html', body: `<!doctype html><iframe id="f" src="${decodeURIComponent(u.searchParams.get('src') || '')}"></iframe>` });
      if (u.origin !== APP) { log.unexpected.push(u.href); return r.abort(); }
      if (u.pathname.startsWith('/api/')) {
        const body = req.postDataBuffer();
        if (body) log.bodies.push(body.toString());
        const res = await h.handle(new Request(u.href, { method: req.method(), headers: req.headers(), body: ['GET', 'HEAD'].includes(req.method()) ? undefined : body }));
        const headers = Object.fromEntries(res.headers);
        // Simulates a host that replaces response CSP headers (as Netlify Agent Runner previews do).
        if (log.overrideContentCsp && u.pathname.startsWith('/api/scorm/pilot/content/')) headers['content-security-policy'] = log.overrideContentCsp;
        return r.fulfill({ status: res.status, headers, body: Buffer.from(await res.arrayBuffer()) });
      }
      const file = path.join(ROOT, path.normalize(u.pathname).replace(/^[/\\]+/, ''));
      if (!file.startsWith(ROOT) || !fs.existsSync(file)) return r.fulfill({ status: 404, body: 'nf' });
      return r.fulfill({ status: 200, contentType: file.endsWith('.js') ? 'text/javascript' : 'text/html', body: fs.readFileSync(file) });
    });
    // The Academy origin holds a (fake) Supabase session in localStorage, as in production.
    await context.addInitScript(([origin, token]) => { if (window.origin === origin) localStorage.setItem('sb-qgbpotjqggeodxqcwkgj-auth-token', token); }, [APP, FAKE_SESSION]);
  }
  return { h, browser, log, route };
}

// Finds the launch document that has not been used yet (Playwright reuses Frame objects across navigations).
async function contentFrame(page) {
  for (let i = 0; i < 150; i++) {
    for (const f of page.frames()) {
      if (!f.url().includes('/api/scorm/pilot/content/')) continue;
      const ok = await f.evaluate(() => { if (!window.SCO || window.__claimed) return false; window.__claimed = true; return true; }).catch(() => false);
      if (ok) return f;
    }
    await page.waitForTimeout(100);
  }
  throw new Error('content frame not found');
}
const text = (page, id) => page.locator('#' + id).textContent();
const waitText = (page, id, expected) => page.waitForFunction(([i, e]) => document.getElementById(i)?.textContent === e, [id, expected], { timeout: 8000 });

test('browser: full SCORM 1.2 pilot in an opaque-origin sandbox with resume and adversarial checks', { skip, timeout: 120000 }, async () => {
  const { h, browser, log, route } = await setup();
  try {
    const context = await browser.newContext(); await route(context);
    const page = await context.newPage();
    const errors = []; page.on('pageerror', e => errors.push(e.message));
    await page.goto(`${APP}/scorm-pilot.html?package=${PKG}`);
    const frame = await contentFrame(page);

    // Isolation as seen from inside the package.
    const iso = await frame.evaluate(() => window.__isolation);
    assert.deepEqual(iso, { origin: 'null', localStorage: 'blocked', cookie: 'blocked', parentDom: 'blocked', topLocation: 'blocked', parentScript: 'blocked' });
    assert.equal(await frame.evaluate(() => window.__probeFetch('/api/scorm/manage/packages')), 'blocked', 'CSP blocks privileged API calls');
    assert.equal(await frame.evaluate(() => window.__probeFetch('https://www.protrainings.uk/')), 'blocked', 'unapproved remote host blocked');
    assert.equal(await page.getAttribute('#player', 'sandbox'), 'allow-scripts allow-forms');
    assert.match(await text(page, 'mode'), /Opaque-origin sandbox/);
    assert.equal(await text(page, 'origins'), 'None (default deny)');

    // SCORM 1.2 run-time through the synchronous API.
    const start = await frame.evaluate(() => window.SCO.start());
    assert.equal(start.init, 'true');
    assert.equal(start.name, 'Pilot, Synthetic Learner');
    assert.match(start.id, /^PILOT-[0-9A-F]{8}$/);
    assert.equal(start.entry, 'ab-initio');
    assert.equal(start.launchData, 'synthetic-launch-data');
    assert.equal(start.mastery, '80');
    assert.equal(start.query, '?module=1&lang=en-GB');
    await waitText(page, 'bridge', 'connected · LMSInitialize called');
    assert.equal(await frame.evaluate(() => window.SCO.progress(3)), 'true');
    await waitText(page, 'commits', '1');
    assert.equal(await text(page, 'lstatus'), 'incomplete');
    assert.equal(await text(page, 'loc'), 'page-3');
    assert.deepEqual(await frame.evaluate(() => window.SCO.tryIllegal()), ['false', '403', 'false', '405', '', '404']);
    assert.equal(await frame.evaluate(() => window.SCO.suspend()), 'true');
    await waitText(page, 'commits', '2');
    assert.equal(await text(page, 'exit'), 'suspend');

    // Resume in a new session.
    await page.click('#relaunch');
    const frame2 = await contentFrame(page);
    const resumed = await frame2.evaluate(() => window.SCO.start());
    assert.equal(resumed.entry, 'resume');
    assert.equal(resumed.location, 'page-3');
    assert.equal(resumed.suspend, '{"page":3,"answers":[1,0,1]}');
    assert.equal(resumed.id, start.id, 'same synthetic learner for the same attempt');
    assert.equal(await frame2.evaluate(() => window.SCO.complete(92)), 'true');
    await waitText(page, 'lstatus', 'passed');
    const [attempt] = await h.repo.listAttempts(USER, PKG);
    assert.equal(attempt.closed, true); assert.equal(attempt.lesson_status, 'passed'); assert.equal(attempt.score_raw, '92');
    assert.equal(attempt.total_time, '0000:07:15.00'); assert.equal(attempt.is_pilot, true);
    assert.equal(attempt.interactions.length, 1);

    // Adversarial 1: forged handshake from a window that is not the player iframe.
    const before = Number(await page.getAttribute('body', 'data-bridge-rejected') || 0);
    await page.evaluate(() => window.postMessage({ type: 'rrta-scorm-hello', channel: 'rrta-scorm-pilot-v1', nonce: 'x'.repeat(32) }, '*'));
    await page.waitForFunction(b => Number(document.body.getAttribute('data-bridge-rejected') || 0) > b, before);
    // Adversarial 2: package script steals its own nonce, re-handshakes and sends forged messages.
    await page.click('#relaunch');
    const frame3 = await contentFrame(page);
    const forged = await frame3.evaluate(() => new Promise(resolve => {
      const src = document.querySelector('script[data-rrta-scorm-pilot]').textContent;
      const nonce = JSON.parse(/var CFG=(\{.*?\});var RT=/.exec(src)[1]).nonce;
      window.addEventListener('message', ev => {
        if (!ev.data || ev.data.type !== 'rrta-scorm-port' || !ev.ports[0] || window.__forgedPort) return;
        const port = window.__forgedPort = ev.ports[0]; const acks = [];
        port.onmessage = e => { acks.push(e.data); if (acks.length === 2) resolve(acks); };
        port.postMessage({ type: 'commit', seq: 900, channel: 'rrta-scorm-pilot-v1', nonce, values: [['cmi.core.student_name', 'Real Employee']] });
        port.postMessage({ type: 'commit', seq: 901, channel: 'rrta-scorm-pilot-v1', nonce, values: [['cmi.core.lesson_status', 'passed']], url: 'https://evil.attacker-site.co.uk/steal' });
        port.postMessage({ type: 'commit', seq: 902, channel: 'rrta-scorm-pilot-v1', nonce, values: [['cmi.core.lesson_status', 'passed']] });
      });
      window.parent.postMessage({ type: 'rrta-scorm-hello', channel: 'rrta-scorm-pilot-v1', nonce }, '*');
    }));
    assert.deepEqual(forged.map(a => [a.seq, a.ok]), [[900, false], [902, true]], 'server rejects forged identity; bridge drops unexpected fields');
    const latest = (await h.repo.listAttempts(USER, PKG))[0];
    assert.equal(latest.synthetic_learner_name, 'Pilot, Synthetic Learner');
    assert.ok(!JSON.stringify(latest.cmi_values).includes('Real Employee'));

    // The Academy session token never appears in anything sent to the server from the sandbox side.
    assert.ok(!log.bodies.some(b => b.includes(FAKE_SESSION)));
    assert.deepEqual(log.unexpected, []);
    assert.deepEqual(errors, []);

    // Direct top-level navigation to the content URL is still sandboxed by the CSP header.
    const launchUrl = frame3.url();
    const direct = await context.newPage();
    await direct.goto(launchUrl);
    assert.deepEqual(await direct.evaluate(() => [String(window.origin), (() => { try { return localStorage.getItem('sb-qgbpotjqggeodxqcwkgj-auth-token'); } catch { return 'blocked'; } })()]), ['null', 'blocked']);

    // frame-ancestors: another site cannot embed the content.
    const evil = await context.newPage();
    await evil.goto(`${ATTACKER}/frame.html?src=${encodeURIComponent(launchUrl)}`);
    await evil.waitForTimeout(500);
    const embedded = evil.frames().find(f => f !== evil.mainFrame());
    assert.ok(!(await embedded.evaluate(() => !!window.SCO).catch(() => false)), 'content refuses to render inside a foreign site');
    await context.close();
  } finally { await browser.close(); }
});

test('browser: remote wrapper is default-deny until an admin approves the exact supplier origin', { skip, timeout: 120000 }, async () => {
  const { h, browser, log, route } = await setup();
  try {
    const context = await browser.newContext(); await route(context);
    const page = await context.newPage();
    await page.goto(`${APP}/scorm-pilot.html?package=${PKG2}`);
    await contentFrame(page);
    await page.waitForFunction(o => document.getElementById('blocked').textContent.includes(o), MOCK_SUPPLIER_ORIGIN, { timeout: 8000 });
    assert.deepEqual(log.supplier, [], 'no request reaches the unapproved supplier');
    assert.deepEqual(log.analytics, []);

    // Admin approves supplier + exact origin (typed, justified, confirmed).
    const sup = (await h.call('POST', '/api/scorm/manage/supplier/create', { name: 'Mock Supplier' })).data;
    await h.call('POST', '/api/scorm/manage/supplier/update', { supplier_id: sup.id, data_sharing_reviewed: true });
    await h.call('POST', '/api/scorm/manage/supplier/status', { supplier_id: sup.id, status: 'approved', confirm: 'APPROVE' });
    await h.call('POST', '/api/scorm/manage/supplier/add-origin', { supplier_id: sup.id, origin: MOCK_SUPPLIER_ORIGIN, justification: 'synthetic mock player for browser test', confirm_exact: true });
    await h.call('POST', '/api/scorm/manage/package/link-supplier', { package: PKG2, supplier_id: sup.id });

    const before = Number(await page.getAttribute('body', 'data-bridge-rejected') || 0);
    await page.click('#relaunch');
    await page.waitForFunction(o => document.getElementById('origins').textContent === o, MOCK_SUPPLIER_ORIGIN);
    let supplierFrame;
    for (let i = 0; i < 80 && !supplierFrame; i++) { supplierFrame = page.frames().find(f => f.url().startsWith(MOCK_SUPPLIER_ORIGIN)); if (!supplierFrame) await page.waitForTimeout(100); }
    assert.ok(supplierFrame, 'approved supplier player loads');
    await supplierFrame.waitForFunction(() => !!window.__supplier);
    const sup2 = await supplierFrame.evaluate(() => window.__supplier);
    assert.equal(sup2.query, '?learner=pilot');
    assert.equal(sup2.parentApi, 'blocked');
    assert.equal(sup2.topDom, 'blocked');
    assert.ok(log.supplier.length >= 1);
    // The supplier frame's impersonation attempt towards the player page is rejected.
    await page.waitForFunction(b => Number(document.body.getAttribute('data-bridge-rejected') || 0) > b, before, { timeout: 8000 });
    assert.deepEqual(log.analytics, [], 'a config-only "possible" host is still not contacted');
    assert.ok(log.supplier.every(p => !p.includes('Synthetic') || p.includes('learner=pilot')));
    await context.close();
  } finally { await browser.close(); }
});

test('browser: mobile layout and management pages render', { skip, timeout: 120000 }, async () => {
  const { h, browser, route } = await setup();
  try {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 }); await route(context);
    const page = await context.newPage();
    await page.goto(`${APP}/scorm-pilot.html?package=${PKG}`);
    await contentFrame(page);
    const m = await page.evaluate(() => { const f = document.getElementById('player').getBoundingClientRect(), a = document.querySelector('aside').getBoundingClientRect(); return { overflow: document.documentElement.scrollWidth - innerWidth, fw: f.width, fh: f.height, fBottom: f.bottom, aTop: a.top }; });
    assert.ok(m.overflow <= 0, 'no horizontal scroll');
    assert.ok(m.fw >= 385 && m.fh >= 400, 'player uses the screen');
    assert.ok(m.aTop >= m.fBottom - 1, 'details panel stacks below the player');
    if (process.env.SCREENSHOT_DIR) await page.screenshot({ path: path.join(process.env.SCREENSHOT_DIR, 'pilot-mobile.png'), fullPage: false });
    const errors = []; page.on('pageerror', e => errors.push(e.message));
    await page.goto(`${APP}/scorm-manage.html`);
    await page.waitForFunction(() => document.querySelectorAll('section.card').length === 2);
    assert.match(await page.locator('body').textContent(), /PUBLISHING DISABLED/);
    assert.equal(await page.locator('button', { hasText: 'Publish to learners (disabled)' }).first().isDisabled(), true);
    if (process.env.SCREENSHOT_DIR) { await page.locator('details').nth(1).evaluate(d => d.open = true); await page.screenshot({ path: path.join(process.env.SCREENSHOT_DIR, 'manage-mobile.png'), fullPage: true }); }
    await page.goto(`${APP}/scorm-suppliers.html`);
    await page.fill('#newName', 'Mock Supplier');
    await page.click('#create');
    await page.waitForFunction(() => document.querySelectorAll('section.card').length === 2);
    assert.match(await page.locator('body').textContent(), /No origins approved\. Default deny/);
    assert.equal(h.repo._tables.origins.length, 0);
    assert.deepEqual(errors, []);
    await context.close();
  } finally { await browser.close(); }
});

test('browser: a host that replaces the content CSP (Agent Runner preview) makes the pilot fail closed', { skip, timeout: 60000 }, async () => {
  const { h, browser, log, route } = await setup();
  try {
    log.overrideContentCsp = 'frame-ancestors https://*.netlify.com';
    const context = await browser.newContext(); await route(context);
    const page = await context.newPage();
    await page.goto(`${APP}/scorm-pilot.html?package=${PKG}`);
    await page.waitForFunction(() => document.body.getAttribute('data-isolation-check') === 'failed', null, { timeout: 8000 });
    await page.waitForFunction(() => /Pilot not started/.test(document.getElementById('status').textContent));
    assert.match(await text(page, 'status'), /frame-ancestors https:\/\/\*\.netlify\.com/);
    assert.equal(await page.getAttribute('#player', 'src'), null, 'player frame never navigated to the content');
    assert.ok(!page.frames().some(f => f.url().includes('/api/scorm/pilot/content/')));

    // Opening the content URL directly while the sandbox header is stripped: the injected guard
    // stops the document before any package script can run with the Academy origin.
    const s = (await h.call('POST', '/api/scorm/pilot/session', { package: PKG })).data;
    const direct = await context.newPage();
    // window.stop() aborts the load, so the load event never fires; wait for the guard's text instead.
    await direct.goto(s.launch_url, { waitUntil: 'commit' });
    await direct.waitForFunction(() => /refused to run/.test(document.documentElement.textContent || ''), null, { timeout: 8000 });
    await direct.waitForTimeout(300);
    const seen = await direct.evaluate(() => ({ origin: String(window.origin), sco: typeof window.SCO, api: typeof window.API, text: document.documentElement.textContent }));
    assert.equal(seen.origin, APP, 'the stripped header really removed the sandbox (precondition)');
    assert.equal(seen.sco, 'undefined', 'package scripts did not run');
    assert.equal(seen.api, 'undefined', 'SCORM API not exposed');
    assert.match(seen.text, /refused to run: it is not sandboxed/);
    await context.close();
  } finally { await browser.close(); }
});
