const JSZip = window.JSZip;
import { dateUK, shiftYears, csvCell, safe, FIELDS } from "./core.js?v=openreach2";
import { prepareImage, loadImage, thumbnail, toBlob, openPdf, renderPage, pageText, cut, rotate, enhance, copy, upscaled, canvas as newCanvas } from "./media.js";
import { readItem, ocr, onOcrProgress, stopOcr, rules, areaValue } from "./reader.js?v=openreach2";
import { applyReading, extractionSummary, stateOf, activeFlags, confirmProblems, courseOf, evidenceName, defaultBaseName, planExport, buildZip, peopleFor, FIELD_LABELS, isResolved, parseMapping, DEFAULT_MAPPING, REGISTER_FIELDS } from "./records.js";
import { cardFacts, suggestMerges, suggestionKey } from "./suggest.js";
import { nameFragment } from "./swqr.js";
import { buildImagePdf, buildXlsx } from "./writers.js";
import { findDuplicates, personKey, pairKey } from "./people.js";
import { upload } from "./upload.js";
import { newRun, progressView, summaryOf } from "./progress.js";

async function startOrganiser() {


const $ = id => document.getElementById(id);
function h(tag, props = {}, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v == null || v === false) continue;
    if (k.startsWith("on")) n.addEventListener(k.slice(2), v);
    else if (k === "class") n.className = v;
    else if (k === "dataset") Object.assign(n.dataset, v);
    else if (k in n && typeof v !== "string") n[k] = v;
    else n.setAttribute(k, v === true ? "" : v);
  }
  n.append(...kids.flat().filter(k => k != null && k !== false));
  return n;
}
const MAX = 100 * 1024 * 1024, LIMIT = 200;

const privacyNotice=document.querySelector("#screen-upload .privacy");
if(privacyNotice)privacyNotice.textContent="Reading and preparation stay in this browser. Only the explicit RRTA import stores approved evidence.";

const S = {
  items: [], screen: "upload", active: null, filter: "attention", nextId: 1,
  prepQueue: [], running: false, ocrPct: 0, current: "", separate: new Set(), folderNames: new Map(),
  // processing feedback: the current run, what is happening now, and the last completion notice
  run: null, halted: false, clearing: false, preparing: false, unpacking: null, activity: "", notice: null, failedFiles: [],
  // suggested merges: dismissed pairs and the "show suggestions only" filter; learners picked for bulk download
  rejectedMerges: new Set(), mergeFilter: false, picked: new Set(),
};
window.__organiser = S; // handy for debugging in the browser console; holds nothing beyond this tab

// ======================================================================
// Pipeline: prepare every file automatically, then read every prepared item.
// ======================================================================
const hash = async b => Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", b)), x => x.toString(16).padStart(2, "0")).join("");
const extOf = name => (name.split(".").pop() || "").toLowerCase().replace("jpeg", "jpg");
const live = () => S.items.filter(i => !i.junk);

function newItem(file, ext, extra = {}) {
  return {
    id: S.nextId++, sourceId: null, file, ext, original: file.name, hash: "", card: null, pages: 1,
    junk: false, junkReason: "", prep: { blob: null, ext: null, steps: [] }, note: "", thumb: "",
    prepDone: false, readDone: false, reading: false, readOnce: false, error: "",
    raw: "", values: Object.fromEntries(FIELDS.map(k => [k, ""])), accreditations: [], flags: {}, suggestions: [],
    edited: {}, confirmed: false, person: "", filename: "", keepDuplicate: false, ...extra,
  };
}

async function addFiles(list) {
  const notes = [], gen = cancelGen;
  startRun();
  try {
  for (const f of list) {
    try {
      if (!/\.zip$/i.test(f.name)) { S.prepQueue.push(f); continue; }
      if (f.size > MAX) throw Error(f.name + " is larger than 100 MB");
      S.unpacking = { name: f.name, done: 0, total: null };
      render(); await breathe(true);
      const z = await JSZip.loadAsync(f);
      const entries = Object.values(z.files).filter(e => !e.dir && !/(^|\/)(__MACOSX|\.)/.test(e.name));
      let total = 0;
      for (const e of entries) {
        const size = e._data?.uncompressedSize;
        if (!Number.isSafeInteger(size) || size < 0 || size > MAX || (total += size) > MAX) throw Error(f.name + " expands beyond the safe limit");
      }
      S.unpacking.total = entries.length;
      for (const e of entries) {
        S.unpacking.done++;
        if (!/\.(pdf|png|jpe?g|webp)$/i.test(e.name)) { notes.push("Skipped " + e.name.split("/").pop() + " (not a PDF or image)"); continue; }
        const b = await e.async("uint8array"), name = e.name.split("/").pop();
        S.prepQueue.push(new File([b], name, { type: /\.pdf$/i.test(name) ? "application/pdf" : /\.png$/i.test(name) ? "image/png" : /\.webp$/i.test(name) ? "image/webp" : "image/jpeg" }));
        render(); await breathe();
      }
    } catch (e) { notes.push(e.message); if (S.run) S.run.prep.failed++, S.run.prep.done++; }
    finally { S.unpacking = null; }
  }
  } finally {
    S.unpacking = null;
    $("uploadnote").textContent = notes.join(" · ");
    $("files").value = "";
  }
  // Cancelled while unpacking: keep the unpacked files queued for Resume instead of starting them.
  if (gen !== cancelGen || S.clearing) { if (!S.running) finishRun(); render(); return; }
  pump();
}

async function prepare(file) {
  const ext = extOf(file.name);
  if (!["pdf", "jpg", "png", "webp"].includes(ext)) throw permanent(file.name + ": only PDF, JPG, PNG and WEBP are supported");
  if (file.size > 20 * 1024 * 1024) throw permanent(file.name + " exceeds the RRTA 20 MB per-file limit");
  if (file.size > MAX) throw permanent(file.name + " is larger than 100 MB");
  if (S.items.length >= LIMIT) throw permanent("Session limit of " + LIMIT + " documents reached");
  await activity("Checking for duplicates");
  const digest = await hash(await file.arrayBuffer());
  const prior = S.items.find(i => i.hash === digest);
  const base = newItem(file, ext, { hash: digest });
  base.sourceId = base.id;
  if (prior) Object.assign(base, { junk: true, junkReason: "Exact copy of " + prior.original, sourceId: prior.sourceId });

  if (ext === "pdf") {
    await activity("Opening PDF");
    const doc = await openPdf(file);
    try {
      base.pages = doc.numPages;
      const text = await pageText(doc, 1);
      base.textPdf = text.trim().length > 70;
      base.note = base.textPdf ? "Text PDF · read directly" : "Scanned PDF · read with OCR";
      await activity("Generating preview");
      base.thumb = await thumbnail(await renderPage(doc, 1, { scale: 0.6 }));
    } finally { await doc.destroy(); }
    base.prepDone = true;
    S.items.push(base);
    return;
  }
  await activity("Preparing image (trim, split, contrast)");
  const { cards } = await prepareImage(file);
  await activity("Generating preview" + (cards.length > 1 ? "s" : ""));
  const type = ext === "jpg" ? "image/jpeg" : "image/png";
  for (const [i, c] of cards.entries()) {
    const it = i === 0 ? base : newItem(file, ext, { hash: digest + "#" + i, sourceId: base.id, junk: base.junk, junkReason: base.junkReason });
    if (cards.length > 1) it.card = { index: i + 1, count: cards.length, box: c.box };
    if (c.changed || ext === "webp") it.prep = { blob: await toBlob(c.canvas, type), ext: ext === "webp" ? "png" : ext, steps: ext === "webp" ? [...c.steps,"Converted WEBP to PNG"] : c.steps };
    else it.note = "Clear image · used as is";
    it.thumb = await thumbnail(c.canvas);
    it.prepDone = true;
    S.items.push(it);
  }
}

async function readOne(it) {
  const gen = cancelGen, stopped = () => gen !== cancelGen;
  let outcome = "done";
  it.reading = true;
  S.current = it.original; S.ocrPct = 0;
  await activity("Starting");
  try {
    const { reading, raw, rotated, info } = await readItem(it, { shouldStop: stopped, onStep: label => { if (stopped()) throw new Cancelled(); return activity(label); } });
    // Cancelled mid-file: discard the partial reading so the file is read in full on Resume.
    if (stopped()) throw new Cancelled();
    if (rotated) {
      it.prep = { blob: await toBlob(rotated.canvas, it.ext === "jpg" ? "image/jpeg" : "image/png"), ext: it.ext, steps: [...it.prep.steps, "Rotated " + rotated.deg + "° automatically"] };
      URL.revokeObjectURL(it.thumb);
      it.thumb = await thumbnail(rotated.canvas);
      viewCache.delete(it.id);
    }
    applyReading(it, reading, raw, info);
    it.error = "";
  } catch (e) {
    if (stopped()) outcome = "cancelled";
    else { it.error = "Could not read this file (" + (e.message || e) + ")"; outcome = "error"; }
  } finally {
    it.reading = false;
    if (outcome !== "cancelled") {
      it.readDone = true;
      if (upload.modules.size || upload.people.size) upload.autoMap([it]);
    }
  }
  return outcome;
}

// ---------- processing feedback ----------
class Cancelled extends Error { constructor() { super("Cancelled"); } }
const permanent = msg => Object.assign(Error(msg), { permanent: true });
let cancelGen = 0, lastBreath = 0, noticeTimer = 0;
/** Let the browser paint and handle input between steps (throttled so fast files stay fast). */
function breathe(force) {
  if (!force && performance.now() - lastBreath < 120) return Promise.resolve();
  return new Promise(resolve => {
    let done = false;
    const go = () => { if (!done) { done = true; lastBreath = performance.now(); resolve(); } };
    requestAnimationFrame(() => setTimeout(go, 0));
    setTimeout(go, 100); // background tabs do not paint; never stall the queue waiting for a frame
  });
}
function activity(label) { S.activity = label; S.ocrPct = 0; render(); return breathe(); }
function startRun() {
  clearTimeout(noticeTimer);
  S.notice = null;
  if (!S.run) S.run = newRun();
  S.run.cancelled = false;
  S.halted = false;
}
function finishRun() {
  const run = S.run;
  S.run = null;
  if (!run || S.clearing || (!run.prep.done && !run.read.done && !run.cancelled && !run.error)) return;
  const pendingRead = live().filter(i => i.prepDone && !i.readDone).length;
  S.notice = summaryOf(run, { pendingPrep: S.prepQueue.length, pendingRead, retryable: retryable().length });
  announce(S.notice.title + ". " + S.notice.text);
  clearTimeout(noticeTimer);
  if (S.notice.kind === "completed") noticeTimer = setTimeout(() => { S.notice = null; render(); }, 8000);
}
const retryable = () => [...S.failedFiles, ...S.items.filter(i => i.error && i.readDone && !i.junk)];
function cancelProcessing() {
  if (!S.running && !S.unpacking) return;
  S.halted = true;
  cancelGen++;
  if (S.run) S.run.cancelled = true;
  announce("Cancelling. Finished files are kept.");
  render();
}

