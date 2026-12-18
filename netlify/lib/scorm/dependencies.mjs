// Static dependency classification for SCORM packages.
//
// The validator lists every host *mentioned* in a package. A mention is not a
// network dependency: licence headers (e.g. "FileSaver.js - eligrey.com"),
// @see/@author comments and documentation links are never fetched. This module
// separates:
//   runtime   - the host appears in a loading context outside comments
//               (script/iframe/img/link/media src, CSS url()/@import, fetch, XHR,
//               WebSocket, src/href/location assignment, window.open, form action,
//               or a string constant that is later used in one of those contexts)
//   possible  - the host appears in a string literal / config value whose use
//               cannot be determined statically
//   reference - the host appears only in comments, licence headers or plain
//               <a href> links (navigation the learner would have to click)
// Nothing is executed or fetched. Classification is advisory only: hosts are
// never approved automatically, and only the pilot player's runtime CSP reports
// prove what a package actually tries to contact.

const NAMESPACE_HOSTS = new Set(['www.w3.org', 'www.imsproject.org', 'www.imsglobal.org', 'www.adlnet.org', 'ltsc.ieee.org', 'www.adlnet.gov', 'purl.org', 'ns.adobe.com', 'schemas.microsoft.com', 'www.xml.com', 'schemas.xmlsoap.org', 'schemas.openxmlformats.org']);
const URL_RE = /(\b(?:https?|wss?):)?\/\/([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+)(?::(\d{1,5}))?(?=[/"'?#\s)\\,;<>]|$)/gi;
const LICENCE_WORDS = /@licen[cs]e|licen[cs]ed|copyright|\(c\)|©|\bmit\b|\bbsd\b|apache|@author|@see|@link|@preserve|released under|all rights reserved|https?:\/\/[^\s]*licen[cs]e/i;
const LOAD_CALL = /(?:\bfetch|\.open|\bimportScripts|\bWebSocket|\bEventSource|\bsendBeacon|\.ajax|\$\.get|\$\.post|\$\.getJSON|\$\.getScript|axios(?:\.[a-z]+)?|\.load|\.replace|\.assign|\bwindow\.open|\bopen)\s*\(\s*$/;
const LOAD_ASSIGN = /(?:\.(?:src|href|action|data|srcset|poster)|\blocation(?:\.href)?|\.setAttribute\(\s*["'](?:src|href|action|data)["']\s*,)\s*=?\s*$/;
const DECL = /(?:\b(?:var|let|const)\s+|[{,]\s*|\bthis\.|\b)([A-Za-z_$][\w$]*)\s*[:=]\s*$/;

const EMPTY = () => ({ runtime: 0, possible: 0, navigation: 0, comment: 0, licence: 0 });

function* urls(text) {
  URL_RE.lastIndex = 0;
  for (const m of text.matchAll(URL_RE)) {
    const scheme = (m[1] || '').replace(':', '').toLowerCase();
    // Bare "//" must be preceded by a quote, "(", "=" or whitespace to be a protocol-relative URL (not a JS comment).
    if (!scheme) { const prev = text[m.index - 1]; if (!prev || !/["'(=\s]/.test(prev)) continue; }
    const host = m[2].toLowerCase();
    if (NAMESPACE_HOSTS.has(host) || /(^|\.)(example|invalid|localhost|test|local)$/.test(host)) continue;
    if (/^\d+(\.\d+){3}$/.test(host) === false && /\.\d+$/.test(host)) continue; // version numbers like 1.2.3
    yield { index: m.index, end: m.index + m[0].length, scheme: scheme || 'relative', host, port: m[3] || '' };
  }
}

function originOf(u) {
  const secure = u.scheme === 'https' || u.scheme === 'wss' || u.scheme === 'relative';
  const scheme = u.scheme === 'wss' ? 'wss' : u.scheme === 'ws' ? 'ws' : secure ? 'https' : 'http';
  return { origin: `${scheme}://${u.host}${u.port ? ':' + u.port : ''}`, insecure: !secure, protocol_relative: u.scheme === 'relative' };
}

/**
 * Split JavaScript into code / comment / string spans with a small tokenizer.
 * Regex literals are approximated; this is advisory analysis, not a parser.
 */
export function jsSpans(src) {
  const spans = []; let i = 0, start = 0; const n = src.length;
  const push = (type, a, b) => { if (b > a) spans.push({ type, start: a, end: b, text: src.slice(a, b) }); };
  let lastSignificant = '';
  while (i < n) {
    const c = src[i], d = src[i + 1];
    if (c === '/' && d === '/') { push('code', start, i); const e = src.indexOf('\n', i); const end = e < 0 ? n : e; push('comment', i, end); i = start = end; continue; }
    if (c === '/' && d === '*') { push('code', start, i); const e = src.indexOf('*/', i + 2); const end = e < 0 ? n : e + 2; push('comment', i, end); i = start = end; continue; }
    if (c === '"' || c === "'" || c === '`') {
      push('code', start, i); let j = i + 1;
      while (j < n && src[j] !== c) { if (src[j] === '\\') j++; else if (c !== '`' && src[j] === '\n') break; j++; }
      push('string', i, Math.min(j + 1, n)); i = start = Math.min(j + 1, n); lastSignificant = 'x'; continue;
    }
    if (c === '/' && /[(,=:[!&|?{};+\-*%<>~^]$|^$/.test(lastSignificant)) {
      // Probable regex literal: skip to the closing slash.
      let j = i + 1, inClass = false;
      while (j < n && src[j] !== '\n') { if (src[j] === '\\') { j += 2; continue; } if (src[j] === '[') inClass = true; else if (src[j] === ']') inClass = false; else if (src[j] === '/' && !inClass) break; j++; }
      if (src[j] === '/') { i = j + 1; lastSignificant = 'x'; continue; }
    }
    if (!/\s/.test(c)) lastSignificant = c;
    i++;
  }
  push('code', start, n);
  return spans;
}

function classifyJs(src, file, add) {
  const spans = jsSpans(src);
  const codeOnly = spans.filter(s => s.type !== 'comment').map(s => s.type === 'string' ? '""' : s.text).join('');
  const loadedIdents = new Set();
  for (const m of codeOnly.matchAll(/(?:\.(?:src|href|action|data)|\blocation(?:\.href)?)\s*=\s*([A-Za-z_$][\w$.]*)|(?:\bfetch|\.open|\bimportScripts|\bWebSocket|\bEventSource|\bwindow\.open|\.replace|\.assign|\$\.ajax|\$\.get|\$\.getJSON|axios(?:\.[a-z]+)?)\s*\(\s*(?:["'][A-Z]+["']\s*,\s*)?([A-Za-z_$][\w$.]*)/g)) {
    const id = (m[1] || m[2]).split('.').pop(); if (id) loadedIdents.add(id);
  }
  for (let k = 0; k < spans.length; k++) {
    const s = spans[k];
    if (s.type === 'code') continue;
    for (const u of urls(s.text)) {
      if (s.type === 'comment') { add(u, LICENCE_WORDS.test(s.text) ? 'licence' : 'comment', file, s.text); continue; }
      // Preceding code (up to ~120 chars, comments removed) decides the context.
      let before = '';
      for (let b = k - 1; b >= 0 && before.length < 160; b--) { if (spans[b].type === 'comment') continue; before = (spans[b].type === 'string' ? '""' : spans[b].text) + before; }
      before = before.slice(-160);
      if (LOAD_CALL.test(before) || LOAD_ASSIGN.test(before) || /(?:\bfetch|\.open)\s*\(\s*""\s*,\s*$/.test(before)) { add(u, 'runtime', file, s.text); continue; }
      const decl = DECL.exec(before);
      if (decl && loadedIdents.has(decl[1])) { add(u, 'runtime', file, s.text); continue; }
      add(u, 'possible', file, s.text);
    }
  }
}

function classifyCss(src, file, add) {
  const comments = [];
  const stripped = src.replace(/\/\*[\s\S]*?(?:\*\/|$)/g, m => { comments.push(m); return ' '.repeat(m.length); });
  for (const c of comments) for (const u of urls(c)) add(u, LICENCE_WORDS.test(c) ? 'licence' : 'comment', file, c);
  for (const m of stripped.matchAll(/url\(\s*(["']?)([^"')]+)\1\s*\)|@import\s+(["'])([^"']+)\3/gi)) {
    for (const u of urls(' ' + (m[2] || m[4]))) add(u, 'runtime', file, m[0]);
  }
}

const LOAD_TAGS = { script: ['src'], img: ['src', 'srcset'], iframe: ['src'], frame: ['src'], video: ['src', 'poster'], audio: ['src'], source: ['src', 'srcset'], track: ['src'], embed: ['src'], object: ['data'], form: ['action'], input: ['src'], image: ['href', 'xlink:href'], use: ['href', 'xlink:href'] };

function classifyHtml(src, file, add) {
  const comments = [];
  let html = src.replace(/<!--[\s\S]*?(?:-->|$)/g, m => { comments.push(m); return ' '.repeat(m.length); });
  for (const c of comments) for (const u of urls(c)) add(u, LICENCE_WORDS.test(c) ? 'licence' : 'comment', file, c);
  // Inline scripts and styles are analysed with their own rules, then blanked.
  html = html.replace(/(<script\b[^>]*>)([\s\S]*?)(<\/script\s*>)/gi, (m, a, body, z) => { classifyJs(body, file, add); return a + ' '.repeat(body.length) + z; });
  html = html.replace(/(<style\b[^>]*>)([\s\S]*?)(<\/style\s*>)/gi, (m, a, body, z) => { classifyCss(body, file, add); return a + ' '.repeat(body.length) + z; });
  for (const tag of html.matchAll(/<([a-z][a-z0-9:-]*)\b([^>]*)>/gi)) {
    const name = tag[1].toLowerCase(); const attrs = tag[2];
    for (const a of attrs.matchAll(/([a-z_:][\w:.-]*)\s*=\s*("([^"]*)"|'([^']*)'|([^\s>]+))/gi)) {
      const an = a[1].toLowerCase(); const val = a[3] ?? a[4] ?? a[5] ?? '';
      let kind;
      if (an.startsWith('on')) { classifyJs(val, file, add); continue; }
      if (an === 'style') { classifyCss(val, file, add); continue; }
      if ((LOAD_TAGS[name] || []).includes(an)) kind = 'runtime';
      else if (name === 'link' && an === 'href') kind = /\brel\s*=\s*["']?(?:stylesheet|preload|modulepreload|icon|prefetch|manifest|import)/i.test(attrs) ? 'runtime' : 'reference';
      else if (name === 'meta' && an === 'content' && /http-equiv\s*=\s*["']?refresh/i.test(attrs)) kind = 'runtime';
      else if ((name === 'a' || name === 'area') && an === 'href') kind = 'navigation';
      else if (an === 'href' || an === 'src' || an === 'data' || an === 'action' || an === 'cite' || an === 'content') kind = 'possible';
      else kind = 'possible';
      for (const u of urls(' ' + val)) add(u, kind === 'reference' ? 'navigation' : kind, file, tag[0]);
    }
  }
  // Remaining free text (headings, paragraphs) that mentions a URL is a reference only.
  const text = html.replace(/<[^>]*>/g, m => ' '.repeat(m.length));
  for (const u of urls(text)) add(u, 'comment', file, text.slice(Math.max(0, u.index - 40), u.end + 20));
}

function classifyData(src, file, add) {
  for (const u of urls(src)) add(u, 'possible', file, src.slice(Math.max(0, u.index - 40), u.end + 20));
}

/**
 * files: [{ name, text }] (text files only, manifest/XSD excluded by the caller).
 * Returns { origins: [...], summary } with per-origin evidence.
 */
export function classifyDependencies(files) {
  const map = new Map();
  const add = (u, kind, file, context) => {
    const o = originOf(u);
    let rec = map.get(o.origin);
    if (!rec) { rec = { origin: o.origin, host: u.host, insecure: o.insecure, protocol_relative: false, counts: EMPTY(), evidence: [] }; map.set(o.origin, rec); }
    rec.protocol_relative ||= o.protocol_relative;
    rec.counts[kind] = (rec.counts[kind] || 0) + 1;
    if (rec.evidence.length < 6 && !rec.evidence.some(e => e.file === file && e.kind === kind)) {
      rec.evidence.push({ file: file.slice(0, 160), kind, excerpt: String(context).replace(/\s+/g, ' ').trim().slice(0, 140) });
    }
  };
  for (const f of files) {
    const name = f.name.toLowerCase();
    if (/\.(?:html?|xhtml)$/.test(name)) classifyHtml(f.text, f.name, add);
    else if (/\.(?:m?js)$/.test(name)) classifyJs(f.text, f.name, add);
    else if (/\.css$/.test(name)) classifyCss(f.text, f.name, add);
    else if (/\.(?:json|txt|svg|xml)$/.test(name) && !/\.xsd$/.test(name)) classifyData(f.text, f.name, add);
  }
  const origins = [...map.values()].map(r => {
    const c = r.counts;
    const classification = c.runtime > 0 ? 'runtime' : c.possible > 0 ? 'possible' : 'reference';
    return { ...r, classification };
  }).sort((a, b) => ['runtime', 'possible', 'reference'].indexOf(a.classification) - ['runtime', 'possible', 'reference'].indexOf(b.classification) || a.origin.localeCompare(b.origin));
  const summary = {
    runtime: origins.filter(o => o.classification === 'runtime').map(o => o.origin),
    possible: origins.filter(o => o.classification === 'possible').map(o => o.origin),
    reference_only: origins.filter(o => o.classification === 'reference').map(o => o.origin),
    insecure: origins.filter(o => o.insecure && o.classification !== 'reference').map(o => o.origin)
  };
  return { version: 1, origins: origins.slice(0, 80), summary, note: 'Static, advisory classification. Hosts are never approved automatically; pilot CSP reports show what the package actually tries to load.' };
}
