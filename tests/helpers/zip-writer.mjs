// Minimal ZIP writer for tests. Can produce well-formed archives and deliberately
// malformed / hostile ones (data descriptors, ZIP64 placeholders, symlinks,
// encryption flags, lying sizes, overlapping entries, traversal names).
import { deflateRawSync } from 'node:zlib';
import { crc32 } from '../../netlify/lib/scorm/zip.mjs';

const u16 = n => { const b = Buffer.alloc(2); b.writeUInt16LE(n); return b; };
const u32 = n => { const b = Buffer.alloc(4); b.writeUInt32LE(n >>> 0); return b; };
const u64 = n => { const b = Buffer.alloc(8); b.writeBigUInt64LE(BigInt(n)); return b; };

/**
 * files: [{ name, data, method?: 0|8, dataDescriptor?, zip64?, symlink?, encrypted?,
 *           declaredSize?, declaredCompressed?, crc?, localName?, utf8? }]
 */
export function buildZip(files, opts = {}) {
  const locals = []; const centrals = []; let offset = 0;
  for (const f of files) {
    const data = Buffer.isBuffer(f.data) ? f.data : Buffer.from(f.data ?? '');
    const method = f.method ?? (data.length > 32 ? 8 : 0);
    const comp = method === 8 ? deflateRawSync(data) : data;
    const name = Buffer.from(f.name, 'utf8');
    const localName = f.localName !== undefined ? Buffer.from(f.localName, 'utf8') : name;
    const crc = f.crc ?? crc32(data);
    const usize = f.declaredSize ?? data.length;
    const csize = f.declaredCompressed ?? comp.length;
    let flags = 0x0800; // UTF-8 names
    if (f.dataDescriptor) flags |= 0x0008;
    if (f.encrypted) flags |= 0x0001;
    const z = !!f.zip64;
    const localExtra = z ? Buffer.concat([u16(1), u16(16), u64(usize), u64(csize)]) : Buffer.alloc(0);
    const local = Buffer.concat([
      u32(0x04034b50), u16(z ? 45 : 20), u16(flags), u16(method), u16(0), u16(0),
      u32(f.dataDescriptor ? 0 : crc),
      u32(z ? 0xffffffff : f.dataDescriptor ? 0 : csize),
      u32(z ? 0xffffffff : f.dataDescriptor ? 0 : usize),
      u16(localName.length), u16(localExtra.length), localName, localExtra, comp,
      f.dataDescriptor ? Buffer.concat([u32(0x08074b50), u32(crc), u32(csize), u32(usize)]) : Buffer.alloc(0)
    ]);
    const cdExtra = z ? Buffer.concat([u16(1), u16(24), u64(usize), u64(csize), u64(f.offsetOverride ?? offset)]) : Buffer.alloc(0);
    const madeBy = f.symlink ? (3 << 8) | 20 : 20;
    const ext = f.symlink ? (0o120777 << 16) >>> 0 : 0;
    centrals.push(Buffer.concat([
      u32(0x02014b50), u16(madeBy), u16(z ? 45 : 20), u16(flags), u16(method), u16(0), u16(0), u32(crc),
      u32(z ? 0xffffffff : csize), u32(z ? 0xffffffff : usize),
      u16(name.length), u16(cdExtra.length), u16(0), u16(0), u16(0), u32(ext),
      u32(z ? 0xffffffff : (f.offsetOverride ?? offset)), name, cdExtra
    ]));
    locals.push(local); offset += local.length;
  }
  const cd = Buffer.concat(centrals);
  const count = opts.declaredCount ?? files.length;
  const eocd = Buffer.concat([u32(0x06054b50), u16(0), u16(0), u16(count), u16(count), u32(opts.cdSize ?? cd.length), u32(opts.cdOffset ?? offset), u16(0)]);
  return new Uint8Array(Buffer.concat([...locals, cd, eocd]));
}

/** Copy bytes into the middle of a larger ArrayBuffer, like a pooled Node Buffer. */
export function atOffset(bytes, pad = 4093) {
  const big = new Uint8Array(bytes.length + pad * 2);
  big.fill(0xff);
  big.set(bytes, pad);
  return big.subarray(pad, pad + bytes.length);
}