async function pump() {
  startRun(); // any explicit request to process (new files, Read again, Resume) lifts a cancel
  if (S.running) { render(); return; }
  S.running = true;
  try {
    for (;;) {
      if (S.halted) break;
      if (S.prepQueue.length) {
        const f = S.prepQueue.shift();
        S.current = f.name; S.preparing = true;
        try { await prepare(f); } catch (e) {
          S.run.prep.failed++;
          if (!e.permanent) S.failedFiles.push(f);
          $("uploadnote").textContent = [$("uploadnote").textContent, e.message].filter(Boolean).join(" · ");
        } finally { S.preparing = false; S.run.prep.done++; }
        render(); await breathe();
        continue;
      }
      const next = S.items.find(i => !i.junk && i.prepDone && !i.readDone && !i.reading);
      if (!next) break;
      const outcome = await readOne(next);
      if (outcome !== "cancelled") { S.run.read.done++; if (outcome === "error") S.run.read.failed++; }
      if (next === S.active) showActive(true);
      render(); await breathe();
    }
  } catch (e) {
    if (S.run) S.run.error = e.message || String(e);
  } finally {
    Object.assign(S, { running: false, preparing: false, current: "", activity: "", ocrPct: 0 });
    for (const it of S.items) it.reading = false;
    finishRun();
    drawProgress(); // reset cursor and busy state immediately, not on the next frame
    render();
  }
}

// ======================================================================
// Rendering
// ======================================================================
let frame = 0;
function render() { if (!frame) frame = requestAnimationFrame(() => { frame = 0; draw(); }); }
function draw() {
  drawProgress();
  drawSteps();
  if (S.screen === "upload") drawUpload();
  if (S.screen === "review") drawReview();
  if (S.screen === "organise") drawOrganise();
}

function go(screen, item) {
  S.screen = screen;
  document.body.dataset.screen = screen;
  for (const s of ["upload", "review", "organise"]) $("screen-" + s).hidden = s !== screen;
  document.querySelectorAll("[data-go]").forEach(b => b.toggleAttribute("aria-current", b.dataset.go === screen));
  if (screen === "review") {
    if (item) { S.active = item; if (!visible().includes(item)) S.filter = item.junk ? "junk" : "all"; }
    if (!S.active || !visible().includes(S.active)) {
      if (!visible().length && S.filter === "attention") S.filter = "all";
      S.active = visible()[0] || null;
    }
    showActive(true);
  }
  if (screen === "organise") { S.pkgDirty = true; }
  draw();
  window.scrollTo({ top: 0 });
}
document.querySelectorAll("[data-go]").forEach(b => b.addEventListener("click", () => go(b.dataset.go)));

let announced = "";
function announce(text) { if (text !== announced) { announced = text; $("pp-live").textContent = text; } }
function drawProgress() {
  const panel = $("progress"), busy = S.running || !!S.unpacking;
  document.querySelector("main").classList.toggle("is-busy", busy);
  for (const id of ["tiles", "queue"]) $(id).setAttribute("aria-busy", String(busy));
  panel.hidden = !busy && !S.notice;
  if (panel.hidden) return;
  panel.dataset.state = busy ? (S.halted ? "stopping" : "busy") : S.notice.kind;
  const bar = $("pp-bar"), fill = $("progressfill");
  if (busy) {
    const v = progressView({
      run: S.run || newRun(), prepQueued: S.prepQueue.length, preparing: S.preparing, unpacking: S.unpacking,
      readPending: live().filter(i => i.prepDone && !i.readDone).length, reading: S.items.some(i => i.reading),
      activity: S.activity, file: S.current, ocrPct: S.ocrPct,
    });
    $("pp-title").textContent = S.halted ? "Cancelling…" : v.title;
    $("pp-count").textContent = v.pct == null ? v.count : v.count + " · " + v.pct + "%";
    $("pp-label").textContent = S.halted ? "Finishing safely — completed files are kept" : v.label;
    $("pp-file").textContent = S.halted ? "" : v.file;
    $("pp-file").title = v.file;
    bar.classList.toggle("indeterminate", v.pct == null);
    fill.style.width = v.pct == null ? "" : v.pct + "%";
    if (v.pct == null) bar.removeAttribute("aria-valuenow"); else bar.setAttribute("aria-valuenow", v.pct);
    bar.setAttribute("aria-valuetext", v.pct == null ? v.title + ", working" : v.title + ", " + v.count);
    announce(S.halted ? "Cancelling" : v.title + ", " + v.count);
  } else {
    const n = S.notice;
    $("pp-title").textContent = n.title;
    $("pp-count").textContent = "";
    $("pp-label").textContent = n.text;
    $("pp-file").textContent = "";
    bar.classList.remove("indeterminate");
    bar.removeAttribute("aria-valuenow");
  }
  bar.hidden = !busy;
  $("pp-cancel").hidden = !busy;
  $("pp-cancel").disabled = S.halted;
  $("pp-resume").hidden = busy || !n_(S.notice, "canResume");
  $("pp-retry").hidden = busy || !n_(S.notice, "canRetry");
  $("pp-dismiss").hidden = busy;
}
const n_ = (n, k) => !!(n && n[k]);
onOcrProgress(p => { S.ocrPct = Math.round(p * 100); render(); });
$("pp-cancel").onclick = cancelProcessing;
$("pp-resume").onclick = () => pump();
$("pp-retry").onclick = () => {
  for (const it of S.items) if (it.error && it.readDone && !it.junk) { it.error = ""; it.readDone = false; }
  S.prepQueue.push(...S.failedFiles.splice(0));
  pump();
};
$("pp-dismiss").onclick = () => { clearTimeout(noticeTimer); S.notice = null; render(); };

function counts() {
  const c = { attention: 0, waiting: 0, ok: 0, confirmed: 0, junk: 0 };
  for (const i of S.items) c[stateOf(i)]++;
  return c;
}
function drawSteps() {
  const c = counts();
  $("count-upload").textContent = S.items.length ? S.items.length + (S.items.length === 1 ? " document" : " documents") : "";
  $("count-review").textContent = c.waiting ? (S.running ? "reading…" : c.waiting + " not read") : c.attention ? c.attention + " to check" : S.items.length ? "done" : "";
  const people = peopleFor(S.items, S.separate).groups.filter(g => g.key).length;
  $("count-organise").textContent = people ? people + (people === 1 ? " person" : " people") : "";
}

// ---------- Screen 1 ----------
const STATUS_TEXT = { junk: "Junk", waiting: "Waiting to read", attention: "Needs attention", ok: "Read ✓", confirmed: "Confirmed ✓" };
function statusOf(it) {
  if (it.junk) return it.junkReason ? "Junk · " + it.junkReason : "Junk";
  if (it.reading) return "Reading…";
  if (!it.readDone && !S.running && S.halted) return "Not read · cancelled";
  return STATUS_TEXT[stateOf(it)];
}
// ---------- suggested merges (never applied automatically) ----------
const factCache = new WeakMap();
function factsOf(it) {
  const sig = [it.readDone, it.error, (it.raw || "").length, it.values.name, it.values.id, it.values.body, it.confirmed, !!it.edited.name, it.flags.name, it.original, !!it.mergedFrom].join("|");
  const c = factCache.get(it);
  if (c && c.sig === sig) return c.facts;
  const facts = cardFacts(it);
  factCache.set(it, { sig, facts });
  return facts;
}
const mergeable = x => !x.junk && x.prepDone && !x.reading && (x.ext !== "pdf" || x.pages === 1);
function mergeSuggestions() {
  return suggestMerges(S.items.filter(mergeable).map(factsOf), { rejected: S.rejectedMerges });
}
const suggestionFor = (sugs, it) => sugs.find(g => g.front === it.id || g.candidates.some(c => c.id === it.id));
const usableName = x => { const n = String(x.values.name || "").trim(); return n && !nameFragment(n) && (x.confirmed || x.edited.name || !activeFlags(x).name) ? n : ""; };

