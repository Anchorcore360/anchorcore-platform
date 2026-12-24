// Optional accreditation upload package: fills the user's own Excel template locally.
// Ported from the previous version; same template checks and limits.
const JSZip = window.JSZip;
import { unique, dateUK } from "./core.js?v=openreach2";
import { evidenceName } from "./records.js";

const norm = s => String(s ?? "").trim().replace(/\s+/g, " ").toLowerCase();
const NS = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
const HEADERS = ["Operative UserID*", "Operative Name*", "Module No*", "Module Title*", "Awarding Body / Training Centre*", "Assessor*", "Location", "Pass Date*", "Expiry Date*", "Evidence File Name*"];
const xml = s => { const d = new DOMParser().parseFromString(s, "application/xml"); if (d.querySelector("parsererror")) throw Error("Invalid workbook XML"); return d; };
const nodes = (d, n) => Array.from(d.getElementsByTagNameNS("*", n));

async function workbook(file) {
  if (file.size > 15 * 1024 * 1024) throw Error("Workbook exceeds 15 MB");
  const z = await JSZip.loadAsync(file);
  let total = 0;
  for (const e of Object.values(z.files)) {
    if (e.dir) continue;
    const n = e._data?.uncompressedSize;
    if (!Number.isSafeInteger(n) || n < 0 || (total += n) > 100 * 1024 * 1024) throw Error("Workbook expansion limit exceeded");
  }
  const get = async p => { const f = z.file(p); if (!f) throw Error("Missing workbook component: " + p); return xml(await f.async("string")); };
  const book = await get("xl/workbook.xml"), rels = await get("xl/_rels/workbook.xml.rels");
  const strings = z.file("xl/sharedStrings.xml") ? nodes(await get("xl/sharedStrings.xml"), "si").map(si => nodes(si, "t").map(t => t.textContent).join("")) : [];
  const sheets = new Map();
  for (const sh of nodes(book, "sheet")) {
    const id = sh.getAttributeNS("http://schemas.openxmlformats.org/officeDocument/2006/relationships", "id");
    const rel = nodes(rels, "Relationship").find(r => r.getAttribute("Id") === id);
    if (!rel) continue;
    let p = rel.getAttribute("Target");
    p = p.startsWith("/") ? p.slice(1) : "xl/" + p;
    sheets.set(sh.getAttribute("name"), p);
  }
  return { z, get, sheets, strings };
}
function table(doc, strings) {
  return nodes(doc, "row").map(row => {
    const vals = [];
    for (const c of nodes(row, "c")) {
      const letters = (c.getAttribute("r") || "").match(/^[A-Z]+/)?.[0];
      if (!letters) continue;
      let col = 0;
      for (const ch of letters) col = col * 26 + ch.charCodeAt(0) - 64;
      const v = nodes(c, "v")[0]?.textContent || "";
      vals[col - 1] = c.getAttribute("t") === "s" ? strings[Number(v)] || "" : c.getAttribute("t") === "inlineStr" ? nodes(c, "t").map(x => x.textContent).join("") : v;
    }
    return vals;
  });
}
function parseCSV(s) {
  const a = []; let r = [], v = "", q = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === '"') { if (q && s[i + 1] === '"') { v += '"'; i++; } else q = !q; }
    else if (c === "," && !q) { r.push(v); v = ""; }
    else if ((c === "\n" || c === "\r") && !q) { if (c === "\r" && s[i + 1] === "\n") i++; r.push(v); a.push(r); r = []; v = ""; }
    else v += c;
  }
  if (v || r.length) { r.push(v); a.push(r); }
  if (q) throw Error("Unclosed CSV quote");
  return a;
}

