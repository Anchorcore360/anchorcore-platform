// Run: node --test tests/
// Pilot playback, supplier allowlist, dependency classification, SCORM 1.2
// runtime, message bridge and governance tests. Synthetic data only.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { previewPair, guardPreviewSandbox } from '../netlify/lib/scorm/preview-sandbox.mjs';
import { normaliseOrigin, allowedOriginsFor } from '../netlify/lib/scorm/origins.mjs';
import { classifyDependencies } from '../netlify/lib/scorm/dependencies.mjs';
import { scorm12Runtime, validateSnapshot, finaliseAttempt, addTimespan, buildShim } from '../netlify/lib/scorm/runtime12.mjs';
import { analysePackage } from '../netlify/lib/scorm/manifest.mjs';
import { buildCsp, safeContentPath, injectScript, resolveSandboxOrigin } from '../netlify/lib/scorm/pilot.mjs';
import { USER, PKG, PKG2, OTHER, harness, seedValidated } from './helpers/pilot-harness.mjs';
import { buildZip } from './helpers/zip-writer.mjs';
import { wrapperFiles } from './fixtures/scorm12-remote-wrapper.mjs';
import { syntheticScoFiles, syntheticRemoteWrapperFiles, MOCK_SUPPLIER_ORIGIN } from './fixtures/scorm12-synthetic-sco.mjs';

const require = createRequire(import.meta.url);
const bridge = require('../scorm-pilot-bridge.js');

const APP = 'https://academy.rrta-pilot.co.uk';

// ---------------------------------------------------------------- origins

test('origin allowlist accepts only exact HTTPS origins', () => {
  assert.equal(normaliseOrigin('https://Player.Supplier.co.uk'), 'https://player.supplier.co.uk');
  assert.equal(normaliseOrigin('https://player.supplier.co.uk/'), 'https://player.supplier.co.uk');
  assert.equal(normaliseOrigin('https://player.supplier.co.uk:8443'), 'https://player.supplier.co.uk:8443');
  assert.equal(normaliseOrigin('https://player.supplier.co.uk:443'), 'https://player.supplier.co.uk');
  for (const bad of ['http://player.supplier.co.uk', 'https://*.supplier.co.uk', '*.supplier.co.uk', 'https://player.supplier.co.uk/launch', 'https://player.supplier.co.uk?x=1', 'https://player.supplier.co.uk#x', 'https://user:pw@player.supplier.co.uk', 'https://10.0.0.1', 'https://[::1]', 'https://localhost', 'https://intranet', 'https://svc.internal', 'player.supplier.co.uk', 'https://a.co.uk https://b.co.uk', "https://a.co.uk; script-src *", "https://a.co.uk'", 'javascript:alert(1)', 'data:text/html,x', 'wss://player.supplier.co.uk', '', null, 42]) {
    assert.throws(() => normaliseOrigin(bad), /origin|https|host|path|credential|IP|reserved|wildcard|valid/i, String(bad));
  }
});

test('allowlist is default deny: needs approved supplier AND approved exact origin', () => {
  const s = { id: 's1', status: 'approved' };
  const origins = [{ supplier_id: 's1', origin: 'https://a.co.uk', status: 'approved' }, { supplier_id: 's1', origin: 'https://b.co.uk', status: 'revoked' }, { supplier_id: 's2', origin: 'https://c.co.uk', status: 'approved' }, { supplier_id: 's1', origin: 'https://*.evil.co.uk', status: 'approved' }];
  assert.deepEqual(allowedOriginsFor({ supplier: null, origins }), []);
  assert.deepEqual(allowedOriginsFor({ supplier: { ...s, status: 'pending' }, origins }), []);
  assert.deepEqual(allowedOriginsFor({ supplier: { ...s, status: 'suspended' }, origins }), []);
  assert.deepEqual(allowedOriginsFor({ supplier: s, origins }), ['https://a.co.uk']);
});

// ---------------------------------------------------------------- dependency classification

test('dependency scan separates runtime loads from comments, licences and links', () => {
  const scan = classifyDependencies([
    { name: 'index.htm', text: `<!-- built with https://www.authoring-tool.co.uk -->
<script src="https://cdn.runtime-lib.co.uk/lib.js"></script>
<link rel="stylesheet" href="https://fonts.style-host.co.uk/css">
<link rel="author" href="https://peter.michaux.ca/">
<a href="https://www.protrainings.uk/">ProTrainings</a>
<iframe id="f"></iframe>
<script>var REMOTE = "https://player.course-host.co.uk/launch"; document.getElementById("f").src = REMOTE + "?x";
var unused = "https://maybe.config-host.co.uk/api";</script>` },
    { name: 'FileSaver.js', text: '/*! FileSaver.js\n * A saveAs() FileSaver implementation.\n * By Eli Grey, http://eligrey.com\n * License: MIT\n *   See https://github.com/eligrey/FileSaver.js/blob/master/LICENSE.md\n */\nvar saveAs = function(){ return "//"; };' },
    { name: 'api.js', text: '// See http://www.peter.michaux.ca/articles for details\nfetch("https://api.lms-reporting.co.uk/track", {method:"POST"});\nvar x = new XMLHttpRequest(); x.open("GET", "https://xhr.host.co.uk/data");' },
    { name: 'style.css', text: '/* (c) theme https://github.com/x/y */ @import "https://css.import-host.co.uk/a.css"; body{background:url(https://img.bg-host.co.uk/bg.png)}' },
    { name: 'config.json', text: '{"endpoint":"https://cfg.json-host.co.uk/v1"}' },
    { name: 'legacy.js', text: 'var u = "http://insecure.host.co.uk/x"; img.src = u;' }
  ]);
  const cls = Object.fromEntries(scan.origins.map(o => [o.origin, o.classification]));
  for (const o of ['https://cdn.runtime-lib.co.uk', 'https://fonts.style-host.co.uk', 'https://player.course-host.co.uk', 'https://api.lms-reporting.co.uk', 'https://xhr.host.co.uk', 'https://css.import-host.co.uk', 'https://img.bg-host.co.uk', 'http://insecure.host.co.uk']) assert.equal(cls[o], 'runtime', o);
  for (const o of ['https://maybe.config-host.co.uk', 'https://cfg.json-host.co.uk']) assert.equal(cls[o], 'possible', o);
  for (const o of ['http://eligrey.com', 'https://github.com', 'https://www.protrainings.uk', 'https://peter.michaux.ca', 'http://www.peter.michaux.ca', 'https://www.authoring-tool.co.uk']) assert.equal(cls[o], 'reference', o);
  assert.ok(scan.origins.find(o => o.origin === 'http://eligrey.com').counts.licence >= 1);
  assert.deepEqual(scan.summary.insecure, ['http://insecure.host.co.uk']);
});

test('existing validator fixture: remote wrapper host is a runtime dependency; scan is stored in the report', () => {
  const { report } = analysePackage(buildZip(wrapperFiles()));
  assert.ok(report.dependency_scan.summary.runtime.includes('https://player.remote-training.example.com'));
  const sco = analysePackage(buildZip(syntheticScoFiles())).report;
  assert.deepEqual(sco.dependency_scan.summary.runtime, []);
  assert.ok(sco.dependency_scan.summary.reference_only.includes('http://eligrey.com'));
  assert.ok(sco.dependency_scan.summary.reference_only.includes('https://www.protrainings.uk'));
  assert.equal(sco.runtime.mastery_score, '80');
  assert.equal(sco.runtime.launch_data, 'synthetic-launch-data');
  assert.equal(sco.launch_url, 'sco/index.html?module=1&lang=en-GB');
});

// ---------------------------------------------------------------- SCORM 1.2 runtime