// Merge related evidence directly within the current upload batch.
async function mergeBatch(front, { suggestion = null } = {}) {
 if(front.junk||!front.prepDone)return;
 const d=h("dialog",{class:"batch-merge-dialog"});
 const candidates=live().filter(x=>x!==front&&x.prepDone&&!x.reading&&(x.ext!=="pdf"||x.pages===1));
 const suggested=new Map((suggestion?.candidates||[]).map(c=>[c.id,c]));
 const pick=(label,preselect)=>{
  const select=h("input",{type:"hidden",value:""}),search=h("input",{type:"search",placeholder:"Search filename or learner", "aria-label":"Search "+label}),preview=h("div",{class:"batch-merge-thumb"},h("span",{},"Optional")),list=h("div",{class:"batch-merge-results",role:"group","aria-label":label+" files"}),chosenName=h("div",{class:"batch-merge-chosen"},"No file selected");
  const choose=it=>{select.value=it?String(it.id):"";chosenName.textContent=it?it.original:"No file selected";chosenName.title=it?it.original:"";preview.replaceChildren(it?.thumb?h("img",{src:it.thumb,alt:label}):h("span",{},"Optional"));draw();};
  const ordered=()=>label==="Back of card"?[...candidates].sort((a,b)=>suggested.has(b.id)-suggested.has(a.id)):candidates;
  const draw=()=>{const q=search.value.trim().toLowerCase();const matches=ordered().filter(it=>[it.original,it.values.name,courseOf(it)].join(" ").toLowerCase().includes(q));list.replaceChildren(...matches.map(it=>{const sg=label==="Back of card"&&suggested.get(it.id);const row=h("button",{type:"button",class:"batch-file-result"+(select.value===String(it.id)?" selected":"")+(sg?" suggested":""),title:it.original,"aria-pressed":select.value===String(it.id),onclick:()=>choose(it)},it.thumb?h("img",{src:it.thumb,alt:""}):h("span",{},it.ext.toUpperCase()),h("span",{},h("strong",{},it.original),h("small",{},sg?h("b",{class:"sugtag"+(sg.confidence==="strong"?"":" lower")},sg.confidence==="strong"?"Suggested":"Lower confidence"):null,[it.values.name,courseOf(it)].filter(Boolean).join(" · "))));return row;}));if(!matches.length)list.append(h("p",{},"No matching files"));};
  search.oninput=draw;
  if(preselect)choose(preselect);else draw();
  return {select,node:h("section",{},h("strong",{},label),search,list,h("div",{class:"batch-picker-selection"},chosenName,h("button",{class:"ghost small",type:"button",onclick:()=>choose(null)},"Clear")),preview)};
 };
 const pre=suggestion?.preselect?candidates.find(x=>x.id===suggestion.preselect):null;
 const back=pick("Back of card",pre),cert=pick("Certificate"),msg=h("p",{role:"status"});
 const combine=h("button",{class:"primary",type:"button"},"Merge into one document");
 const cancel=h("button",{class:"ghost",type:"button",onclick:()=>d.close()},"Cancel");
 const reject=suggestion?h("button",{class:"ghost",type:"button",title:"Hide this suggestion. Nothing is merged.",onclick:()=>{const sel=back.select.value?[+back.select.value]:[...suggested.keys()];for(const id of sel)S.rejectedMerges.add(suggestionKey(front.id,id));d.close();render();}},"Not a match"):null;
 const first=h("section",{},h("strong",{},"Front / primary evidence"),h("div",{class:"batch-merge-thumb"},front.thumb?h("img",{src:front.thumb,alt:"Selected evidence"}):front.original));
 const banner=suggestion?h("div",{class:"sugbanner"+(suggestion.confidence==="strong"&&!suggestion.ambiguous?"":" lower")},
   h("strong",{},suggestion.confidence==="strong"?(suggestion.ambiguous?"Suggested merge · several possible matches":"Suggested merge"):"Possible merge · lower confidence"),
   h("span",{},[...new Set(suggestion.candidates.flatMap(c=>c.reasons))].join(" · ")+(suggestion.warning?". "+suggestion.warning:"")+". Check the cards, then merge or choose “Not a match”.")):null;
 combine.onclick=async()=>{
  const chosen=[front,...[back,cert].map(p=>candidates.find(x=>String(x.id)===p.select.value)).filter(Boolean)];
  if(chosen.length<2||new Set(chosen).size!==chosen.length){msg.textContent="Choose one or two different related documents.";return;}
  if(chosen.some(x=>x.junk||x.reading||!S.items.includes(x))){msg.textContent="Wait until the selected evidence has finished reading.";return;}
  if(chosen.some(x=>x.ext==="pdf"&&x.pages!==1)){msg.textContent="Only single-page documents can be merged here.";return;}
  // Only real learner names count; OCR fragments on the back of a card never block or decide a merge.
  const names=new Set(chosen.map(x=>personKey(usableName(x))).filter(Boolean));if(names.size>1){msg.textContent="Learner names differ. Check the selected evidence before merging.";return;}
  const regs=chosen.map(x=>factsOf(x).regs).filter(r=>r.length);if(regs.length>1&&!regs.every(r=>r.some(n=>regs[0].includes(n)))){msg.textContent="Registration numbers differ. These documents cannot be merged.";return;}
  if(!confirm("Merge these documents for the same learner and qualification? Originals will remain in the session but be excluded from normal export."))return;
  combine.disabled=true;cancel.disabled=true;if(reject)reject.disabled=true;msg.textContent="Preparing merged evidence…";
  try{
   const images=[];
   for(const it of chosen){const blob=it.prep.blob||it.file;if(!it.prep.blob&&it.ext==="pdf"){const pdf=await openPdf(blob);try{images.push(await renderPage(pdf,1,{scale:2}));}finally{await pdf.destroy();}}else images.push(await loadImage(blob));}
   const width=Math.min(2400,Math.max(...images.map(c=>c.width))),gap=16;
   const dims=images.map(c=>[width,Math.max(1,Math.round(c.height*width/c.width))]);const height=dims.reduce((n,v)=>n+v[1],0)+gap*(dims.length-1);
   const scale=Math.min(1,Math.sqrt(12e6/(width*height)),8000/height);const out=document.createElement("canvas");out.width=Math.max(1,Math.floor(width*scale));out.height=Math.max(1,Math.floor(height*scale));const ctx=out.getContext("2d");ctx.scale(scale,scale);ctx.fillStyle="#fff";ctx.fillRect(0,0,width,height);let y=0;images.forEach((c,i)=>{ctx.drawImage(c,0,y,...dims[i]);y+=dims[i][1]+gap;});
   const blob=await toBlob(out,"image/png");const file=new File([blob],"Merged evidence "+front.id+".png",{type:"image/png"});const item=newItem(file,"png",{prepDone:true,thumb:await thumbnail(out),note:"Merged from "+chosen.length+" documents",hash:await hash(await blob.arrayBuffer())});item.sourceId=item.id;
   item.mergedFrom=chosen.map(x=>x.id);
   // The learner is inherited from the front only because the user has just confirmed this merge.
   const frontName=usableName(front);
   if(frontName)item.inherit={name:frontName,from:front.original,confirmed:!!(front.confirmed||front.edited.name)};
   if(chosen.some(x=>!S.items.includes(x)||x.junk||x.reading))throw Error("Evidence changed. Please reopen merge.");
   S.items.push(item);for(const x of chosen){x.junk=true;x.junkReason="Combined into merged evidence "+item.id;}
   d.close();render();pump();
  }catch(e){msg.textContent=e.message;combine.disabled=false;cancel.disabled=false;if(reject)reject.disabled=false;}
 };
 d.append(h("h2",{},"Merge related evidence"),banner||h("p",{},"Search or scroll through your uploaded files. Click a thumbnail to select the matching evidence."),h("div",{class:"batch-merge-grid"},first,back.node,cert.node),h("div",{class:"batch-merge-footer"},msg,h("div",{class:"merge-controls"},combine,reject,cancel)));document.body.append(d);d.addEventListener("close",()=>d.remove(),{once:true});d.addEventListener("cancel",e=>{if(combine.disabled)e.preventDefault();});d.showModal();
}
function drawUpload() {
  const has = S.items.length > 0;
  $("drop").classList.toggle("compact", has || S.prepQueue.length > 0);
  const cta = $("cta-upload");
  cta.textContent = has ? "Review results →" : "Choose files";
  $("upload-sub").textContent = has
    ? live().length + " documents ready · " + S.items.filter(i => i.prep.blob && !i.junk).length + " improved automatically · " + S.items.filter(i => i.junk).length + " in junk. Adjust any image if needed — otherwise just continue."
    : "Add certificates as PDFs, photos or ZIP files. Each one is prepared and read automatically. Originals are always kept.";
  const tiles = $("tiles");
  const { suggestions: sugs, duplicates: cardDups } = mergeSuggestions();
  const inSug = new Set(sugs.flatMap(g => [g.front, ...g.candidates.map(c => c.id)]));
  if (S.mergeFilter && !sugs.length) S.mergeFilter = false;
  const strong = sugs.filter(g => g.confidence === "strong").length;
  $("mergebar").hidden = !sugs.length && !cardDups.length;
  $("mergebar").replaceChildren(
    sugs.length ? h("button", { class: "small sugfilter", type: "button", "aria-pressed": String(S.mergeFilter), onclick: () => { S.mergeFilter = !S.mergeFilter; render(); } },
      (S.mergeFilter ? "Show all files" : "Show suggested merges") + " (" + sugs.length + ")") : null,
    h("span", {}, sugs.length ? (strong ? strong + " suggested by registration number" : "") + (sugs.length - strong ? (strong ? " · " : "") + (sugs.length - strong) + " lower-confidence" : "") + ". Nothing is merged until you confirm." : ""),
    ...cardDups.map(dp => h("span", { class: "sugdup" }, "Possible duplicate cards: " + dp.ids.map(id => S.items.find(i => i.id === id)?.original).join(", ") + " — " + dp.reason.toLowerCase())));
  $("readerGalleryControls").hidden = !has;
  const search=$("readerGallerySearch").value.trim().toLowerCase();
  const shown = (S.mergeFilter ? S.items.filter(i => inSug.has(i.id)) : S.items).filter(i=>!search||[i.original,i.values?.name,i.values?.title].some(v=>String(v||"").toLowerCase().includes(search)));
  tiles.replaceChildren(...shown.map(it => h("article", { class: "tile " + stateOf(it) + (it.reading ? " reading" : "") },
    h("button", { class: "thumb", type: "button", title: "Open " + it.original, onclick: () => go("review", it) }, it.thumb ? h("img", { src: it.thumb, alt: "" }) : h("span", {}, it.ext.toUpperCase())),
    h("div", { class: "meta" },
      h("strong", { title: it.original }, it.original + (it.card ? " · card " + it.card.index + "/" + it.card.count : "")),
      h("span", { class: "prepinfo" }, it.prep.steps.join(" · ") || it.note || ""),
      h("span", { class: "state" }, statusOf(it))),
    h("div", { class: "tileactions" },
      canEdit(it) ? h("button", { class: "ghost small", type: "button", onclick: () => openEditor(it) }, "Adjust") : null,
      sugButton(it, sugs),
      !it.junk && it.prepDone && !it.reading && (it.ext !== "pdf" || it.pages === 1) ? h("button", { class: "ghost small batch-merge-button", type: "button", onclick: () => mergeBatch(it) }, "Merge") : null,
      h("button", { class: "ghost small", type: "button", onclick: () => setJunk(it, !it.junk) }, it.junk ? "Restore" : "Junk")))));
}
function sugButton(it, sugs) {
  const g = suggestionFor(sugs, it);
  if (!g) return null;
  const front = S.items.find(i => i.id === g.front);
  if (!front) return null;
  const strong = g.confidence === "strong";
  const text = strong ? (g.ambiguous ? "Suggested merge · " + g.candidates.length + " options" : "Suggested merge") : "Possible merge";
  return h("button", { class: "small suggested-merge" + (strong ? "" : " lower"), type: "button",
    title: (strong ? "" : "Lower confidence. ") + [...new Set(g.candidates.flatMap(c => c.reasons))].join(" · "),
    onclick: () => mergeBatch(front, { suggestion: g }) }, text);
}
$("readerGallerySearch").oninput=()=>render();
$("readerGallerySize").onchange=e=>{$("tiles").dataset.size=e.target.value;};
$("cta-upload").onclick = () => (S.items.length ? go("review") : $("files").click());
$("files").onchange = e => addFiles([...e.target.files]);
$("drop").ondragover = e => { e.preventDefault(); $("drop").classList.add("over"); };
$("drop").ondragleave = () => $("drop").classList.remove("over");
$("drop").ondrop = e => { e.preventDefault(); $("drop").classList.remove("over"); addFiles([...e.dataTransfer.files]); };

const canEdit = it => it.ext !== "pdf" || (it.pages === 1 && !it.textPdf);
function setJunk(it, junk) {
  it.junk = junk;
  if (!junk) it.junkReason = "";
  if (!junk && !it.readDone) pump();
  render();
}

