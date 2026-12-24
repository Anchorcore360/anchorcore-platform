// Minimal, dependency-free writers for the export: an XLSX workbook (via the existing JSZip)
// and a PDF that holds one JPEG image per page. Pure functions; no DOM.

const esc = s => String(s ?? "")
  .replace(/[\x00-\x08\x0b\x0c\x0e-\x1f￾￿]/g, "")
  .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const col = n => { let s = ""; for (n++; n; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s; return s; };
const sheetName = (s, used) => {
  let base = String(s || "Sheet").replace(/[\[\]:*?/\\]/g, " ").trim().slice(0, 31) || "Sheet", n = base, i = 2;
  while (used.has(n.toLowerCase())) n = base.slice(0, 27) + " (" + i++ + ")";
  used.add(n.toLowerCase());
  return n;
};

function sheetXml(rows) {
  const widths = [];
  for (const r of rows) r.forEach((v, i) => { widths[i] = Math.min(60, Math.max(widths[i] || 8, String(v ?? "").length + 2)); });
  const body = rows.map((r, ri) => "<row r=\"" + (ri + 1) + "\">" + r.map((v, ci) =>
    "<c r=\"" + col(ci) + (ri + 1) + "\" t=\"inlineStr\"" + (ri === 0 ? " s=\"1\"" : "") + "><is><t xml:space=\"preserve\">" + esc(v) + "</t></is></c>").join("") + "</row>").join("");
  const last = col(Math.max(0, (rows[0] || []).length - 1)) + Math.max(1, rows.length);
  return "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?>"
    + "<worksheet xmlns=\"http://schemas.openxmlformats.org/spreadsheetml/2006/main\">"
    + "<sheetViews><sheetView workbookViewId=\"0\"><pane ySplit=\"1\" topLeftCell=\"A2\" activePane=\"bottomLeft\" state=\"frozen\"/></sheetView></sheetViews>"
    + (widths.length ? "<cols>" + widths.map((w, i) => "<col min=\"" + (i + 1) + "\" max=\"" + (i + 1) + "\" width=\"" + w + "\" customWidth=\"1\"/>").join("") + "</cols>" : "")
    + "<sheetData>" + body + "</sheetData>"
    + (rows.length > 1 ? "<autoFilter ref=\"A1:" + last + "\"/>" : "")
    + "</worksheet>";
}

/**
 * Build an .xlsx file. sheets: [{ name, rows: [[cell, ...], ...] }] — the first row is the header.
 * Every cell is written as text (never a formula), so values such as "=1+1" stay harmless.
 */
export async function buildXlsx(JSZip, sheets) {
  const z = new JSZip(), used = new Set(), names = sheets.map(s => sheetName(s.name, used));
  z.file("[Content_Types].xml", "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?><Types xmlns=\"http://schemas.openxmlformats.org/package/2006/content-types\"><Default Extension=\"rels\" ContentType=\"application/vnd.openxmlformats-package.relationships+xml\"/><Default Extension=\"xml\" ContentType=\"application/xml\"/><Override PartName=\"/xl/workbook.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml\"/><Override PartName=\"/xl/styles.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml\"/>"
    + sheets.map((_, i) => "<Override PartName=\"/xl/worksheets/sheet" + (i + 1) + ".xml\" ContentType=\"application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml\"/>").join("") + "</Types>");
  z.file("_rels/.rels", "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?><Relationships xmlns=\"http://schemas.openxmlformats.org/package/2006/relationships\"><Relationship Id=\"rId1\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument\" Target=\"xl/workbook.xml\"/></Relationships>");
  z.file("xl/workbook.xml", "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?><workbook xmlns=\"http://schemas.openxmlformats.org/spreadsheetml/2006/main\" xmlns:r=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships\"><sheets>"
    + names.map((n, i) => "<sheet name=\"" + esc(n) + "\" sheetId=\"" + (i + 1) + "\" r:id=\"rId" + (i + 1) + "\"/>").join("") + "</sheets></workbook>");
  z.file("xl/_rels/workbook.xml.rels", "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?><Relationships xmlns=\"http://schemas.openxmlformats.org/package/2006/relationships\">"
    + sheets.map((_, i) => "<Relationship Id=\"rId" + (i + 1) + "\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet\" Target=\"worksheets/sheet" + (i + 1) + ".xml\"/>").join("")
    + "<Relationship Id=\"rId" + (sheets.length + 1) + "\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles\" Target=\"styles.xml\"/></Relationships>");
  z.file("xl/styles.xml", "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?><styleSheet xmlns=\"http://schemas.openxmlformats.org/spreadsheetml/2006/main\"><fonts count=\"2\"><font><sz val=\"11\"/><name val=\"Calibri\"/></font><font><b/><sz val=\"11\"/><name val=\"Calibri\"/></font></fonts><fills count=\"2\"><fill><patternFill patternType=\"none\"/></fill><fill><patternFill patternType=\"gray125\"/></fill></fills><borders count=\"1\"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count=\"1\"><xf numFmtId=\"0\" fontId=\"0\" fillId=\"0\" borderId=\"0\"/></cellStyleXfs><cellXfs count=\"2\"><xf numFmtId=\"0\" fontId=\"0\" fillId=\"0\" borderId=\"0\" xfId=\"0\"/><xf numFmtId=\"0\" fontId=\"1\" fillId=\"0\" borderId=\"0\" xfId=\"0\" applyFont=\"1\"/></cellXfs></styleSheet>");
  sheets.forEach((s, i) => z.file("xl/worksheets/sheet" + (i + 1) + ".xml", sheetXml(s.rows)));
  return z.generateAsync({ type: "uint8array" });
}

/** Read the rows of one sheet back from an .xlsx produced by buildXlsx (used by tests and checks). */
export async function readXlsxRows(JSZip, data, index = 1) {
  const z = await JSZip.loadAsync(data);
  const xml = await z.file("xl/worksheets/sheet" + index + ".xml").async("string");
  const un = s => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, "\"").replace(/&amp;/g, "&");
  return [...xml.matchAll(/<row [^>]*>(.*?)<\/row>/g)].map(r => [...r[1].matchAll(/<t[^>]*>(.*?)<\/t>/g)].map(m => un(m[1])));
}