test('SCORM 1.2 API: lifecycle, data model access rules and error codes', () => {
  const sent = [];
  const api = scorm12Runtime({ student_id: 'PILOT-1', student_name: 'Pilot, Synthetic Learner', mastery_score: '80', launch_data: 'ld' }, m => sent.push(m));
  assert.equal(api.LMSGetValue('cmi.core.student_name'), ''); assert.equal(api.LMSGetLastError(), '301');
  assert.equal(api.LMSInitialize('x'), 'false'); assert.equal(api.LMSGetLastError(), '201');
  assert.equal(api.LMSInitialize(''), 'true');
  assert.equal(api.LMSInitialize(''), 'false'); assert.equal(api.LMSGetLastError(), '101');
  assert.equal(api.LMSGetValue('cmi.core.student_name'), 'Pilot, Synthetic Learner');
  assert.equal(api.LMSGetValue('cmi.core.entry'), 'ab-initio');
  assert.equal(api.LMSGetValue('cmi.core.lesson_status'), 'not attempted');
  assert.equal(api.LMSGetValue('cmi.core.credit'), 'credit');
  assert.equal(api.LMSGetValue('cmi.launch_data'), 'ld');
  assert.equal(api.LMSGetValue('cmi.student_data.mastery_score'), '80');
  assert.equal(api.LMSGetValue('cmi.core._children'), 'student_id,student_name,lesson_location,credit,lesson_status,entry,score,total_time,lesson_mode,exit,session_time');
  assert.equal(api.LMSGetValue('cmi.core.score._children'), 'raw,min,max');
  assert.equal(api.LMSGetValue('cmi.core.student_name._children'), ''); assert.equal(api.LMSGetLastError(), '202');
  assert.equal(api.LMSGetValue('cmi.core._count'), ''); assert.equal(api.LMSGetLastError(), '203');
  assert.equal(api.LMSSetValue('cmi.core.student_id', 'X'), 'false'); assert.equal(api.LMSGetLastError(), '403');
  assert.equal(api.LMSSetValue('cmi.core._children', 'X'), 'false'); assert.equal(api.LMSGetLastError(), '402');
  assert.equal(api.LMSGetValue('cmi.core.exit'), ''); assert.equal(api.LMSGetLastError(), '404');
  assert.equal(api.LMSSetValue('cmi.core.lesson_status', 'not attempted'), 'false'); assert.equal(api.LMSGetLastError(), '405');
  assert.equal(api.LMSSetValue('cmi.core.lesson_status', 'incomplete'), 'true');
  assert.equal(api.LMSSetValue('cmi.core.score.raw', '101'), 'false'); assert.equal(api.LMSGetLastError(), '405');
  assert.equal(api.LMSSetValue('cmi.core.score.raw', 'abc'), 'false');
  assert.equal(api.LMSSetValue('cmi.core.score.raw', '72.5'), 'true');
  assert.equal(api.LMSSetValue('cmi.core.session_time', '1:00:00'), 'false');
  assert.equal(api.LMSSetValue('cmi.core.session_time', '0001:00:00.5'), 'true');
  assert.equal(api.LMSSetValue('cmi.suspend_data', 'x'.repeat(4097)), 'false');
  assert.equal(api.LMSSetValue('cmi.suspend_data', 'x'.repeat(4096)), 'true');
  assert.equal(api.LMSSetValue('cmi.core.lesson_location', 'p3'), 'true');
  assert.equal(api.LMSSetValue('cmi.objectives.1.id', 'o'), 'false'); assert.equal(api.LMSGetLastError(), '201');
  assert.equal(api.LMSSetValue('cmi.objectives.0.id', 'o1'), 'true');
  assert.equal(api.LMSGetValue('cmi.objectives._count'), '1');
  assert.equal(api.LMSGetValue('cmi.objectives.0.status'), 'not attempted');
  assert.equal(api.LMSSetValue('cmi.interactions.0.id', 'q1'), 'true');
  assert.equal(api.LMSSetValue('cmi.interactions.0.type', 'essay'), 'false');
  assert.equal(api.LMSSetValue('cmi.interactions.0.objectives.0.id', 'o1'), 'true');
  assert.equal(api.LMSGetValue('cmi.interactions.0.objectives._count'), '1');
  assert.equal(api.LMSGetValue('cmi.interactions.0.id'), ''); assert.equal(api.LMSGetLastError(), '404');
  assert.equal(api.LMSGetValue('cmi.nonsense'), ''); assert.equal(api.LMSGetLastError(), '201');
  assert.equal(api.LMSGetErrorString('403'), 'Element is read only');
  assert.equal(api.LMSCommit(''), 'true');
  assert.equal(sent.at(-1).type, 'commit');
  assert.equal(api.LMSFinish(''), 'true');
  assert.equal(sent.at(-1).type, 'finish');
  assert.equal(api.LMSSetValue('cmi.core.lesson_location', 'x'), 'false'); assert.equal(api.LMSGetLastError(), '301');
  assert.deepEqual(Object.keys(api).sort(), ['LMSCommit', 'LMSFinish', 'LMSGetDiagnostic', 'LMSGetErrorString', 'LMSGetLastError', 'LMSGetValue', 'LMSInitialize', 'LMSSetValue']);
});

test('SCORM 1.2 resume restores read/write values but not write-only ones', () => {
  const api = scorm12Runtime({ entry: 'resume', values: [['cmi.core.lesson_location', 'p7'], ['cmi.suspend_data', 'S'], ['cmi.core.exit', 'suspend'], ['cmi.core.student_id', 'EVIL'], ['cmi.objectives.0.id', 'o1'], ['cmi.interactions.0.id', 'q']] });
  api.LMSInitialize('');
  assert.equal(api.LMSGetValue('cmi.core.entry'), 'resume');
  assert.equal(api.LMSGetValue('cmi.core.lesson_location'), 'p7');
  assert.equal(api.LMSGetValue('cmi.suspend_data'), 'S');
  assert.equal(api.LMSGetValue('cmi.core.student_id'), '');
  assert.equal(api.LMSGetValue('cmi.objectives._count'), '1');
  assert.equal(api.LMSGetValue('cmi.interactions._count'), '0');
});

test('server-side snapshot validation rejects forged or illegal values', () => {
  assert.equal(validateSnapshot([['cmi.core.lesson_status', 'passed']]).ok, true);
  assert.equal(validateSnapshot([['cmi.core.student_id', 'EVIL']]).ok, false);
  assert.equal(validateSnapshot([['cmi.core.student_name', 'Real Employee']]).ok, false);
  assert.equal(validateSnapshot([['cmi.core.lesson_status', 'mastered']]).ok, false);
  assert.equal(validateSnapshot([['cmi.objectives.5.id', 'x']]).ok, false);
  assert.equal(validateSnapshot([['cmi.core.score.raw', 1]]).ok, false);
  assert.equal(validateSnapshot('nope').ok, false);
  assert.equal(validateSnapshot(Array.from({ length: 4001 }, () => ['cmi.suspend_data', 'x'])).ok, false);
});

test('LMS finalisation: default completed, mastery score decides pass/fail, total time accumulates', () => {
  const mk = vals => validateSnapshot(vals).get;
  assert.equal(finaliseAttempt({ get: mk([]), totalTime: '0000:00:00', masteryScore: '' }).lesson_status, 'completed');
  assert.equal(finaliseAttempt({ get: mk([['cmi.core.score.raw', '85'], ['cmi.core.lesson_status', 'completed']]), totalTime: '0000:00:00', masteryScore: '80' }).lesson_status, 'passed');
  assert.equal(finaliseAttempt({ get: mk([['cmi.core.score.raw', '50'], ['cmi.core.lesson_status', 'completed']]), totalTime: '0000:00:00', masteryScore: '80' }).lesson_status, 'failed');
  assert.equal(finaliseAttempt({ get: mk([['cmi.core.lesson_status', 'incomplete']]), totalTime: '0000:00:00', masteryScore: '80' }).lesson_status, 'incomplete');
  assert.equal(addTimespan('0000:59:59.99', '0000:00:00.01'), '0001:00:00.00');
  assert.equal(finaliseAttempt({ get: mk([['cmi.core.session_time', '0000:02:15']]), totalTime: '0001:00:00.00', masteryScore: '' }).total_time, '0001:02:15.00');
});