// ---------- Screen 2 ----------
function visible() {
  if (S.filter === "junk") return S.items.filter(i => i.junk);
  if (S.filter === "attention") return S.items.filter(i => ["attention", "waiting"].includes(stateOf(i)));
  return live();
}
function drawReview() {
  const c = counts();
  $("n-attention").textContent = c.attention;
  $("n-all").textContent = live().length;
  $("n-junk").textContent = c.junk;
  document.querySelectorAll("[data-filter]").forEach(b => b.setAttribute("aria-selected", b.dataset.filter === S.filter));
  $("review-sub").textContent = !S.items.length ? "Nothing uploaded yet."
    : (c.waiting ? c.waiting + " still being read · " : "") + (c.attention ? c.attention + " need a check · " : "") + (c.ok + c.confirmed) + " read with no problems." + (c.attention ? " Only flagged items need your attention." : "");
  const list = visible();
  $("queue").replaceChildren(...(list.length ? list.map(it => {
    const st = stateOf(it), flags = Object.keys(activeFlags(it));
    return h("li", {}, h("button", { type: "button", class: "q " + st + (it === S.active ? " active" : ""), onclick: () => select(it) },
      h("strong", {}, it.values.name || it.original),
      h("span", {}, courseOf(it) || (it.reading ? "Reading…" : it.readDone ? "No accreditation found" : "Waiting to read")),
      h("small", {}, it.reading ? "Reading…" : st === "attention" ? flags.map(k => FIELD_LABELS[k] || k).join(", ") : statusOf(it))));
  }) : [h("li", { class: "empty" }, S.filter === "attention" ? (c.waiting ? "Reading… flagged items will appear here." : "Nothing needs attention. ") : "Nothing here.",
    S.filter === "attention" && !c.waiting && live().length ? h("button", { class: "link", type: "button", onclick: () => { S.filter = "all"; draw(); } }, "Show all results") : null)]));
  const noneLeft = !c.attention && !c.waiting;
  $("cta-review").classList.toggle("primary", noneLeft || !S.active);
  $("cta-review").classList.toggle("ghost", !(noneLeft || !S.active));
  $("confirm").classList.toggle("ghost", noneLeft && stateOf(S.active || {}) !== "attention");
  drawDetailHead();
}
document.querySelectorAll("[data-filter]").forEach(b => b.addEventListener("click", () => {
  S.filter = b.dataset.filter;
  if (!visible().includes(S.active)) { S.active = visible()[0] || null; showActive(true); }
  draw();
}));
$("cta-review").onclick = () => go("organise");

let formOwner = null;
function select(it) { if (S.active === it && formOwner === it) return; S.active = it; showActive(true); draw(); }

const HINT = { missing: "Not found on the document — please enter it." };
const HINT_FOR = { expiry: { missing: "Not found — enter it, or choose “No expiry printed”." } };
const DATE_FIELDS = ["expiry", "issue", "pass"];
function field(it, k, label, extra) {
  const input = h("input", { id: "f-" + k, value: it.values[k] || "", placeholder: DATE_FIELDS.includes(k) ? "DD.MM.YYYY" : "", inputmode: DATE_FIELDS.includes(k) ? "numeric" : null });
  input.addEventListener("input", () => edit(it, k, input.value));
  if (DATE_FIELDS.includes(k)) input.addEventListener("change", () => { const d = dateUK(input.value); if (d) { input.value = d; edit(it, k, d); } });
  return h("div", { class: "field", dataset: { k } }, h("label", { for: "f-" + k }, label), input, extra || null, h("p", { class: "hint" }));
}
function edit(it, k, v) {
  it.values[k] = v.trim() === "" ? "" : v;
  it.edited[k] = true;
  it.confirmed = false;
  if (k === "expiry") { const d = $("f-expiry"); if (d && d.value !== v) d.value = v; }
  hints();
  render();
}
/** Build the editable record form. Only called when the selected record changes. */
function drawFields() {
  const it = S.active, box = $("fields");
  formOwner = it;
  if (!it) { box.replaceChildren(h("p", { class: "empty" }, S.items.length ? "Select a document." : "Upload certificates to start.")); return; }
  const accs = h("div", { class: "accs" });
  const addAcc = (a, focus) => {
    const title = h("input", { value: a.title, placeholder: "Accreditation title or code", "aria-label": "Accreditation" });
    const exp = h("input", { value: a.expiry || "", placeholder: "Own expiry", title: "Only if this accreditation expires on a different date", class: "accexp", "aria-label": "Accreditation expiry if different" });
    const row = h("div", { class: "acc" }, title, exp, h("button", { class: "icon", type: "button", "aria-label": "Remove accreditation", onclick: () => { it.accreditations.splice(it.accreditations.indexOf(a), 1); row.remove(); touched(); } }, "×"));
    const touched = () => { it.edited.accreditations = true; it.confirmed = false; hints(); render(); };
    title.oninput = () => { a.title = title.value.trim(); a.module = ""; touched(); };
    exp.oninput = () => { a.expiry = exp.value.trim(); touched(); };
    exp.onchange = () => { const d = dateUK(exp.value); if (d) { exp.value = a.expiry = d; } };
    accs.append(row);
    if (focus) title.focus();
  };
  it.accreditations.forEach(a => addAcc(a));
  const expiryTools = h("div", { class: "chips" },
    h("button", { class: "chip", type: "button", onclick: () => setValue(it, "expiry", "No expiry") }, "No expiry printed"),
    h("select", { class: "chip", "aria-label": "Calculate expiry from issue date", onchange: e => { const n = +e.target.value; e.target.value = ""; const v = shiftYears(it.values.issue, n); if (v) setValue(it, "expiry", v); else msg("Enter a valid issue date first."); } },
      h("option", { value: "" }, "Issue date + …"), [1, 2, 3, 4, 5].map(n => h("option", { value: n }, "+" + n + (n === 1 ? " year" : " years")))),
    (it.suggestions || []).filter(s => s.field === "expiry" && !it.values.expiry).map(s => h("button", { class: "chip suggest", type: "button", title: "Not printed on the document — a policy suggestion", onclick: () => setValue(it, "expiry", s.value) }, "Use " + s.value + " (" + s.label + ")")));
  const issueTools = h("div", { class: "chips" },
    h("select", { class: "chip", "aria-label": "Calculate issue date from expiry", onchange: e => { const n = +e.target.value; e.target.value = ""; const v = shiftYears(it.values.expiry, -n); if (v) setValue(it, "issue", v); else msg("Enter a valid expiry date first."); } },
      h("option", { value: "" }, "Expiry − …"), [1, 2, 3, 4, 5].map(n => h("option", { value: n }, "−" + n + (n === 1 ? " year" : " years")))));
  const fname = h("input", { id: "f-filename", value: it.filename, placeholder: defaultBaseName(it) });
  fname.oninput = () => { it.filename = fname.value.trim(); };
  box.replaceChildren(
    h("div", { class: "field flag notice", dataset: { k: "content" }, hidden: true }, h("p", { class: "hint" })),
    field(it, "name", "Learner name"),
    h("div", { class: "field", dataset: { k: "accreditations" } }, h("label", {}, "Accreditations ", h("small", {}, "one per line")), accs,
      h("button", { class: "link", type: "button", onclick: () => { const a = { title: "", expiry: "", module: "" }; it.accreditations.push(a); addAcc(a, true); } }, "+ Add accreditation"), h("p", { class: "hint" })),
    h("div", { class: "two" }, field(it, "expiry", "Expiry date", expiryTools), field(it, "issue", "Issue date", issueTools)),
    h("div", { class: "two" }, field(it, "body", "Awarding body"), field(it, "id", "Certificate number")),
    h("details", { class: "more" }, h("summary", {}, "More details"),
      h("div", { class: "two" }, field(it, "assessor", "Assessor"), field(it, "pass", "Pass date")),
      field(it, "location", "Training location"),
      h("div", { class: "field" }, h("label", { for: "f-filename" }, "File name"), fname),
      extractedText(it)),
  );
  hints();
}
/** Collapsed read-only view of what was read and where it came from. Shown locally only. */
function extractedText(it) {
  const info = it.info || {};
  const raw = it.raw || "";
  const layout = info.layoutText && info.layoutText.replace(/\s+/g, " ").trim() !== raw.replace(/\s+/g, " ").trim() ? info.layoutText : "";
  return h("details", { class: "more extracted" }, h("summary", {}, "View extracted text"),
    h("dl", { class: "xsummary" }, extractionSummary(it).flatMap(([k, v]) => [h("dt", {}, k), h("dd", {}, v)])),
    h("label", { for: "raw" }, "Raw text"),
    h("textarea", { id: "raw", readOnly: true, rows: 8, spellcheck: false }, raw || "(no text was extracted)"),
    layout ? h("label", { for: "raw-layout" }, "Text layer in reading order (rebuilt from positions)") : null,
    layout ? h("textarea", { id: "raw-layout", readOnly: true, rows: 6, spellcheck: false }, layout) : null,
    h("p", { class: "hint xprivacy" }, info.steps?.some(s => /External/.test(s)) ? "Includes text from the external OCR test you enabled for this tab." : "Read in this browser. Nothing here was uploaded."));
}
function setValue(it, k, v) { it.values[k] = v; it.edited[k] = true; it.confirmed = false; const i = $("f-" + k); if (i) i.value = v; hints(); render(); }
/** Update flag highlighting in place (no re-render, so typing is never interrupted). */
function hints() {
  const it = S.active;
  if (!it) return;
  const flags = activeFlags(it);
  for (const f of $("fields").querySelectorAll(".field[data-k]")) {
    const k = f.dataset.k, why = flags[k];
    f.classList.toggle("flag", !!why);
    f.querySelector(".hint").textContent = why ? HINT_FOR[k]?.[why] || HINT[why] || why : "";
    if (k === "content") f.hidden = !why;
  }
  if (flags.read) $("detailmsg").textContent = flags.read;
  drawDetailHead();
}
function drawDetailHead() {
  const it = S.active;
  if (!it) { $("detailhead").replaceChildren(); $("confirm").disabled = $("junkone").disabled = $("reread").disabled = true; return; }
  const st = stateOf(it);
  $("confirm").disabled = it.junk || !it.readDone;
  $("junkone").disabled = $("reread").disabled = false;
  $("junkone").textContent = it.junk ? "Restore from junk" : "Move to junk";
  $("reread").disabled = it.junk || it.reading || !it.readDone;
  const n = Object.keys(activeFlags(it)).length;
  $("detailhead").replaceChildren(
    h("span", { class: "badge " + (it.reading ? "waiting" : st) }, it.reading ? "Reading…" : st === "attention" ? n + (n === 1 ? " item to check" : " items to check") : statusOf(it)),
    h("span", { class: "src", title: it.original }, it.original + (it.card ? " · card " + it.card.index + " of " + it.card.count : "")),
    ...(it.prep.steps.length ? [h("span", { class: "src" }, "Prepared: " + it.prep.steps.join(", "))] : []));
}
const msg = s => { $("detailmsg").textContent = s; };

