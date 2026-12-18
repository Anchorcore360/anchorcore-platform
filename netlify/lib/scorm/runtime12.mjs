// SCORM 1.2 run-time API (LMSInitialize ... LMSFinish) and CMI data model.
//
// `scorm12Runtime` is deliberately self-contained (no references to module
// scope) because the same function is used in two places:
//   1. Serialised with Function.prototype.toString() and injected into the
//      package's launch page inside the sandboxed player, where it provides the
//      synchronous window.API object SCORM 1.2 content searches for.
//   2. On the server, to re-validate every commit: the submitted values are
//      replayed through LMSSetValue, so the server never trusts the browser's
//      view of what is a legal CMI value.
// Nothing here knows about RRTA users; the learner identity it receives is
// always the synthetic pilot identity.

export function scorm12Runtime(init, transport) {
  'use strict';
  init = init || {};
  var send = typeof transport === 'function' ? transport : function () {};
  var MAX_OBJ = 100, MAX_INT = 250, MAX_SUB = 20;
  var ERR = { '0': 'No error', '101': 'General exception', '201': 'Invalid argument error', '202': 'Element cannot have children', '203': 'Element not an array - cannot have count', '301': 'Not initialized', '401': 'Not implemented error', '402': 'Invalid set value, element is a keyword', '403': 'Element is read only', '404': 'Element is write only', '405': 'Incorrect data type' };
  var STATUS = ['passed', 'completed', 'failed', 'incomplete', 'browsed', 'not attempted'];
  var EXIT = ['time-out', 'suspend', 'logout', ''];
  var I_TYPE = ['true-false', 'choice', 'fill-in', 'matching', 'performance', 'sequencing', 'likert', 'numeric'];
  var I_RESULT = ['correct', 'wrong', 'unanticipated', 'neutral'];
  function str(max) { return function (v) { return v.length <= max; }; }
  function dec(min, max) { return function (v) { if (v === '') return true; if (!/^-?\d{1,10}(\.\d{1,10})?$/.test(v)) return false; var n = Number(v); return n >= min && n <= max; }; }
  function sint(min, max) { return function (v) { if (!/^-?\d{1,4}$/.test(v)) return false; var n = Number(v); return n >= min && n <= max; }; }
  function vocab(list) { return function (v) { return list.indexOf(v) >= 0; }; }
  function timespan(v) { return /^\d{2,4}:\d{2}:\d{2}(\.\d{1,2})?$/.test(v) && Number(v.split(':')[1]) < 60 && Number(v.split(':')[2]) < 60; }
  function time(v) { return /^\d{2}:\d{2}:\d{2}(\.\d{1,2})?$/.test(v) && Number(v.slice(0, 2)) < 24 && Number(v.slice(3, 5)) < 60 && Number(v.slice(6, 8)) < 60; }
  function ident(v) { return v.length > 0 && v.length <= 255 && /^[^\s]+$/.test(v); }
  function score(v) { return dec(0, 100)(v); }
  var CHILDREN = {
    'cmi': 'core,suspend_data,launch_data,comments,objectives,student_data,student_preference,interactions',
    'cmi.core': 'student_id,student_name,lesson_location,credit,lesson_status,entry,score,total_time,lesson_mode,exit,session_time',
    'cmi.core.score': 'raw,min,max',
    'cmi.objectives': 'id,score,status',
    'cmi.student_data': 'mastery_score,max_time_allowed,time_limit_action',
    'cmi.student_preference': 'audio,language,speed,text',
    'cmi.interactions': 'id,objectives,time,type,correct_responses,weighting,student_response,result,latency'
  };
  // mode: r = read only, w = write only, rw = read/write
  var FIXED = {
    'cmi.core.student_id': ['r'], 'cmi.core.student_name': ['r'], 'cmi.core.lesson_location': ['rw', str(255)],
    'cmi.core.credit': ['r'], 'cmi.core.lesson_status': ['rw', vocab(STATUS.slice(0, 5))], 'cmi.core.entry': ['r'],
    'cmi.core.score.raw': ['rw', score], 'cmi.core.score.min': ['rw', score], 'cmi.core.score.max': ['rw', score],
    'cmi.core.total_time': ['r'], 'cmi.core.lesson_mode': ['r'], 'cmi.core.exit': ['w', vocab(EXIT)], 'cmi.core.session_time': ['w', timespan],
    'cmi.suspend_data': ['rw', str(4096)], 'cmi.launch_data': ['r'], 'cmi.comments': ['rw', str(4096)], 'cmi.comments_from_lms': ['r'],
    'cmi.student_data.mastery_score': ['r'], 'cmi.student_data.max_time_allowed': ['r'], 'cmi.student_data.time_limit_action': ['r'],
    'cmi.student_preference.audio': ['rw', sint(-1, 100)], 'cmi.student_preference.language': ['rw', str(255)],
    'cmi.student_preference.speed': ['rw', sint(-100, 100)], 'cmi.student_preference.text': ['rw', sint(-1, 1)]
  };
  var OBJ = { 'id': ['rw', ident], 'score.raw': ['rw', score], 'score.min': ['rw', score], 'score.max': ['rw', score], 'status': ['rw', vocab(STATUS)] };
  var INT = { 'id': ['w', ident], 'time': ['w', time], 'type': ['w', vocab(I_TYPE)], 'weighting': ['w', dec(-1e9, 1e9)], 'student_response': ['w', str(255)], 'result': ['w', function (v) { return I_RESULT.indexOf(v) >= 0 || dec(-1e9, 1e9)(v) && v !== ''; }], 'latency': ['w', timespan] };

  var vals = {}, order = [];
  function put(k, v) { if (!Object.prototype.hasOwnProperty.call(vals, k)) order.push(k); vals[k] = v; }
  var ro = {
    'cmi.core.student_id': String(init.student_id || ''), 'cmi.core.student_name': String(init.student_name || ''),
    'cmi.core.credit': init.credit === 'no-credit' ? 'no-credit' : 'credit', 'cmi.core.entry': init.entry === 'resume' ? 'resume' : init.entry === '' ? '' : 'ab-initio',
    'cmi.core.total_time': String(init.total_time || '0000:00:00.00'), 'cmi.core.lesson_mode': ['browse', 'review'].indexOf(init.lesson_mode) >= 0 ? init.lesson_mode : 'normal',
    'cmi.launch_data': String(init.launch_data || ''), 'cmi.comments_from_lms': String(init.comments_from_lms || ''),
    'cmi.student_data.mastery_score': String(init.mastery_score || ''), 'cmi.student_data.max_time_allowed': String(init.max_time_allowed || ''),
    'cmi.student_data.time_limit_action': String(init.time_limit_action || '')
  };
  var defaults = { 'cmi.core.lesson_location': '', 'cmi.core.lesson_status': 'not attempted', 'cmi.core.score.raw': '', 'cmi.core.score.min': '', 'cmi.core.score.max': '', 'cmi.core.exit': '', 'cmi.core.session_time': '', 'cmi.suspend_data': '', 'cmi.comments': '', 'cmi.student_preference.audio': '0', 'cmi.student_preference.language': '', 'cmi.student_preference.speed': '0', 'cmi.student_preference.text': '0' };
  var objCount = 0, intCount = 0, intObj = {}, intCr = {};
  var state = 'new', lastError = '0', dirty = false, seq = 0;

  // Resume: restore previously committed read/write values (never write-only ones).
  var resume = Array.isArray(init.values) ? init.values : [];
  for (var r = 0; r < resume.length; r++) {
    var pair = resume[r];
    if (!pair || typeof pair[0] !== 'string' || typeof pair[1] !== 'string') continue;
    var rk = pair[0];
    if (rk === 'cmi.core.exit' || rk === 'cmi.core.session_time' || /^cmi\.interactions\./.test(rk)) continue;
    if (setInternal(rk, pair[1]) !== '0') continue;
  }
  dirty = false;

  function parse(k) {
    var m;
    if ((m = /^cmi\.objectives\.(\d{1,3})\.(id|score\.raw|score\.min|score\.max|status|score\._children)$/.exec(k))) return { kind: 'obj', n: Number(m[1]), f: m[2] };
    if ((m = /^cmi\.interactions\.(\d{1,3})\.(id|time|type|weighting|student_response|result|latency)$/.exec(k))) return { kind: 'int', n: Number(m[1]), f: m[2] };
    if ((m = /^cmi\.interactions\.(\d{1,3})\.objectives\.(\d{1,2})\.id$/.exec(k))) return { kind: 'intobj', n: Number(m[1]), j: Number(m[2]) };
    if ((m = /^cmi\.interactions\.(\d{1,3})\.correct_responses\.(\d{1,2})\.pattern$/.exec(k))) return { kind: 'intcr', n: Number(m[1]), j: Number(m[2]) };
    if ((m = /^cmi\.interactions\.(\d{1,3})\.(objectives|correct_responses)\._count$/.exec(k))) return { kind: 'subcount', n: Number(m[1]), f: m[2] };
    return null;
  }

  function getInternal(k) {
    if (k === '') return ['', '201'];
    if (/\._children$/.test(k)) {
      var base = k.slice(0, -10);
      if (/^cmi\.objectives\.\d{1,3}\.score$/.test(base)) return ['raw,min,max', '0'];
      if (CHILDREN[base] !== undefined) return [CHILDREN[base], '0'];
      return ['', FIXED[base] ? '202' : '201'];
    }
    if (k === 'cmi.objectives._count') return [String(objCount), '0'];
    if (k === 'cmi.interactions._count') return [String(intCount), '0'];
    if (/\._count$/.test(k)) {
      var sc = parse(k);
      if (sc && sc.kind === 'subcount') { if (sc.n >= intCount) return ['', '201']; return [String((sc.f === 'objectives' ? intObj : intCr)[sc.n] || 0), '0']; }
      var cb = k.slice(0, -7); return ['', FIXED[cb] || CHILDREN[cb] !== undefined ? '203' : '201'];
    }
    if (Object.prototype.hasOwnProperty.call(ro, k)) return [ro[k], '0'];
    var def = FIXED[k];
    if (def) { if (def[0] === 'w') return ['', '404']; return [Object.prototype.hasOwnProperty.call(vals, k) ? vals[k] : (defaults[k] || ''), '0']; }
    var p = parse(k);
    if (!p) return ['', '201'];
    if (p.kind === 'obj') { if (p.n >= objCount) return ['', '201']; return [vals[k] || (p.f === 'status' ? 'not attempted' : ''), '0']; }
    if (p.kind === 'int' || p.kind === 'intobj' || p.kind === 'intcr') return ['', p.n < intCount ? '404' : '201'];
    return ['', '201'];
  }

  function setInternal(k, v) {
    if (typeof k !== 'string' || k === '') return '201';
    v = v === undefined || v === null ? '' : String(v);
    if (/\._(children|count)$/.test(k)) return '402';
    if (Object.prototype.hasOwnProperty.call(ro, k)) return '403';
    var def = FIXED[k];
    if (def) { if (def[0] === 'r') return '403'; if (!def[1](v)) return '405'; put(k, v); return '0'; }
    var p = parse(k);
    if (!p) return '201';
    if (p.kind === 'obj') {
      if (p.f === 'score._children') return '402';
      if (p.n > objCount || p.n >= MAX_OBJ) return '201';
      if (!OBJ[p.f][1](v)) return '405';
      if (p.n === objCount) objCount++;
      put(k, v); return '0';
    }
    if (p.kind === 'int') {
      if (p.n > intCount || p.n >= MAX_INT) return '201';
      if (!INT[p.f][1](v)) return '405';
      if (p.n === intCount) intCount++;
      put(k, v); return '0';
    }
    if (p.kind === 'intobj' || p.kind === 'intcr') {
      var counts = p.kind === 'intobj' ? intObj : intCr;
      if (p.n > intCount || p.n >= MAX_INT || p.j >= MAX_SUB) return '201';
      var c = counts[p.n] || 0;
      if (p.j > c) return '201';
      if (p.kind === 'intobj' ? !ident(v) : v.length > 255) return '405';
      if (p.n === intCount) intCount++;
      if (p.j === c) counts[p.n] = c + 1;
      put(k, v); return '0';
    }
    return '201';
  }

  function snapshot() { var out = []; for (var i = 0; i < order.length; i++) out.push([order[i], vals[order[i]]]); return out; }
  function emit(type) { seq++; send({ type: type, seq: seq, values: snapshot() }); dirty = false; }

  var api = {
    LMSInitialize: function (arg) {
      if (arg !== '' && arg !== undefined && arg !== null) { lastError = '201'; return 'false'; }
      if (state === 'running') { lastError = '101'; return 'false'; }
      if (state === 'finished') { lastError = '101'; return 'false'; }
      state = 'running'; lastError = '0'; send({ type: 'initialize', seq: ++seq }); return 'true';
    },
    LMSFinish: function (arg) {
      if (arg !== '' && arg !== undefined && arg !== null) { lastError = '201'; return 'false'; }
      if (state !== 'running') { lastError = '301'; return 'false'; }
      emit('finish'); state = 'finished'; lastError = '0'; return 'true';
    },
    LMSGetValue: function (k) {
      if (state !== 'running') { lastError = '301'; return ''; }
      var res = getInternal(typeof k === 'string' ? k : ''); lastError = res[1]; return res[0];
    },
    LMSSetValue: function (k, v) {
      if (state !== 'running') { lastError = '301'; return 'false'; }
      var e = setInternal(k, v); lastError = e; if (e === '0') dirty = true; return e === '0' ? 'true' : 'false';
    },
    LMSCommit: function (arg) {
      if (arg !== '' && arg !== undefined && arg !== null) { lastError = '201'; return 'false'; }
      if (state !== 'running') { lastError = '301'; return 'false'; }
      emit('commit'); lastError = '0'; return 'true';
    },
    LMSGetLastError: function () { return lastError; },
    LMSGetErrorString: function (code) { return ERR[String(code)] || ''; },
    LMSGetDiagnostic: function (code) { var c = code === '' || code === undefined || code === null ? lastError : String(code); return ERR[c] ? c + ': ' + ERR[c] : ''; }
  };
  // Internal hooks (not part of SCORM). Non-enumerable so content enumerating API sees only the standard calls.
  Object.defineProperty(api, '__rrta', { enumerable: false, value: {
    snapshot: snapshot, setInternal: setInternal, getInternal: getInternal,
    value: function (k) { return Object.prototype.hasOwnProperty.call(vals, k) ? vals[k] : Object.prototype.hasOwnProperty.call(ro, k) ? ro[k] : (defaults[k] || ''); },
    isDirty: function () { return dirty; }, state: function () { return state; },
    flush: function (reason) { if (state === 'running' && dirty) { seq++; send({ type: 'commit', seq: seq, reason: reason, values: snapshot() }); dirty = false; } }
  } });
  return api;
}

