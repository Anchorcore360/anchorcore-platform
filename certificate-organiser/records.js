// Record state helpers and the export planner. Pure functions, no DOM.
import { safe, unique, csvCell, dateUK, REQUIRED, FIELDS } from "./core.js?v=openreach2";
import { groupPeople, personKey } from "./people.js";
import { buildXlsx } from "./writers.js";
import { nameFragment } from "./swqr.js";

/** Apply a reading without overwriting anything the user has edited. */
export function applyReading(it, x, raw, info = null) {
  const first = !it.readOnce;
  const before = JSON.stringify([it.values, it.accreditations]);
  for (const k of FIELDS) {
    if (it.edited[k]) continue;
    const v = x.values[k];
    if (v || first) {
      it.values[k] = v || "";
      if (x.flags[k]) it.flags[k] = x.flags[k]; else delete it.flags[k];
    }
  }
  if (!it.edited.accreditations && (x.accreditations.length || first)) {
    const modules = new Map(it.accreditations.map(a => [a.title.toLowerCase(), a.module]));
    it.accreditations = x.accreditations.map(a => ({ ...a, module: modules.get(a.title.toLowerCase()) || "" }));
    if (x.flags.accreditations) it.flags.accreditations = x.flags.accreditations; else delete it.flags.accreditations;
  }
  // Merged front + back: the learner comes from the matched front card only when the user confirmed the merge.
  if (it.inherit?.name && !it.edited.name) {
    const read = String(it.values.name || "").trim(), inh = it.inherit;
    const unusable = !read || nameFragment(read) || /^(?:missing|Only one word|Contains numbers|Unusual characters|Looks like)/.test(x.flags.name || "");
    if (unusable) {
      it.values.name = inh.name;
      if (inh.confirmed) delete it.flags.name; else it.flags.name = "Learner taken from the matched front card — check";
    } else if (personKey(read) !== personKey(inh.name)) {
      if (inh.confirmed) { it.values.name = inh.name; it.flags.name = "Merged reading says “" + read + "”; kept the confirmed front-card name — check"; }
      else it.flags.name = "Front card said “" + inh.name + "” — check which is right";
    }
    info = { ...(info || {}), notes: [...(info?.notes || []), "Learner inherited from front card " + inh.from + (inh.confirmed ? " (confirmed)" : "")] };
  }
  if (x.flags.content) it.flags.content = x.flags.content; else delete it.flags.content;
  it.suggestions = x.suggestions;
  it.raw = raw;
  it.info = info;
  if (!first && before !== JSON.stringify([it.values, it.accreditations])) it.confirmed = false;
  it.readOnce = true;
}

/** Plain-language description of how a record was read, for the "View extracted text" panel. */
export function extractionSummary(it) {
  const info = it.info || {};
  const rows = [["Text source", info.source || (it.raw ? "Unknown" : "Not read yet")]];
  if (info.template) rows.push(["Template", info.template]);
  if (info.steps?.length) rows.push(["Extra local steps", info.steps.join("; ")]);
  for (const n of info.notes || []) rows.push(["Note", n]);
  const v = it.values || {}, reasons = info.reasons || {};
  const missing = { name: !String(v.name || "").trim(), accreditations: !(it.accreditations || []).some(a => a.title?.trim()), expiry: !v.expiry, issue: !v.issue, body: !v.body };
  for (const [k, gap] of Object.entries(missing)) {
    if (!gap) continue;
    if (reasons[k]) rows.push(["Why " + (FIELD_LABELS[k] || k).toLowerCase() + " is blank", reasons[k]]);
    else if (k !== "body" && k !== "issue") rows.push(["Why " + (FIELD_LABELS[k] || k).toLowerCase() + " is blank", "Not found in the extracted text"]);
  }
  for (const k of Object.keys(it.edited || {})) if (it.edited[k]) { rows.push(["Edited by you", "Read again will not change edited fields"]); break; }
  return rows;
}

export const courseOf = item => (item.accreditations || []).map(a => a.title).filter(Boolean).join(" + ");
export const evidenceExt = item => (item.prep?.blob ? item.prep.ext : item.ext);