$("confirm").onclick = () => {
  const it = S.active;
  if (!it || it.junk || !it.readDone) return;
  const p = confirmProblems(it);
  if (p.length) {
    msg("Still needed: " + p.join(", ") + ".");
    $("fields").querySelector(".field.flag input")?.focus();
    return;
  }
  for (const k of ["issue", "expiry", "pass"]) if (dateUK(it.values[k])) it.values[k] = dateUK(it.values[k]);
  it.confirmed = true;
  msg("");
  next(it);
};
function next(from) {
  const list = S.items.filter(i => stateOf(i) === "attention");
  const i = S.items.indexOf(from);
  const target = list.find(x => S.items.indexOf(x) > i) || list[0];
  if (target) { if (!visible().includes(target)) S.filter = "attention"; select(target); }
  else { draw(); msg("Nothing left to check. Continue to Organise when ready."); $("cta-review").focus(); }
}
$("junkone").onclick = () => {
  const it = S.active;
  if (!it) return;
  setJunk(it, !it.junk);
  if (it.junk) next(it); else { S.filter = "all"; draw(); }
};
$("reread").onclick = () => {
  const it = S.active;
  if (!it) return;
  it.readDone = false; it.error = "";
  pump(); draw();
};
document.addEventListener("keydown", e => {
  if (S.screen === "review" && (e.ctrlKey || e.metaKey) && e.key === "Enter") { e.preventDefault(); $("confirm").click(); }
});

// ---------- viewer ----------
const viewCache = new Map();
const V = { zoom: 1, page: 1, pages: 1, canvas: null, area: false, box: null, start: null, token: 0, showing: null };
async function sourceCanvas(it, original, page) {
  const key = it.id + (original ? ":o" : ":p") + ":" + page + ":" + (it.prep.blob ? it.prep.blob.size : 0);
  if (viewCache.has(key)) return viewCache.get(key);
  let c;
  const blob = original || !it.prep.blob ? it.file : it.prep.blob;
  if (blob === it.file && it.ext === "pdf") {
    const doc = await openPdf(it.file);
    try { V.pages = doc.numPages; c = await renderPage(doc, Math.min(page, doc.numPages), { scale: 2 }); } finally { await doc.destroy(); }
  } else { V.pages = 1; c = await loadImage(blob, 3000); }
  if (viewCache.size > 8) viewCache.delete(viewCache.keys().next().value);
  viewCache.set(key, c);
  return c;
}
async function showActive(reset) {
  if (reset) { drawFields(); V.page = 1; V.zoom = 1; V.box = null; $("arearesult").value = ""; msg(""); $("showoriginal").checked = false; }
  const it = S.active, token = ++V.token;
  $("adjust").disabled = !it || !canEdit(it);
  $("areamode").disabled = !it;
  $("showoriginal").disabled = !it || (!it.prep.blob);
  if (!it) { V.canvas = null; paint(); $("viewmsg").textContent = "No document selected."; return; }
  $("viewmsg").textContent = "Loading preview…";
  try {
    const c = await sourceCanvas(it, $("showoriginal").checked, V.page);
    if (token !== V.token) return;
    V.canvas = c; V.showing = it;
    $("viewmsg").textContent = "";
    paint();
  } catch (e) { if (token === V.token) $("viewmsg").textContent = "Preview unavailable: " + e.message; }
}
function paint() {
  const view = $("viewcanvas"), c = V.canvas;
  $("pager").hidden = V.pages < 2;
  $("pagelabel").textContent = V.page + " / " + V.pages;
  if (!c) { view.width = view.height = 1; view.style.width = "0"; return; }
  view.width = c.width; view.height = c.height;
  const ctx = view.getContext("2d");
  ctx.drawImage(c, 0, 0);
  const it = S.active;
  if ($("showoriginal").checked && it?.card?.box) {
    const [x, y, w, hh] = it.card.box;
    ctx.strokeStyle = "#e8a33d"; ctx.lineWidth = Math.max(4, c.width / 250);
    ctx.strokeRect(x * c.width, y * c.height, w * c.width, hh * c.height);
  }
  if (V.box) {
    const [x, y, w, hh] = V.box;
    ctx.strokeStyle = "#00a58e"; ctx.lineWidth = Math.max(3, c.width / 350);
    ctx.fillStyle = "#00a58e22";
    ctx.fillRect(x * c.width, y * c.height, w * c.width, hh * c.height);
    ctx.strokeRect(x * c.width, y * c.height, w * c.width, hh * c.height);
  }
  const port = $("viewport");
  const fit = Math.min(port.clientWidth - 8, ((port.clientHeight - 8) * c.width) / c.height);
  view.style.width = Math.max(80, Math.round(fit * V.zoom)) + "px";
}
window.addEventListener("resize", () => paint());
$("zoomin").onclick = () => { V.zoom = Math.min(6, V.zoom * 1.25); paint(); };
$("zoomout").onclick = () => { V.zoom = Math.max(0.4, V.zoom / 1.25); paint(); };
$("zoomfit").onclick = () => { V.zoom = 1; paint(); };
$("viewport").addEventListener("wheel", e => { if (!e.ctrlKey) return; e.preventDefault(); V.zoom = Math.max(0.4, Math.min(6, V.zoom * (e.deltaY < 0 ? 1.1 : 0.9))); paint(); }, { passive: false });
$("pageprev").onclick = () => { if (V.page > 1) { V.page--; showActive(); } };
$("pagenext").onclick = () => { if (V.page < V.pages) { V.page++; showActive(); } };
$("showoriginal").onchange = () => { V.box = null; showActive(); };
$("adjust").onclick = () => S.active && openEditor(S.active);

// Read an area: drag a box, OCR just that region, then apply to a field.
$("areamode").onclick = () => {
  V.area = !V.area;
  $("areamode").setAttribute("aria-pressed", V.area);
  $("areatool").hidden = !V.area;
  $("viewcanvas").style.cursor = V.area ? "crosshair" : "";
  if (!V.area) { V.box = null; paint(); }
};
const pt = e => { const r = $("viewcanvas").getBoundingClientRect(); return [Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)), Math.max(0, Math.min(1, (e.clientY - r.top) / r.height))]; };
$("viewcanvas").addEventListener("pointerdown", e => { if (!V.area || !V.canvas) return; V.start = pt(e); V.box = null; $("viewcanvas").setPointerCapture(e.pointerId); });
$("viewcanvas").addEventListener("pointermove", e => {
  if (!V.start) return;
  const p = pt(e);
  V.box = [Math.min(p[0], V.start[0]), Math.min(p[1], V.start[1]), Math.abs(p[0] - V.start[0]), Math.abs(p[1] - V.start[1])];
  paint();
});
$("viewcanvas").addEventListener("pointerup", async () => {
  if (!V.start) return;
  V.start = null;
  if (!V.box || V.box[2] < 0.01 || V.box[3] < 0.005) { V.box = null; paint(); return; }
  const it = S.active, c = V.canvas;
  $("areahint").textContent = "Reading the selected area…";
  try {
    const r = await ocr(upscaled(cut(c, V.box), 2400, "grayscale(1) contrast(1.3)"), { psm: "6", deskew: false });
    if (S.active !== it) return;
    const f = $("areafield").value;
    $("arearesult").value = areaValue(f === "accreditation" ? "course" : f, r.text) || r.text.trim().replace(/\s+/g, " ");
    $("areahint").textContent = "Check the text, then use it.";
  } catch (e) { $("areahint").textContent = "Could not read the area: " + e.message; }
});
$("areaapply").onclick = () => {
  const it = S.active, f = $("areafield").value, raw = $("arearesult").value.trim();
  if (!it || !raw) return;
  if (f === "accreditation") { it.accreditations.push({ title: raw, expiry: "", module: "" }); it.edited.accreditations = true; it.confirmed = false; }
  else {
    const v = DATE_FIELDS.includes(f) ? areaValue(f, raw) : raw;
    if (!v) { $("areahint").textContent = "That is not one valid date (DD.MM.YYYY)."; return; }
    setValue(it, f, v);
  }
  drawFields(); render();
  $("areahint").textContent = "Value applied.";
};
$("areasave").onclick = () => {
  const it = S.active, marker = $("areamarker").value.trim(), f = $("areafield").value;
  if (!it || !V.box || f === "accreditation") { $("areahint").textContent = "Select an area and a single field first."; return; }
  if (!marker || marker.length > 100 || !it.raw.toLowerCase().includes(marker.toLowerCase())) { $("areahint").textContent = "Enter a fixed heading that appears in this document's text (not a name or date)."; return; }
  const ok = rules.saveArea({ marker, field: f, box: [...V.box], page: 1, rotation: 0, mode: "gray" });
  $("areahint").textContent = ok ? "Saved. Future documents containing “" + marker + "” will read this area when the field is missing." : "Saved for this session only.";
};
$("rulesclear").onclick = () => { if (confirm("Forget all saved layout areas and label rules on this browser?")) { rules.clear(); $("areahint").textContent = "Saved layouts cleared."; } };

