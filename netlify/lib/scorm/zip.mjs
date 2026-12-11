// Safe, read-only ZIP parser for SCORM staging validation.
//
// Design rules (each one closes a failure mode seen in naive parsers):
//  * Every DataView is created with the source view's byteOffset/byteLength, so
//    a Uint8Array that is a slice of a larger (pooled) ArrayBuffer is read at the
//    right position. Reading `new DataView(u8.buffer)` from position 0 of a pooled
//    buffer returns unrelated bytes, which then look like multi-GiB sizes.
//  * The central directory is the source of truth for sizes. Local headers that
//    use a data descriptor (general purpose bit 3) carry 0 sizes, and ZIP64 writers
//    put 0xFFFFFFFF placeholders there; neither is trusted for allocation.
//  * All declared sizes are checked against the staging limits before any buffer
//    is allocated, and inflation is capped with zlib's maxOutputLength, so a
//    malformed or hostile size can never drive a huge allocation.
//  * Entries are bounds-checked and must not overlap each other or the central
//    directory (rejects overlapping-entry zip bombs).
import { inflateRawSync } from 'node:zlib';

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
  return t;
})();
export function crc32(bytes) {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

export const LIMITS = Object.freeze({
  maxCompressedBytes: 20 * 1024 * 1024,
  maxExpandedBytes: 40 * 1024 * 1024,
  maxEntries: 400,
  maxFileBytes: 5 * 1024 * 1024,
  maxNameBytes: 512
});

export class ZipValidationError extends Error {
  constructor(code, message, detail) {
    super(message);
    this.name = 'ZipValidationError';
    this.code = code;
    if (detail !== undefined) this.detail = detail;
  }
}
const fail = (code, message, detail) => { throw new ZipValidationError(code, message, detail); };

const SIG_LOCAL = 0x04034b50;
const SIG_CENTRAL = 0x02014b50;
const SIG_EOCD = 0x06054b50;
const SIG_EOCD64 = 0x06064b50;
const SIG_EOCD64_LOCATOR = 0x07064b50;
const U32_MAX = 0xffffffff;
const U16_MAX = 0xffff;

export function toUint8Array(input) {
  if (input instanceof Uint8Array) return input;
  if (input instanceof ArrayBuffer) return new Uint8Array(input);
  if (ArrayBuffer.isView(input)) return new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
  fail('invalid_input', 'Package bytes are unavailable.');
}

function viewOf(bytes) {
  return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
}

function u64(view, pos) {
  const lo = view.getUint32(pos, true), hi = view.getUint32(pos + 4, true);
  // Anything at or above 2^53 cannot be a real size for a 20 MiB package.
  if (hi > 0x1fffff) return Number.MAX_SAFE_INTEGER;
  return hi * 0x100000000 + lo;
}

const utf8 = new TextDecoder('utf-8', { fatal: true });
// CP437 is the ZIP default when the UTF-8 flag is clear; only plain ASCII is
// accepted in that case so names cannot be interpreted differently elsewhere.
function decodeName(raw, utf8Flag) {
  if (!utf8Flag) {
    for (const b of raw) if (b > 0x7e || b < 0x20) fail('unsafe_path', 'A file name in the package uses unsupported characters.');
  }
  try { return utf8.decode(raw); } catch { fail('unsafe_path', 'A file name in the package is not valid UTF-8.'); }
}

export function checkEntryName(name) {
  if (!name) fail('unsafe_path', 'The package contains an entry with an empty name.');
  // Control characters, NUL and backslashes are never valid in SCORM paths.
  if (/[\u0000-\u001f\u007f\\]/.test(name)) fail('unsafe_path', 'Unsafe file path in package.', name.slice(0, 120));
  if (name.startsWith('/') || /^[a-zA-Z]:/.test(name)) fail('unsafe_path', 'Absolute file path in package.', name.slice(0, 120));
  const parts = name.replace(/\/$/, '').split('/');
  if (parts.some(p => p === '..' || p === '.' || p === '')) fail('unsafe_path', 'Path traversal or empty path segment in package.', name.slice(0, 120));
}

function findEocd(bytes, view) {
  const min = Math.max(0, bytes.length - (22 + U16_MAX));
  for (let i = bytes.length - 22; i >= min; i--) {
    if (view.getUint32(i, true) === SIG_EOCD) {
      const commentLength = view.getUint16(i + 20, true);
      if (i + 22 + commentLength === bytes.length) return i;
    }
  }
  fail('not_zip', 'End of ZIP central directory not found; the file is truncated or not a ZIP archive.');
}

function readZip64Extra(view, extraStart, extraLength, want) {
  // want: { uncompressed, compressed, offset } booleans in spec order.
  let p = extraStart; const end = extraStart + extraLength;
  while (p + 4 <= end) {
    const id = view.getUint16(p, true), size = view.getUint16(p + 2, true);
    const dataStart = p + 4;
    if (dataStart + size > end) fail('malformed_zip', 'Malformed extra field in ZIP central directory.');
    if (id === 0x0001) {
      let q = dataStart; const out = {};
      for (const key of ['uncompressed', 'compressed', 'offset']) {
        if (!want[key]) continue;
        if (q + 8 > dataStart + size) fail('malformed_zip', 'Malformed ZIP64 extra field.');
        out[key] = u64(view, q); q += 8;
      }
      return out;
    }
    p = dataStart + size;
  }
  fail('malformed_zip', 'ZIP64 size marker without a ZIP64 extra field.');
}

/**
 * Parse and structurally validate a ZIP. Returns the entry list; does not inflate.
 */
export function parseZip(input, limits = LIMITS) {
  const bytes = toUint8Array(input);
  if (bytes.length < 22) fail('not_zip', 'File is too small to be a ZIP archive.');
  if (bytes.length > limits.maxCompressedBytes) fail('too_large', 'ZIP exceeds the 20 MiB compressed limit.');
  const view = viewOf(bytes);
  if (view.getUint32(0, true) !== SIG_LOCAL) fail('not_zip', 'File does not start with a ZIP local file header.');

  const eocd = findEocd(bytes, view);
  const disk = view.getUint16(eocd + 4, true), cdDisk = view.getUint16(eocd + 6, true);
  let entriesOnDisk = view.getUint16(eocd + 8, true), totalEntries = view.getUint16(eocd + 10, true);
  let cdSize = view.getUint32(eocd + 12, true), cdOffset = view.getUint32(eocd + 16, true);

  if (totalEntries === U16_MAX || cdSize === U32_MAX || cdOffset === U32_MAX) {
    const loc = eocd - 20;
    if (loc < 0 || view.getUint32(loc, true) !== SIG_EOCD64_LOCATOR) fail('malformed_zip', 'ZIP64 end record locator missing.');
    const rec = u64(view, loc + 8);
    if (rec + 56 > loc || view.getUint32(rec, true) !== SIG_EOCD64) fail('malformed_zip', 'ZIP64 end record is out of bounds.');
    entriesOnDisk = u64(view, rec + 24); totalEntries = u64(view, rec + 32);
    cdSize = u64(view, rec + 40); cdOffset = u64(view, rec + 48);
  } else if (disk !== 0 || cdDisk !== 0) {
    fail('malformed_zip', 'Multi-part (spanned) ZIP archives are not supported.');
  }
  if (entriesOnDisk !== totalEntries) fail('malformed_zip', 'Multi-part (spanned) ZIP archives are not supported.');
  if (totalEntries > limits.maxEntries) fail('too_many_files', `Package has ${totalEntries} entries; the limit is ${limits.maxEntries}.`);
  if (cdOffset + cdSize > eocd || cdOffset > bytes.length) fail('malformed_zip', 'ZIP central directory is out of bounds.');

  const entries = []; const seen = new Set();
  let p = cdOffset, expanded = 0;
  for (let i = 0; i < totalEntries; i++) {
    if (p + 46 > cdOffset + cdSize || view.getUint32(p, true) !== SIG_CENTRAL) fail('malformed_zip', 'ZIP central directory entry is corrupt.');
    const versionMadeBy = view.getUint16(p + 4, true);
    const flags = view.getUint16(p + 8, true), method = view.getUint16(p + 10, true);
    const crc = view.getUint32(p + 16, true);
    let compressedSize = view.getUint32(p + 20, true), uncompressedSize = view.getUint32(p + 24, true);
    const nameLength = view.getUint16(p + 28, true), extraLength = view.getUint16(p + 30, true), commentLength = view.getUint16(p + 32, true);
    const diskStart = view.getUint16(p + 34, true);
    const externalAttrs = view.getUint32(p + 38, true);
    let localOffset = view.getUint32(p + 42, true);
    const nameStart = p + 46, extraStart = nameStart + nameLength, next = extraStart + extraLength + commentLength;
    if (next > cdOffset + cdSize) fail('malformed_zip', 'ZIP central directory entry overruns the directory.');
    if (nameLength === 0 || nameLength > limits.maxNameBytes) fail('unsafe_path', 'A file name in the package is empty or too long.');

    const want = { uncompressed: uncompressedSize === U32_MAX, compressed: compressedSize === U32_MAX, offset: localOffset === U32_MAX };
    if (want.uncompressed || want.compressed || want.offset) {
      const z = readZip64Extra(view, extraStart, extraLength, want);
      if (want.uncompressed) uncompressedSize = z.uncompressed;
      if (want.compressed) compressedSize = z.compressed;
      if (want.offset) localOffset = z.offset;
    }
    if (diskStart !== 0 && diskStart !== U16_MAX) fail('malformed_zip', 'Multi-part (spanned) ZIP archives are not supported.');

    const rawName = bytes.subarray(nameStart, extraStart);
    const name = decodeName(rawName, (flags & 0x0800) !== 0);
    checkEntryName(name);
    const key = name.toLowerCase();
    if (seen.has(key)) fail('duplicate_entry', 'The package contains duplicate file names.', name.slice(0, 120));
    seen.add(key);

    const hostOs = versionMadeBy >>> 8, unixMode = externalAttrs >>> 16;
    if (hostOs === 3 && (unixMode & 0o170000) === 0o120000) fail('unsafe_entry', 'Symbolic links are not allowed in SCORM packages.', name.slice(0, 120));
    if (flags & 0x0001 || flags & 0x0040) fail('encrypted', 'Encrypted ZIP entries are not supported.', name.slice(0, 120));

    const dir = name.endsWith('/');
    if (dir) {
      if (uncompressedSize !== 0) fail('malformed_zip', 'Directory entry declares file data.', name.slice(0, 120));
    } else {
      if (method !== 0 && method !== 8) fail('unsupported_compression', `Unsupported ZIP compression method ${method}; re-export the package using standard Deflate.`, name.slice(0, 120));
      if (uncompressedSize > limits.maxFileBytes) fail('file_too_large', 'Individual file exceeds the 5 MiB staging limit.', name.slice(0, 120));
      expanded += uncompressedSize;
      if (expanded > limits.maxExpandedBytes) fail('expanded_too_large', 'Expanded package exceeds the 40 MiB limit.');
      if (method === 0 && compressedSize !== uncompressedSize) fail('malformed_zip', 'Stored entry has inconsistent sizes.', name.slice(0, 120));
    }
    if (compressedSize > bytes.length) fail('malformed_zip', 'Entry size is larger than the archive.', name.slice(0, 120));
    entries.push({ name, rawName, dir, method, flags, crc, compressedSize, uncompressedSize, localOffset });
    p = next;
  }

  // Validate local headers and compute data ranges.
  for (const e of entries) {
    const o = e.localOffset;
    if (o + 30 > cdOffset || view.getUint32(o, true) !== SIG_LOCAL) fail('malformed_zip', 'Local file header is missing or out of bounds.', e.name.slice(0, 120));
    const localNameLength = view.getUint16(o + 26, true), localExtraLength = view.getUint16(o + 28, true);
    const localName = bytes.subarray(o + 30, o + 30 + localNameLength);
    // Local name must match the central directory to prevent name-confusion attacks.
    if (localName.length !== e.rawName.length || localName.some((b, i) => b !== e.rawName[i])) {
      fail('malformed_zip', 'Local and central file names disagree.', e.name.slice(0, 120));
    }
    e.dataStart = o + 30 + localNameLength + localExtraLength;
    e.dataEnd = e.dataStart + e.compressedSize;
    if (e.dataEnd > cdOffset) fail('malformed_zip', 'Entry data runs into the central directory.', e.name.slice(0, 120));
  }
  const sorted = [...entries].sort((a, b) => a.localOffset - b.localOffset);
  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i].localOffset < sorted[i - 1].dataEnd) fail('overlapping_entries', 'ZIP entries overlap; the archive is malformed or hostile.');
  }
  return { entries, totalExpandedBytes: expanded, bytes };
}