const DESCRIPTIONS = {
 SA006:"Safe Working in Civils", "OPENREACH K8":"Hand Rodding in the UG Network", "OPENREACH CD1":"Core Drilling 1",
 "IPAF 1B":"Static Boom", "IPAF 3A":"Mobile Vertical", "IPAF 3B":"Mobile Boom",
 "NRSWA LA":"Location and avoidance of underground apparatus",
 "NRSWA O1":"Signing, lighting and guarding", "NRSWA O2":"Excavation in the highway",
 "NRSWA O3":"Reinstatement and compaction of backfill materials",
 "NRSWA O4":"Reinstatement of sub-base and base in non-bituminous materials",
 "NRSWA O5":"Reinstatement in cold-lay bituminous materials", "NRSWA O6":"Reinstatement in hot-lay bituminous materials",
 "NRSWA O7":"Reinstatement of modular surfaces and concrete footways",
 EFAW:"Emergency First Aid at Work", FAW:"First Aid at Work"
};
for(const [s,o] of [[1,1],[2,2],[3,3],[4,4],[5,5],[6,6],[7,7]]) DESCRIPTIONS["NRSWA S"+s]="Monitoring "+DESCRIPTIONS["NRSWA O"+o].toLowerCase();
export function exportCourseParts(a) {
 const title=String(a.title||"").trim();
 const match=title.match(/^(SA\s*\d{3}[A-Z]?|NRSWA\s+(?:LA|[OS]\d)|IPAF\s+[1-3][ab]|Openreach\s+(?:K\d+|CD\d+|Q\d+)|PIA\s+S\d|EFAW|FAW)(?=$|[\s:–-])/i);
 const code=match?.[1]?.replace(/^SA\s+/i,"SA")||"";
 const supplied=String(a.description||"").trim()||(code?title.slice(match[1].length).replace(/^[\s:–-]+/,""):title);
 return [code||"No course code",supplied||DESCRIPTIONS[code.toUpperCase()]||"Description unconfirmed"];
}

export function defaultBaseName(item) {
  const v = item.values || {};
  const accs=(item.accreditations||[]).filter(a=>a.title);
  const parts=accs.map(exportCourseParts);
  const codes=parts.map(p=>p[0]).join(" + ")||"No course code";
  const descriptions=parts.map(p=>p[1]).join(" + ")||"Unknown accreditation";
  const dates=[...new Set(accs.map(a=>a.expiry||v.expiry).filter(Boolean))];
  const expiry=dates.length>1?"Multiple expiries":dates[0]||v.expiry||"Expiry unconfirmed";
  const fixed=[v.name||"Unknown learner",codes,descriptions,expiry].map(safe);
  fixed[0]=fixed[0].slice(0,50); fixed[1]=fixed[1].slice(0,65);
  const budget=Math.max(12,150-fixed[0].length-fixed[1].length-fixed[3].length-9);
  if(fixed[2].length>budget)fixed[2]=fixed[2].slice(0,budget-3).trimEnd()+"...";
  return fixed.join(" - ");
}
export const evidenceName = item => safe(item.filename || defaultBaseName(item)) + "." + evidenceExt(item);

/** Flags that still apply: anything the user has edited or confirmed is no longer an exception. */
export function activeFlags(item) {
  const out = {};
  for (const [k, v] of Object.entries(item.flags || {})) if (!item.edited?.[k]) out[k] = v;
  const v = item.values || {};
  // Re-check required fields against current values, so clearing a field re-flags it.
  if (!String(v.name || "").trim()) out.name = "missing";
  if (!(item.accreditations || []).some(a => a.title?.trim())) out.accreditations = "missing";
  if (!v.expiry) out.expiry = "missing";
  else if (v.expiry !== "No expiry" && !dateUK(v.expiry)) out.expiry = "Not a valid date (DD.MM.YYYY)";
  for (const k of ["issue", "pass"]) if (v[k] && !dateUK(v[k])) out[k] = "Not a valid date (DD.MM.YYYY)";
  if (item.error) out.read = item.error;
  return out;
}

/** "junk" | "waiting" | "attention" | "ok" | "confirmed" */
export function stateOf(item) {
  if (item.junk) return "junk";
  if (!item.readDone) return "waiting";
  if (item.confirmed) return "confirmed";
  return Object.keys(activeFlags(item)).length ? "attention" : "ok";
}
export const isResolved = item => ["ok", "confirmed"].includes(stateOf(item));