// ======================================================================
// Image editor (optional manual zoom / crop / rotate / junk / restore)
// ======================================================================
const E = { item: null, original: null, work: null, zoom: 1, crop: false, box: null, start: null, restored: false, ops: [] };
async function openEditor(it) {
  if (!canEdit(it)) return;
  const dlg = $("editor");
  $("ed-title").textContent = it.original + (it.card ? " · card " + it.card.index + " of " + it.card.count : "");
  $("ed-msg").textContent = "Loading…";
  Object.assign(E, { item: it, zoom: 1, crop: false, box: null, restored: false, ops: [] });
  $("ed-junk").textContent = it.junk ? "Restore from junk" : "Move to junk";
  $("ed-restore").textContent = it.card ? "Undo card split" : "Restore original";
  $("ed-compare").checked = false;
  $("ed-crop").setAttribute("aria-pressed", "false");
  $("ed-extra").hidden = true;
  dlg.showModal();
  try {
    if (it.ext === "pdf") { const doc = await openPdf(it.file); try { E.original = await renderPage(doc, 1, { scale: 2.2 }); } finally { await doc.destroy(); } }
    else E.original = await loadImage(it.file);
    E.work = it.prep.blob ? await loadImage(it.prep.blob) : copy(E.original);
    $("ed-msg").textContent = it.prep.steps.length ? "Prepared automatically: " + it.prep.steps.join(", ") + ". Make sure nothing important has been cut off." : "No automatic changes were needed.";
    edPaint();
  } catch (e) { $("ed-msg").textContent = "Could not open image: " + e.message; }
}
function edPaint() {
  const c = $("ed-compare").checked ? E.original : E.work, view = $("ed-canvas");
  if (!c) return;
  view.width = c.width; view.height = c.height;
  const ctx = view.getContext("2d");
  ctx.drawImage(c, 0, 0);
  if (E.box && !$("ed-compare").checked) {
    const [x, y, w, hh] = E.box;
    ctx.fillStyle = "#0008";
    ctx.fillRect(0, 0, c.width, y * c.height); ctx.fillRect(0, (y + hh) * c.height, c.width, c.height);
    ctx.fillRect(0, y * c.height, x * c.width, hh * c.height); ctx.fillRect((x + w) * c.width, y * c.height, c.width, hh * c.height);
    ctx.strokeStyle = "#00d1b2"; ctx.lineWidth = Math.max(3, c.width / 300);
    ctx.strokeRect(x * c.width, y * c.height, w * c.width, hh * c.height);
  }
  const st = $("ed-stage");
  const fit = Math.min(st.clientWidth - 8, ((st.clientHeight - 8) * c.width) / c.height);
  view.style.width = Math.max(80, Math.round(fit * E.zoom)) + "px";
  $("ed-crop").textContent = E.box ? "Apply crop" : "Crop";
}
const edOp = (name, fn) => { if (!E.work || $("ed-compare").checked) return; E.work = fn(E.work); E.box = null; E.ops.push(name); edPaint(); };
$("ed-zoomin").onclick = () => { E.zoom = Math.min(6, E.zoom * 1.25); edPaint(); };
$("ed-zoomout").onclick = () => { E.zoom = Math.max(0.4, E.zoom / 1.25); edPaint(); };
$("ed-fit").onclick = () => { E.zoom = 1; edPaint(); };
$("ed-left").onclick = () => edOp("Rotated", c => rotate(c, 270));
$("ed-right").onclick = () => edOp("Rotated", c => rotate(c, 90));
$("ed-enhance").onclick = () => edOp("Contrast improved", c => {
  const e = enhance(c);
  if (e.changed) return e.canvas;
  const n = copy(c), ctx = n.getContext("2d");
  ctx.filter = "contrast(1.2)"; ctx.drawImage(c, 0, 0);
  return n;
});
$("ed-compare").onchange = edPaint;
$("ed-crop").onclick = () => {
  if (E.box) { const b = E.box; edOp("Cropped", c => cut(c, b)); E.crop = false; $("ed-extra").hidden = true; }
  else { E.crop = !E.crop; $("ed-msg").textContent = E.crop ? "Drag around the area to keep." : ""; }
  $("ed-crop").setAttribute("aria-pressed", E.crop);
  $("ed-canvas").style.cursor = E.crop ? "crosshair" : "";
};
const ept = e => { const r = $("ed-canvas").getBoundingClientRect(); return [Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)), Math.max(0, Math.min(1, (e.clientY - r.top) / r.height))]; };
$("ed-canvas").addEventListener("pointerdown", e => { if (!E.crop) return; E.start = ept(e); E.box = null; $("ed-canvas").setPointerCapture(e.pointerId); });
$("ed-canvas").addEventListener("pointermove", e => { if (!E.start) return; const p = ept(e); E.box = [Math.min(p[0], E.start[0]), Math.min(p[1], E.start[1]), Math.abs(p[0] - E.start[0]), Math.abs(p[1] - E.start[1])]; edPaint(); });
$("ed-canvas").addEventListener("pointerup", () => {
  if (!E.start) return;
  E.start = null;
  if (E.box && (E.box[2] < 0.03 || E.box[3] < 0.03)) E.box = null;
  $("ed-extra").hidden = !E.box || E.item.ext === "pdf";
  $("ed-msg").textContent = E.box ? "Apply the crop, or save it as an extra card if this photo holds another certificate." : "";
  edPaint();
});
$("ed-restore").onclick = () => {
  const it = E.item;
  if (it.card) {
    const siblings = S.items.filter(i => i !== it && i.sourceId === it.sourceId && i.card);
    if (!confirm("Treat this photo as one document again? The " + (siblings.length + 1) + " separate cards are combined back into the original photo; details typed on the other cards are discarded.")) return;
    for (const s of siblings) { S.items.splice(S.items.indexOf(s), 1); URL.revokeObjectURL(s.thumb); }
    it.card = null;
  }
  E.work = copy(E.original); E.box = null; E.ops = []; E.restored = true;
  $("ed-restore").textContent = "Restore original";
  $("ed-msg").textContent = "Original restored. Apply to read it as it is.";
  edPaint(); render();
};
$("ed-extra").onclick = async () => {
  const it = E.item;
  if (!E.box) return;
  const piece = cut(E.work, E.box);
  const extra = newItem(it.file, it.ext, { hash: it.hash + "#x" + S.nextId, sourceId: it.sourceId, prepDone: true });
  extra.prep = { blob: await toBlob(piece, it.ext === "jpg" ? "image/jpeg" : "image/png"), ext: it.ext, steps: ["Extra card cropped manually"] };
  extra.thumb = await thumbnail(piece);
  S.items.splice(S.items.indexOf(it) + 1, 0, extra);
  E.box = null; $("ed-extra").hidden = true;
  $("ed-msg").textContent = "Extra card added and queued for reading. Crop this document to its own card next.";
  edPaint(); pump(); render();
};
$("ed-junk").onclick = () => { setJunk(E.item, !E.item.junk); closeEditor(); if (S.screen === "review" && E.item?.junk) next(E.item); };
$("ed-cancel").onclick = $("ed-close").onclick = () => closeEditor();
$("ed-save").onclick = async () => {
  const it = E.item;
  if (!it || !E.work) return;
  if (E.restored && !E.ops.length) it.prep = { blob: null, ext: null, steps: [] };
  else if (E.ops.length) {
    const ext = it.ext === "jpg" ? "jpg" : "png";
    const keep = it.prep.steps.filter(s => /^Card \d/.test(s));
    it.prep = { blob: await toBlob(E.work, ext === "jpg" ? "image/jpeg" : "image/png"), ext, steps: [...keep, ...(E.restored ? [] : it.prep.steps.filter(s => !/^Card \d/.test(s))), ...new Set(E.ops.map(o => o + " manually"))] };
  } else { closeEditor(); return; }
  URL.revokeObjectURL(it.thumb);
  it.thumb = await thumbnail(E.work);
  it.readDone = false; it.error = "";
  for (const k of [...viewCache.keys()]) if (k.startsWith(it.id + ":")) viewCache.delete(k);
  closeEditor();
  pump();
  if (S.active === it) showActive();
  render();
};
function closeEditor() { $("editor").close(); E.original = E.work = null; }
$("editor").addEventListener("close", () => { E.original = E.work = null; });

// ======================================================================
// Screen 3: Organise & Export
// ======================================================================
const MAP_KEY = "rrta-organiser-export-mapping-v1";
const mapText = () => $("maptext").value;
const currentMapping = () => { const m = parseMapping(mapText()); return m.errors.length ? null : m.mapping; };
const exportOptions = (extra = {}) => ({
  layout: $("layout").value, includeOriginals: $("withoriginals").checked, includeUnresolved: $("withunresolved").checked,
  folderNames: S.folderNames, separate: S.separate, duplicates: duplicates(),
  confirmedOnly: $("withconfirmed").checked, evidencePack: $("withpack").checked,
  mapping: $("withmapping").checked ? currentMapping() : null, ...extra,
});
function duplicates() {
  return findDuplicates(S.items.filter(i => !i.junk && i.readDone).map(i => ({ id: i.id, name: i.values.name, person: i.person, body: i.values.body, certId: i.values.id, expiry: i.values.expiry, titles: i.accreditations.map(a => a.title), keep: i.keepDuplicate })));
}
const byId = id => S.items.find(i => i.id === id);
let organiseSig = "";
function drawOrganise() {
  const { groups, ambiguous } = peopleFor(S.items, S.separate);
  const dups = duplicates();
  const c = counts();
  const ready = S.items.filter(isResolved).length;
  // Avoid rebuilding inputs while the user types: only redraw when the data shape changes.
  const plan = planExport(S.items, exportOptions());
  const sig = JSON.stringify([groups.map(g => [g.key, g.records.map(r => [r.id, stateOf(r.item), r.item.values.name, courseOf(r.item), r.item.values.expiry])]), ambiguous, [...dups], c, [...S.folderNames], [...S.picked], plan.excluded.map(x => [x.item.id, x.reason])]);
  $("organise-sub").textContent = !S.items.length ? "Nothing uploaded yet."
    : groups.filter(g => g.key).length + " people · " + ready + " certificates ready" + (c.attention ? " · " + c.attention + " still need a check" : "") + (c.waiting ? " · " + c.waiting + " still being read" : "") + (c.junk ? " · " + c.junk + " in junk (not exported)" : "");
  $("cta-export").disabled = !plan.exported;
  for (const k of [...S.picked]) if (!groups.some(g => g.key === k)) S.picked.delete(k);
  $("dl-picked").disabled = !S.picked.size;
  $("dl-picked").textContent = "Download selected learners" + (S.picked.size ? " (" + S.picked.size + ")" : "");
  $("cta-export").textContent = plan.exported ? "Download ZIP (" + plan.exported + ")" : "Download ZIP";
  if (S.pkgDirty || $("pkg").open) drawPackage();
  if (sig === organiseSig) return;
  organiseSig = sig;

  const label = key => groups.find(g => g.key === key)?.label || key;
  const issues = [];
  if (c.attention) issues.push(h("div", { class: "issue" }, h("p", {}, c.attention + (c.attention === 1 ? " record still needs" : " records still need") + " a check. " + ($("withunresolved").checked ? "They will be exported in a “_Needs review” folder." : "They are held back from the ZIP until resolved.")),
    h("button", { class: "ghost small", type: "button", onclick: () => { S.filter = "attention"; S.active = null; go("review"); } }, "Review them")));
  for (const a of ambiguous) {
    issues.push(h("div", { class: "issue" }, h("p", {}, "Possible same person: ", h("b", {}, "“" + label(a.a) + "”"), " and ", h("b", {}, "“" + label(a.b) + "”"), " — " + a.reason.toLowerCase() + "."),
      h("button", { class: "ghost small", type: "button", onclick: () => mergePeople(a.b, a.a) }, "Same person: use “" + label(a.a) + "”"),
      h("button", { class: "ghost small", type: "button", onclick: () => mergePeople(a.a, a.b) }, "Same person: use “" + label(a.b) + "”"),
      h("button", { class: "ghost small", type: "button", onclick: () => { S.separate.add(pairKey(a.a, a.b)); render(); } }, "Different people")));
  }
  for (const [id, d] of dups) {
    const it = byId(id), of = byId(d.of);
    issues.push(h("div", { class: "issue" }, h("p", {}, "Possible duplicate: ", h("b", {}, it.original), " and ", h("b", {}, of.original), " — " + d.reason.toLowerCase() + "."),
      h("button", { class: "ghost small", type: "button", onclick: () => { setJunk(it, true); it.junkReason = "Duplicate of " + of.original; } }, "Move “" + it.original + "” to junk"),
      h("button", { class: "ghost small", type: "button", onclick: () => go("review", it) }, "Compare"),
      h("button", { class: "ghost small", type: "button", onclick: () => { it.keepDuplicate = true; render(); } }, "Keep both")));
  }
  $("issues").replaceChildren(...issues);
  $("excludedpanel").hidden = !plan.excluded.length;
  $("excludedcount").textContent = plan.excluded.length + (plan.excluded.length === 1 ? " record" : " records");
  $("excludedlist").replaceChildren(...plan.excluded.map(x => h("li", {},
    h("strong", { title: x.item.original }, x.item.values.name || x.item.original), h("span", {}, x.reason),
    h("button", { class: "link", type: "button", onclick: () => go("review", x.item) }, "Open"))));

  const options = groups.map(g => [g.key, g.label || "Unassigned"]);
  $("people").replaceChildren(...groups.map(g => {
    const folder = h("input", { class: "folder", value: S.folderNames.get(g.key) || g.label || "Unassigned", "aria-label": "Folder name" });
    folder.oninput = () => { S.folderNames.set(g.key, folder.value.trim()); };
    const confirmedN = g.records.filter(r => r.item.confirmed).length;
    const pickBox = g.key ? h("input", { type: "checkbox", "aria-label": "Select " + (g.label || "learner") + " for download", checked: S.picked.has(g.key), onchange: e => { e.target.checked ? S.picked.add(g.key) : S.picked.delete(g.key); render(); } }) : null;
    const mergeInto = g.key ? h("select", { class: "small", "aria-label": "Merge this learner into another", onchange: e => { const v = e.target.value; e.target.value = ""; if (!v) return; const to = label(v); if (confirm("Merge every record of “" + (g.label || g.key) + "” into “" + to + "”? Names on the documents are not changed; use Move… on a record to undo.")) mergePeople(g.key, v); } },
      h("option", { value: "" }, "Same person as…"), options.filter(([k]) => k && k !== g.key).map(([k, l]) => h("option", { value: k }, l))) : null;
    return h("section", { class: "person" + (g.key ? "" : " unassigned") },
      h("div", { class: "phead" }, pickBox || h("span", { class: "icon-folder", "aria-hidden": "true" }, "▣"), folder, h("small", {}, g.records.length + (g.records.length === 1 ? " certificate" : " certificates") + (g.key ? " · " + confirmedN + " confirmed" : " · no learner name found — not exported until assigned")),
        h("span", { class: "spacer" }), mergeInto,
        g.key ? h("button", { class: "ghost small", type: "button", onclick: () => exportZip(new Set([g.key])) }, "Download") : null),
      h("ul", {}, g.records.map(({ item: it }) => {
        const fname = h("input", { value: it.filename, placeholder: defaultBaseName(it), "aria-label": "File name" });
        fname.oninput = () => { it.filename = fname.value.trim(); };
        const move = h("select", { "aria-label": "Move to person", onchange: e => { const v = e.target.value; e.target.value = ""; if (!v) return; it.person = v === "__own" ? "id:" + it.id : v; render(); } },
          h("option", { value: "" }, "Move to…"), options.filter(([k]) => k !== g.key && k).map(([k, l]) => h("option", { value: k }, l)), h("option", { value: "__own" }, "Own folder"));
        const st = stateOf(it);
        return h("li", { class: st },
          h("span", { class: "badge " + st }, st === "attention" ? "Check" : st === "confirmed" ? "Confirmed" : st === "waiting" ? "Reading" : "Ready"),
          h("span", { class: "fname" }, fname, h("small", {}, "." + (it.prep.blob ? it.prep.ext : it.ext))),
          h("span", { class: "acc" }, courseOf(it) || "—"),
          h("span", { class: "exp" }, it.values.expiry || "No expiry date"),
          move,
          h("button", { class: "link", type: "button", onclick: () => go("review", it) }, "Open"));
      })));
  }));
}
function mergePeople(fromKey, toKey) {
  for (const it of S.items) if ((it.person || personKey(it.values.name)) === fromKey) it.person = toKey;
  render();
}
["layout", "withoriginals", "withunresolved", "withconfirmed", "withpack"].forEach(id => $(id).addEventListener("change", () => { organiseSig = ""; render(); }));