const CHANNEL = 'rrta-scorm-pilot-v1';

/**
 * Browser shim injected as the first script of the launch document.
 * Provides window.API synchronously and relays commits to the RRTA player via
 * a nonce-checked handshake and a private MessageChannel port.
 */
// Fail closed if a document meant for the opaque-origin sandbox is running with a real origin.
// That happens only when something between the function and the browser has replaced the
// `Content-Security-Policy: sandbox ...` header (for example a host that injects its own CSP)
// and the document was opened outside the sandboxed player iframe. Stopping the parser here
// prevents every later package script from running with access to the Academy origin.
const OPAQUE_GUARD = `if(self.origin!=="null"){try{window.stop()}catch(e){}try{document.documentElement.textContent="RRTA pilot content refused to run: it is not sandboxed. Open it from the Academy secure pilot player."}catch(e){}return}`;

export function buildShim({ nonce, initial, opaque = true }) {
  const cfg = JSON.stringify({ nonce, initial, channel: CHANNEL }).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
  return `(function(){"use strict";${opaque ? OPAQUE_GUARD : ''}var CFG=${cfg};var RT=(${scorm12Runtime.toString()});
var port=null,queue=[],parentWin=window.parent;
function post(m){m.channel=CFG.channel;m.nonce=CFG.nonce;if(port){try{port.postMessage(m)}catch(e){}}else if(queue.length<200)queue.push(m)}
var api=RT(CFG.initial,post);
try{Object.defineProperty(window,"API",{value:api,writable:false,configurable:false})}catch(e){window.API=api}
window.addEventListener("message",function(ev){
 var d=ev.data;
 if(ev.source===parentWin&&!port&&d&&typeof d==="object"&&d.type==="rrta-scorm-port"&&d.channel===CFG.channel&&d.nonce===CFG.nonce&&ev.ports&&ev.ports.length===1){
  port=ev.ports[0];port.onmessage=function(e){var a=e.data;if(a&&a.type==="ack"&&typeof a.seq==="number"){try{document.documentElement.setAttribute("data-rrta-last-ack",String(a.seq))}catch(x){}}};
  var q=queue;queue=[];for(var i=0;i<q.length;i++)port.postMessage(q[i]);return;
 }
 // Runtime CSP reports relayed from nested package frames (origin only, never full URLs).
 if(d&&typeof d==="object"&&d.type==="rrta-scorm-csp"&&d.channel===CFG.channel&&ev.source&&ev.source!==window){var ok=false;for(var j=0;j<window.frames.length;j++)if(window.frames[j]===ev.source)ok=true;if(ok)post({type:"csp",blocked:String(d.blocked||"").slice(0,200),directive:String(d.directive||"").slice(0,60)})}
});
document.addEventListener("securitypolicyviolation",function(e){var b=String(e.blockedURI||"");var o=b;try{o=new URL(b).origin}catch(x){}post({type:"csp",blocked:o.slice(0,200),directive:String(e.effectiveDirective||e.violatedDirective||"").slice(0,60)})});
window.addEventListener("pagehide",function(){api.__rrta.flush("pagehide")});
document.addEventListener("visibilitychange",function(){if(document.visibilityState==="hidden")api.__rrta.flush("hidden")});
try{parentWin.postMessage({type:"rrta-scorm-hello",channel:CFG.channel,nonce:CFG.nonce},"*")}catch(e){}
})();`;
}

