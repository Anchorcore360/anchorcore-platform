// SWQR (Street Works Qualifications Register) card reading. Pure functions, no DOM.
// Rules: visible unit codes come first, descriptions confirm or correct the operative (O) /
// supervisor (S) letter, conditional wording never creates a unit, invalid codes are rejected.

const DATE = /(\d{1,2}[./-]\d{1,2}[./-]\d{4}|\d{1,2}(?:st|nd|rd|th)?\s+[A-Za-z]{3,9}\s+\d{4})/;

/** Unit numbers and their printed descriptions. Operative units are O1–O7, supervisor units S1–S7. */
export const SWQR_UNITS = [
  ["LA", /location\s+and\s+avoidance\s+of\s+underground\s+apparatus/i, "Location and avoidance of underground apparatus"],
  ["1", /signing[,\s]+lighting\s+and\s+guarding/i, "Signing, lighting and guarding"],
  ["2", /excavation\s+in\s+the\s+highway/i, "Excavation in the highway"],
  ["3", /reinstatement\s+and\s+compaction\s+of\s+backfill\s+materials/i, "Reinstatement and compaction of backfill materials"],
  ["4", /reinstatement\s+of\s+sub[-\s]*base\s+and\s+base\s+in\s+non[-\s]*bituminous\s+materials/i, "Reinstatement of sub-base and base in non-bituminous materials"],
  ["5", /reinstatement\s+in\s+cold[-\s]*lay\s+bituminous\s+materials/i, "Reinstatement in cold-lay bituminous materials"],
  ["6", /reinstatement\s+in\s+hot[-\s]*lay\s+bituminous\s+materials/i, "Reinstatement in hot-lay bituminous materials"],
  ["7", /reinstatement\s+of\s+modular\s+surfaces\s+and\s+concrete\s+footways/i, "Reinstatement of modular surfaces and concrete footways"],
];
export const VALID_UNIT = /^(?:LA|[OS][1-7])$/;
export const unitDescription = code => {
  const c = String(code || "").toUpperCase().replace(/^NRSWA\s+/, "");
  if (!VALID_UNIT.test(c)) return "";
  const row = SWQR_UNITS.find(([k]) => k === (c === "LA" ? "LA" : c.slice(1)));
  if (!row) return "";
  return c[0] === "S" ? "Monitoring " + row[2].charAt(0).toLowerCase() + row[2].slice(1) : row[2];
};

export const isSwqr = text => /\bSWQR\b|street\s+works\s+qualifications?\s+register/i.test(String(text || ""));

// Sentences that describe requirements or conditions, never a held unit.
const CONDITIONAL = /^\s*(?:if|where|when|unless|only|must|should|note|holders?|requires?|to\s+(?:hold|supervise))\b|\b(?:if\s+(?:the|a|you|held)|unless|provided\s+that|must\s+(?:hold|have|be)|is\s+required|are\s+required|requires?|prerequisite|qualified\s+in:|key\s+certificates:|valid\s+only|only\s+valid|in\s+conjunction\s+with|eligible)\b/i;

/** Card role from headings: "S" (supervisor), "O" (operative) or "" when unclear. */
export function cardRole(text) {
  const lines = String(text || "").split(/\n/).filter(l => !CONDITIONAL.test(l));
  const s = lines.some(l => /\bsupervisor\b/i.test(l)), o = lines.some(l => /\boperatives?\b/i.test(l));
  return s && !o ? "S" : o && !s ? "O" : "";
}

/**
 * Units printed on an SWQR card (or NRSWA unit certificate).
 * Returns { rows: [{ title, expiry, uncertain, note }], rejected: [string], role }.
 */
