// Run: node --test tests/
import test from 'node:test';
import assert from 'node:assert/strict';
import { deflateRawSync } from 'node:zlib';
import { parseZip, readEntry, LIMITS, ZipValidationError } from '../netlify/lib/scorm/zip.mjs';
import { analysePackage, parseXml, applyParameters } from '../netlify/lib/scorm/manifest.mjs';
import { buildZip, atOffset } from './helpers/zip-writer.mjs';
import { wrapperFiles, REMOTE_HOST } from './fixtures/scorm12-remote-wrapper.mjs';

const rejects = (fn, code) => assert.throws(fn, err => {
  assert.ok(err instanceof ZipValidationError, 'expected ZipValidationError, got ' + err?.name + ': ' + err?.message);
  assert.equal(err.code, code, err.message);
  return true;
});
const minimalManifest = (href = 'index.html', extra = '') => `<?xml version="1.0"?><manifest identifier="M" xmlns:adlcp="http://www.adlnet.org/xsd/adlcp_rootv1p2"><metadata><schema>ADL SCORM</schema><schemaversion>1.2</schemaversion></metadata><organizations default="O"><organization identifier="O"><title>T</title><item identifier="I" identifierref="R"><title>T</title></item></organization></organizations><resources><resource identifier="R" type="webcontent" adlcp:scormtype="sco" href="${href}"/></resources>${extra}</manifest>`;
const pkg = (files) => buildZip([{ name: 'imsmanifest.xml', data: minimalManifest() }, { name: 'index.html', data: '<p>hi</p>' }, ...files]);

test('synthetic SCORM 1.2 remote-content wrapper (21 entries) validates', () => {
  const zip = buildZip(wrapperFiles());
  const { report, files } = analysePackage(zip);
  assert.equal(report.entry_count, 21);
  assert.equal(report.file_count, 20);
  assert.equal(files.length, 20);
  assert.equal(report.scorm_version, '1.2');
  assert.equal(report.launch_resource, 'scormcontent/index.html');
  assert.equal(report.launch_url, 'scormcontent/index.html?wrapper=1&course=synthetic-101&lang=en');
  assert.deepEqual(report.launch_query_params, ['wrapper', 'course', 'lang']);
  assert.equal(report.remote_content_wrapper, true);
  assert.deepEqual(report.remote_hosts, [REMOTE_HOST]);
  assert.equal(report.scorm_api.uses_scorm12_calls, true);
  assert.equal(report.scorm_api.searches_for_api, true);
  assert.equal(report.scorm_api.reads_learner_identity, true);
  assert.ok(report.warnings.some(w => /remote content/i.test(w)));
  assert.equal(report.title, 'Synthetic Dust Awareness & Safety (Test Wrapper)');
});

test('regression: ZIP bytes inside a larger (pooled) ArrayBuffer are read at the correct offset', () => {
  const bytes = buildZip(wrapperFiles());
  const view = atOffset(bytes);
  assert.notEqual(view.byteOffset, 0);
  assert.equal(analysePackage(view).report.file_count, 20);
  // A DataView over the whole underlying buffer would read 0xFF padding as sizes.
  // Also accept DataView / Buffer inputs.
  assert.equal(parseZip(Buffer.from(bytes)).entries.length, 21);
  assert.equal(parseZip(new DataView(view.buffer, view.byteOffset, view.byteLength)).entries.length, 21);
});

test('regression: data-descriptor entries (local sizes 0) use central directory sizes', () => {
  const files = wrapperFiles().map(f => ({ ...f, dataDescriptor: !f.name.endsWith('/') }));
  const { report } = analysePackage(buildZip(files));
  assert.equal(report.file_count, 20);
});

test('regression: ZIP64 placeholder sizes (0xFFFFFFFF) never drive allocation', () => {
  const files = wrapperFiles().map(f => ({ ...f, zip64: !f.name.endsWith('/') }));
  const zip = parseZip(buildZip(files));
  assert.equal(zip.entries.length, 21);
  for (const e of zip.entries) assert.ok(e.uncompressedSize < LIMITS.maxFileBytes);
  assert.equal(analysePackage(buildZip(files)).report.launch_resource, 'scormcontent/index.html');
});

test('malformed sizes are rejected before allocation', () => {
  rejects(() => parseZip(pkg([{ name: 'big.bin', data: 'x', declaredSize: 0xfffffff0 }])), 'file_too_large');
  rejects(() => parseZip(pkg([{ name: 'big.bin', data: 'x', declaredCompressed: 0xfffffff0 }])), 'malformed_zip');
  rejects(() => parseZip(pkg([{ name: 'big.bin', data: 'x', zip64: true, declaredSize: 2 ** 40 }])), 'file_too_large');
  rejects(() => parseZip(pkg([{ name: 'x.bin', data: 'abc', method: 0, declaredSize: 5 }])), 'malformed_zip');
});