test('injected shim is valid script, escapes the config and never contains RRTA identifiers', () => {
  const src = buildShim({ nonce: 'n'.repeat(32), initial: { student_name: '</script><script>alert(1)</script>' } });
  assert.doesNotThrow(() => new Function(src));
  assert.ok(!src.includes('</script>'));
  assert.ok(!/supabase|access_token|sb_publishable/i.test(src));
});

// ---------------------------------------------------------------- bridge message validation

test('bridge: handshake requires exact source, origin, channel and nonce', () => {
  const frameWin = {}, nonce = 'N'.repeat(32);
  const exp = { source: frameWin, origin: 'null', nonce };
  const hello = { type: 'rrta-scorm-hello', channel: bridge.CHANNEL, nonce };
  assert.equal(bridge.validateHello({ source: frameWin, origin: 'null', data: hello }, exp).ok, true);
  assert.equal(bridge.validateHello({ source: {}, origin: 'null', data: hello }, exp).reason, 'unexpected_source');
  assert.equal(bridge.validateHello({ source: frameWin, origin: 'https://evil.co.uk', data: hello }, exp).reason, 'unexpected_origin');
  assert.equal(bridge.validateHello({ source: frameWin, origin: APP, data: hello }, exp).reason, 'unexpected_origin');
  assert.equal(bridge.validateHello({ source: frameWin, origin: 'null', data: { ...hello, nonce: 'x'.repeat(32) } }, exp).reason, 'bad_nonce');
  assert.equal(bridge.validateHello({ source: frameWin, origin: 'null', data: { ...hello, channel: 'other' } }, exp).reason, 'not_a_handshake');
  assert.equal(bridge.validateHello({ source: frameWin, origin: 'null', data: 'rrta-scorm-hello' }, exp).reason, 'not_a_handshake');
  assert.equal(bridge.validateHello({ source: frameWin, origin: 'null', data: hello, ports: [{}] }, exp).reason, 'unexpected_ports');
});

test('bridge: port messages are schema-checked', () => {
  const nonce = 'N'.repeat(32), base = { channel: bridge.CHANNEL, nonce };
  const v = m => bridge.validatePortMessage(m, nonce);
  assert.equal(v({ ...base, type: 'commit', seq: 1, values: [['cmi.core.lesson_status', 'passed']] }).ok, true);
  assert.equal(v({ ...base, type: 'initialize', seq: 1 }).ok, true);
  assert.equal(v({ ...base, type: 'csp', blocked: 'https://x.co.uk', directive: 'frame-src' }).ok, true);
  assert.equal(v({ ...base, type: 'csp', seq: 2, blocked: 'https://x.co.uk', directive: 'frame-src' }).reason, 'bad_seq');
  assert.equal(v({ ...base, type: 'commit', seq: 1, values: [['cmi.core.lesson_status', 'passed']], url: 'https://evil' }).reason, 'unexpected_field');
  assert.equal(v({ ...base, type: 'fetch', seq: 1 }).reason, 'unknown_type');
  assert.equal(v({ ...base, type: 'commit', seq: 1.5, values: [] }).reason, 'bad_seq');
  assert.equal(v({ ...base, type: 'commit', seq: 1, values: [['window.location', 'x']] }).reason, 'bad_pair');
  assert.equal(v({ ...base, type: 'commit', seq: 1, values: [['cmi.suspend_data', 'x'.repeat(5000)]] }).reason, 'bad_pair');
  assert.equal(v({ ...base, type: 'commit', seq: 1, values: [['cmi.suspend_data', { toString() { return 'x'; } }]] }).reason, 'bad_pair');
  assert.equal(v({ ...base, nonce: 'wrong', type: 'commit', seq: 1, values: [] }).reason, 'bad_nonce');
  assert.equal(v(Object.assign(Object.create({ polluted: true }), base, { type: 'commit', seq: 1, values: [] })).reason, 'not_an_object');
  assert.equal(v([1, 2]).reason, 'not_an_object');
});

// ---------------------------------------------------------------- CSP / content serving helpers

test('CSP: sandboxed without allow-same-origin, session-scoped sources, default deny remote', () => {
  const csp = buildCsp({ contentOrigin: APP, token: 'T'.repeat(43), appOrigin: APP, allowed: [] });
  assert.match(csp, /^sandbox allow-scripts allow-forms;/);
  assert.doesNotMatch(csp, /allow-same-origin|allow-top-navigation|allow-popups/);
  assert.match(csp, new RegExp(`script-src ${APP}/api/scorm/pilot/content/T{43}/ 'unsafe-inline' 'unsafe-eval';`));
  assert.match(csp, /connect-src https:\/\/academy\.rrta-pilot\.co\.uk\/api\/scorm\/pilot\/content\/T{43}\/;/);
  assert.match(csp, /form-action 'none'/);
  assert.match(csp, new RegExp(`frame-ancestors ${APP};`));
  assert.doesNotMatch(csp, /\*/);
  const approved = buildCsp({ contentOrigin: APP, token: 'T'.repeat(43), appOrigin: APP, allowed: ['https://player.supplier.co.uk'] });
  assert.match(approved, /frame-src \S+ https:\/\/player\.supplier\.co\.uk;/);
  assert.match(buildCsp({ contentOrigin: 'https://sandbox.other.co.uk', token: 'T'.repeat(43), appOrigin: APP, allowed: [], separateOrigin: true }), /^sandbox allow-scripts allow-forms allow-same-origin;/);
});

test('separate sandbox origin is refused when it is the app origin', () => {
  assert.equal(resolveSandboxOrigin('https://academy.rrta-pilot.co.uk', APP), null);
  assert.equal(resolveSandboxOrigin('http://scorm-sandbox.rrta-content.co.uk', APP), null);
  assert.equal(resolveSandboxOrigin('https://scorm-sandbox.rrta-content.co.uk', APP), 'https://scorm-sandbox.rrta-content.co.uk');
  assert.equal(resolveSandboxOrigin('', APP), null);
});

test('content paths cannot escape the package', () => {
  assert.equal(safeContentPath('sco/index.html'), 'sco/index.html');
  assert.equal(safeContentPath('sco/./img/a%20b.png'), 'sco/img/a b.png');
  for (const bad of ['../x', 'sco/../../x', 'sco/%2e%2e/x', 'a%2fb', 'a%5cb', '%00', '', 'a%zz']) assert.equal(safeContentPath(bad), null, bad);
});

test('shim injection keeps the doctype first', () => {
  assert.match(injectScript('<!doctype html><html><head><title>x</title>', 'X'), /^<!doctype html><html><head><script data-rrta-scorm-pilot>X<\/script><title>/);
  assert.match(injectScript('<!DOCTYPE html><p>no head', 'X'), /^<!DOCTYPE html><script/);
  assert.match(injectScript('<p>bare', 'X'), /^<script/);
});

// ---------------------------------------------------------------- end-to-end service flow

async function setupPackage(h, files = syntheticScoFiles(), pkg = PKG, user = USER) {
  const zip = buildZip(files);
  h.zips[`${user}/${pkg}.zip`] = zip;
  await seedValidated(h.store, user, pkg, zip);
  return zip;
}

const contentPath = url => new URL(url).pathname + new URL(url).search;