/** Problems that block confirming a record (the user must fix these, not just accept them). */
export function confirmProblems(item) {
  const v = item.values || {};
  const p = [];
  if (!String(v.name || "").trim()) p.push("learner name");
  if (!(item.accreditations || []).some(a => a.title?.trim())) p.push("at least one accreditation");
  if (v.expiry !== "No expiry" && !dateUK(v.expiry)) p.push("a valid expiry date or “No expiry”");
  for (const k of ["issue", "pass"]) if (v[k] && !dateUK(v[k])) p.push("a valid " + k + " date");
  return p;
}

export const FIELD_LABELS = { name: "Learner name", accreditations: "Accreditations", expiry: "Expiry date", issue: "Issue date", body: "Awarding body", id: "Certificate number", pass: "Pass date", assessor: "Assessor", read: "Reading", content: "Content" };
export const REQUIRED_FIELDS = REQUIRED;

/** People grouping for the organise screen, using only exportable (non-junk, read) items. */
export function peopleFor(items, separate) {
  return groupPeople(items.filter(i => !i.junk && i.readDone).map(i => ({ id: i.id, name: i.values.name, person: i.person, item: i })), { separate });
}

const REGISTER = ["Folder", "Learner", "Accreditation", "Awarding body", "Certificate number", "Issue date", "Expiry date", "Status", "Notes", "Exported file", "Original file"];
const toCSV = rows => rows.map(r => r.map(csvCell).join(",")).join("\r\n");

/** Fields available to the master register and to custom column mappings. */
export const REGISTER_FIELDS = {
  learner: "Learner", provider: "Provider / awarding body", code: "Course code", course: "Course / unit description",
  accreditation: "Accreditation (as read)", issue: "Issue date", expiry: "Expiry date", registration: "Registration / certificate number",
  evidence: "Evidence file (relative path)", status: "Status", folder: "Learner folder", assessor: "Assessor", pass: "Pass date",
  location: "Training location", original: "Original file", notes: "Notes",
};
const MASTER = ["learner", "provider", "code", "course", "accreditation", "issue", "expiry", "registration", "evidence", "status", "original", "notes"];
/** A short, stable token for one record, used only when two evidence files would get the same name. */
export function shortRef(item) {
  let h = 0x811c9dc5;
  for (const ch of String(item.hash || "") + "|" + (item.original || "") + "|" + item.id) { h ^= ch.charCodeAt(0); h = Math.imul(h, 0x01000193) >>> 0; }
  return h.toString(36).padStart(6, "0").slice(-6);
}
/**
 * Parse a custom column mapping: one "Column heading = field" per line (field keys from REGISTER_FIELDS).
 * Returns { mapping: [{ header, field }], errors: [string] }.
 */
export function parseMapping(text) {
  const mapping = [], errors = [];
  for (const [i, raw] of String(text || "").split(/\r?\n/).entries()) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const m = line.match(/^(.+?)\s*=\s*([a-z]+)\s*$/i);
    if (!m) { errors.push("Line " + (i + 1) + ": use “Column heading = field”"); continue; }
    const field = m[2].toLowerCase();
    if (!REGISTER_FIELDS[field]) { errors.push("Line " + (i + 1) + ": unknown field “" + m[2] + "”"); continue; }
    mapping.push({ header: m[1].trim().slice(0, 120), field });
  }
  if (!mapping.length && !errors.length) errors.push("Add at least one column");
  return { mapping, errors };
}
export const DEFAULT_MAPPING = MASTER.map(k => REGISTER_FIELDS[k] + " = " + k).join("\n");

/**
 * Work out every path in the export ZIP.
 * options: { layout: "person" | "person-qualification" | "flat", includeUnresolved, includeOriginals,
 *            folderNames: Map(personKey -> folder), separate: Set, duplicates: Map(id -> {of, reason}),
 *            confirmedOnly, onlyPeople: Set(personKey) | null, evidencePack, xlsx, mapping: [{header, field}] | null }
 * Returns { entries: [{ path, item, kind } | { path, text } | { path, sheets } | { path, pack }], exported, held, excluded, rows, archiveName }.
 */