test('zip bomb: entry that inflates beyond its declared size is rejected with capped output', () => {
  const zeros = Buffer.alloc(4 * 1024 * 1024);
  const zip = buildZip([{ name: 'imsmanifest.xml', data: minimalManifest() }, { name: 'index.html', data: 'x' }, { name: 'bomb.bin', data: zeros, method: 8, declaredSize: 1024 }]);
  const parsed = parseZip(zip);
  rejects(() => readEntry(parsed, parsed.entries[2]), 'size_mismatch');
  rejects(() => analysePackage(zip), 'size_mismatch');
});

test('expanded size, per-file size and entry-count limits are enforced', () => {
  const files = Array.from({ length: 9 }, (_, i) => ({ name: `f${i}.bin`, data: 'x', declaredSize: 4.9 * 1024 * 1024 | 0, method: 8 }));
  rejects(() => parseZip(pkg(files)), 'expanded_too_large');
  rejects(() => parseZip(pkg([{ name: 'big.bin', data: Buffer.alloc(5 * 1024 * 1024 + 1) }])), 'file_too_large');
  const many = Array.from({ length: 401 }, (_, i) => ({ name: `a/${i}.txt`, data: 'x', method: 0 }));
  rejects(() => parseZip(buildZip(many)), 'too_many_files');
  rejects(() => parseZip(new Uint8Array(21 * 1024 * 1024)), 'too_large');
});

test('path traversal, absolute, backslash, drive, control-char and duplicate names are rejected', () => {
  for (const name of ['../evil.html', 'a/../../evil', '/etc/passwd', 'C:/x.txt', 'a\\..\\b.txt', 'a/./b', 'a//b', 'bad\u0000.html']) {
    rejects(() => parseZip(pkg([{ name, data: 'x' }])), 'unsafe_path');
  }
  rejects(() => parseZip(pkg([{ name: 'Index.HTML', data: 'x' }])), 'duplicate_entry');
});

test('symlinks, encrypted entries and unsupported compression are rejected', () => {
  rejects(() => parseZip(pkg([{ name: 'link', data: '/etc/passwd', symlink: true }])), 'unsafe_entry');
  rejects(() => parseZip(pkg([{ name: 'secret.bin', data: 'x', encrypted: true }])), 'encrypted');
  const z = pkg([{ name: 'odd.bin', data: 'x', method: 0 }]);
  // Patch method of the last central entry to 12 (bzip2).
  const dv = new DataView(z.buffer, z.byteOffset, z.byteLength);
  let p = dv.getUint32(z.length - 6, true); for (let i = 0; i < 2; i++) p += 46 + dv.getUint16(p + 28, true) + dv.getUint16(p + 30, true);
  dv.setUint16(p + 10, 12, true);
  rejects(() => parseZip(z), 'unsupported_compression');
});

test('structural corruption is rejected: truncation, bad offsets, overlaps, name confusion, CRC', () => {
  const good = pkg([]);
  rejects(() => parseZip(good.subarray(0, good.length - 10)), 'not_zip');
  rejects(() => parseZip(new TextEncoder().encode('not a zip at all, just text that is long enough')), 'not_zip');
  rejects(() => parseZip(buildZip([{ name: 'a.txt', data: 'x' }], { cdOffset: 0xfffff })), 'malformed_zip');
  rejects(() => parseZip(buildZip([{ name: 'a.txt', data: 'x' }], { declaredCount: 3 })), 'malformed_zip');
  rejects(() => parseZip(buildZip([{ name: 'a.txt', data: 'hello' }, { name: 'b.txt', data: 'hello', offsetOverride: 0 }])), 'malformed_zip');
  rejects(() => parseZip(pkg([{ name: 'safe.txt', localName: '../x.txt', data: 'x' }])), 'malformed_zip');
  const crcBad = pkg([{ name: 'c.txt', data: 'payload', crc: 1234 }]);
  rejects(() => analysePackage(crcBad), 'crc_mismatch');
});

test('overlapping entries (shared data, quine-style bomb) are rejected', () => {
  const a = { name: 'a.bin', data: Buffer.alloc(100, 1), method: 0 };
  const zip = buildZip([{ name: 'imsmanifest.xml', data: minimalManifest() }, { name: 'index.html', data: 'x' }, a]);
  // Point index.html's central offset at the manifest local header data region.
  const dv = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
  const cdOffset = dv.getUint32(zip.length - 6, true);
  const second = cdOffset + 46 + dv.getUint16(cdOffset + 28, true) + dv.getUint16(cdOffset + 30, true);
  dv.setUint32(second + 42, 5, true);
  assert.throws(() => parseZip(zip), ZipValidationError);
});

