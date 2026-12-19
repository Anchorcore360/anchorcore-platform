// Exact HTTPS origin handling for the supplier allowlist.
// Default deny: nothing is allowed unless an administrator has entered and
// approved that exact origin. No wildcards, no paths, no plain HTTP, no IPs.

export class OriginError extends Error {
  constructor(message) { super(message); this.code = 'invalid_origin'; }
}

const HOST_LABEL = /^(?!-)[a-z0-9-]{1,63}(?<!-)$/;

/**
 * Normalise an administrator-entered origin to "https://host[:port]".
 * Throws OriginError for anything that is not an exact HTTPS origin.
 */
export function normaliseOrigin(input) {
  if (typeof input !== 'string') throw new OriginError('Enter an origin such as https://player.supplier.example.');
  const raw = input.trim();
  if (!raw || raw.length > 260) throw new OriginError('Enter an origin such as https://player.supplier.example.');
  if (/[\s;,'"*\\<>`{}|^]/.test(raw)) throw new OriginError('Origins cannot contain spaces, wildcards, quotes or separators.');
  if (!/^https:\/\//i.test(raw)) throw new OriginError('Only https:// origins can be approved.');
  let u;
  try { u = new URL(raw); } catch { throw new OriginError('That is not a valid URL origin.'); }
  if (u.protocol !== 'https:') throw new OriginError('Only https:// origins can be approved.');
  if (u.username || u.password) throw new OriginError('Origins cannot include credentials.');
  if ((u.pathname && u.pathname !== '/') || u.search || u.hash || /^https:\/\/[^/]+\/./i.test(raw) || /[?#]/.test(raw)) throw new OriginError('Enter the origin only (scheme and host), without a path, query or fragment.');
  const host = u.hostname.toLowerCase();
  if (host.startsWith('[') || /^\d+(\.\d+){3}$/.test(host)) throw new OriginError('IP-address origins cannot be approved; use the supplier\'s DNS host name.');
  const labels = host.split('.');
  if (labels.length < 2 || !labels.every(l => HOST_LABEL.test(l)) || /^\d+$/.test(labels[labels.length - 1])) throw new OriginError('That host name is not valid.');
  if (/(^|\.)(localhost|local|internal|invalid|test|example)$/.test(host)) throw new OriginError('Local, internal or reserved host names cannot be approved.');
  return u.port ? `https://${host}:${u.port}` : `https://${host}`;
}

export function tryNormaliseOrigin(input) {
  try { return normaliseOrigin(input); } catch { return null; }
}

/**
 * Compute the origins a pilot session may contact. Default deny: only origins
 * that are approved, on a supplier that is approved and linked to the package.
 */
export function allowedOriginsFor({ supplier, origins }) {
  if (!supplier || !['approved', 'sample_pilot'].includes(supplier.status)) return [];
  const requiredStatus = supplier.status === 'sample_pilot' ? 'sample_approved' : 'approved';
  const out = new Set();
  for (const o of origins || []) {
    if (o.supplier_id !== supplier.id || o.status !== requiredStatus) continue;
    const n = tryNormaliseOrigin(o.origin);
    if (n && n === o.origin) out.add(n);
  }
  return [...out].sort();
}

export function isOriginAllowed(origin, allowed) {
  const n = tryNormaliseOrigin(origin);
  return !!n && Array.isArray(allowed) && allowed.includes(n);
}