/** Tiny reporter for non-launch HTML documents: relays CSP violations (origin only) to the launch document. */
export function buildReporter({ opaque = true } = {}) {
  return `(function(){${opaque ? OPAQUE_GUARD : ''}document.addEventListener("securitypolicyviolation",function(e){var b=String(e.blockedURI||"");try{b=new URL(b).origin}catch(x){}try{window.parent.postMessage({type:"rrta-scorm-csp",channel:"${CHANNEL}",blocked:b.slice(0,200),directive:String(e.effectiveDirective||"").slice(0,60)},"*")}catch(x){}})})();`;
}

export const BRIDGE_CHANNEL = CHANNEL;

// ---------- server-side helpers ----------

/** Re-validate a committed snapshot by replaying it through the runtime. */
export function validateSnapshot(values, init = {}) {
  if (!Array.isArray(values) || values.length > 4000) return { ok: false, error: 'Too many CMI values.' };
  const api = scorm12Runtime({ ...init, values: [] });
  api.LMSInitialize('');
  for (const pair of values) {
    if (!Array.isArray(pair) || pair.length !== 2 || typeof pair[0] !== 'string' || typeof pair[1] !== 'string' || pair[0].length > 120 || pair[1].length > 4096) return { ok: false, error: 'Malformed CMI value.' };
    const code = api.__rrta.setInternal(pair[0], pair[1]);
    if (code !== '0') return { ok: false, error: `Rejected ${pair[0].slice(0, 80)} (SCORM error ${code}).`, key: pair[0], code };
  }
  return { ok: true, values: api.__rrta.snapshot(), get: k => api.__rrta.value(k) };
}

