/* RRTA Academy SCORM pilot message bridge (player page side).
 *
 * The package runs in a sandboxed iframe with an opaque origin. Its injected
 * SCORM API sends one "hello" to window.parent; this bridge accepts it only if
 *   - event.source is exactly the player iframe's window,
 *   - event.origin is the expected sandbox origin ("null" for opaque origins),
 *   - the message has the pilot channel name and this session's random nonce.
 * It then hands the frame a private MessageChannel port. Every later message on
 * that port is schema-checked (type, sequence, CMI key pattern, sizes) before it
 * is forwarded to the server, which re-validates it again. Anything else is
 * counted and dropped. The bridge never sends tokens, user data or URLs into the
 * frame: only the nonce echo, the port and acknowledgements.
 */
(function (global) {
  'use strict';
  var CHANNEL = 'rrta-scorm-pilot-v1';
  var KEY = /^cmi\.[a-z0-9_.]{1,110}$/;
  var TYPES = { initialize: 1, commit: 1, finish: 1, csp: 1 };
  var MAX_VALUES = 4000, MAX_VALUE_LEN = 4096, MAX_BYTES = 512 * 1024;

  function isPlainObject(d) {
    if (!d || typeof d !== 'object' || Array.isArray(d)) return false;
    var p = Object.getPrototypeOf(d);
    return p === Object.prototype || p === null;
  }

  function validateHello(ev, expected) {
    if (!ev || ev.source !== expected.source) return { ok: false, reason: 'unexpected_source' };
    if (ev.origin !== expected.origin) return { ok: false, reason: 'unexpected_origin' };
    var d = ev.data;
    if (!isPlainObject(d) || d.type !== 'rrta-scorm-hello' || d.channel !== CHANNEL) return { ok: false, reason: 'not_a_handshake' };
    if (typeof d.nonce !== 'string' || d.nonce.length < 16 || d.nonce !== expected.nonce) return { ok: false, reason: 'bad_nonce' };
    if (ev.ports && ev.ports.length) return { ok: false, reason: 'unexpected_ports' };
    return { ok: true };
  }

  function validatePortMessage(d, nonce) {
    if (!isPlainObject(d)) return { ok: false, reason: 'not_an_object' };
    if (d.channel !== CHANNEL || d.nonce !== nonce) return { ok: false, reason: 'bad_nonce' };
    if (!Object.prototype.hasOwnProperty.call(TYPES, d.type)) return { ok: false, reason: 'unknown_type' };
    if (d.type !== 'csp' && (typeof d.seq !== 'number' || d.seq !== Math.floor(d.seq) || d.seq < 1 || d.seq > 1e7)) return { ok: false, reason: 'bad_seq' };
    if (d.type === 'csp' && d.seq !== undefined) return { ok: false, reason: 'bad_seq' };
    var allowed = { type: 1, seq: 1, channel: 1, nonce: 1, values: 1, reason: 1, blocked: 1, directive: 1 };
    for (var k in d) if (Object.prototype.hasOwnProperty.call(d, k) && !allowed[k]) return { ok: false, reason: 'unexpected_field' };
    if (d.reason !== undefined && (typeof d.reason !== 'string' || d.reason.length > 20)) return { ok: false, reason: 'bad_reason' };
    if (d.type === 'csp') {
      if (typeof d.blocked !== 'string' || d.blocked.length > 200 || typeof d.directive !== 'string' || d.directive.length > 60) return { ok: false, reason: 'bad_csp' };
      return { ok: true };
    }
    if (d.type === 'initialize') return d.values === undefined ? { ok: true } : { ok: false, reason: 'unexpected_values' };
    var v = d.values;
    if (!Array.isArray(v) || v.length > MAX_VALUES) return { ok: false, reason: 'bad_values' };
    var bytes = 0;
    for (var i = 0; i < v.length; i++) {
      var p = v[i];
      if (!Array.isArray(p) || p.length !== 2 || typeof p[0] !== 'string' || typeof p[1] !== 'string') return { ok: false, reason: 'bad_pair' };
      if (!KEY.test(p[0]) || p[1].length > MAX_VALUE_LEN) return { ok: false, reason: 'bad_pair' };
      bytes += p[0].length + p[1].length;
      if (bytes > MAX_BYTES) return { ok: false, reason: 'too_large' };
    }
    return { ok: true };
  }

  /**
   * opts: { frame, nonce, expectedOrigin, onMessage(msg) => Promise<{ok}>, onConnect?, onReject?(reason), onError?(err), win? }
   */
  function createPilotBridge(opts) {
    var win = opts.win || global;
    var port = null, rejected = 0, accepted = 0, handshakes = 0, chain = Promise.resolve(), destroyed = false;
    function reject(reason) { rejected++; if (opts.onReject) try { opts.onReject(reason); } catch (e) {} }
    function onPortMessage(e) {
      if (destroyed) return;
      var d = e.data, check = validatePortMessage(d, opts.nonce);
      if (!check.ok) return reject(check.reason);
      accepted++;
      var p = port;
      chain = chain.then(function () { return opts.onMessage(d); }).then(function (r) {
        if (d.seq !== undefined) try { p.postMessage({ type: 'ack', seq: d.seq, ok: !!(r && r.ok) }); } catch (x) {}
      }, function (err) {
        if (d.seq !== undefined) try { p.postMessage({ type: 'ack', seq: d.seq, ok: false }); } catch (x) {}
        if (opts.onError) opts.onError(err);
      });
    }
    function onWindowMessage(ev) {
      if (destroyed) return;
      var frameWin = opts.frame && opts.frame.contentWindow;
      var check = validateHello(ev, { source: frameWin, origin: opts.expectedOrigin, nonce: opts.nonce });
      if (!check.ok) return reject(check.reason);
      if (++handshakes > 50) return reject('too_many_handshakes');
      if (port) { try { port.close(); } catch (e) {} }
      var ch = new MessageChannel();
      port = ch.port1;
      port.onmessage = onPortMessage;
      // An opaque origin cannot be named as a targetOrigin, so "*" is used only in that mode;
      // the message carries nothing but the nonce echo and the port.
      ev.source.postMessage({ type: 'rrta-scorm-port', channel: CHANNEL, nonce: opts.nonce }, opts.expectedOrigin === 'null' ? '*' : opts.expectedOrigin, [ch.port2]);
      if (opts.onConnect) opts.onConnect();
    }
    win.addEventListener('message', onWindowMessage);
    return {
      destroy: function () { destroyed = true; win.removeEventListener('message', onWindowMessage); if (port) try { port.close(); } catch (e) {} port = null; },
      stats: function () { return { connected: !!port, accepted: accepted, rejected: rejected, handshakes: handshakes }; },
      idle: function () { return chain; }
    };
  }

  var api = { CHANNEL: CHANNEL, createPilotBridge: createPilotBridge, validateHello: validateHello, validatePortMessage: validatePortMessage };
  if (typeof module === 'object' && module.exports) module.exports = api;
  global.RRTAScormBridge = api;
})(typeof window !== 'undefined' ? window : globalThis);
