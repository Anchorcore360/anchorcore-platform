// Local OCR (tesseract.js, runs in a Web Worker in this browser) and the reading pipeline.
const createWorker = (...args) => window.Tesseract.createWorker(...args);
import { extract, combine, needsSecondPass, recognise, dateUK, FIELDS, reconcileName, wordConfidence, nameProblem } from "./core.js?v=openreach2";
import { loadImage, scaled, upscaled, rotate, cut, openPdf, renderPage, pageContent } from "./media.js";
import { learnerFromOcr, detectCitation } from "./citation.js";
import { linesText } from "./textlayout.js";

let worker = null, mode = null, progress = () => {};
export const onOcrProgress = fn => { progress = fn; };

// One worker, one job at a time: page-segmentation settings must not interleave between jobs.
let lock = Promise.resolve();
export function ocr(image, opts) {
  const job = lock.then(() => run(image, opts));
  lock = job.catch(() => {});
  return job;
}
async function run(image, { psm = "3", deskew = true } = {}) {
  worker ??= await createWorker("eng", 1, { workerPath:"https://cdn.jsdelivr.net/npm/tesseract.js@6.0.1/dist/worker.min.js",corePath:"https://cdn.jsdelivr.net/npm/tesseract.js-core@6.0.0",langPath:"https://tessdata.projectnaptha.com/4.0.0",logger: m => m.status === "recognizing text" && progress(m.progress) });
  if (psm !== mode) { await worker.setParameters({ tessedit_pageseg_mode: psm }); mode = psm; }
  const { data } = await worker.recognize(image, { rotateAuto: deskew }, { text: true, blocks: true });
  const words = (data.blocks || []).flatMap(b => b.paragraphs.flatMap(p => p.lines.flatMap(l => l.words))).map(w => ({ text: w.text, conf: w.confidence, box: w.bbox }));
  return { text: data.text || "", conf: data.confidence ?? 0, words };
}
export async function stopOcr() { await lock; if (worker) { await worker.terminate(); worker = null; mode = null; } }

const poor = r => r.conf < 60 || r.words.filter(w => w.conf > 70 && w.text.length > 2).length < 6;
/** Most longer words taller than wide means the page is lying on its side (Tesseract can still read it). */
const sideways = r => {
  const long = r.words.filter(w => w.text.length >= 4 && w.box);
  return long.length >= 3 && long.filter(w => w.box.y1 - w.box.y0 > 1.5 * (w.box.x1 - w.box.x0)).length >= long.length * 0.7;
};

/** Try quarter turns on a small copy; only rotate when another orientation reads clearly better. */
async function orientation(c, first) {
  const side = sideways(first);
  if (!poor(first) && !side) return 0;
  const small = scaled(c, 1400);
  let best = { deg: 0, conf: side ? -1 : first.conf };
  for (const deg of side ? [90, 270] : [90, 270, 180]) {
    const r = await ocr(rotate(small, deg), { deskew: false });
    if (r.conf > best.conf && !sideways(r)) best = { deg, conf: r.conf };
  }
  if (side) return best.conf >= 50 ? best.deg : 0;
  return best.conf >= first.conf + 15 && best.conf >= 45 ? best.deg : 0;
}

