// Citation certificate of completion: template-specific reading. Pure functions, no DOM.
//
// Typical layout (wording, spacing, case and line order vary):
//   Certificate of completion
//   This is to acknowledge that
//   <Learner name>
//   of
//   <Employer>
//   has successfully completed the
//   <Course title>
//   Presented on <date>      Expiry date: <date>
//
// Values are only ever taken from the printed text. When the learner cannot be separated from
// the employer with confidence, the value is left blank or flagged — never guessed.
import { layoutLines } from "./textlayout.js";

const DATE = "(\\d{1,2}\\s*[./-]\\s*\\d{1,2}\\s*[./-]\\s*\\d{4}|\\d{1,2}(?:st|nd|rd|th)?\\s+[A-Za-z]{3,9},?\\s+\\d{4})";

// Words that appear in accreditation titles and certificate wording. Used only to re-join a word
// that the text layer or OCR split into pieces ("M anual" -> "Manual"); never to change spelling.
const VOCAB = new Set(`abrasive absence accident acknowledge actions administration aid alcohol allergen allergens analysis
 anti arm asbestos assessment assessments assessor awareness bribery bullying business certificate certified
 chemical chemicals competent completed completion compliance confined construction control coshh customer cyber
 data dermatitis diabetes discrimination display diversity driving drugs electrical emergency employment environmental
 equality equipment evacuation expiry extinguisher fire first food fraud gdpr handling harassment harness hazard
 hazardous hazards health hearing height heights housekeeping hygiene induction infection inclusion introduction
 investigation ladder ladders legionella lifting lone management manual marshal mental modern noise office operatives
 personal planning presented prevention principles protection protective qualification refresher reporting resilience
 responsibilities risk safeguarding safety scaffold scaffolding screen security sickness slavery slips spaces stress
 substances successfully supervising supervisor towers training trips unconscious vibration warden wellbeing whistleblowing
 workers working workplace`.split(/\s+/).filter(Boolean));
// Short real words that must not be glued to the next word.
const STANDALONE = new Set("a an and as at by for in of on or the to with work aid arm risk fire data food hand law".split(" "));

/** Re-join words split into fragments when the joined form is a known accreditation word. */
export function mendSplitWords(s) {
  const tokens = String(s ?? "").split(/(\s+)/);
  for (let i = 0; i + 2 < tokens.length; i += 2) {
    const a = tokens[i], b = tokens[i + 2];
    if (!a || !b || !/^\p{L}+$/u.test(a) || !/^\p{L}+[.,:;)]*$/u.test(b)) continue;
    const bWord = b.replace(/[.,:;)]+$/, "");
    const joined = (a + bWord).toLowerCase();
    if (!VOCAB.has(joined)) continue;
    // Only when one side is not a real word on its own and the second part continues the first.
    if ((VOCAB.has(a.toLowerCase()) || STANDALONE.has(a.toLowerCase())) && (VOCAB.has(bWord.toLowerCase()) || STANDALONE.has(bWord.toLowerCase()))) continue;
    if (/^\p{Lu}/u.test(bWord) && !/^\p{Lu}+$/u.test(a + bWord)) continue; // "Fire Safety" style capitalised next word
    tokens.splice(i, 3, a + b);
    i -= 2; // re-check the newly joined word against the next fragment
  }
  return tokens.join("");
}

const COMPANY = /\b(?:ltd|limited|plc|llp|llc|inc|group|holdings|services|solutions|telecoms?|communications|construction|contractors?|civils|engineering|networks?|utilities|council|nhs|trust|partnership|& co|company|corporation|industries|electrical|infrastructure|consultancy|recruitment|uk)\b\.?/i;
const ANCHOR = /\b(?:this\s+is\s+to\s+)?(?:acknowledge[sd]?|certif(?:y|ies))\s+that\b\s*[:,-]?/i;
const COMPLETED = /\bhas\s+(?:successfully\s+)?(?:completed|achieved|passed|attended)\b(?:\s+the\b)?(?:\s+following)?(?:\s+course)?\s*[:,-]?/i;
const STOP = /\b(?:presented\s+on|date\s+of\s+(?:issue|completion)|issue\s+date|completion\s+date|expiry|expires|valid\s+(?:until|to)|certificate\s+(?:number|no)|signed|signature|managing\s+director|director|cpd\b)/i;
const BRAND_STRONG = [/citation\.co\.uk/i, /^\s*citation(?:\s+(?:ltd|limited|plc|group|training|elearning|e-learning|certificate))?\s*$/im, /\bcitation\s+(?:ltd|limited|plc|group)\b/i, /\bcitation\s+certificate\b/i, /^\s*citation\s+(?:certificate\s+of\s+completion|this\s+is\s+to\s+acknowledge)\b/i, /\bcertificate\s+(?:of\s+completion\s+)?(?:from|by|issued\s+by)\s+citation\b/i];

/** Citation template signals. `brand` is only true for strong brand evidence (domain, logo line, company name). */
export function detectCitation(text, exclude = []) {
  let t = String(text || "");
  for (const e of exclude) if (e) t = t.split(e).join(" ");
  const brand = BRAND_STRONG.some(re => re.test(t));
  const template = /acknowledge[sd]?\s+that/i.test(t) || (brand && COMPLETED.test(t));
  return { brand, template };
}