function save(blob, name) {
  const a = h("a", { href: URL.createObjectURL(blob), download: name });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 30000);
}
const content = (it, kind) => (kind === "original" ? it.file : it.prep.blob || it.file);
/** One PDF combining every evidence file of a learner, page by page (rendered locally). */
async function evidencePdf(items, title) {
  const pages = [];
  for (const it of items) {
    const blob = content(it, "evidence"), canvases = [];
    if (!it.prep.blob && it.ext === "pdf") { const doc = await openPdf(blob); try { for (let n = 1; n <= Math.min(doc.numPages, 20); n++) canvases.push(await renderPage(doc, n, { scale: 1.6 })); } finally { await doc.destroy(); } }
    else canvases.push(await loadImage(blob, 2400));
    for (const c of canvases) {
      const w = newCanvas(c.width, c.height), ctx = w.getContext("2d");
      ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, w.width, w.height); ctx.drawImage(c, 0, 0);
      const jb = await toBlob(w, "image/jpeg", 0.86);
      pages.push({ jpeg: new Uint8Array(await jb.arrayBuffer()), width: w.width, height: w.height });
    }
  }
  return buildImagePdf(pages, { title });
}
const excludedText = plan => plan.excluded.length ? " " + plan.excluded.length + " not exported (listed under “Not exported” and in the workbook)." : "";
async function exportZip(onlyPeople = null) {
  const plan = planExport(S.items, exportOptions({ onlyPeople }));
  if (!plan.exported) { $("exportmsg").textContent = "Nothing ready to export" + (onlyPeople ? " for this selection" : "") + " yet." + ($("withconfirmed").checked ? " Only confirmed records are exported — confirm them in Read & Review, or untick “Confirmed records only”." : "") + excludedText(plan); return; }
  $("exportmsg").textContent = "Building ZIP…";
  const zip = await buildZip(JSZip, plan, content, { pack: evidencePdf });
  const blob = await zip.generateAsync({ type: "blob" });
  const name = onlyPeople && onlyPeople.size > 1 ? "Selected Learners" : plan.archiveName;
  save(blob, safe(name) + ".zip");
  $("exportmsg").textContent = "Exported " + plan.exported + " certificates (" + plan.rows.length + " register rows)." + excludedText(plan) + (zip.problems.length ? " Some evidence packs could not be built; see _Export problems.txt." : "") + " Originals are unchanged.";
  return { blob, plan };
}
const bridgeSession=location.hash.slice(1);
const params=new URLSearchParams(location.search);
const embedded=params.get("embedded")==="1"&&window.parent!==window&&!!bridgeSession;
let transferPending=false,queueCount=0;
function applyReaderTheme(theme){document.documentElement.dataset.rrtaTheme=["light","slate","dark"].includes(theme)?theme:"light";}
if(embedded){
  document.documentElement.dataset.rrtaEmbedded="true";applyReaderTheme(params.get("theme"));
  $("rrta-import-step").hidden=false;
  $("rrta-stage").textContent="Review in RRTA →";
  $("rrta-stage-help").textContent="Send prepared evidence to the RRTA review queue, including documents needing manual details. Nothing is imported until you approve the records in RRTA.";
  $("clear").textContent="Clear reader";
}
window.addEventListener("message", e=>{
  if(e.origin!==location.origin||e.source!==window.parent||e.data?.session!==bridgeSession)return;
  if(e.data.type==="rrta-organiser-theme"&&embedded){applyReaderTheme(e.data.theme);return;}
  if(e.data.type!=="rrta-organiser-result")return;
  transferPending=false; $("rrta-stage").disabled=false;$("rrta-import-step").disabled=false;
  queueCount=Number(e.data.queueCount)||0;
  $("rrta-queue-count").textContent=queueCount?queueCount+" records":"";
  $("exportmsg").textContent=e.data.message||"RRTA queue updated.";
});
function stageInRRTA(){
  if(embedded&&S.screen!=="organise")go("organise");
  if(transferPending||S.running||S.preparing||S.unpacking){$("exportmsg").textContent="Wait until reading is complete.";return;}
  const items=S.items.filter(it=>!it.junk&&(embedded?(it.prepDone||it.readDone||it.error):(it.readDone&&it.confirmed&&!it.error&&!confirmProblems(it).length)));
  if(!items.length){
    if(embedded&&queueCount){window.parent.postMessage({type:"rrta-organiser-open-queue",session:bridgeSession},location.origin);return;}
    $("exportmsg").textContent=embedded?"Add at least one document in Upload & Prepare first.":"Confirm at least one complete record in Read & Review.";return;
  }
  if(!confirm(embedded?"Send "+items.length+" prepared documents for RRTA review? Unmatched details can be corrected there. Nothing is imported until approved.":"Send "+items.length+" confirmed evidence records to the RRTA review queue? No records will be imported until a second approval in RRTA."))return;
  try{
    const records=items.map(it=>{
      const blob=content(it,"evidence"), ext=it.prep?.blob?it.prep.ext:it.ext;
      return {key:String(it.id),original:it.original,file:new File([blob],evidenceName(it),{type:ext==="pdf"?"application/pdf":ext==="png"?"image/png":"image/jpeg"}),values:it.values,accreditations:it.accreditations,raw:String(it.raw||"").slice(0,50000)};
    });
    transferPending=true;$("rrta-stage").disabled=true;$("rrta-import-step").disabled=true;
    window.parent.postMessage({type:"rrta-organiser-stage",session:bridgeSession,records},location.origin);
  }catch(e){$("exportmsg").textContent="Unable to prepare RRTA transfer: "+e.message;}
}
$("rrta-stage").onclick=stageInRRTA;
$("rrta-import-step").onclick=stageInRRTA;
$("dl-picked").onclick = async () => { try { await exportZip(new Set(S.picked)); } catch (e) { $("exportmsg").textContent = "Export failed: " + e.message; } };
$("confirmready").onclick = () => {
  const ready = S.items.filter(i => stateOf(i) === "ok" && !confirmProblems(i).length);
  if (!ready.length) { $("exportmsg").textContent = "No unconfirmed records without problems."; return; }
  if (!confirm("Confirm " + ready.length + " record" + (ready.length === 1 ? "" : "s") + " that were read with no problems? Only do this if you have checked them. Flagged records are not affected.")) return;
  for (const it of ready) it.confirmed = true;
  $("exportmsg").textContent = ready.length + " records confirmed.";
  organiseSig = ""; render();
};
$("dl-master").onclick = async () => {
  const e = planExport(S.items, exportOptions()).entries.find(x => x.path === "Master register.xlsx");
  if (!e) { $("exportmsg").textContent = "Nothing ready to export yet."; return; }
  save(new Blob([await buildXlsx(JSZip, e.sheets)], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }), "RRTA-Master-register.xlsx");
};
// ---------- configurable column mapping (generic; NOPS / RRTA Matrix schemas not supplied) ----------
$("mapfields").textContent = "Fields: " + Object.entries(REGISTER_FIELDS).map(([k, v]) => k + " (" + v + ")").join(", ") + ".";
$("maptext").value = (() => { try { return localStorage.getItem(MAP_KEY) || DEFAULT_MAPPING; } catch { return DEFAULT_MAPPING; } })();
const mapCheck = () => { const m = parseMapping(mapText()); $("mapstatus").textContent = m.errors.length ? m.errors.join(" · ") : m.mapping.length + " columns. Not verified against any external import format."; return m; };
$("maptext").addEventListener("input", () => { mapCheck(); try { localStorage.setItem(MAP_KEY, mapText()); } catch {} organiseSig = ""; render(); });
$("mapreset").onclick = () => { $("maptext").value = DEFAULT_MAPPING; try { localStorage.removeItem(MAP_KEY); } catch {} mapCheck(); };
$("withmapping").addEventListener("change", () => { if ($("withmapping").checked && !currentMapping()) { $("withmapping").checked = false; mapCheck(); } render(); });
mapCheck();
async function mappedDownload(kind) {
  const m = mapCheck();
  if (m.errors.length) return;
  const plan = planExport(S.items, exportOptions({ mapping: m.mapping }));
  const e = plan.entries.find(x => x.path === "Custom mapped register." + kind);
  if (!e) { $("mapstatus").textContent = "Nothing ready to export yet."; return; }
  if (kind === "csv") save(new Blob([e.text], { type: "text/csv;charset=utf-8" }), "RRTA-Mapped-register.csv");
  else { save(new Blob([await buildXlsx(JSZip, e.sheets)], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }), "RRTA-Mapped-register.xlsx"); }
}
$("dl-mapped-xlsx").onclick = () => mappedDownload("xlsx");
$("dl-mapped-csv").onclick = () => mappedDownload("csv");
$("cta-export").onclick = async () => {
  $("cta-export").disabled = true;
  try {
    const done = await exportZip();
    if (!done) return;
    const { blob, plan } = done;

  } catch (e) { $("exportmsg").textContent = "Export failed: " + e.message; }
  finally { $("cta-export").disabled = false; }
};
$("dl-register").onclick = () => csvDownload("Certificate register.csv");
$("dl-accreditations").onclick = () => csvDownload("Accreditations.csv");
function csvDownload(path) {
  const e = planExport(S.items, exportOptions()).entries.find(x => x.path === path);
  if (!e) { $("exportmsg").textContent = "Nothing ready to export yet."; return; }
  save(new Blob([e.text], { type: "text/csv;charset=utf-8" }), "RRTA-" + path.replace(/ /g, "-"));
}
$("dl-prepared").onclick = async () => {
  const z = new JSZip(), used = new Set();
  for (const it of S.items) if (!it.junk && it.prep.blob) { let n = evidenceName(it), k = 2; while (used.has(n.toLowerCase())) n = n.replace(/(\.[^.]+)$/, " (" + k++ + ")$1"); used.add(n.toLowerCase()); z.file(n, it.prep.blob); }
  if (!used.size) { $("exportmsg").textContent = "No prepared copies — every document was used as it was."; return; }
  save(await z.generateAsync({ type: "blob" }), "RRTA-Prepared-Copies.zip");
};
$("dl-junk").onclick = async () => {
  const z = new JSZip(), seen = new Set(), used = new Set();
  for (const it of S.items) if (it.junk && !seen.has(it.hash.split("#")[0])) { seen.add(it.hash.split("#")[0]); let n = safe(it.original), k = 2; while (used.has(n.toLowerCase())) n = n.replace(/(\.[^.]+)?$/, " (" + k++ + ")$1"); used.add(n.toLowerCase()); z.file(n, it.file); }
  if (!seen.size) { $("exportmsg").textContent = "Junk is empty."; return; }
  save(await z.generateAsync({ type: "blob" }), "RRTA-Junk.zip");
};