export function planExport(items, { layout = "person", includeUnresolved = false, includeOriginals = true, folderNames = new Map(), separate = new Set(), duplicates = new Map(), confirmedOnly = false, onlyPeople = null, evidencePack = false, xlsx = true, mapping = null } = {}) {
  const used = new Set(), folderUsed = new Map(), entries = [], register = [REGISTER], perFolder = new Map();
  const accRows = [["Learner", "Accreditation", "Awarding body", "Issue date", "Expiry date", "Evidence file"]];
  const { groups } = peopleFor(items, separate);
  const folderFor = new Map();
  for (const g of groups) {
    let base = safe(folderNames.get(g.key) || g.label || "Unassigned"), name = base, n = 2;
    while ([...folderUsed.keys()].includes(name.toLowerCase())) name = base + " (" + n++ + ")";
    folderUsed.set(name.toLowerCase(), g.key);
    folderFor.set(g.key, name);
  }
  const originalsDone = new Set(), excluded = [], rows = [], packs = new Map(), fileOwner = new Map();
  let exported = 0, held = 0;
  const exportedPeople = new Map();
  const byId = new Map(items.map(i => [i.id, i]));
  for (const item of items) {
    const key = item.person || personKey(item.values.name);
    if (onlyPeople && !onlyPeople.has(key)) continue;
    if (item.junk) {
      if (!/^Combined into merged evidence/.test(item.junkReason || "")) excluded.push({ item, reason: "In junk" + (item.junkReason ? " (" + item.junkReason + ")" : "") });
      continue;
    }
    if (!item.readDone) { excluded.push({ item, reason: "Not read yet" }); continue; }
    const resolved = confirmedOnly ? !!item.confirmed && isResolved(item) : isResolved(item);
    if (!resolved && !includeUnresolved) {
      held++;
      excluded.push({ item, reason: !isResolved(item) ? "Needs a check: " + Object.entries(activeFlags(item)).map(([k, v]) => (FIELD_LABELS[k] || k) + " " + (v === "missing" ? "missing" : v)).join("; ") : !key ? "No learner assigned" : "Not confirmed yet" });
      continue;
    }
    const folder = folderFor.get(key) || "Unassigned";
    exportedPeople.set(key, folder);
    const root = resolved ? "" : "_Needs review/";
    let file = evidenceName(item);
    const dir = layout === "flat" ? root : root + folder + "/";
    // Two different records with the same name: add a short stable reference instead of a counter.
    const prior = fileOwner.get((dir + file).toLowerCase());
    if (prior !== undefined && prior !== item.id) file = file.replace(/(\.[^.]+)$/, " - ref " + shortRef(item) + "$1");
    fileOwner.set((dir + file).toLowerCase(), item.id);
    const titles = item.accreditations.map(a => a.title).filter(Boolean);
    const paths = layout === "flat" ? [root + file]
      : layout === "person-qualification" ? (titles.length ? titles : ["Unknown accreditation"]).map(t => root + folder + "/" + safe(t) + "/" + file)
      : [root + folder + "/" + file];
    const placed = paths.map(p => unique(p, used));
    for (const path of placed) entries.push({ path, item, kind: "evidence" });
    exported++;
    const notes = [
      ...Object.entries(activeFlags(item)).map(([k, v]) => (FIELD_LABELS[k] || k) + ": " + v),
      duplicates.get(item.id) ? "Possible duplicate: " + duplicates.get(item.id).reason : "",
      item.prep?.steps?.length ? "Prepared: " + item.prep.steps.join(", ") : "",
      item.mergedFrom?.length ? "Merged from: " + item.mergedFrom.map(id => byId.get(id)?.original).filter(Boolean).join(", ") : "",
    ].filter(Boolean).join("; ");
    const v = item.values;
    const status = resolved ? (item.confirmed ? "Confirmed" : "Read automatically") : "Needs review";
    const row = [layout === "flat" ? "" : folder, v.name, courseOf(item), v.body, v.id, v.issue, v.expiry, status, notes, placed[0].split("/").pop(), item.original];
    register.push(row);
    if (!perFolder.has(root + folder)) perFolder.set(root + folder, [REGISTER.slice(1)]);
    perFolder.get(root + folder).push(row.slice(1));
    const originals = item.mergedFrom?.length ? item.mergedFrom.map(id => byId.get(id)?.original).filter(Boolean).join(" + ") : item.original;
    item.accreditations.filter(a => a.title).forEach((a, n) => {
      accRows.push([v.name, a.title, v.body, v.issue, a.expiry || v.expiry, placed[0].split("/").pop()]);
      const [code, course] = exportCourseParts(a);
      // One evidence file may back several rows (e.g. every unit on one card).
      const evidence = layout === "person-qualification" ? placed[Math.min(n, placed.length - 1)] : placed[0];
      if (resolved) rows.push({ learner: v.name, provider: v.body, code, course, accreditation: a.title, issue: v.issue, expiry: a.expiry || v.expiry,
        registration: v.id, evidence, status, folder: layout === "flat" ? "" : folder, assessor: v.assessor, pass: v.pass, location: v.location, original: originals, notes });
    });
    if (evidencePack && resolved && layout !== "flat") { if (!packs.has(folder)) packs.set(folder, []); packs.get(folder).push(item); }
    // Preserve every original source of a confirmed merge in the local export.
    if (includeOriginals && item.mergedFrom?.length) {
      const sourceIds=[...item.mergedFrom], visited=new Set();
      while(sourceIds.length){
        const source=byId.get(sourceIds.pop());
        if(!source||visited.has(source.id))continue;
        visited.add(source.id);
        if(source.mergedFrom?.length){sourceIds.push(...source.mergedFrom);continue;}
        const key=source.sourceId||source.id;
        if(originalsDone.has(key))continue;
        originalsDone.add(key);
        entries.push({path:unique("_Originals/"+safe(source.original.replace(/\.[^.]+$/,""))+"."+source.ext,used),item:source,kind:"original"});
      }
    }
    if (includeOriginals && item.prep?.blob && !originalsDone.has(item.sourceId)) {
      originalsDone.add(item.sourceId);
      entries.push({ path: unique("_Originals/" + safe(item.original.replace(/\.[^.]+$/, "")) + "." + item.ext, used), item, kind: "original" });
    }
  }
  for (const [folder, list] of packs) entries.push({ path: unique(folder + "/" + safe(folder) + " - Evidence pack.pdf", used), pack: list, title: folder + " evidence" });
  if (exported) {
    entries.push({ path: "Certificate register.csv", text: toCSV(register) });
    entries.push({ path: "Accreditations.csv", text: toCSV(accRows) });
    if (layout !== "flat") for (const [folder, r] of perFolder) if (r.length > 1) entries.push({ path: unique(folder + "/Certificate register.csv", used), text: toCSV(r) });
    const notExported = [["File", "Learner", "Reason"], ...excluded.map(x => [x.item.original, x.item.values?.name || "", x.reason])];
    if (xlsx) entries.push({ path: "Master register.xlsx", sheets: [{ name: "Register", rows: [MASTER.map(k => REGISTER_FIELDS[k]), ...rows.map(r => MASTER.map(k => r[k] ?? ""))] }, { name: "Not exported", rows: notExported }] });
    if (mapping?.length) {
      const mapped = [mapping.map(m => m.header), ...rows.map(r => mapping.map(m => r[m.field] ?? ""))];
      entries.push({ path: "Custom mapped register.csv", text: toCSV(mapped) });
      if (xlsx) entries.push({ path: "Custom mapped register.xlsx", sheets: [{ name: "Register", rows: mapped }] });
    }
  }
  const archiveName = exportedPeople.size === 1 && !exportedPeople.has("") && ![...exportedPeople.values()].includes("Unassigned")
    ? [...exportedPeople.values()][0] : exportedPeople.size > 1 ? "Multiple Learners" : "Unassigned Certificates";
  return { entries, exported, held, excluded, rows, archiveName };
}

/** Build a ZIP from a plan. `content(item, kind)` returns the Blob/Uint8Array to store. */
/** `pack(items, title)` returns PDF bytes for an evidence pack; a failed pack is reported, never fatal. */
export async function buildZip(JSZip, plan, content, { pack = null } = {}) {
  const zip = new JSZip(), problems = [];
  for (const e of plan.entries) {
    if (e.sheets) zip.file(e.path, await buildXlsx(JSZip, e.sheets));
    else if (e.pack) {
      if (!pack) continue;
      try { zip.file(e.path, await pack(e.pack, e.title)); } catch (err) { problems.push(e.path + ": " + (err.message || err)); }
    } else zip.file(e.path, e.text ?? content(e.item, e.kind));
  }
  if (problems.length) zip.file("_Export problems.txt", "These files could not be created. All evidence files are still included.\r\n" + problems.join("\r\n"));
  zip.problems = problems;
  return zip;
}