const clean = s => String(s || "").replace(/[​­]/g, "").replace(/[ \t ]+/g, " ").trim();
/** Could be a person's name as printed (one word allowed; the name check flags it later). */
const plausible = s => {
  const n = clean(s).replace(/[,;:]+$/, "");
  if (!n || /\d/.test(n) || COMPANY.test(n) || STOP.test(n)) return false;
  if (!/^[\p{L}\p{M}'’.\- ]+$/u.test(n)) return false;
  const w = n.split(/\s+/);
  return w.length <= 5 && !/\b(?:certificate|completion|course|training|acknowledge|certify|successfully|completed|has|this|that|the|of)\b/i.test(n);
};
const looksName = s => plausible(s) && clean(s).split(/\s+/).length >= 2;
const splitLetters = s => /(?:^|\s)\p{Lu}\s\p{Ll}{2,}/u.test(s); // "T avua" — a split capital

/**
 * Read a Citation-style certificate. `lines` are layout lines ([{text,x,y,w,h}]) or plain strings.
 * Returns null when the template is not present.
 */
export function parseCitation(text, lines = null) {
  const raw = String(text || "");
  const L = (lines?.length ? lines : raw.split(/\r?\n/)).map(l => (typeof l === "string" ? { text: l } : l)).map(l => ({ ...l, text: clean(l.text) })).filter(l => l.text);
  const joined = L.map(l => l.text).join("\n");
  const det = detectCitation(joined + "\n" + raw);
  if (!det.template) return null;
  const out = { brand: det.brand, name: "", nameNote: "", employer: "", title: "", titleNote: "", issue: "", expiry: "", reasons: {}, learnerBox: null, ambiguous: false };

  // Offsets of each line within `joined`, so text anchors can be mapped back to lines/coordinates.
  const starts = []; let pos = 0;
  for (const l of L) { starts.push(pos); pos += l.text.length + 1; }
  const lineAt = off => { let i = 0; while (i + 1 < starts.length && starts[i + 1] <= off) i++; return i; };

  const a = ANCHOR.exec(joined);
  const rest = a ? joined.slice(a.index + a[0].length) : "";
  const c = a ? COMPLETED.exec(rest) : COMPLETED.exec(joined);
  if (!a) out.reasons.name = "The wording “This is to acknowledge that” was not found";
  else if (!c) out.reasons.name = "The wording “has successfully completed” was not found after the learner";

  // ---- learner and employer ----
  if (a && c) {
    const block = rest.slice(0, c.index);
    const firstLine = lineAt(a.index + a[0].length), lastLine = lineAt(a.index + a[0].length + c.index);
    const box = L.slice(firstLine, lastLine + 1).filter(l => Number.isFinite(l.y));
    const anchorLine = L[lineAt(a.index)], doneLine = L[lastLine];
    if (Number.isFinite(anchorLine?.y) && Number.isFinite(doneLine?.y)) out.learnerBox = { top: anchorLine.y + (anchorLine.h || 0), bottom: doneLine.y, lines: box.length };
    // Segments: one per line, then split "Name of Employer" written on one line.
    let segs = block.split(/\n/).map(clean).filter(Boolean);
    const ofAt = segs.findIndex(s => /^of[:,]?$/i.test(s));
    let name = "", employer = "";
    if (ofAt > 0) {
      const before = segs.slice(0, ofAt), after = segs.slice(ofAt + 1);
      name = before.filter(looksName).length === 1 ? before.find(looksName) : before.length === 1 ? before[0] : "";
      employer = after.join(" ");
      if (!name && before.length > 1) out.ambiguous = true;
    } else if (ofAt === 0) {
      // "of" printed first: the text layer order is scrambled. Use the shape of each segment.
      const people = segs.slice(1).filter(s => looksName(s) && !COMPANY.test(s));
      if (people.length === 1) { name = people[0]; employer = segs.slice(1).filter(s => s !== name).join(" "); }
      else out.ambiguous = segs.length > 2;
    } else {
      const inline = segs.map(s => s.match(/^(.+?)\s+of\s+(.+)$/i)).find(m => m && looksName(m[1]));
      if (inline) { name = inline[1]; employer = inline[2]; }
      else {
        const people = segs.filter(s => looksName(s));
        const firms = segs.filter(s => COMPANY.test(s));
        if (people.length === 1) { name = people[0]; employer = firms.join(" "); }
        else if (people.length > 1) { out.ambiguous = true; }
        else if (segs.length === 1 && !firms.length) name = segs[0];
      }
    }
    name = clean(name).replace(/[,;:]+$/, "");
    if (name && !plausible(name)) {
      out.reasons.name = "Text after “acknowledge that” does not look like a person’s name (“" + name.slice(0, 60) + "”)";
      name = "";
    }
    const onlyEmployer = segs.length && segs.every(x => /^of[:,]?$/i.test(x) || COMPANY.test(x));
    if (!name && !out.reasons.name) out.reasons.name = out.ambiguous ? "Several possible names between “acknowledge that” and “has successfully completed”; not guessed"
      : !segs.length || onlyEmployer ? (onlyEmployer ? "Only the employer is printed as text after “acknowledge that”" : "No text between “acknowledge that” and “has successfully completed”") + " (the name may be drawn as an image)"
      : "Could not separate the learner from the employer";
    if (out.ambiguous && !name) out.nameNote = "ambiguous";
    if (name && splitLetters(name)) out.nameNote = "Name may contain split letters — check spelling";
    out.name = name;
    out.employer = clean(employer);
  }

  // ---- course title ----
  const after = c ? (a ? rest.slice(c.index + c[0].length) : joined.slice(c.index + c[0].length)) : "";
  if (c) {
    const titleLines = [];
    for (const line of after.split(/\n/).map(clean)) {
      if (!line) continue;
      const stop = STOP.exec(line);
      const head = stop ? line.slice(0, stop.index).trim() : line;
      if (head) titleLines.push(head);
      if (stop || titleLines.length >= 3) break;
    }
    const title = mendSplitWords(titleLines.join(" ")).replace(/\s*[-–—]\s*/g, " - ").replace(/^[\s:,-]+|[\s.:,;-]+$/g, "").replace(/\s+/g, " ");
    if (title && title.length >= 3 && title.length <= 120 && /\p{L}{3}/u.test(title)) out.title = title;
    else out.reasons.accreditations = "No course title found after “has successfully completed”";
  } else out.reasons.accreditations = "The wording “has successfully completed” was not found";

  // ---- dates: label then date on the same line, the next line, or paired in order ----
  const labels = { issue: /presented\s+on|date\s+of\s+issue|issue\s+date|date\s+of\s+completion|completion\s+date|completed\s+on/i, expiry: /expiry\s+date|date\s+of\s+expiry|expiry|expires|valid\s+(?:until|to)/i };
  const dateRe = new RegExp("^\\s*[:\\-–]?\\s*" + DATE, "i");
  const tokens = [];
  joined.split(/\n/).forEach((line, li) => {
    const re = new RegExp("(" + labels.issue.source + ")|(" + labels.expiry.source + ")|" + DATE, "gi");
    for (const m of line.matchAll(re)) tokens.push({ li, kind: m[1] ? "issue" : m[2] ? "expiry" : "date", value: m[3] || "", end: m.index + m[0].length, line });
  });
  const used = new Set();
  const pending = [];
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    if (t.kind === "date") {
      if (used.has(i)) continue;
      const p = pending.shift();
      if (p && !out[p.kind]) { out[p.kind] = t.value; used.add(i); if (p.deferred) out.reasons[p.kind + "Paired"] = true; }
      continue;
    }
    const next = tokens[i + 1];
    const direct = next && next.kind === "date" && next.li === t.li && dateRe.test(t.line.slice(t.end));
    const nextLine = !pending.length && next && next.kind === "date" && next.li === t.li + 1 && dateRe.test(L[next.li]?.text || "");
    if (!out[t.kind] && (direct || nextLine)) { out[t.kind] = next.value; used.add(i + 1); i++; }
    else if (!out[t.kind]) pending.push({ kind: t.kind, deferred: true });
  }
  for (const k of ["issue", "expiry"]) out[k] = out[k].replace(/,/g, "").replace(/\s*([./-])\s*/g, "$1");
  return out;
}

/** Layout lines from pdf.js text items and the page viewport (scale 1). */
export function linesFromPdfItems(items, viewport) {
  const frags = [];
  for (const it of items) {
    if (!it.str || !it.transform) continue;
    const [, , c, d, e, f] = it.transform;
    const h = Math.hypot(c, d) || it.height || 0;
    const p0 = viewport.convertToViewportPoint(e, f), p1 = viewport.convertToViewportPoint(e + (it.width || 0), f + h);
    const x = Math.min(p0[0], p1[0]), y = Math.min(p0[1], p1[1]);
    frags.push({ str: it.str, x, y, w: Math.abs(p1[0] - p0[0]), h: Math.abs(p1[1] - p0[1]) });
  }
  return layoutLines(frags);
}

/**
 * Learner name from local OCR of the learner area (or the whole page).
 * Returns { name, reason }. Only a single clear candidate is returned; nothing is guessed.
 */
export function learnerFromOcr(text) {
  const full = parseCitation(text);
  if (full?.name) return { name: full.name, reason: "" };
  const lines = String(text || "").split(/\r?\n/).map(clean).map(l => l.replace(/^[^\p{L}]+|[^\p{L}.]+$/gu, ""))
    .filter(l => l && !ANCHOR.test(l) && !COMPLETED.test(l) && !/^of$/i.test(l) && !/^(?:this\s+is\s+to|certificate|of\s+completion)/i.test(l));
  const people = [...new Set(lines.filter(looksName))];
  if (people.length === 1) return { name: people[0], reason: "" };
  return { name: "", reason: people.length > 1 ? "OCR found several possible names (" + people.slice(0, 3).join(", ") + "); not guessed" : "OCR did not find a clear name" };
}