// ---------- user-taught layout rules (kept from the previous version, same storage keys) ----------
const LABEL_KEY = "rrta-organiser-layout-rules-v1", AREA_KEY = "rrta-organiser-visual-rules-v1";
const load = k => { try { const v = JSON.parse(localStorage.getItem(k) || "[]"); return Array.isArray(v) ? v : []; } catch { return []; } };
export const rules = {
  labels: load(LABEL_KEY).filter(r => r.marker && r.label && FIELDS.includes(r.field)),
  areas: load(AREA_KEY).filter(r => typeof r.marker === "string" && FIELDS.includes(r.field) && Array.isArray(r.box) && r.box.length === 4 && r.box.every(n => Number.isFinite(n) && n >= 0 && n <= 1)),
  saveArea(rule) {
    this.areas = this.areas.filter(a => !(a.marker.toLowerCase() === rule.marker.toLowerCase() && a.field === rule.field));
    this.areas.push(rule);
    try { localStorage.setItem(AREA_KEY, JSON.stringify(this.areas)); return true; } catch { return false; }
  },
  clear() { this.labels = []; this.areas = []; try { localStorage.removeItem(LABEL_KEY); localStorage.removeItem(AREA_KEY); } catch {} },
  get count() { return this.labels.length + this.areas.length; },
};
function applyLabelRules(raw, values) {
  const lines = String(raw).split(/\r?\n/), low = String(raw).toLowerCase();
  for (const rule of rules.labels) {
    if (values[rule.field] || !low.includes(rule.marker.toLowerCase())) continue;
    const i = lines.findIndex(l => l.trim().toLowerCase().startsWith(rule.label.toLowerCase()));
    if (i < 0) continue;
    let v = rule.where === "next" ? (lines[i + 1] || "").trim() : lines[i].trim().slice(rule.label.length).replace(/^[\s:–-]+/, "").trim();
    if (["issue", "expiry", "pass"].includes(rule.field)) v = dateUK(v);
    if (v && v.length <= 120) values[rule.field] = v;
  }
}
/** Parse an OCR'd snippet as a value for `field`. Returns "" unless exactly one clear value is found. */
export function areaValue(field, raw, labelledOnly = false) {
  const t = String(raw || "").trim();
  if (!t) return "";
  if (["issue", "expiry", "pass"].includes(field)) {
    const labels = { issue: "date\\s+of\\s+accreditation|accreditation\\s+date|date\\s+of\\s+issue|issue\\s+date|issued\\s+on|presented\\s+on|awarded", expiry: "(?:accreditation\\s+)?expiry(?:\\s+date)?|expires|expiring|valid\\s+until", pass: "date\\s+assessed|assessment\\s+date|pass\\s+date|completed\\s+on" };
    const datePattern = "(\\d{1,2}\\s*[./-]\\s*\\d{1,2}\\s*[./-]\\s*\\d{4}|\\d{1,2}(?:st|nd|rd|th)?\\s+[A-Za-z]{3,9}\\s+\\d{4})";
    const labelled = [...t.matchAll(new RegExp("\\b(?:"+labels[field]+")\\s*[:–-]?\\s*"+datePattern,"gi"))].map(m=>dateUK(m[1].replace(/\s*([./-])\s*/g,"$1"))).filter(Boolean);
    const distinct = [...new Set(labelled)];
    if(distinct.length) return distinct.length===1?distinct[0]:"";
    if(labelledOnly) return "";
    const found = t.match(/\b\d{1,2}[./-]\d{1,2}[./-]\d{4}\b|\b\d{1,2}(?:st|nd|rd|th)?\s+[A-Za-z]{3,9}\s+\d{4}\b/gi) || [];
    const valid = [...new Set(found.map(dateUK).filter(Boolean))];
    return valid.length === 1 ? valid[0] : "";
  }
  return t.replace(/\s+/g, " ").slice(0, 120);
}

