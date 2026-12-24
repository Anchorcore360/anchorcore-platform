// Suggested merges for card fronts and backs. Pure functions, no DOM.
// Suggestions are never applied automatically: the user opens the merge dialog and confirms or rejects.
import { isSwqr, cardSide, registrationNumbers, normReg, parseSwqrUnits, nameFragment } from "./swqr.js";
import { personKey } from "./people.js";

/** Lightweight, local facts about one prepared or read item, used only for matching. */
export function cardFacts(it) {
  const text = String(it.raw || "");
  const read = !!it.readDone && !it.error;
  const units = read ? parseSwqrUnits(text).rows.length : 0;
  const swqr = read && (isSwqr(text) || String(it.values?.body || "") === "SWQR");
  const regs = read ? registrationNumbers(text).map(normReg) : [];
  if (read && swqr && it.values?.id && !regs.includes(normReg(it.values.id))) regs.unshift(normReg(it.values.id));
  const name = String(it.values?.name || "").trim();
  const nameOk = !!name && !nameFragment(name) && (it.confirmed || it.edited?.name || !it.flags?.name);
  return {
    id: it.id, original: it.original || "", read, swqr, units, regs,
    provider: swqr ? "SWQR" : String(it.values?.body || "").trim(),
    side: read ? cardSide(text, { name: nameOk ? name : "", units }) : "unknown",
    person: nameOk ? personKey(name) : "",
    confirmed: !!it.confirmed, merged: !!it.mergedFrom,
  };
}

const SIDE_WORD = /(?:^|[\s_\-.()])(front|back|rear|reverse|side\s?[ab12]|f|b)(?=$|[\s_\-.()])/gi;
/** Filename stem without front/back words, e.g. "J Smith SWQR front.jpg" -> "j smith swqr". */
export function fileStem(name) {
  const base = String(name || "").replace(/\.[^.]+$/, "");
  const sides = [...base.matchAll(SIDE_WORD)].map(m => m[1].toLowerCase());
  const side = sides.some(s => /^(?:front|f|side\s?[a1])$/.test(s)) ? "front" : sides.some(s => /^(?:back|rear|reverse|b|side\s?[b2])$/.test(s)) ? "back" : "";
  const stem = base.replace(SIDE_WORD, " ").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  return { stem, side };
}

export const suggestionKey = (a, b) => [a, b].sort((x, y) => x - y).join("|");

/**
 * facts: [cardFacts]. rejected: Set of suggestionKey()s the user dismissed.
 * Returns { suggestions: [{ front, candidates: [{ id, confidence, reasons }], preselect, ambiguous, confidence, warning }],
 *           duplicates: [{ ids, reason }] }.
 * Strong: same provider, exact registration number, one clear front and one clear back.
 * Ambiguous strong matches are offered without a preselected candidate. Lower-confidence
 * suggestions (name/provider or filenames) are labelled and never preselected silently.
 */
