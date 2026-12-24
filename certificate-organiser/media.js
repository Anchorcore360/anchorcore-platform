// Browser-only image and PDF helpers built on <canvas> and pdf.js.
import * as pdfjs from "https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.mjs";
const workerURL="https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.worker.mjs";
import { analyseLayout, contrastPlan, applyStretch } from "./imaging.js";
import { linesFromPdfItems } from "./citation.js";

pdfjs.GlobalWorkerOptions.workerSrc = workerURL;

export function canvas(w, h) {
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  return c;
}

/** Decode an image (EXIF orientation applied by the browser) into a white-backed canvas. */
export async function loadImage(blob, max = 4200) {
  const im = await createImageBitmap(blob, { imageOrientation: "from-image" });
  try {
    const s = Math.min(1, max / Math.max(im.width, im.height), Math.sqrt(16e6 / (im.width * im.height)));
    const c = canvas(im.width * s, im.height * s), ctx = c.getContext("2d");
    ctx.fillStyle = "white"; ctx.fillRect(0, 0, c.width, c.height);
    ctx.drawImage(im, 0, 0, c.width, c.height);
    return c;
  } finally { im.close(); }
}

export function scaled(c, max) {
  const s = Math.min(1, max / Math.max(c.width, c.height));
  if (s === 1) return c;
  const n = canvas(c.width * s, c.height * s);
  n.getContext("2d").drawImage(c, 0, 0, n.width, n.height);
  return n;
}
export function upscaled(c, max = 3600, filter = "") {
  const s = Math.min(3, max / Math.max(c.width, c.height), Math.sqrt(14e6 / (c.width * c.height)));
  const n = canvas(c.width * s, c.height * s), ctx = n.getContext("2d");
  ctx.fillStyle = "white"; ctx.fillRect(0, 0, n.width, n.height);
  ctx.filter = filter; ctx.drawImage(c, 0, 0, n.width, n.height);
  return n;
}
const pixels = c => c.getContext("2d", { willReadFrequently: true }).getImageData(0, 0, c.width, c.height);

export function cut(c, [x, y, w, h]) {
  const X = Math.floor(x * c.width), Y = Math.floor(y * c.height);
  const W = Math.min(c.width - X, Math.max(1, Math.ceil(w * c.width))), H = Math.min(c.height - Y, Math.max(1, Math.ceil(h * c.height)));
  const n = canvas(W, H);
  n.getContext("2d").drawImage(c, X, Y, W, H, 0, 0, W, H);
  return n;
}
export function rotate(c, deg) {
  deg = ((deg % 360) + 360) % 360;
  if (!deg) return c;
  const flip = deg === 90 || deg === 270;
  const n = canvas(flip ? c.height : c.width, flip ? c.width : c.height), ctx = n.getContext("2d");
  ctx.translate(n.width / 2, n.height / 2);
  ctx.rotate((deg * Math.PI) / 180);
  ctx.drawImage(c, -c.width / 2, -c.height / 2);
  return n;
}
export function copy(c) { const n = canvas(c.width, c.height); n.getContext("2d").drawImage(c, 0, 0); return n; }

/** Gentle contrast stretch when the image is washed out or dark. Returns the canvas and whether it changed. */
export function enhance(c) {
  const plan = contrastPlan(pixels(scaled(c, 400)).data);
  if (!plan) return { canvas: c, changed: false };
  const n = copy(c), ctx = n.getContext("2d"), im = pixels(n);
  applyStretch(im.data, plan);
  ctx.putImageData(im, 0, 0);
  return { canvas: n, changed: true };
}

export const toBlob = (c, type = "image/png", q = 0.92) =>
  new Promise((resolve, reject) => c.toBlob(b => (b ? resolve(b) : reject(Error("Could not encode image"))), type, q));

export async function thumbnail(c) {
  return URL.createObjectURL(await toBlob(scaled(c, 360), "image/jpeg", 0.8));
}

/**
 * Automatic preparation of a photo/scan: detect separate cards, trim plain background,
 * and lift contrast only when needed. Returns one entry per detected card.
 */
export async function prepareImage(file) {
  const original = await loadImage(file);
  const small = scaled(original, 320);
  const layout = analyseLayout(pixels(small).data, small.width, small.height);
  const pieces = layout.kind === "none" ? [{ c: original, box: null }] : layout.boxes.map(box => ({ c: cut(original, box), box }));
  const out = [];
  for (const [i, p] of pieces.entries()) {
    const steps = [];
    if (layout.kind === "split") steps.push("Card " + (i + 1) + " of " + pieces.length);
    if (layout.kind === "crop") steps.push("Background trimmed");
    const e = enhance(p.c);
    if (e.changed) steps.push("Contrast improved");
    out.push({ canvas: e.canvas, box: p.box, steps, changed: layout.kind !== "none" || e.changed });
  }
  return { cards: out, layout, original };
}

// ---------- PDF ----------
export async function openPdf(blob) {
  return pdfjs.getDocument({ data: new Uint8Array(await blob.arrayBuffer()), isEvalSupported: false }).promise;
}
export async function renderPage(doc, n, { scale = 2, maxPixels = 12e6, rotation = 0 } = {}) {
  const page = await doc.getPage(n);
  try {
    const v0 = page.getViewport({ scale: 1, rotation: (page.rotate + rotation) % 360 });
    const s = Math.min(scale, Math.sqrt(maxPixels / (v0.width * v0.height)), 3600 / Math.max(v0.width, v0.height));
    const v = page.getViewport({ scale: s, rotation: (page.rotate + rotation) % 360 });
    const c = canvas(v.width, v.height), ctx = c.getContext("2d");
    ctx.fillStyle = "white"; ctx.fillRect(0, 0, c.width, c.height);
    await page.render({ canvasContext: ctx, viewport: v }).promise;
    return c;
  } finally { page.cleanup(); }
}
export async function pageText(doc, n) {
  const page = await doc.getPage(n);
  try { return (await page.getTextContent()).items.map(x => x.str + (x.hasEOL ? "\n" : " ")).join(""); } finally { page.cleanup(); }
}
/** Legacy text (content-stream order) plus layout lines with page coordinates (top-left origin, scale 1). */
export async function pageContent(doc, n) {
  const page = await doc.getPage(n);
  try {
    const { items } = await page.getTextContent();
    const viewport = page.getViewport({ scale: 1 });
    const text = items.map(x => x.str + (x.hasEOL ? "\n" : " ")).join("");
    let lines = [];
    try { lines = linesFromPdfItems(items, viewport); } catch { lines = []; }
    return { text, lines, width: viewport.width, height: viewport.height };
  } finally { page.cleanup(); }
}