/** Read one prepared item. Returns { reading, raw, rotated?, info } without touching the item. */
export async function readItem(item, { shouldStop = () => false, onStep = () => {} } = {}) {
  const step = async label => { await onStep(label); };
  const source = item.prep.blob || item.file;
  const isPdf = !item.prep.blob && item.ext === "pdf";
  // Everything here runs in this browser; `info` only describes where each value came from.
  const info = { source: "", steps: [], notes: [], layoutText: "", reasons: {}, template: "" };
  let first, raw = "", rotated = null, page = null;
  if (isPdf) {
    await step("Opening PDF");
    const doc = await openPdf(source);
    try {
      if (doc.numPages > 20) throw Error("More than 20 pages — check this document manually");
      let text = "", words = [], usedOcr = false, textPages = 0, layout = [], size = null;
      for (let n = 1; n <= doc.numPages && !shouldStop(); n++) {
        const of = doc.numPages > 1 ? " (page " + n + " of " + doc.numPages + ")" : "";
        await step("Extracting PDF text" + of);
        const pc = await pageContent(doc, n);
        if (pc.text.trim().length > 70) {
          text += pc.text + "\n"; textPages++;
          if (n === 1) size = { w: pc.width, h: pc.height };
          const offset = layout.length ? layout.at(-1).y + 1e4 : 0;
          layout.push(...pc.lines.map(l => ({ ...l, y: l.y + offset, page: n })));
          continue;
        }
        await step("OCR scanned page" + of);
        const c = await renderPage(doc, n, { scale: 2 });
        if (n === 1) page = c;
        const r = await ocr(c);
        text += r.text + "\n"; words.push(...r.words); usedOcr = true;
      }
      raw = text;
      const pages = doc.numPages === 1 ? "" : " (" + doc.numPages + " pages)";
      info.source = usedOcr ? (textPages ? "PDF text layer and local OCR of scanned pages" : "Local OCR of scanned PDF") + pages : "PDF text layer" + pages;
      info.layoutText = usedOcr ? "" : linesText(layout);
      await step("Reading names and accreditations");
      first = extract(text, { words: usedOcr ? words : null, layout: usedOcr ? null : layout });
      // A Citation text layer gets a targeted learner-area OCR below instead of a sparse full-page pass.
      if (needsSecondPass(first) && !shouldStop() && !(first.meta?.template?.startsWith("Citation") && !usedOcr)) {
        await step("High-resolution OCR pass");
        const c = await renderPage(doc, 1, { scale: 3 });
        const r = await ocr(upscaled(c, 3600, "grayscale(1) contrast(1.35)"), { psm: first.meta?.template?.startsWith("Openreach") ? "6" : "11" });
        raw += "\n" + r.text;
        const second = extract(r.text, { words: r.words });
        // A Citation template read from the text layer is anchored; sparse OCR (psm 11) loses line
        // order, so it may fill gaps but must not replace anchored values or the learner name.
        if (first.meta?.template?.startsWith("Citation")) for (const k of Object.keys(second.values)) if (first.values[k] || k === "name") second.values[k] = "";
        first = combine(first, second);
        page = c;
        info.steps.push("High-resolution local OCR pass");
      }
      // Citation: if the text layer has no usable learner name, OCR the learner area locally.
      if (first.meta?.template?.startsWith("Citation") && !usedOcr && !shouldStop() && (!first.values.name || first.flags.name)) {
        await step("OCR learner name area");
        page ??= await renderPage(doc, 1, { scale: 3 });
        const box = first.meta.learnerBox;
        const region = box && size && box.top >= 0 && box.bottom <= size.h && box.bottom - box.top > 4
          ? [0.03, Math.min(1, box.top / size.h + 0.004), 0.94, Math.min(1, (box.bottom - box.top) / size.h + 0.006)] : null;
        try {
          const r = region ? await ocr(upscaled(cut(page, region), 2400, "grayscale(1) contrast(1.3)"), { psm: "6", deskew: false }) : await ocr(page);
          info.steps.push("Local OCR of the " + (region ? "learner name area" : "whole page") + " (learner name missing or doubtful in the text layer)");
          const found = learnerFromOcr(r.text);
          const conf = found.name ? wordConfidence(found.name, r.words) : null;
          const rec = reconcileName(first.values.name, found.name, conf);
          const before = first.values.name;
          first.values.name = rec.name;
          if (rec.flag) first.flags.name = rec.flag;
          else if (rec.name) {
            const problem = nameProblem(rec.name);
            if (problem) first.flags.name = problem;
            else if (!/split letters/.test(first.flags.name || "")) delete first.flags.name; // OCR agreeing on a split name keeps the doubt
          }
          if (rec.name) delete first.meta.reasons.name;
          if (!rec.name) info.reasons.name = (first.meta.reasons.name ? first.meta.reasons.name + ". " : "") + (found.reason || rec.note);
          info.notes.push("Learner name: " + rec.note + (before && rec.name !== before ? " (text layer read “" + before + "”)" : ""));
          raw += "\n--- Local OCR: " + (region ? "learner area" : "page") + " ---\n" + r.text;
        } catch {}
      }
      // Citation brand printed only as a logo: look for it with local OCR of the top of the page.
      if (first.meta?.template?.startsWith("Citation") && !first.values.body && !shouldStop()) {
        try {
          await step("OCR provider logo area");
          page ??= await renderPage(doc, 1, { scale: 2 });
          const r = await ocr(upscaled(cut(page, [0, 0, 1, 0.3]), 2400, "grayscale(1) contrast(1.2)"), { psm: "3", deskew: false });
          info.steps.push("Local OCR of the page header (provider logo)");
          if (detectCitation(r.text).brand || /^\s*citation\s*$/im.test(r.text)) { first.values.body = "Citation"; first.flags.body = "Provider read from the logo with local OCR — check"; delete first.meta.reasons.body; }
          raw += "\n--- Local OCR: page header ---\n" + r.text;
        } catch {}
      }

      if (!page && (!first.values.issue || !first.values.expiry) && /smart\s*awards|openreach|ihasco|citation|IPAF/i.test(raw)) page = await renderPage(doc, 1, {scale:2});
    } finally { await doc.destroy(); }
  } else {
    await step("Loading image");
    let c = await loadImage(source);
    await step("OCR image");
    let r = await ocr(c);
    if (!shouldStop()) await step("Checking orientation (OCR)");
    const deg = shouldStop() ? 0 : await orientation(c, r);
    if (deg) { await step("OCR rotated image"); c = rotate(c, deg); rotated = { canvas: c, deg }; r = await ocr(c); info.steps.push("Rotated " + deg + "° before OCR"); }
    raw = r.text;
    info.source = "Local OCR of image";
    await step("Reading names and accreditations");
    first = extract(r.text, { words: r.words });
    if (needsSecondPass(first) && !shouldStop()) {
      await step("High-resolution OCR pass");
      const r2 = await ocr(upscaled(c, 3600, "grayscale(1) contrast(1.35)"), { psm: first.meta?.template?.startsWith("Openreach") ? "6" : "11" });
      raw += "\n" + r2.text;
      const second = extract(r2.text, { words: r2.words });
      if (first.meta?.template?.startsWith("Citation")) for (const k of Object.keys(second.values)) if (first.values[k] || k === "name") second.values[k] = "";
      first = combine(first, second);
      info.steps.push("High-resolution local OCR pass");
    }
    page = c;
  }
  // Smart Awards portrait certificates print the issue date small, near the lower centre.
  if (page && !first.values.issue && /smart\s*awards/i.test(raw) && first.accreditations.some(a => /^SA\d/i.test(a.title))) {
    const ratio = page.height / page.width;
    if (ratio > 1.2 && ratio < 1.65) {
      await step("OCR issue-date area");
      const r = await ocr(upscaled(cut(page, [0.39, 0.75, 0.31, 0.12]), 2400, "grayscale(1) contrast(1.4)"), { psm: "6", deskew: false });
      const issue = recognise(r.text).issue || areaValue("issue", r.text);
      if (issue) {
        first.values.issue = issue;
        first.flags.issue = "Read from the small issue-date area — check";
        raw += "\n" + r.text;
        if (!first.values.expiry) first.suggestions = extract("Smart Awards\nDate of issue " + issue + "\n" + first.accreditations.map(a => a.title).join(" ")).suggestions;
      }
    }
  }
  // Provider-specific local reading zones: only missing labelled dates, no inferred dates.
  if (page && !shouldStop() && (!first.values.issue || !first.values.expiry)) {
    const provider = String(first.values.body || "") + " " + raw;
    const zone = first.meta?.template?.startsWith("Openreach") ? [0.13,0.36,0.74,0.36] : /smart\s*awards|openreach/i.test(provider) ? [0.28,0.68,0.62,0.26] :
      /ihasco|citation/i.test(provider) ? [0.36,0.57,0.58,0.25] :
      /IPAF/i.test(provider) ? [0.18,0.38,0.64,0.45] : null;
    if (zone) {
      await step("OCR provider date area");
      try {
        const z = await ocr(upscaled(cut(page,zone),2400,"grayscale(1) contrast(1.3)"),{psm:"6",deskew:false});
        info.steps.push("Local OCR of the provider date area");
        for(const field of ["issue","expiry"]) {
          if(first.values[field]||/Different printed/.test(first.flags[field]||"")) continue;
          const value=areaValue(field,z.text,true);
          if(value){first.values[field]=value;first.flags[field]="Read from provider date area — check";}
        }
        raw += "\n" + z.text;
      } catch {}
    }
  }
  // Recover explicitly labelled dates from the full text and rendered OCR, not arbitrary dates.
  for(const field of ["issue","expiry","pass"]) {
    if(first.values[field]||/Different printed/.test(first.flags[field]||"")) continue;
    const label = {issue:/date\s+of\s+accreditation|accreditation\s+date|date\s+of\s+issue|issue\s+date|presented\s+on|awarded/i,expiry:/expiry|expires|valid\s+until/i,pass:/date\s+assessed|assessment\s+date|pass\s+date/i}[field];
    if(!label.test(raw)) continue;
    const value=areaValue(field,raw,true);
    if(value){first.values[field]=value;first.flags[field]="Recovered from document text — check";}
  }
  // Saved user rules fill only fields that are still empty.
  applyLabelRules(raw, first.values);
  if (page && rules.areas.length) {
    await step("OCR saved layout areas");
    const low = raw.toLowerCase();
    for (const a of rules.areas) {
      if (first.values[a.field] || !low.includes(a.marker.toLowerCase())) continue;
      try {
        const r = await ocr(upscaled(cut(page, a.box), 2400, a.mode === "normal" ? "" : "grayscale(1) contrast(1.4)"), { psm: "6", deskew: false });
        const v = areaValue(a.field, r.text);
        if (v) { first.values[a.field] = v; first.flags[a.field] = "From a saved layout area — check"; }
      } catch {}
    }
  }


  for (const k of ["name", "expiry"]) if (first.values[k] && first.flags[k] === "missing") delete first.flags[k];
  if (first.values.issue && first.values.expiry) {
    const order=v=>v.split(".").reverse().join("");
    if(order(first.values.issue)>order(first.values.expiry))first.flags.issue=first.flags.expiry="Issue date is after expiry date — check";
  }
  if (raw.replace(/\s/g, "").length < 25) first.flags.content = "Almost no text found — is this a certificate?";
  info.template = first.meta?.template || first.meta?.kind || "";
  if (first.meta?.swqr) { const sw = first.meta.swqr; if (sw.registrations.length) info.notes.push("Registration number" + (sw.registrations.length > 1 ? "s: " : ": ") + sw.registrations.join(", ")); for (const r of sw.rejected) info.notes.push("Rejected: " + r); for (const n of sw.notes) info.notes.push(n); }
  info.reasons = { ...(first.meta?.reasons || {}), ...info.reasons };
  return { reading: first, raw, rotated, info };
}