// ---------------------------------------------------------------------------
// PDF: one JPEG image per page, scaled to fit A4 (portrait or landscape).
// pages: [{ jpeg: Uint8Array, width, height }] (pixel size of the JPEG).
// ---------------------------------------------------------------------------
export function buildImagePdf(pages, { title = "Evidence" } = {}) {
  if (!pages.length) throw Error("No pages to write");
  const enc = new TextEncoder(), parts = [], offsets = [];
  let length = 0;
  const push = b => { const u = typeof b === "string" ? enc.encode(b) : b; parts.push(u); length += u.length; };
  const obj = (n, body) => { offsets[n] = length; push(n + " 0 obj\n"); for (const b of [].concat(body)) push(b); push("\nendobj\n"); };
  push("%PDF-1.4\n%\xE2\xE3\xCF\xD3\n");
  const n = pages.length, kids = [];
  // 1 catalog, 2 pages, 3 info, then per page: page, content, image
  pages.forEach((p, i) => kids.push((4 + i * 3) + " 0 R"));
  obj(1, "<< /Type /Catalog /Pages 2 0 R >>");
  obj(2, "<< /Type /Pages /Count " + n + " /Kids [" + kids.join(" ") + "] >>");
  const pdfText = s => "(" + String(s).replace(/[^\x20-\x7e]/g, "?").replace(/([\\()])/g, "\\$1") + ")";
  obj(3, "<< /Title " + pdfText(title) + " /Producer (RRTA Certificate Organiser) >>");
  pages.forEach((p, i) => {
    const landscape = p.width > p.height;
    const [W, H] = landscape ? [842, 595] : [595, 842], m = 18;
    const s = Math.min((W - 2 * m) / p.width, (H - 2 * m) / p.height);
    const w = +(p.width * s).toFixed(2), h = +(p.height * s).toFixed(2), x = +((W - w) / 2).toFixed(2), y = +((H - h) / 2).toFixed(2);
    const pn = 4 + i * 3, cn = pn + 1, im = pn + 2;
    const content = "q " + w + " 0 0 " + h + " " + x + " " + y + " cm /Im" + i + " Do Q";
    obj(pn, "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 " + W + " " + H + "] /Resources << /XObject << /Im" + i + " " + im + " 0 R >> >> /Contents " + cn + " 0 R >>");
    obj(cn, ["<< /Length " + content.length + " >>\nstream\n", content, "\nendstream"]);
    obj(im, ["<< /Type /XObject /Subtype /Image /Width " + p.width + " /Height " + p.height + " /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length " + p.jpeg.length + " >>\nstream\n", p.jpeg, "\nendstream"]);
  });
  const xref = length, count = 4 + n * 3;
  push("xref\n0 " + count + "\n0000000000 65535 f \n");
  for (let i = 1; i < count; i++) push(String(offsets[i]).padStart(10, "0") + " 00000 n \n");
  push("trailer\n<< /Size " + count + " /Root 1 0 R /Info 3 0 R >>\nstartxref\n" + xref + "\n%%EOF\n");
  const out = new Uint8Array(length);
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}