/** Inflate one entry with a hard output cap and CRC verification. */
export function readEntry(zip, entry) {
  if (entry.dir) return new Uint8Array(0);
  const raw = zip.bytes.subarray(entry.dataStart, entry.dataEnd);
  let out;
  if (entry.method === 0) {
    out = raw;
  } else {
    try {
      // +1 so that output larger than declared is detected rather than silently truncated.
      out = inflateRawSync(raw, { maxOutputLength: entry.uncompressedSize + 1 });
    } catch (err) {
      if (err && (err.code === 'ERR_BUFFER_TOO_LARGE' || /maxOutputLength|buffer/i.test(err.message || ''))) {
        fail('size_mismatch', 'An entry expands beyond its declared size (possible ZIP bomb).', entry.name.slice(0, 120));
      }
      fail('corrupt_entry', 'An entry could not be decompressed; the ZIP is corrupt.', entry.name.slice(0, 120));
    }
    out = new Uint8Array(out.buffer, out.byteOffset, out.byteLength);
  }
  if (out.byteLength !== entry.uncompressedSize) fail('size_mismatch', 'An entry does not match its declared size.', entry.name.slice(0, 120));
  if (crc32(out) !== entry.crc) fail('crc_mismatch', 'An entry failed its CRC check; the ZIP is corrupt.', entry.name.slice(0, 120));
  return out;
}