// ---------- optional accreditation upload package ----------
const pkgItems = () => S.items.filter(i => !i.junk && i.readDone && (isResolved(i) || $("withunresolved").checked));
function drawPackage() {
  S.pkgDirty = false;
  const items = pkgItems();
  const t = $("pkgtable");
  if (!items.length) { $("pkg-learner-editor")?.remove(); $("sa-preview")?.remove(); t.replaceChildren(h("tr", {}, h("td", {}, "No records ready yet."))); return; }
  const cell = (it, obj, k, opts = {}) => {
    const i = h("input", { value: obj[k] || "", list: opts.list, placeholder: opts.placeholder || "", "aria-label": opts.label, class: !obj[k] && opts.required ? "missing" : "" });
    i.oninput = () => { obj[k] = i.value.trim(); if (obj === it.values) it.edited[k] = true; i.classList.toggle("missing", !obj[k] && opts.required); status(); refreshPreview(); };
    return h("td", {}, i);
  };
  const status = () => { $("pkgstatus").textContent = upload.template ? items.filter(i => upload.problems(i).length).length + " of " + items.length + " records still missing upload details." : "Load your template to check module codes."; };
  upload.autoMap(items);
  const preview=upload.preview(items);
  let previewPanel=$("sa-preview");
  if(!previewPanel){
    previewPanel=h("details",{id:"sa-preview",class:"panel"},h("summary",{},"Preview Smart Awards spreadsheet"),h("div",{id:"sa-preview-rows",class:"tablewrap"}));
    t.closest(".tablewrap").after(previewPanel);
  }
  const refreshPreview=()=>{
    const p=upload.preview(items);
    $("sa-preview-rows").replaceChildren(h("table",{},h("thead",{},h("tr",{},p.headers.map(x=>h("th",{},x)))),h("tbody",{},p.rows.map(row=>h("tr",{},row.map((v,j)=>h("td",{class:!v&&j!==6?"missing":""},String(v||""))))))));
  };
  const learnerGroups = peopleFor(items, S.separate).groups;
  const learnerEditor = h("div", { class: "pkg-learners" }, ...learnerGroups.map(g => {
    const groupItems = g.records.map(r => r.item);
    const registered = h("input", {value: groupItems[0]?.officialName || g.label, "aria-label":"Registered Smart Awards name"});
    const userid = h("input", {value: groupItems[0]?.values.userid || "", placeholder:"Smart Awards UserID", "aria-label":"Smart Awards UserID"});
    return h("div", {}, h("strong", {}, g.label || "Unassigned"), registered, userid,
      h("button", {type:"button", class:"small", onclick:()=> {
        if (!userid.value.trim() || !registered.value.trim()) { $("pkgstatus").textContent="Enter registered name and UserID first."; return; }
        for (const it of groupItems) { it.values.userid=userid.value.trim(); it.officialName=registered.value.trim(); it.edited.userid=true; }

        drawPackage();
      }}, "Apply to learner"));
  }));
  let editor=$("pkg-learner-editor");
  if(!editor){editor=h("div",{id:"pkg-learner-editor"});t.before(editor);}
  editor.replaceChildren(learnerEditor);
  t.replaceChildren(h("tr", {}, ["Learner", "Accreditation", "Module code", "UserID", "Awarding body", "Assessor", "Pass date", "Expiry", "Location"].map(x => h("th", {}, x))),
    ...items.flatMap(it => it.accreditations.map((a, n) => h("tr", {},
      h("td", {}, n ? "" : it.values.name || it.original), h("td", {}, a.title),
      cell(it, a, "module", { list: "modulelist", label: "Module code", required: true, placeholder: "code" }),
      n ? h("td") : cell(it, it.values, "userid", { label: "UserID", required: true }),
      n ? h("td") : cell(it, it.values, "body", { label:"Awarding body", required:true }),
      n ? h("td") : cell(it, it.values, "assessor", { label: "Assessor", required: true }),
      n ? h("td") : cell(it, it.values, "pass", { label: "Pass date", required: true, placeholder: it.values.issue || "DD.MM.YYYY" }),
      cell(it,a,"expiry",{label:"Accreditation expiry",placeholder:it.values.expiry||"DD.MM.YYYY / No expiry"}),
      n ? h("td") : cell(it,it.values,"location",{label:"Location"})))));
  status(); refreshPreview();
}
$("pkg").addEventListener("toggle", () => $("pkg").open && drawPackage());
$("pkgtemplate").onchange = async e => {
  const f = e.target.files[0];
  if (!f) return;
  try {
    const n = await upload.loadTemplate(f);
    $("modulelist").replaceChildren(...[...upload.modules.values()].map(([code, title]) => h("option", { value: code, label: title })));
    upload.autoMap(S.items);
    $("pkgstatus").textContent = n + " module codes loaded.";
  } catch (err) { $("pkgstatus").textContent = err.message; }
  drawPackage();
};
$("pkgpeople").onchange = async e => {
  const f = e.target.files[0];
  if (!f) return;
  try { const n = await upload.loadOperatives(f); upload.autoMap(S.items); $("pkgstatus").textContent = n + " operative names loaded; only unique exact matches were applied."; }
  catch (err) { $("pkgstatus").textContent = err.message; }
  drawPackage();
};
$("pkgpass").onclick = () => { for (const it of pkgItems()) if (!it.values.pass && dateUK(it.values.issue)) it.values.pass = dateUK(it.values.issue); drawPackage(); };
$("pkgdownload").onclick = async () => {
  try {
    const items=pkgItems();
    const { blob, rows } = await upload.build(items, it => content(it, "evidence"));
    save(blob, "RRTA-Accreditation-Upload.zip");
    $("pkgstatus").textContent = rows + " rows and their evidence files exported.";

  } catch (err) { $("pkgstatus").style.whiteSpace = "pre-wrap"; $("pkgstatus").textContent = err.message; }
};

// ======================================================================
// Session
// ======================================================================
$("clear").onclick = async () => {
  if (S.items.length && !confirm(embedded&&queueCount?"Clear reader documents and edits? The RRTA review queue will remain.":"Clear all documents and edits from this session?")) return;
  S.prepQueue.length = 0;
  S.clearing = true;
  cancelProcessing();
  while (S.running || S.unpacking) await new Promise(r => setTimeout(r, 100));
  S.prepQueue.length = 0;
  for (const it of S.items) URL.revokeObjectURL(it.thumb);
  S.items.length = 0;
  Object.assign(S, { rejectedMerges: new Set(), mergeFilter: false, picked: new Set(), active: null, filter: "attention", separate: new Set(), folderNames: new Map(), clearing: false, halted: false, notice: null, run: null, failedFiles: [] });
  viewCache.clear();
  upload.clear();
  ["pkgtemplate", "pkgpeople"].forEach(id => ($(id).value = ""));
  $("uploadnote").textContent = "";
  organiseSig = "";
  await stopOcr();
  go("upload");
};
window.addEventListener("beforeunload", e => { if (S.items.length) { e.preventDefault(); e.returnValue = ""; } });
go("upload");
}
if (window.parent === window || !location.hash.slice(1)) {
  document.body.replaceChildren(Object.assign(document.createElement("p"),{textContent:"Open Certificate & Card Reader from RRTA Bulk Certificate Upload."}));
} else if (!JSZip || !window.Tesseract) {
  document.body.replaceChildren(Object.assign(document.createElement("p"),{textContent:"Certificate reader dependency could not load. Refresh the Certificate & Card Reader page with an internet connection."}));
} else startOrganiser();
