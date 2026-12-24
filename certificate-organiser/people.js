// Person matching, ambiguity and duplicate detection. Pure functions, no DOM.
import { normTitle } from "./core.js?v=openreach2";

/** Normalised identity key for a learner name: case, accents, punctuation and spacing ignored. */
export function personKey(name) {
  return String(name || "")
    .normalize("NFKD").replace(/[̀-ͯ]/g, "")
    .toLowerCase().replace(/[^a-z\s'-]/g, " ").replace(/['-]/g, " ")
    .replace(/\s+/g, " ").trim();
}

export function levenshtein(a, b) {
  if (a === b) return 0;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[b.length];
}

/** Why two different person keys might be the same person, or "" when they are clearly different. */
export function similarity(a, b) {
  if (!a || !b || a === b) return "";
  const ta = a.split(" "), tb = b.split(" ");
  if (ta.length > 1 && [...ta].sort().join(" ") === [...tb].sort().join(" ")) return "Same names in a different order";
  const la = ta.at(-1), lb = tb.at(-1);
  if (la === lb && ta.length > 1 && tb.length > 1) {
    const fa = ta[0], fb = tb[0];
    if (fa === fb) return "Middle name differs";
    if ((fa.length === 1 && fb.startsWith(fa)) || (fb.length === 1 && fa.startsWith(fb))) return "Initial matches first name";
    if (fa.length >= 3 && fb.length >= 3 && (fa.startsWith(fb) || fb.startsWith(fa))) return "Short form of first name";
  }
  if (Math.min(a.length, b.length) >= 6 && levenshtein(a, b) <= 2) return "Spelling differs slightly";
  return "";
}

export const pairKey = (a, b) => [a, b].sort().join("|");

/**
 * Group records by confidently matched person.
 * records: [{ id, name, person? }] — `person` is a manual override key.
 * options.separate: Set of pairKey()s the user marked as different people.
 * Returns { groups: [{ key, label, records }], ambiguous: [{ a, b, reason }] }.
 */
export function groupPeople(records, { separate = new Set() } = {}) {
  const map = new Map();
  for (const r of records) {
    const key = r.person || personKey(r.name);
    if (!map.has(key)) map.set(key, { key, records: [], names: new Map() });
    const g = map.get(key);
    g.records.push(r);
    const n = String(r.name || "").trim().replace(/\s+/g, " ");
    if (n) g.names.set(n, (g.names.get(n) || 0) + 1);
  }
  const groups = [...map.values()].map(g => ({
    key: g.key,
    label: g.key ? [...g.names.entries()].sort((x, y) => y[1] - x[1])[0]?.[0] || g.key : "",
    records: g.records,
  })).sort((x, y) => (!x.key) - (!y.key) || x.label.localeCompare(y.label));
  const ambiguous = [];
  const keys = groups.map(g => g.key).filter(Boolean);
  for (let i = 0; i < keys.length; i++) for (let j = i + 1; j < keys.length; j++) {
    const reason = similarity(keys[i], keys[j]);
    if (reason && !separate.has(pairKey(keys[i], keys[j]))) ambiguous.push({ a: keys[i], b: keys[j], reason });
  }
  return { groups, ambiguous };
}

/**
 * Possible duplicate records (content-level; byte-identical files are handled at upload).
 * records: [{ id, name, person?, body, certId, expiry, titles: [] , keep? }]
 * Returns Map id -> { of: otherId, reason } for the later record of each pair.
 */
export function findDuplicates(records) {
  const out = new Map();
  for (let i = 0; i < records.length; i++) for (let j = 0; j < i; j++) {
    const a = records[j], b = records[i];
    if (b.keep || out.has(b.id)) continue;
    const pa = a.person || personKey(a.name), pb = b.person || personKey(b.name);
    const ta = a.titles.map(normTitle).sort().join("|"), tb = b.titles.map(normTitle).sort().join("|");
    if (a.certId && a.certId === b.certId && (a.body || "") === (b.body || "")) out.set(b.id, { of: a.id, reason: "Same certificate number" });
    else if (pa && pa === pb && ta && ta === tb && (a.expiry || "") === (b.expiry || "")) out.set(b.id, { of: a.id, reason: "Same person, accreditation and expiry" });
  }
  return out;
}