export function parseSwqrUnits(text) {
  const lines = String(text || "").replace(/\r/g, "").split(/\n/).map(l => l.trim());
  const role = cardRole(text);
  const rows = [], rejected = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!line || CONDITIONAL.test(line)) continue;
    const pm = line.match(/^(?:unit\s*)?(LA|[OS0]\s?\d{1,2})(?=[\s:.\-–]|$)/i);
    const printed = pm ? pm[1].toUpperCase().replace(/\s/g, "").replace(/^0/, "O") : "";
    const desc = SWQR_UNITS.find(([, re]) => re.test(line));
    const monitor = /\bmonitor(?:ing)?\b/i.test(line);
    if (!printed && !desc) continue;
    let expiry = line.match(DATE)?.[1] || "";
    // Date printed on the next line on its own (two-line rows).
    if (!expiry && /^\s*(?:exp(?:iry|ires)?\s*[:\-]?\s*)?\S+\s*$/i.test(lines[i + 1] || "") && DATE.test(lines[i + 1] || "")) expiry = lines[i + 1].match(DATE)[1];
    let code = "", uncertain = false, note = "";
    const descCode = desc ? (desc[0] === "LA" ? "LA" : (monitor ? "S" : role === "S" ? "" : "O") + desc[0]) : "";
    if (printed && !VALID_UNIT.test(printed)) {
      // e.g. O8 or S9: not a recognised unit. Never keep it; fall back to the description only if one is printed.
      rejected.push(printed + " is not a valid SWQR unit code");
      if (!desc) continue;
      code = descCode.length > 1 || descCode === "LA" ? descCode : role + desc[0];
      uncertain = true; note = "Printed " + printed + " is invalid; read from the description — check";
    } else if (printed && desc) {
      code = printed;
      if (printed === "LA" || descCode === "LA") {
        if (printed !== descCode) { uncertain = true; note = "Code and description disagree — check"; }
      } else {
        const dLetter = descCode[0] && descCode.length > 1 ? descCode[0] : "";
        if (printed.slice(1) !== desc[0]) { uncertain = true; note = "Code and description disagree — check"; }
        if (dLetter && dLetter !== printed[0]) {
          // Description says monitoring (S) or not (O). Prefer the letter the card heading agrees with.
          if (role === dLetter || dLetter === "S") { code = dLetter + printed.slice(1); note = "Corrected " + printed + " to " + code + " from the description — check"; }
          else note = "Description suggests " + dLetter + printed.slice(1) + " — check";
          uncertain = true;
        }
      }
    } else if (printed) {
      code = printed;
      if (role && printed !== "LA" && printed[0] !== role) { uncertain = true; note = "Unit letter does not match the card type — check"; }
    } else {
      // Description only: accept as a held unit only when it looks like a table row (has a date) or a clear letter.
      if (descCode === "LA" || descCode.length > 1) code = descCode;
      else code = (role || "O") + desc[0];
      uncertain = !expiry;
      if (uncertain) note = "Unit inferred from its description only — check";
    }
    if (!VALID_UNIT.test(code)) { rejected.push(code + " is not a valid SWQR unit code"); continue; }
    const title = "NRSWA " + code;
    const prior = rows.find(r => r.title === title);
    if (prior) { if (!prior.expiry && expiry) prior.expiry = expiry; continue; }
    rows.push({ title, expiry, uncertain, note });
  }
  return { rows, rejected: [...new Set(rejected)], role };
}

/** Every SWQR / registration number printed, normalised to digits only. */
export function registrationNumbers(text) {
  const t = String(text || "");
  const out = [];
  const re = /\b(?:SWQR|registration|reg\.?|card)\s*(?:no\.?|number|num\.?|#)?\s*[:#.]?\s*(\d[\d \-]{4,16}\d)\b/gi;
  for (const m of t.matchAll(re)) {
    const d = m[1].replace(/\D/g, "");
    if (d.length >= 6 && d.length <= 12 && !out.includes(d)) out.push(d);
  }
  return out;
}
export const normReg = s => String(s || "").replace(/[^0-9A-Za-z]/g, "").toUpperCase();

const LABEL_WORDS = /^(?:swqr|street|works|qualifications?|register|card|operative|supervisor|expiry|expires|date|birth|unit|units|code|name|holder|signature|valid|until|photo|number|reg|no|nrswa|monitoring|reinstatement|excavation|signing|lighting|guarding|highway|location|avoidance|issued?|the|and|of|in|for)$/i;
/**
 * Short or random OCR fragments that are not a learner name ("Ss Ee", "Ml", "Aa Bb Cc").
 * Returns a reason, or "" when the text could plausibly be a name.
 */
export function nameFragment(name) {
  const n = String(name || "").trim();
  if (!n) return "";
  const words = n.split(/\s+/);
  const letters = n.replace(/[^\p{L}]/gu, "");
  if (letters.length < 5) return "Too short to be a full name";
  if (words.some(w => LABEL_WORDS.test(w.replace(/[^\p{L}]/gu, "")))) return "Contains card wording";
  const real = words.filter(w => w.replace(/[^\p{L}]/gu, "").length >= 2);
  if (real.length < 2) return "Only fragments of text";
  if (!real.some(w => w.replace(/[^\p{L}]/gu, "").length >= 3)) return "Only fragments of text";
  if (real.some(w => w.length >= 3 && !/[aeiouyáéíóúàèìòùäëïöüâêîôû]/i.test(w))) return "Looks like random characters";
  if (words.filter(w => w.replace(/[^\p{L}]/gu, "").length === 1 && !/^\p{L}\.?$/u.test(w)).length) return "Looks like random characters";
  return "";
}

/**
 * What this card looks like: "front" (learner, photo, date of birth), "back" (unit list, no learner),
 * "both" (already merged) or "unknown".
 */
export function cardSide(text, { name = "", units = null } = {}) {
  const t = String(text || "");
  const u = units ?? parseSwqrUnits(t).rows.length;
  const named = !!String(name || "").trim() && !nameFragment(name);
  const personal = /date\s+of\s+birth|\bd\.?o\.?b\b|card\s*holder|cardholder|holder'?s?\s+signature/i.test(t);
  const frontish = personal || named;
  const backish = u > 0 || /qualifications?\s+held|units?\s+held|unit\s+code/i.test(t);
  // A back may repeat the name; only personal details plus units mean both sides are already present.
  if (frontish && backish) return u > 0 && personal && named ? "both" : u > 0 ? "back" : "front";
  return frontish ? "front" : backish ? "back" : "unknown";
}

