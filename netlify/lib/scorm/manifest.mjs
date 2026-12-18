// SCORM 1.2 manifest and package analysis. Static text inspection only:
// nothing from the package is executed, fetched or rendered.
import { ZipValidationError, parseZip, readEntry, LIMITS } from './zip.mjs';
import { classifyDependencies } from './dependencies.mjs';

const fail = (code, message, detail) => { throw new ZipValidationError(code, message, detail); };
const MAX_MANIFEST_BYTES = 1024 * 1024;
const MAX_XML_NODES = 20000;

const PREDEFINED = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
function decodeEntities(text) {
  return text.replace(/&(#x[0-9a-fA-F]{1,6}|#[0-9]{1,7}|[A-Za-z]+);/g, (m, ref) => {
    if (ref[0] === '#') {
      const cp = ref[1] === 'x' ? parseInt(ref.slice(2), 16) : parseInt(ref.slice(1), 10);
      if (!Number.isFinite(cp) || cp > 0x10ffff || cp === 0) fail('unsafe_manifest', 'Manifest contains an invalid character reference.');
      return String.fromCodePoint(cp);
    }
    if (!Object.hasOwn(PREDEFINED, ref)) fail('unsafe_manifest', 'Manifest uses an undefined XML entity.');
    return PREDEFINED[ref];
  });
}

/**
 * Minimal non-validating XML parser. DTDs, entity declarations and processing
 * instructions other than the XML declaration are rejected, so there is no
 * entity expansion and no external resource resolution.
 */