export const upload = {
  template: null,
  rememberedModules: new Map(),
  rememberedPeople: new Map(),
  loadMappings(data={}) {
    this.rememberedModules=new Map(Array.isArray(data.modules)?data.modules:[]);
    this.rememberedPeople=new Map(Array.isArray(data.people)?data.people:[]);
  },
  mappings() { return {modules:[...this.rememberedModules],people:[...this.rememberedPeople]}; },
  rememberLearner(name,id,official) {
    const key=norm(name); if(key&&id&&official)this.rememberedPeople.set(key,[String(id),String(official)]);
  },
  rememberModule(title,code) { if(norm(title)&&this.modules.has(norm(code)))this.rememberedModules.set(norm(title),this.modules.get(norm(code))[0]); },
  modules: new Map(), // norm(code) -> [code, title]
  people: new Map(), // norm(name) -> [[userid, name]]

  async loadTemplate(file) {
    this.template = null; this.modules.clear();
    const w = await workbook(file);
    if (!w.sheets.has("Upload") || !w.sheets.has("Modules")) throw Error("Expected Upload and Modules worksheets");
    const head = table(await w.get(w.sheets.get("Upload")), w.strings)[0];
    if (HEADERS.some((h, i) => head?.[i] !== h)) throw Error("Template column headings do not match the expected format");
    for (const [code, title] of table(await w.get(w.sheets.get("Modules")), w.strings).slice(1)) if (code && title) this.modules.set(norm(code), [code, title]);
    if (!this.modules.size) throw Error("Empty module catalogue");
    this.template = file;
    return this.modules.size;
  },
  async loadOperatives(file) {
    this.people.clear();
    let data;
    if (/\.csv$/i.test(file.name)) data = parseCSV(await file.text());
    else { const w = await workbook(file); data = table(await w.get(w.sheets.values().next().value), w.strings); }
    const h = (data[0] || []).map(x => norm(x).replace(/[^a-z0-9]/g, ""));
    const i = h.findIndex(x => ["userid", "operativeuserid"].includes(x)), j = h.findIndex(x => ["name", "operativename", "fullname"].includes(x));
    if (i < 0 || j < 0) throw Error("Operative list needs UserID and Name columns");
    for (const r of data.slice(1)) {
      if (!r[i] || !r[j]) continue;
      const k = norm(r[j]);
      if (!this.people.has(k)) this.people.set(k, []);
      this.people.get(k).push([r[i], r[j]]);
    }
    return this.people.size;
  },
  assignLearner(items, name, userid, officialName) {
    const key=norm(name), id=String(userid||"").trim(), official=String(officialName||"").trim();
    if(!key||!id||!official) throw Error("Enter the registered name and UserID");
    for(const it of items) if(norm(it.values.name)===key){it.values.userid=id;it.officialName=official;it.edited.userid=true;}
    this.people.set(key,[[id,official]]);
  },
  title(code) { return this.modules.get(norm(code))?.[1] || ""; },
  /** Fill module codes and operative IDs only where there is exactly one exact match. */
  autoMap(items) {
    for (const it of items) {
      for (const a of it.accreditations) {
        if (a.module) continue;
        const k = norm(a.title);
        const saved=this.rememberedModules.get(k);
        if(saved && this.modules.has(norm(saved))){a.module=this.modules.get(norm(saved))[0];continue;}
        if (this.modules.has(k)) { a.module = this.modules.get(k)[0]; continue; }
        const exact = [...this.modules.values()].filter(x => norm(x[1]) === k);
        if (exact.length === 1) a.module = exact[0][0];
      }
      const key=norm(it.values.name);
      const savedPerson=this.rememberedPeople.get(key);
      const p = this.people.get(key) || (savedPerson ? [savedPerson] : null);
      if (!it.values.userid && p?.length === 1) { it.values.userid = p[0][0]; it.officialName = p[0][1]; }
    }
  },
  problems(it) {
    const v = it.values, missing = [];
    if (!v.userid) missing.push("UserID");
    if (!(it.officialName || v.name)?.trim()) missing.push("operative name");
    if (!v.body) missing.push("awarding body");
    if (!v.assessor) missing.push("assessor");
    if (!dateUK(v.pass)) missing.push("pass date");
    if (!it.accreditations.length) missing.push("accreditation");
    for (const a of it.accreditations) {
      if (!this.modules.has(norm(a.module))) missing.push("module for " + a.title);
      const exp = a.expiry || v.expiry;
      if (exp !== "No expiry" && !dateUK(exp)) missing.push("expiry for " + a.title);
    }
    return missing;
  },
  preview(items) {
    const used=new Set(), evidence=[], rows=[];
    for(const it of items){
      if(!it.accreditations.length)continue;
      const name=unique(evidenceName(it),used);
      evidence.push({name,item:it});
      for(const a of it.accreditations){
        const [code,title]=this.modules.get(norm(a.module))||[a.module||"",""];
        const exp=a.expiry||it.values.expiry;
        rows.push([it.values.userid||"",it.officialName||it.values.name||"",code,title,it.values.body||"",it.values.assessor||"",it.values.location||"",dateUK(it.values.pass).replaceAll(".","/"),exp==="No expiry"?"31/12/2050":dateUK(exp).replaceAll(".","/"),name]);
      }
    }
    return {headers:[...HEADERS],rows,evidence};
  },
  async build(items, content) {
    if (!this.template) throw Error("Load the accreditation template first.");
    if (!items.length) throw Error("No certificates ready for export.");
    if (items.reduce((n, it) => n + it.accreditations.length, 0) > 998) throw Error("Template capacity is 998 rows.");
    const bad = items.map(it => [it, this.problems(it)]).filter(([, p]) => p.length);
    if (bad.length) throw Error("Complete these first:\n" + bad.map(([it, p]) => (it.values.name || it.original) + ": " + p.join(", ")).join("\n"));
    const w = await workbook(this.template), path = w.sheets.get("Upload"), doc = await w.get(path), sheetData = nodes(doc, "sheetData")[0];
    const out = new JSZip(), used = new Set();
    const preview=this.preview(items);
    const entries=preview.rows;
    for(const {name,item} of preview.evidence) out.file(name,content(item));
    for (const row of nodes(sheetData, "row")) {
      if (Number(row.getAttribute("r")) < 3) continue;
      for (const cell of nodes(row, "c")) {
        const ref = cell.getAttribute("r") || "";
        if (!/^[A-J]\d+$/.test(ref) || /^D\d+$/.test(ref)) continue;
        while (cell.firstChild) cell.removeChild(cell.firstChild);
        cell.removeAttribute("t");
      }
    }
    for (let i = 0; i < entries.length; i++) {
      const n = i + 3;
      let row = nodes(sheetData, "row").find(r => Number(r.getAttribute("r")) === n);
      if (!row) { row = doc.createElementNS(NS, "row"); row.setAttribute("r", n); sheetData.append(row); }
      for (let j = 0; j < 10; j++) {
        const ref = String.fromCharCode(65 + j) + n;
        let c = nodes(row, "c").find(c => c.getAttribute("r") === ref);
        if (!c) { c = doc.createElementNS(NS, "c"); c.setAttribute("r", ref); row.append(c); }
        if(j===3 && nodes(c,"f").length){
          c.setAttribute("t","str");
          const v=nodes(c,"v")[0]||doc.createElementNS(NS,"v");
          v.textContent=String(entries[i][j]||"");if(!v.parentNode)c.append(v);continue;
        }
        while (c.firstChild) c.removeChild(c.firstChild);
        c.setAttribute("t", "inlineStr");
        const is = doc.createElementNS(NS, "is"), t = doc.createElementNS(NS, "t");
        t.textContent = String(entries[i][j] ?? "");
        is.append(t); c.append(is);
      }
    }
    w.z.file(path, new XMLSerializer().serializeToString(doc));
    out.file("AccreditationUploadTemplate.xlsx", await w.z.generateAsync({ type: "uint8array" }));
    return { blob: await out.generateAsync({ type: "blob" }), rows: entries.length };
  },
  clear() { this.template = null; this.modules.clear(); this.people.clear(); },
};