test('manifest XML safety: DTD/entities, undefined entities, malformed XML', () => {
  assert.throws(() => parseXml('<!DOCTYPE x [<!ENTITY a "b">]><manifest>&a;</manifest>'), /DTD/);
  assert.throws(() => parseXml('<manifest>&ext;</manifest>'), /undefined XML entity/);
  assert.throws(() => parseXml('<manifest><a></manifest>'), /Invalid manifest XML/);
  assert.throws(() => parseXml('<?xml-stylesheet href="x"?><manifest/>'), ZipValidationError);
  assert.equal(parseXml('<?xml version="1.0"?><m a="&lt;&#65;"><t>x &amp; y</t></m>').children[0].text, 'x & y');
  const billion = buildZip([{ name: 'imsmanifest.xml', data: '<!DOCTYPE lolz [<!ENTITY lol "lol">]><manifest/>' }, { name: 'index.html', data: 'x' }]);
  rejects(() => analysePackage(billion), 'unsafe_manifest');
});

test('manifest launch checks: missing, nested, remote, traversal, missing file, SCORM 2004', () => {
  rejects(() => analysePackage(buildZip([{ name: 'index.html', data: 'x' }])), 'missing_manifest');
  assert.throws(() => analysePackage(buildZip([{ name: 'course/imsmanifest.xml', data: minimalManifest() }])), /sub-folder/);
  rejects(() => analysePackage(buildZip([{ name: 'imsmanifest.xml', data: minimalManifest('https://evil.example.com/x') }, { name: 'index.html', data: 'x' }])), 'remote_launch');
  rejects(() => analysePackage(buildZip([{ name: 'imsmanifest.xml', data: minimalManifest('//evil.example.com/x') }, { name: 'index.html', data: 'x' }])), 'remote_launch');
  rejects(() => analysePackage(buildZip([{ name: 'imsmanifest.xml', data: minimalManifest('../index.html') }, { name: 'index.html', data: 'x' }])), 'unsafe_launch');
  rejects(() => analysePackage(buildZip([{ name: 'imsmanifest.xml', data: minimalManifest('%2e%2e/index.html') }, { name: 'index.html', data: 'x' }])), 'unsafe_launch');
  rejects(() => analysePackage(buildZip([{ name: 'imsmanifest.xml', data: minimalManifest('missing.html') }, { name: 'index.html', data: 'x' }])), 'launch_missing');
  const v2004 = minimalManifest().replace('<schemaversion>1.2</schemaversion>', '<schemaversion>2004 4th Edition</schemaversion>');
  rejects(() => analysePackage(buildZip([{ name: 'imsmanifest.xml', data: v2004 }, { name: 'index.html', data: 'x' }])), 'unsupported_version');
});

test('launch query parameters and xml:base are resolved per SCORM 1.2 rules', () => {
  assert.deepEqual(applyParameters('a=1', '', '?b=2'), { query: 'a=1&b=2', fragment: '' });
  assert.deepEqual(applyParameters('', '', '&b=2#frag'), { query: 'b=2', fragment: 'frag' });
  assert.deepEqual(applyParameters('', 'keep', '#other'), { query: '', fragment: 'keep' });
  const m = minimalManifest('start%20here.html?x=1#top').replace('<resource ', '<resource xml:base="content/" ');
  const { report } = analysePackage(buildZip([{ name: 'imsmanifest.xml', data: m }, { name: 'content/start here.html', data: '<p>ok</p>' }]));
  assert.equal(report.launch_resource, 'content/start here.html');
  assert.equal(report.launch_url, 'content/start%20here.html?x=1#top');
  assert.equal(report.remote_content_wrapper, false);
  assert.deepEqual(report.remote_hosts, []);
});

test('validation never executes package scripts', () => {
  globalThis.__scormExecuted = false;
  const html = '<script>globalThis.__scormExecuted = true</script>';
  const zip = buildZip([{ name: 'imsmanifest.xml', data: minimalManifest() }, { name: 'index.html', data: html }, { name: 'x.js', data: 'globalThis.__scormExecuted = true' }]);
  analysePackage(zip);
  assert.equal(globalThis.__scormExecuted, false);
});

test('deflate entries round-trip exactly', () => {
  const data = Buffer.from('SCORM '.repeat(5000));
  const zip = parseZip(buildZip([{ name: 'a.txt', data, method: 8 }]));
  assert.equal(Buffer.from(readEntry(zip, zip.entries[0])).toString(), data.toString());
  assert.ok(deflateRawSync(data).length < data.length);
});