export function suggestMerges(facts, { rejected = new Set() } = {}) {
  const pool = facts.filter(f => !f.merged);
  const used = new Set(), suggestions = [], duplicates = [];
  const ok = (a, b) => a.id !== b.id && !rejected.has(suggestionKey(a.id, b.id));
  // ---- strong: provider + exact normalised registration number + complementary sides ----
  const byReg = new Map();
  for (const f of pool) for (const r of f.regs) {
    if (!f.provider || r.length < 6) continue;
    const k = f.provider.toLowerCase() + "|" + r;
    if (!byReg.has(k)) byReg.set(k, []);
    if (!byReg.get(k).includes(f)) byReg.get(k).push(f);
  }
  for (const [k, group] of byReg) {
    if (group.length < 2) continue;
    const reg = k.split("|")[1], provider = group[0].provider;
    const fronts = group.filter(f => f.side === "front"), backs = group.filter(f => f.side === "back");
    if (fronts.length > 1) duplicates.push({ ids: fronts.map(f => f.id), reason: "Several card fronts share registration number " + reg });
    if (backs.length > 1) duplicates.push({ ids: backs.map(f => f.id), reason: "Several card backs share registration number " + reg });
    // Strong contextual evidence: both sides must be recognised as the same provider's card.
    const strongCtx = provider !== "SWQR" || group.every(f => f.swqr);
    for (const front of fronts) {
      if (used.has(front.id)) continue;
      const cands = backs.filter(b => ok(front, b) && !used.has(b.id) && !(front.person && b.person && front.person !== b.person));
      if (!cands.length) continue;
      const ambiguous = cands.length > 1 || fronts.length > 1;
      const reasons = ["Same provider (" + provider + ")", "Same registration number " + reg, "Front shows the learner; back lists units"];
      suggestions.push({
        front: front.id, ambiguous, confidence: strongCtx ? "strong" : "lower",
        preselect: !ambiguous && strongCtx ? cands[0].id : null,
        warning: ambiguous ? "More than one possible match — choose the right card, or dismiss" : "",
        candidates: cands.map(c => ({ id: c.id, confidence: strongCtx ? "strong" : "lower", reasons })),
      });
      if (!ambiguous) { used.add(front.id); used.add(cands[0].id); }
      else used.add(front.id);
    }
    // Sides unclear but same number: offer as lower confidence, never preselected.
    if (!fronts.length || !backs.length) {
      const rest = group.filter(f => !used.has(f.id) && f.side !== "both");
      const hasPair = rest.length === 2 && rest[0].side !== rest[1].side;
      if (hasPair && ok(rest[0], rest[1])) {
        const [a, b] = rest[0].side === "back" ? [rest[1], rest[0]] : rest;
        suggestions.push({ front: a.id, ambiguous: false, confidence: "lower", preselect: null, warning: "Card sides unclear — check before merging",
          candidates: [{ id: b.id, confidence: "lower", reasons: ["Same provider (" + provider + ")", "Same registration number " + reg, "Card sides not clear"] }] });
        used.add(a.id); used.add(b.id);
      }
    }
  }
  // ---- lower confidence: same learner name and provider, complementary sides ----
  const free = pool.filter(f => !used.has(f.id));
  for (const a of free) {
    if (used.has(a.id) || a.side !== "front" || !a.person || !a.provider) continue;
    const cands = free.filter(b => !used.has(b.id) && b.side === "back" && b.provider === a.provider && b.person === a.person && ok(a, b) && !(a.regs.length && b.regs.length && !a.regs.some(r => b.regs.includes(r))));
    if (!cands.length) continue;
    suggestions.push({ front: a.id, ambiguous: cands.length > 1, confidence: "lower", preselect: null,
      warning: "Lower confidence: matched on learner name and provider only",
      candidates: cands.map(c => ({ id: c.id, confidence: "lower", reasons: ["Same learner name", "Same provider (" + a.provider + ")"] })) });
    used.add(a.id); if (cands.length === 1) used.add(cands[0].id);
  }
  // ---- lower confidence: filenames such as "... front.jpg" / "... back.jpg" ----
  const named = pool.filter(f => !used.has(f.id)).map(f => ({ f, ...fileStem(f.original) })).filter(x => x.side && x.stem);
  for (const a of named) {
    if (a.side !== "front" || used.has(a.f.id)) continue;
    const cands = named.filter(b => b.side === "back" && b.stem === a.stem && !used.has(b.f.id) && ok(a.f, b.f)
      && !(a.f.regs.length && b.f.regs.length && !a.f.regs.some(r => b.f.regs.includes(r)))
      && !(a.f.person && b.f.person && a.f.person !== b.f.person));
    if (!cands.length) continue;
    suggestions.push({ front: a.f.id, ambiguous: cands.length > 1, confidence: "lower", preselect: null,
      warning: "Lower confidence: matched on filenames only",
      candidates: cands.map(c => ({ id: c.f.id, confidence: "lower", reasons: ["Filenames look like a front/back pair"] })) });
    used.add(a.f.id); if (cands.length === 1) used.add(cands[0].f.id);
  }
  return { suggestions, duplicates };
}