export function parseXml(xml) {
  if (xml.length > MAX_MANIFEST_BYTES) fail('manifest_too_large', 'Manifest is larger than 1 MiB.');
  if (/<!DOCTYPE|<!ENTITY|<!ELEMENT|<!ATTLIST/i.test(xml)) fail('unsafe_manifest', 'Manifest contains a DTD or entity declaration, which is not allowed.');
  let s = xml.replace(/^﻿/, '');
  s = s.replace(/^\s*<\?xml\s[^?]*\?>/, '');
  const root = { name: '#root', attrs: {}, children: [], text: '' };
  const stack = [root];
  let i = 0, nodes = 0;
  const tagRe = /<\/?([A-Za-z_][\w.\-]*(?::[A-Za-z_][\w.\-]*)?)((?:\s+[A-Za-z_][\w.\-]*(?::[A-Za-z_][\w.\-]*)?\s*=\s*(?:"[^"<]*"|'[^'<]*'))*)\s*(\/?)>/y;
  while (i < s.length) {
    const lt = s.indexOf('<', i);
    const textEnd = lt === -1 ? s.length : lt;
    if (textEnd > i) stack[stack.length - 1].text += decodeEntities(s.slice(i, textEnd));
    if (lt === -1) break;
    if (s.startsWith('<!--', lt)) { const end = s.indexOf('-->', lt + 4); if (end < 0) fail('invalid_manifest', 'Invalid manifest XML (unterminated comment).'); i = end + 3; continue; }
    if (s.startsWith('<![CDATA[', lt)) { const end = s.indexOf(']]>', lt + 9); if (end < 0) fail('invalid_manifest', 'Invalid manifest XML (unterminated CDATA).'); stack[stack.length - 1].text += s.slice(lt + 9, end); i = end + 3; continue; }
    if (s.startsWith('<?', lt) || s.startsWith('<!', lt)) fail('unsafe_manifest', 'Manifest contains an unsupported XML declaration or instruction.');
    tagRe.lastIndex = lt;
    const m = tagRe.exec(s);
    if (!m) fail('invalid_manifest', 'Invalid manifest XML.');
    const closing = s[lt + 1] === '/';
    const qname = m[1];
    if (closing) {
      if (m[2] || m[3]) fail('invalid_manifest', 'Invalid manifest XML.');
      const open = stack.pop();
      if (!open || open === root || open.name !== qname) fail('invalid_manifest', 'Invalid manifest XML (mismatched tags).');
    } else {
      if (++nodes > MAX_XML_NODES) fail('manifest_too_large', 'Manifest has too many elements.');
      const attrs = {};
      for (const a of m[2].matchAll(/([A-Za-z_][\w.\-]*(?::[A-Za-z_][\w.\-]*)?)\s*=\s*("([^"]*)"|'([^']*)')/g)) {
        if (Object.hasOwn(attrs, a[1])) fail('invalid_manifest', 'Invalid manifest XML (duplicate attribute).');
        attrs[a[1]] = decodeEntities(a[3] ?? a[4] ?? '');
      }
      const el = { name: qname, local: qname.includes(':') ? qname.split(':')[1] : qname, attrs, children: [], text: '' };
      stack[stack.length - 1].children.push(el);
      if (!m[3]) stack.push(el);
    }
    i = tagRe.lastIndex;
  }
  if (stack.length !== 1) fail('invalid_manifest', 'Invalid manifest XML (unclosed elements).');
  const elements = root.children.filter(c => c.name !== '#text');
  if (elements.length !== 1) fail('invalid_manifest', 'Manifest must have exactly one root element.');
  return elements[0];
}

const kids = (el, local) => el.children.filter(c => c.local === local);
const kid = (el, local) => kids(el, local)[0];
const attrLocal = (el, local) => { for (const [k, v] of Object.entries(el.attrs)) if ((k.includes(':') ? k.split(':')[1] : k).toLowerCase() === local.toLowerCase()) return v; return undefined; };
function* walk(el) { yield el; for (const c of el.children) yield* walk(c); }

function safeDecode(p) {
  try { return decodeURIComponent(p); } catch { fail('unsafe_launch', 'Launch path contains invalid percent-encoding.'); }
}

/** Split an href into a package-relative path and its query/fragment. */
export function splitHref(href) {
  const hashAt = href.indexOf('#');
  const beforeHash = hashAt >= 0 ? href.slice(0, hashAt) : href;
  const fragment = hashAt >= 0 ? href.slice(hashAt + 1) : '';
  const qAt = beforeHash.indexOf('?');
  return { path: qAt >= 0 ? beforeHash.slice(0, qAt) : beforeHash, query: qAt >= 0 ? beforeHash.slice(qAt + 1) : '', fragment };
}

function joinBase(base, href) {
  if (!base) return href;
  return base.replace(/\/?$/, '/') + href;
}

/** Normalise a relative path (resolving "./") and reject anything escaping the package root. */
export function normaliseLaunchPath(rawPath) {
  if (/^[a-z][a-z0-9+.\-]*:/i.test(rawPath) || rawPath.startsWith('//')) fail('remote_launch', 'The manifest launch resource is an external URL. SCORM 1.2 packages must launch a file inside the ZIP.');
  if (rawPath.startsWith('/') || rawPath.includes('\\')) fail('unsafe_launch', 'Launch resource path is absolute or uses backslashes.');
  const decoded = safeDecode(rawPath);
  if (/[\u0000-\u001f]/.test(decoded)) fail('unsafe_launch', 'Launch resource path contains control characters.');
  const out = [];
  for (const seg of decoded.split('/')) {
    if (seg === '' || seg === '.') continue;
    if (seg === '..') fail('unsafe_launch', 'Launch resource path escapes the package root.');
    out.push(seg);
  }
  if (!out.length) fail('unsafe_launch', 'Launch resource path is empty.');
  return out.join('/');
}

/** Combine resource href query with the item "parameters" attribute (IMS CP / SCORM 1.2 rules). */
export function applyParameters(query, fragment, parameters) {
  let q = query, f = fragment;
  let p = (parameters || '').trim();
  if (p) {
    if (p.startsWith('#')) { if (!f) f = p.slice(1); }
    else {
      p = p.replace(/^[?&]+/, '');
      const hash = p.indexOf('#');
      const pq = hash >= 0 ? p.slice(0, hash) : p;
      if (hash >= 0 && !f) f = p.slice(hash + 1);
      if (pq) q = q ? q + '&' + pq : pq;
    }
  }
  return { query: q, fragment: f };
}

const TEXT_EXT = /\.(?:html?|xhtml|js|mjs|json|xml|css|txt|svg)$/i;
const URL_RE = /\b(?:https?:)?\/\/([a-z0-9](?:[a-z0-9\-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9\-]{0,61}[a-z0-9])?)+)(?::\d{1,5})?(?=[\/"'?#\s)\\]|$)/gi;
// Hosts that only appear as XML namespaces / schema identifiers, never fetched.
const NAMESPACE_HOSTS = new Set(['www.w3.org', 'www.imsproject.org', 'www.imsglobal.org', 'www.adlnet.org', 'ltsc.ieee.org', 'www.adlnet.gov', 'purl.org', 'ns.adobe.com', 'schemas.microsoft.com', 'www.xml.com']);
const utf8Lenient = new TextDecoder('utf-8');

function scanText(text) {
  const hosts = new Set();
  for (const m of text.matchAll(URL_RE)) {
    const h = m[1].toLowerCase();
    if (!NAMESPACE_HOSTS.has(h) && !/(^|\.)(example|invalid|localhost|test)$/.test(h)) hosts.add(h);
  }
  return {
    hosts,
    scorm12: /\bLMSInitialize\b|\bLMSSetValue\b|\bcmi\.core\./.test(text),
    scorm2004: /\bAPI_1484_11\b|\bcmi\.completion_status\b/.test(text),
    findsApi: /\bfindAPI\b|window\.(?:parent|top|opener)\.API\b|\bAPI\s*=\s*\w*\.API\b/.test(text) || /["']API["']/.test(text),
    // Frames or navigates somewhere (combined with remote hosts in the launch folder => remote wrapper).
    navigates: /<i?frame\b/i.test(text) || /\blocation(?:\.href)?\s*=[^=]|\blocation\.(?:replace|assign)\(|\bwindow\.open\(|\.src\s*=[^=]/.test(text),
    learnerData: /cmi\.core\.student_(?:name|id)\b/.test(text)
  };
}

function paramNames(query) {
  if (!query) return [];
  const names = new Set();
  for (const part of query.split('&')) {
    const k = part.split('=')[0];
    if (!k) continue;
    let name; try { name = decodeURIComponent(k.replace(/\+/g, ' ')); } catch { name = k; }
    names.add(name.slice(0, 64));
  }
  return [...names].slice(0, 30);
}

/**
 * Validate a SCORM 1.2 package from its ZIP bytes.
 * Returns { zip, files: [{name, size}], report } without executing anything.
 */
export function analysePackage(input, limits = LIMITS) {
  const zip = parseZip(input, limits);
  const files = zip.entries.filter(e => !e.dir);
  const byName = new Map(files.map(e => [e.name, e]));
  const manifestEntry = byName.get('imsmanifest.xml');
  if (!manifestEntry) {
    const nested = files.find(e => /(^|\/)imsmanifest\.xml$/i.test(e.name));
    fail('missing_manifest', nested
      ? `imsmanifest.xml is inside a sub-folder (${nested.name.slice(0, 120)}). Re-zip the package so imsmanifest.xml is at the ZIP root.`
      : 'Missing imsmanifest.xml at the ZIP root.');
  }
  if (manifestEntry.uncompressedSize > MAX_MANIFEST_BYTES) fail('manifest_too_large', 'Manifest is larger than 1 MiB.');
  let xml;
  try { xml = new TextDecoder('utf-8', { fatal: true }).decode(readEntry(zip, manifestEntry)); }
  catch (err) { if (err instanceof ZipValidationError) throw err; fail('invalid_manifest', 'Manifest is not valid UTF-8 text.'); }
  const root = parseXml(xml);
  if (root.local !== 'manifest') fail('invalid_manifest', 'Root element is not <manifest>; this is not a SCORM manifest.');

  const metadata = kid(root, 'metadata');
  const schema = metadata && kid(metadata, 'schema')?.text.trim();
  const schemaVersion = metadata && kid(metadata, 'schemaversion')?.text.trim();
  const ns = Object.values(root.attrs).join(' ');
  const looks2004 = /2004|CAM\s*1\.3/i.test(schemaVersion || '') || /adlcp_v1p3|imscp_v1p1/.test(ns) && !/adlcp_rootv1p2/.test(ns);
  if (looks2004) fail('unsupported_version', `This package declares SCORM ${schemaVersion || '2004'}. The Academy staging validator supports SCORM 1.2 only; ask the supplier for a SCORM 1.2 export.`);
  const warnings = [];
  if (schemaVersion !== '1.2') warnings.push(`Manifest schemaversion is "${(schemaVersion || 'missing').slice(0, 20)}" rather than "1.2"; treated as SCORM 1.2 because it uses SCORM 1.2 structure.`);

  const organizationsEl = kid(root, 'organizations');
  const resourcesEl = kid(root, 'resources');
  if (!resourcesEl) fail('invalid_manifest', 'Manifest has no <resources> section.');
  const resources = kids(resourcesEl, 'resource');
  const resById = new Map(resources.map(r => [r.attrs.identifier, r]));
  const orgs = organizationsEl ? kids(organizationsEl, 'organization') : [];
  const defaultOrg = orgs.find(o => o.attrs.identifier === organizationsEl?.attrs.default) || orgs[0];
  const title = (defaultOrg && kid(defaultOrg, 'title')?.text.trim()) || 'SCORM package';

  let launchItem = null, launchResource = null;
  if (defaultOrg) {
    for (const el of walk(defaultOrg)) {
      if (el.local === 'item' && el.attrs.identifierref && resById.has(el.attrs.identifierref)) {
        const r = resById.get(el.attrs.identifierref);
        if (r.attrs.href) { launchItem = el; launchResource = r; break; }
      }
    }
  }
  if (!launchResource) {
    launchResource = resources.find(r => r.attrs.href && (attrLocal(r, 'scormtype') || '').toLowerCase() === 'sco') || resources.find(r => r.attrs.href);
    if (launchResource) warnings.push('No organization item references a launchable resource; using the first resource with an href.');
  }
  if (!launchResource) fail('no_launch', 'Manifest has no launchable resource (no <resource> with an href).');
  const scormType = (attrLocal(launchResource, 'scormtype') || '').toLowerCase();
  if (scormType && scormType !== 'sco' && scormType !== 'asset') fail('invalid_manifest', 'Launch resource has an invalid adlcp:scormtype.');

  const base = [attrLocal(root, 'base'), attrLocal(resourcesEl, 'base'), attrLocal(launchResource, 'base')].filter(Boolean).reduce((a, b) => joinBase(a, b), '');
  const href = launchResource.attrs.href;
  if (/^[a-z][a-z0-9+.\-]*:/i.test(href) || href.startsWith('//')) fail('remote_launch', 'The manifest launch resource is an external URL. SCORM 1.2 packages must launch a file inside the ZIP.');
  const parts = splitHref(joinBase(base, href));
  const launchPath = normaliseLaunchPath(parts.path);
  if (!byName.has(launchPath)) fail('launch_missing', `Launch file "${launchPath.slice(0, 120)}" named in the manifest is not in the ZIP.`);
  const { query, fragment } = applyParameters(parts.query, parts.fragment, launchItem?.attrs.parameters);
  const launchUrl = launchPath.split('/').map(encodeURIComponent).join('/') + (query ? '?' + query : '') + (fragment ? '#' + fragment : '');

  // Static content inspection (no execution): remote hosts and SCORM API usage.
  const hosts = new Set(); const api = { scorm12: false, scorm2004: false, findsApi: false }; let remoteWrapper = false, readsLearnerData = false, launchNavigates = false, launchHasHosts = false;
  const launchDir = launchPath.includes('/') ? launchPath.slice(0, launchPath.lastIndexOf('/') + 1) : '';
  const scanFiles = [];
  for (const e of files) {
    if (!TEXT_EXT.test(e.name) || e.name === 'imsmanifest.xml') continue;
    const text = utf8Lenient.decode(readEntry(zip, e));
    scanFiles.push({ name: e.name, text });
    const r = scanText(text);
    r.hosts.forEach(h => hosts.add(h));
    api.scorm12 ||= r.scorm12; api.scorm2004 ||= r.scorm2004; api.findsApi ||= r.findsApi;
    readsLearnerData ||= r.learnerData;
    if (e.name === launchPath || e.name.startsWith(launchDir)) {
      launchNavigates ||= r.navigates;
      launchHasHosts ||= r.hosts.size > 0;
    }
  }
  remoteWrapper = launchNavigates && launchHasHosts;
  // Every remaining entry is CRC-checked so that a corrupt binary asset fails validation now, not at launch.
  for (const e of files) if (!TEXT_EXT.test(e.name)) readEntry(zip, e);
  if (remoteWrapper || hosts.size) warnings.push('Package references remote content. Third-party hosts must be approved before any learner launch; the Academy preview does not load remote content.');
  if (api.scorm2004 && !api.scorm12) warnings.push('Content scripts reference the SCORM 2004 API only; SCORM 1.2 tracking may not work.');
  if (readsLearnerData && (remoteWrapper || hosts.size)) warnings.push('Content reads learner name/ID from the SCORM API and references remote hosts; confirm what the supplier receives before assigning to employees.');

  const dependencyScan = classifyDependencies(scanFiles);
  const itemText = local => (launchItem && kid(launchItem, local)?.text.trim()) || '';
  const mastery = itemText('masteryscore');
  const runtime = {
    mastery_score: /^\d{1,3}(\.\d+)?$/.test(mastery) && Number(mastery) <= 100 ? mastery : '',
    launch_data: itemText('datafromlms').slice(0, 4096),
    max_time_allowed: itemText('maxtimeallowed').slice(0, 13),
    time_limit_action: (/^(exit|continue),(message|no message)$/.test(itemText('timelimitaction')) ? itemText('timelimitaction') : '')
  };

  return {
    zip, files: files.map(e => ({ name: e.name, size: e.uncompressedSize })),
    report: {
      scorm_version: '1.2',
      schema: (schema || '').slice(0, 40),
      schema_version: (schemaVersion || '').slice(0, 20),
      title: title.slice(0, 200),
      file_count: files.length,
      entry_count: zip.entries.length,
      expanded_bytes: zip.totalExpandedBytes,
      launch_resource: launchPath,
      launch_url: launchUrl.slice(0, 2000),
      launch_query_params: paramNames(query),
      scorm_type: scormType || 'unspecified',
      remote_content_wrapper: remoteWrapper,
      remote_hosts: [...hosts].sort().slice(0, 50),
      dependency_scan: dependencyScan,
      runtime,
      scorm_api: { uses_scorm12_calls: api.scorm12, uses_scorm2004_calls: api.scorm2004, searches_for_api: api.findsApi, reads_learner_identity: readsLearnerData },
      warnings
    }
  };
}