test('pilot session: synthetic learner, sandbox headers, shim only in launch page, path and token checks', async () => {
  const h = harness();
  await setupPackage(h);
  const s = await h.call('POST', '/api/scorm/pilot/session', { package: PKG });
  assert.equal(s.status, 200, JSON.stringify(s.data));
  assert.equal(s.data.pilot, true); assert.equal(s.data.official, false);
  assert.match(s.data.learner.id, /^PILOT-[0-9A-F]{8}$/);
  assert.equal(s.data.learner.name, 'Pilot, Synthetic Learner');
  assert.equal(s.data.sandbox_mode, 'opaque-origin');
  assert.equal(s.data.iframe_sandbox, 'allow-scripts allow-forms');
  assert.equal(s.data.expected_message_origin, 'null');
  assert.deepEqual(s.data.allowed_origins, []);
  assert.match(s.data.launch_url, /\/api\/scorm\/pilot\/content\/[A-Za-z0-9_-]{43}\/sco\/index\.html\?module=1&lang=en-GB$/);
  const launch = await h.call('GET', contentPath(s.data.launch_url), null, { token: null });
  assert.equal(launch.status, 200);
  const csp = launch.headers.get('content-security-policy');
  assert.match(csp, /^sandbox allow-scripts allow-forms;/);
  assert.doesNotMatch(csp, /allow-same-origin/);
  assert.equal(launch.headers.get('referrer-policy'), 'no-referrer');
  assert.equal(launch.headers.get('cache-control'), 'private, no-store');
  assert.match(launch.data, /data-rrta-scorm-pilot>\(function\(\)\{"use strict";if\(self\.origin!=="null"\)\{try\{window\.stop\(\)\}/, 'opaque-origin guard runs before anything else');
  assert.equal(csp, s.data.expected_launch_csp, 'player can verify the launch policy arrived unchanged');
  assert.ok(launch.data.includes(s.data.nonce));
  assert.ok(launch.data.includes('Pilot, Synthetic Learner'));
  const base = s.data.launch_url.slice(0, s.data.launch_url.indexOf('/sco/'));
  const help = await h.call('GET', contentPath(base + '/sco/help.html'), null, { token: null });
  assert.equal(help.status, 200); assert.ok(!help.data.includes(s.data.nonce)); assert.match(help.data, /securitypolicyviolation/);
  assert.match(help.data, /\(function\(\)\{if\(self\.origin!=="null"\)/, 'nested documents carry the opaque-origin guard');
  assert.match(help.headers.get('content-security-policy'), /^sandbox allow-scripts allow-forms;/);
  assert.doesNotMatch(help.headers.get('content-security-policy'), /frame-ancestors/, 'nested package frames have an opaque parent');
  assert.match(csp, /frame-ancestors https:\/\/academy\.rrta-pilot\.co\.uk;/);
  const png = await h.call('GET', contentPath(base + '/sco/img/pixel.png'), null, { token: null });
  assert.equal(png.headers.get('content-type'), 'image/png');
  assert.match(png.headers.get('content-security-policy'), /^sandbox/);
  assert.equal((await h.call('GET', contentPath(base + '/sco/..%2f..%2fimsmanifest.xml'), null, { token: null })).status, 404);
  assert.equal((await h.call('GET', contentPath(base + '/sco/%2e%2e%5c%2e%2e%5cx'), null, { token: null })).status, 404);
  assert.equal((await h.call('GET', contentPath(base + '/missing.js'), null, { token: null })).status, 404);
  assert.equal((await h.call('GET', '/api/scorm/pilot/content/' + 'A'.repeat(43) + '/sco/index.html', null, { token: null })).status, 404);
  assert.equal((await h.call('GET', contentPath(s.data.launch_url), null, { token: null, origin: 'https://evil.co.uk' })).status, 404);
  assert.ok(h.sb.calls.every(c => c[0] === 'download' || c[0] === 'list'), 'Supabase is read-only for pilot');
  assert.ok((await h.repo.listAudit('package', PKG)).some(a => a.action === 'pilot_session_started'));
});

test('pilot flow: initialise, commit, suspend, resume, finish with mastery score; results are pilot-only', async () => {
  const h = harness();
  await setupPackage(h);
  let s = (await h.call('POST', '/api/scorm/pilot/session', { package: PKG })).data;
  const commit = (sess, message) => h.call('POST', '/api/scorm/pilot/commit', { token: sess.token, message: { channel: 'rrta-scorm-pilot-v1', nonce: sess.nonce, ...message } });
  assert.equal((await commit(s, { type: 'initialize', seq: 1 })).status, 200);
  const c1 = await commit(s, { type: 'commit', seq: 2, values: [['cmi.core.lesson_status', 'incomplete'], ['cmi.core.lesson_location', 'page-3'], ['cmi.suspend_data', '{"page":3}'], ['cmi.interactions.0.id', 'q1'], ['cmi.interactions.0.result', 'correct']] });
  assert.equal(c1.status, 200, JSON.stringify(c1.data));
  assert.equal(c1.data.attempt.lesson_status, 'incomplete');
  assert.equal(c1.data.attempt.official, false);
  // replayed sequence number is ignored, not re-applied
  const dup = await commit(s, { type: 'commit', seq: 2, values: [['cmi.core.lesson_status', 'passed']] });
  assert.equal(dup.data.duplicate, true);
  const fin = await commit(s, { type: 'finish', seq: 3, values: [['cmi.core.lesson_status', 'incomplete'], ['cmi.core.lesson_location', 'page-3'], ['cmi.suspend_data', '{"page":3}'], ['cmi.core.exit', 'suspend'], ['cmi.core.session_time', '0000:02:15.00']] });
  assert.equal(fin.data.attempt.closed, false);
  assert.equal(fin.data.attempt.total_time, '0000:02:15.00');
  assert.equal((await commit(s, { type: 'commit', seq: 4, values: [] })).status, 409, 'ended session cannot be written');

  // Resume: same attempt, entry=resume, bookmark and suspend data restored into the shim.
  s = (await h.call('POST', '/api/scorm/pilot/session', { package: PKG })).data;
  assert.equal(s.attempt.attempt_no, 1);
  const html = (await h.call('GET', contentPath(s.launch_url), null, { token: null })).data;
  assert.ok(html.includes('"entry":"resume"'));
  assert.ok(html.includes('page-3') && html.includes('{\\"page\\":3}'));
  const done = await commit(s, { type: 'finish', seq: 1, values: [['cmi.core.lesson_location', 'page-9'], ['cmi.core.score.raw', '85'], ['cmi.core.lesson_status', 'completed'], ['cmi.core.session_time', '0000:05:00.00']] });
  assert.equal(done.data.attempt.lesson_status, 'passed', 'mastery score 80 from the manifest');
  assert.equal(done.data.attempt.closed, true);
  assert.equal(done.data.attempt.total_time, '0000:07:15.00');

  // Next session starts a fresh attempt.
  s = (await h.call('POST', '/api/scorm/pilot/session', { package: PKG })).data;
  assert.equal(s.attempt.attempt_no, 2);
  assert.ok((await h.call('GET', contentPath(s.launch_url), null, { token: null })).data.includes('"entry":"ab-initio"'));
  const failed = await commit(s, { type: 'finish', seq: 1, values: [['cmi.core.score.raw', '40']] });
  assert.equal(failed.data.attempt.lesson_status, 'failed');
  const overview = await h.call('GET', '/api/scorm/pilot/attempts?package=' + PKG);
  assert.equal(overview.data.official, false);
  assert.deepEqual(overview.data.attempts.map(a => [a.attempt_no, a.lesson_status, a.closed]), [[2, 'failed', true], [1, 'passed', true]]);
  assert.ok(h.sb.calls.every(c => c[0] === 'download' || c[0] === 'list'));
});

test('pilot commits: forged values, other admins, bad tokens and cross-site requests are rejected', async () => {
  const h = harness();
  await setupPackage(h);
  const s = (await h.call('POST', '/api/scorm/pilot/session', { package: PKG })).data;
  const msg = (m) => ({ token: s.token, message: { channel: 'rrta-scorm-pilot-v1', nonce: s.nonce, ...m } });
  assert.equal((await h.call('POST', '/api/scorm/pilot/commit', msg({ type: 'commit', seq: 1, values: [['cmi.core.student_name', 'Real Employee Name']] }))).status, 422);
  assert.equal((await h.call('POST', '/api/scorm/pilot/commit', msg({ type: 'commit', seq: 2, values: [['cmi.core.student_id', 'E12345']] }))).status, 422);
  assert.equal((await h.call('POST', '/api/scorm/pilot/commit', msg({ type: 'fetch', seq: 3, url: 'https://evil.co.uk' }))).status, 400);
  assert.equal((await h.call('POST', '/api/scorm/pilot/commit', msg({ type: 'commit', seq: 4, values: [] }), { token: 't2' })).status, 403);
  assert.equal((await h.call('POST', '/api/scorm/pilot/commit', msg({ type: 'commit', seq: 4, values: [] }), { token: 'nope' })).status, 401);
  assert.equal((await h.call('POST', '/api/scorm/pilot/commit', { token: 'x', message: { type: 'commit', seq: 1 } })).status, 400);
  assert.equal((await h.call('POST', '/api/scorm/pilot/commit', msg({ type: 'commit', seq: 5, values: [] }), { headers: { origin: 'https://evil.co.uk' } })).status, 403);
  assert.equal((await h.call('POST', '/api/scorm/pilot/session', { package: PKG }, { token: null })).status, 401);
  assert.equal((await h.call('POST', '/api/scorm/pilot/session', { package: PKG }, { token: 't2' })).status, 404, 'other admin has no such package in their folder');
  assert.equal((await h.call('GET', '/api/scorm/pilot/attempts?package=' + PKG, null, { token: 't2' })).data.attempts.length, 0);
});

test('CSP reports record origins only, de-duplicated and capped', async () => {
  const h = harness();
  await setupPackage(h);
  const s = (await h.call('POST', '/api/scorm/pilot/session', { package: PKG })).data;
  const path = '/api/scorm/pilot/csp-report/' + s.token;
  for (let i = 0; i < 3; i++) await h.call('POST', path, { 'csp-report': { 'blocked-uri': 'https://player.mock-supplier.co.uk/player.html?learner=secret', 'effective-directive': 'frame-src' } }, { token: null });
  await h.call('POST', path, { 'csp-report': { 'blocked-uri': 'inline', 'effective-directive': 'script-src-elem' } }, { token: null });
  for (let i = 0; i < 80; i++) await h.call('POST', path, { 'csp-report': { 'blocked-uri': `https://h${i}.co.uk/x`, 'effective-directive': 'img-src' } }, { token: null });
  const o = await h.call('GET', `/api/scorm/pilot/attempts?package=${PKG}&token=${s.token}`);
  const reports = o.data.session.reports;
  assert.equal(reports.length, 50);
  assert.deepEqual(reports[0], { origin: 'https://player.mock-supplier.co.uk', directive: 'frame-src', count: 3, first_seen: reports[0].first_seen });
  assert.ok(!JSON.stringify(reports).includes('secret'));
  assert.equal((await h.call('POST', '/api/scorm/pilot/csp-report/bad', {}, { token: null })).status, 204);
});

// ---------------------------------------------------------------- governance

test('sample pilot approval is explicit and does not mark data or licence reviewed', async () => {
  const h = harness();
  await setupPackage(h, syntheticRemoteWrapperFiles());
  const sup = (await h.call('POST', '/api/scorm/manage/supplier/create', { name: 'Sample Supplier' })).data;
  assert.equal((await h.call('POST', '/api/scorm/manage/package/link-supplier', { package: PKG, supplier_id: sup.id })).status, 200);
  assert.deepEqual((await h.call('POST', '/api/scorm/pilot/session', { package: PKG })).data.allowed_origins, []);
  const change = { supplier_id: sup.id, status: 'sample_pilot', confirm: 'APPROVE SAMPLE', confirm_sample_only: true, sample_evidence: 'Supplier supplied course for synthetic LMS testing.' };
  assert.equal((await h.call('POST', '/api/scorm/manage/supplier/status', { ...change, confirm_sample_only: false })).status, 400);
  const res = await h.call('POST', '/api/scorm/manage/supplier/status', change);
  assert.equal(res.data.status, 'sample_pilot');
  assert.equal(res.data.data_sharing_reviewed, false);
  assert.equal(res.data.licensing_confirmed, false);
  const origin = { supplier_id: sup.id, origin: MOCK_SUPPLIER_ORIGIN, justification: 'Supplier sample origin observed blocked at runtime.' };
  assert.equal((await h.call('POST', '/api/scorm/manage/supplier/add-origin', { ...origin, confirm_exact: true })).status, 400);
  assert.equal((await h.call('POST', '/api/scorm/manage/supplier/add-origin', { ...origin, confirm_sample_exact: true })).data.status, 'sample_approved');
  const session = (await h.call('POST', '/api/scorm/pilot/session', { package: PKG })).data;
  assert.deepEqual(session.allowed_origins, [MOCK_SUPPLIER_ORIGIN]);
  const csp = (await h.call('GET', contentPath(session.launch_url), null, { token: null })).headers.get('content-security-policy');
  assert.match(csp, /frame-src \S+ https:\/\/player\.mock-supplier\.co\.uk;/);
  assert.doesNotMatch(csp, /allow-same-origin/);
  const origins = await h.repo.listOrigins(sup.id);
  assert.deepEqual(allowedOriginsFor({ supplier: res.data, origins }), [MOCK_SUPPLIER_ORIGIN]);
  assert.deepEqual(allowedOriginsFor({ supplier: { ...res.data, status: 'approved' }, origins }), []);
  assert.deepEqual(allowedOriginsFor({ supplier: { ...res.data, status: 'suspended' }, origins }), []);
  assert.equal((await h.call('POST', '/api/scorm/manage/supplier/status', { supplier_id: sup.id, status: 'approved', confirm: 'APPROVE' })).status, 409);
  await h.call('POST', '/api/scorm/manage/supplier/update', { supplier_id: sup.id, data_sharing_reviewed: true });
  assert.equal((await h.call('POST', '/api/scorm/manage/supplier/status', { supplier_id: sup.id, status: 'approved', confirm: 'APPROVE' })).data.status, 'approved');
  assert.deepEqual((await h.call('POST', '/api/scorm/pilot/session', { package: PKG })).data.allowed_origins, [], 'sample permission is not promoted');
});

test('supplier approval is admin-gated, explicit and never derived from scanned hosts', async () => {
  const h = harness();
  await setupPackage(h, syntheticRemoteWrapperFiles());
  const scan = await h.call('POST', '/api/scorm/manage/package/rescan', { package: PKG });
  assert.ok(scan.data.dependency_scan.summary.runtime.includes(MOCK_SUPPLIER_ORIGIN));
  assert.equal(h.repo._tables.origins.length, 0, 'scanning never creates allowlist entries');
  assert.equal((await h.call('POST', '/api/scorm/manage/supplier/create', { name: 'Mock Supplier' }, { token: null })).status, 401);
  const sup = (await h.call('POST', '/api/scorm/manage/supplier/create', { name: 'Mock Supplier', notes: 'synthetic' })).data;
  assert.equal(sup.status, 'pending');
  assert.equal((await h.call('POST', '/api/scorm/manage/supplier/create', { name: 'mock supplier' })).status, 409);
  assert.equal((await h.call('POST', '/api/scorm/manage/package/link-supplier', { package: PKG, supplier_id: sup.id })).status, 200);
  // Linked but pending: still default deny.
  let s = (await h.call('POST', '/api/scorm/pilot/session', { package: PKG })).data;
  assert.deepEqual(s.allowed_origins, []);
  assert.equal((await h.call('POST', '/api/scorm/manage/supplier/status', { supplier_id: sup.id, status: 'approved', confirm: 'APPROVE' })).status, 409, 'data sharing must be reviewed first');
  await h.call('POST', '/api/scorm/manage/supplier/update', { supplier_id: sup.id, data_sharing_reviewed: true });
  assert.equal((await h.call('POST', '/api/scorm/manage/supplier/status', { supplier_id: sup.id, status: 'approved', confirm: 'yes' })).status, 400);
  assert.equal((await h.call('POST', '/api/scorm/manage/supplier/status', { supplier_id: sup.id, status: 'approved', confirm: 'APPROVE' })).data.status, 'approved');
  s = (await h.call('POST', '/api/scorm/pilot/session', { package: PKG })).data;
  assert.deepEqual(s.allowed_origins, [], 'approved supplier without approved origins is still default deny');
  for (const bad of [{ origin: 'https://*.mock-supplier.co.uk' }, { origin: 'http://player.mock-supplier.co.uk' }, { origin: MOCK_SUPPLIER_ORIGIN + '/player.html' }]) {
    assert.equal((await h.call('POST', '/api/scorm/manage/supplier/add-origin', { supplier_id: sup.id, justification: 'confirmed by supplier', confirm_exact: true, ...bad })).status, 400, bad.origin);
  }
  assert.equal((await h.call('POST', '/api/scorm/manage/supplier/add-origin', { supplier_id: sup.id, origin: MOCK_SUPPLIER_ORIGIN, justification: 'short', confirm_exact: true })).status, 400);
  assert.equal((await h.call('POST', '/api/scorm/manage/supplier/add-origin', { supplier_id: sup.id, origin: MOCK_SUPPLIER_ORIGIN, justification: 'player iframe confirmed by supplier' })).status, 400);
  const added = await h.call('POST', '/api/scorm/manage/supplier/add-origin', { supplier_id: sup.id, origin: MOCK_SUPPLIER_ORIGIN.toUpperCase().replace('HTTPS', 'https'), justification: 'player iframe confirmed by supplier', confirm_exact: true });
  assert.equal(added.data.origin, MOCK_SUPPLIER_ORIGIN);
  s = (await h.call('POST', '/api/scorm/pilot/session', { package: PKG })).data;
  assert.deepEqual(s.allowed_origins, [MOCK_SUPPLIER_ORIGIN]);
  const csp = (await h.call('GET', contentPath(s.launch_url), null, { token: null })).headers.get('content-security-policy');
  assert.match(csp, /frame-src \S+ https:\/\/player\.mock-supplier\.co\.uk;/);
  assert.doesNotMatch(csp, /mock-analytics/, 'possible dependency in config.json is not allowed');
  // Withdrawing the data-sharing review suspends the supplier; revocation removes the origin.
  await h.call('POST', '/api/scorm/manage/supplier/update', { supplier_id: sup.id, data_sharing_reviewed: false });
  assert.equal((await h.call('GET', '/api/scorm/manage/suppliers')).data.suppliers[0].status, 'suspended');
  assert.deepEqual((await h.call('POST', '/api/scorm/pilot/session', { package: PKG })).data.allowed_origins, []);
  await h.call('POST', '/api/scorm/manage/supplier/update', { supplier_id: sup.id, data_sharing_reviewed: true });
  await h.call('POST', '/api/scorm/manage/supplier/status', { supplier_id: sup.id, status: 'approved', confirm: 'APPROVE' });
  await h.call('POST', '/api/scorm/manage/supplier/revoke-origin', { origin_id: added.data.id });
  assert.deepEqual((await h.call('POST', '/api/scorm/pilot/session', { package: PKG })).data.allowed_origins, []);
  const audit = (await h.repo.listAudit('supplier', sup.id)).map(a => a.action);
  for (const a of ['supplier_created', 'supplier_status_approved', 'supplier_origin_approved', 'supplier_origin_revoked']) assert.ok(audit.includes(a), a);
});

test('package management: rename, archive, duplicates by hash; publishing and deletion stay gated', async () => {
  const h = harness();
  const zip = await setupPackage(h);
  h.zips[`${USER}/${PKG2}.zip`] = zip; await seedValidated(h.store, USER, PKG2, zip);
  h.zips[`${OTHER}/cccccccc-bbbb-4ccc-8ddd-eeeeeeeeeeee.zip`] = zip; await seedValidated(h.store, OTHER, 'cccccccc-bbbb-4ccc-8ddd-eeeeeeeeeeee', zip);
  await h.call('GET', '/api/scorm/manage/packages', null, { token: 't2' });
  const list = (await h.call('GET', '/api/scorm/manage/packages')).data.packages;
  assert.equal(list.length, 2);
  const p1 = list.find(p => p.package === PKG);
  assert.equal(p1.duplicates.length, 2);
  assert.deepEqual(p1.duplicates.map(d => d.mine).sort(), [false, true]);
  assert.equal(p1.duplicates.find(d => !d.mine).display_name, null, 'other admins\' package names are not disclosed');
  assert.equal(p1.publishing.enabled, false);
  assert.equal(p1.dependency_scan.summary.runtime.length, 0);
  assert.equal((await h.call('POST', '/api/scorm/manage/package/rename', { package: PKG, display_name: 'Dust Awareness — pilot copy' })).data.display_name, 'Dust Awareness — pilot copy');
  assert.equal((await h.call('POST', '/api/scorm/manage/package/rename', { package: PKG, display_name: ' ' })).status, 400);
  assert.equal((await h.call('POST', '/api/scorm/manage/package/rename', { package: PKG, display_name: 'Hijack' }, { token: 't2' })).status, 403);
  assert.equal((await h.call('POST', '/api/scorm/manage/package/archive', { package: PKG2, archived: true })).data.archived, true);
  assert.equal((await h.call('POST', '/api/scorm/pilot/session', { package: PKG2 })).status, 409, 'archived packages cannot be piloted');
  assert.equal((await h.call('GET', '/api/scorm/manage/packages')).data.packages.find(p => p.package === PKG).duplicates.find(d => d.mine).archived, true);
  // Publishing: checklist evidence is recorded, but publish is always refused.
  assert.equal((await h.call('POST', '/api/scorm/manage/package/publish-check', { package: PKG, item: 'licensing_verified', checked: true, note: '' })).status, 400);
  assert.equal((await h.call('POST', '/api/scorm/manage/package/publish-check', { package: PKG, item: 'make_live', checked: true, note: 'xxxxxxxxxxxx' })).status, 400);
  for (const item of ['real_playback_verified', 'supplier_data_agreed', 'licensing_verified', 'completion_reporting_verified']) {
    assert.equal((await h.call('POST', '/api/scorm/manage/package/publish-check', { package: PKG, item, checked: true, note: 'synthetic test evidence' })).status, 200);
  }
  const pub = await h.call('POST', '/api/scorm/manage/package/publish', { package: PKG });
  assert.equal(pub.status, 423);
  assert.equal(pub.data.error_code, 'publishing_disabled');
  assert.ok(pub.data.publishing.blockers.some(b => /disabled in this release/.test(b)));
  // Deletion: explicit confirmation required, then deferred; nothing removed.
  assert.equal((await h.call('POST', '/api/scorm/manage/package/delete', { package: PKG2, confirm: 'yes' })).status, 400);
  const del = await h.call('POST', '/api/scorm/manage/package/delete', { package: PKG2, confirm: 'DELETE ' + PKG2.slice(0, 8) });
  assert.equal(del.status, 409);
  assert.equal(del.data.error_code, 'deletion_deferred');
  assert.ok(del.data.checks.some(c => !c.passed && /online_courses/.test(c.check)));
  assert.equal((await h.call('POST', '/api/scorm/manage/package/delete', { package: PKG2, confirm: 'DELETE ' + PKG2.slice(0, 8) }, { token: 't2' })).status, 403);
  assert.ok(h.zips[`${USER}/${PKG2}.zip`], 'ZIP still present');
  assert.ok(await h.store.get(`${USER}/${PKG2}`, { type: 'json' }), 'validation record still present');
  assert.ok(h.sb.calls.every(c => c[0] === 'download' || c[0] === 'list'), 'no Supabase writes or deletes');
});

test('old validation archive and restore retains the ZIP and protects validated or running packages', async () => {
  const h = harness();
  const zip = await setupPackage(h);
  h.zips[`${USER}/${PKG2}.zip`] = zip;
  const url = '/api/scorm/manage/package/archive';
  const listing = async () => (await h.call('GET', '/api/scorm/manage/packages')).data.packages;
  const archive = p => h.call('POST', url, { package:p, archived:true, old_validation_only:true });
  assert.equal((await listing()).find(p=>p.package===PKG2).validation_status, 'unknown');
  assert.equal((await archive(PKG)).status,409);
  assert.equal((await h.call('POST',url,{package:PKG2,archived:true,old_validation_only:true},{token:'t2'})).status,403);
  assert.equal((await archive(PKG2)).data.archived,true);
  assert.equal((await listing()).find(p=>p.package===PKG2).archived,true);
  assert.equal((await h.call('POST',url,{package:PKG2,archived:false})).data.archived,false);
  assert.equal((await listing()).find(p=>p.package===PKG2).archived,false);
  await h.store.setJSON(`${USER}/${PKG2}`,{status:'validating',started_at:new Date().toISOString()});
  assert.equal((await archive(PKG2)).status,409);
  await h.store.setJSON(`${USER}/${PKG2}`,{status:'validating',started_at:new Date(Date.now()-180000).toISOString()});
  assert.equal((await archive(PKG2)).data.archived,true);
  assert.equal((await listing()).find(p=>p.package===PKG).archived,false);
  assert.equal(h.zips[`${USER}/${PKG2}.zip`],zip);
  assert.ok(h.sb.calls.every(c=>['list','download'].includes(c[0])));
});

test('package changed after validation cannot be piloted until re-validated', async () => {
  const h = harness();
  await setupPackage(h);
  h.zips[`${USER}/${PKG}.zip`] = buildZip(syntheticRemoteWrapperFiles());
  const r = await h.call('POST', '/api/scorm/pilot/session', { package: PKG });
  assert.equal(r.status, 409);
  assert.equal(r.data.error_code, 'package_changed');
});

test('separate-origin mode serves content only on the sandbox host and allows same-origin there', async () => {
  const SANDBOX = 'https://scorm-sandbox.rrta-content.co.uk';
  const h = harness({ sandboxOriginEnv: SANDBOX });
  await setupPackage(h);
  const s = (await h.call('POST', '/api/scorm/pilot/session', { package: PKG })).data;
  assert.equal(s.sandbox_mode, 'separate-origin');
  assert.equal(s.expected_message_origin, SANDBOX);
  assert.ok(s.launch_url.startsWith(SANDBOX + '/api/scorm/pilot/content/'));
  const p = contentPath(s.launch_url);
  assert.equal((await h.call('GET', p, null, { token: null })).status, 404, 'not served on the app origin');
  const ok = await h.call('GET', p, null, { token: null, origin: SANDBOX });
  assert.equal(ok.status, 200);
  assert.match(ok.headers.get('content-security-policy'), new RegExp(`^sandbox allow-scripts allow-forms allow-same-origin;.*frame-ancestors ${APP};`));
  assert.equal(ok.headers.get('content-security-policy'), s.expected_launch_csp);
  assert.ok(!ok.body?.includes?.('self.origin!=="null"') && !String(ok.data).includes('self.origin!=="null"'), 'no opaque-origin guard on the dedicated sandbox host');
});

test('regression: SCORM pages parse and keep the existing preview, upload and validation routes', () => {
  for (const f of ['learning-matrix-pilot.html', 'scorm-review.html', 'scorm-pilot.html', 'scorm-manage.html', 'scorm-suppliers.html', 'scorm-upload.html', 'scorm-preview.html']) {
    const html = fs.readFileSync(new URL('../' + f, import.meta.url), 'utf8');
    for (const m of html.matchAll(/<script>([\s\S]*?)<\/script>/g)) assert.doesNotThrow(() => new Function(m[1]), f);
  }
  const review = fs.readFileSync(new URL('../scorm-review.html', import.meta.url), 'utf8');
  assert.ok(review.includes("scorm-preview.html?package="), 'existing preview link kept');
  assert.ok(review.includes('/api/scorm/validate'), 'Retry Validation kept');
  assert.ok(review.includes('scorm-pilot.html?package='), 'secure pilot linked');
  assert.ok(!review.includes('localStorage'), 'browser-local pilot assignment removed');
  const pilot = fs.readFileSync(new URL('../scorm-pilot.html', import.meta.url), 'utf8');
  assert.ok(!/allow-same-origin['"]\s*\)/.test(pilot) && pilot.includes("'opaque-origin':'allow-scripts allow-forms'"));
  assert.match(pilot, /PILOT PLAYBACK/);
});

test('preview sandbox uses only the verified Git preview deploy pair', () => {
  const id='a'.repeat(24), app='https://deploy-preview-25--rrtalearningplatform.netlify.app', sandbox='https://'+id+'--rrtalearningplatform.netlify.app';
  const env={CONTEXT:'deploy-preview',HEAD:'fix/scorm-sample-only-pilot-20261218',SITE_NAME:'rrtalearningplatform',REVIEW_ID:'25',DEPLOY_ID:id,DEPLOY_PRIME_URL:app,DEPLOY_URL:sandbox};
  assert.deepEqual(previewPair(env),{appOrigin:app,sandboxOrigin:sandbox});
  assert.equal(previewPair({...env,CONTEXT:'production'}),null);
  assert.equal(previewPair({...env,HEAD:'other'}),null);
  assert.throws(()=>previewPair({...env,DEPLOY_URL:app}),/refusing/i);
});
test('content guard denies login, privileged APIs and default function URLs; preserves exact content policy', async () => {
  const pair={appOrigin:APP,sandboxOrigin:'https://sandbox.rrta-test.co.uk'};
  let calls=0;
  const ctx={next:async req=>{calls++;assert.equal(req.headers.get('cookie'),null);assert.equal(req.headers.get('authorization'),null);return new Response('test',{headers:{'Content-Security-Policy':"sandbox allow-scripts allow-forms allow-same-origin; default-src 'none'",'set-cookie':'test=1'}})}};
  for(const path of ['/','/portal.html','/scorm-pilot.html','/api/scorm/manage/suppliers','/api/scorm/pilot/session','/.netlify/functions/scorm-pilot','/api/scorm/pilot/content/fake/index.html']){
    const r=await guardPreviewSandbox(new Request(pair.sandboxOrigin+path),ctx,pair);assert.equal(r.status,404);assert.equal(r.headers.get('x-rrta-sandbox-guard'),'rrta-content-only-v1');
  }
  assert.equal(calls,0);
  const path='/api/scorm/pilot/content/'+'T'.repeat(43)+'/index.html';
  const r=await guardPreviewSandbox(new Request(pair.sandboxOrigin+path,{method:'HEAD',headers:{cookie:'rrta=secret',authorization:'Bearer dummy'}}),ctx,pair);
  assert.equal(r.status,200);assert.equal(r.headers.get('set-cookie'),null);
  assert.match(r.headers.get('content-security-policy'),/allow-same-origin/);
  assert.equal(r.headers.get('access-control-allow-origin'),APP);
  assert.equal(await guardPreviewSandbox(new Request(APP+'/portal.html'),ctx,pair),undefined);
});
test('preview routing refuses Academy APIs on content host and content URLs on Academy host', async()=>{
  const previewSandbox={appOrigin:APP,sandboxOrigin:'https://sandbox.rrta-test.co.uk'};
  const h=harness({previewSandbox});await setupPackage(h);
  const res=await h.call('POST','/api/scorm/pilot/session',{package:PKG});
  assert.equal(res.status,200);const s=res.data;
  assert.equal(s.require_preview_guard,true);assert.equal(s.sandbox_mode,'separate-origin');
  assert.equal((await h.call('POST','/api/scorm/pilot/session',{package:PKG},{origin:previewSandbox.sandboxOrigin})).status,404);
  assert.equal((await h.call('GET',contentPath(s.launch_url),null,{token:null})).status,404);
  const head=await h.call('HEAD',contentPath(s.launch_url),null,{token:null,origin:previewSandbox.sandboxOrigin});
  assert.equal(head.status,200);assert.equal(head.headers.get('content-security-policy'),s.expected_launch_csp);
});


test('staged integration mapping verifies distinct catalogue IDs and never publishes or writes learner data', async () => {
  const h = harness();
  await setupPackage(h);
  const onlineId = '12345678-1234-4234-8234-123456789012';
  h.sb.integrationTarget = async (kind, id) => kind === 'online' && id === onlineId ? { id, title: 'Example course', provider: 'Example supplier' } : kind === 'accreditation' && id === '42' ? { id, description: 'Example accreditation' } : null;
  const supplier = (await h.call('POST', '/api/scorm/manage/supplier/create', { name: 'Example supplier' })).data;
  const request = { package: PKG, title: 'Example course', online_course_id: onlineId, accreditation_catalog_id: '42' };
  const route = '/api/scorm/manage/package/integration-draft';
  assert.equal((await h.call('POST', route, request)).status, 409, 'link supplier before drafting');
  await h.call('POST', '/api/scorm/manage/package/link-supplier', { package: PKG, supplier_id: supplier.id });
  assert.equal((await h.call('POST', route, {...request, online_course_id:'42'})).status, 400);
  assert.equal((await h.call('POST', route, {...request, accreditation_catalog_id:onlineId})).status, 400);
  assert.equal((await h.call('POST', route, {...request, accreditation_catalog_id:'99'})).status, 400);
  assert.equal((await h.call('POST', route, request, {token:'t2'})).status, 403);
  const saved = await h.call('POST', route, request);
  assert.equal(saved.status, 200);
  assert.equal(saved.data.draft.state, 'draft');
  assert.equal(saved.data.draft.online_course_id, onlineId);
  assert.equal(saved.data.draft.accreditation_catalog_id, '42');
  assert.equal(saved.data.publishing_enabled, false);
  const listed = (await h.call('GET','/api/scorm/manage/packages')).data.packages.find(p=>p.package===PKG);
  assert.equal(listed.integration_draft.accreditation_catalog_id,'42');
  assert.equal((await h.call('POST','/api/scorm/manage/package/publish',{package:PKG})).status,423);
  await h.call('POST','/api/scorm/manage/package/link-supplier',{package:PKG,supplier_id:null});
  assert.equal((await h.call('GET','/api/scorm/manage/packages')).data.packages.find(p=>p.package===PKG).integration_draft,null);
});

test('supplier mixed-version completion trace accepts valid SCORM 1.2 result and saves it independently of invalid extension fields', async () => {
  const h = harness();
  await setupPackage(h);
  const s = (await h.call('POST','/api/scorm/pilot/session',{package:PKG})).data;
  const emitted = [];
  const api = scorm12Runtime({}, m=>emitted.push(m));
  api.LMSInitialize('');
  api.LMSSetValue('cmi.core.lesson_status','incomplete');
  const supplier = [
    ['cmi.objectives.0.score.raw',91],['cmi.objectives.0.success_status','passed'],
    ['cmi.objectives.0.completion_status','completed'],['cmi.completion_status','completed'],
    ['cmi.success_status','passed'],['cmi.credit','credit'],['cmi.score.raw','91'],
    ['cmi.core.lesson_status','passed'],['cmi.core.score.raw',91],
    ['cmi.core.credit','example-certificate-number']
  ];
  for(const [key,value] of supplier)api.LMSSetValue(key,value);
  api.LMSCommit('');
  const send = message=>h.call('POST','/api/scorm/pilot/commit',{token:s.token,message});
  assert.equal((await send(emitted[0])).status,200);
  const saved=await send(emitted[1]);
  assert.equal(saved.status,200);
  assert.equal(saved.data.attempt.lesson_status,'passed');
  assert.equal(saved.data.attempt.score_raw,'91');
  const duplicate=await send(emitted[1]);
  assert.equal(duplicate.data.duplicate,true);
  assert.equal(duplicate.data.attempt.commit_count,1);
  assert.equal(duplicate.data.attempt.score_raw,'91');
  const overview=await h.call('GET','/api/scorm/pilot/attempts?package='+PKG);
  assert.equal(overview.data.attempts[0].score_raw,'91');
  assert.equal(overview.data.attempts[0].official,false);
});

test('supplier downloads are offered only to an isolated synthetic pilot with the exact approved ProTrainings origin', async () => {
  const sandbox='https://sandbox.rrta-test.co.uk', supplierOrigin='https://www.protrainings.uk';
  const h=harness({sandboxOriginEnv:sandbox});
  await setupPackage(h);
  const supplier=(await h.call('POST','/api/scorm/manage/supplier/create',{name:'ProTrainings sample'})).data;
  await h.call('POST','/api/scorm/manage/package/link-supplier',{package:PKG,supplier_id:supplier.id});
  const start=async()=> (await h.call('POST','/api/scorm/pilot/session',{package:PKG})).data;
  assert.equal((await start()).downloads_available,false);
  await h.call('POST','/api/scorm/manage/supplier/status',{supplier_id:supplier.id,status:'sample_pilot',confirm:'APPROVE SAMPLE',confirm_sample_only:true,sample_evidence:'Supplier provided test samples for RRTA LMS evaluation.'});
  assert.equal((await start()).downloads_available,false);
  const added=await h.call('POST','/api/scorm/manage/supplier/add-origin',{supplier_id:supplier.id,origin:supplierOrigin,justification:'Exact sample supplier origin observed at runtime.',confirm_sample_exact:true});
  assert.equal(added.status,200);
  const session=await start();
  assert.equal(session.downloads_available,true);
  assert.equal(session.learner.synthetic,true);
  assert.equal(session.official,false);
  assert.equal(session.iframe_sandbox,'allow-scripts allow-forms allow-same-origin','outer iframe remains default deny until opt-in');
  const content=await h.call('GET',contentPath(session.launch_url),null,{token:null,origin:sandbox});
  assert.equal(content.headers.get('content-security-policy'),session.expected_launch_csp);
  assert.match(session.expected_launch_csp,/^sandbox allow-scripts allow-forms allow-same-origin allow-downloads;/);
  assert.doesNotMatch(session.expected_launch_csp,/allow-popups|allow-top-navigation|allow-modals/);
  assert.match(session.expected_launch_csp,/object-src 'none'/);
  assert.doesNotMatch(buildCsp({contentOrigin:APP,token:'test',appOrigin:APP,allowed:[supplierOrigin],separateOrigin:false}),/allow-downloads/);
  assert.doesNotMatch(buildCsp({contentOrigin:sandbox,token:'test',appOrigin:APP,allowed:['https://unrelated.co.uk'],separateOrigin:true}),/allow-downloads/);
  const extra=await h.call('POST','/api/scorm/manage/supplier/add-origin',{supplier_id:supplier.id,origin:'https://other-supplier.co.uk',justification:'Another approved origin for testing denial.',confirm_sample_exact:true});
  assert.equal(extra.status,200);
  assert.equal((await start()).downloads_available,false);
  await h.call('POST','/api/scorm/manage/supplier/revoke-origin',{origin_id:extra.data.id});
  await h.call('POST','/api/scorm/manage/supplier/revoke-origin',{origin_id:added.data.id});
  assert.equal((await start()).downloads_available,false);
  const player=fs.readFileSync(new URL('../scorm-pilot.html',import.meta.url),'utf8');
  assert.match(player,/downloadOptIn=false/);
  assert.match(player,/permitDownloads\?' allow-downloads':''/);
});