const toCs = t => { const m = /^(\d{2,4}):(\d{2}):(\d{2})(?:\.(\d{1,2}))?$/.exec(t || ''); if (!m) return 0; return ((+m[1] * 60 + +m[2]) * 60 + +m[3]) * 100 + Number((m[4] || '0').padEnd(2, '0')); };
const fromCs = cs => { cs = Math.min(cs, 9999 * 360000 + 359999); const h = Math.floor(cs / 360000), m = Math.floor(cs / 6000) % 60, s = Math.floor(cs / 100) % 60, c = cs % 100; return `${String(h).padStart(4, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${String(c).padStart(2, '0')}`; };
export function addTimespan(total, session) { return fromCs(toCs(total) + toCs(session)); }

/**
 * LMS-side finalisation on LMSFinish (SCORM 1.2 RTE 3.4):
 *  - no status set -> "completed"
 *  - credit + mastery score + numeric raw score -> passed/failed
 *  - session_time added to total_time
 */
export function finaliseAttempt({ get, totalTime, masteryScore, credit }) {
  let status = get('cmi.core.lesson_status');
  if (status === 'not attempted' || !status) status = 'completed';
  const raw = get('cmi.core.score.raw');
  if (credit !== 'no-credit' && masteryScore !== '' && masteryScore != null && raw !== '' && Number.isFinite(Number(raw))) {
    status = Number(raw) >= Number(masteryScore) ? 'passed' : 'failed';
  }
  return { lesson_status: status, total_time: addTimespan(totalTime, get('cmi.core.session_time')) };
}
