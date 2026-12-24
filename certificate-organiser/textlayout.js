// Layout-aware text reconstruction for PDF text layers. Pure functions, no DOM.
//
// pdf.js returns text in content-stream order, as separate fragments. Joining every fragment
// with a space (the legacy behaviour) splits words whose letters are drawn separately, such as
// a large first letter ("M anual Handling"). Here fragments are grouped into visual lines by
// their coordinates, ordered top-to-bottom and left-to-right, and joined with a space only when
// there is a visible gap. Fragments far apart on the same line (separate columns, logos) stay
// separate lines so incidental branding is not glued to a learner name.

/**
 * items: [{ str, x, y, w, h }] in page units with y measured from the TOP of the page
 * (x, y = top-left of the fragment, h = font height).
 * Returns lines: [{ text, x, y, w, h }] sorted top-to-bottom, left-to-right.
 */
export function layoutLines(items, { columnGap = 2.5 } = {}) {
  const frags = items
    .filter(i => i && typeof i.str === "string" && i.str.trim() && [i.x, i.y, i.w, i.h].every(Number.isFinite))
    .map(i => ({ ...i, h: Math.max(i.h, 0.5) }))
    .sort((a, b) => a.y + a.h - (b.y + b.h) || a.x - b.x);
  const rows = [];
  for (const f of frags) {
    // Same row when the vertical extents overlap by at least half of the smaller height.
    const row = rows.find(r => {
      const overlap = Math.min(r.bottom, f.y + f.h) - Math.max(r.top, f.y);
      return overlap >= 0.5 * Math.min(r.h, f.h);
    });
    if (row) { row.items.push(f); row.top = Math.min(row.top, f.y); row.bottom = Math.max(row.bottom, f.y + f.h); row.h = Math.min(row.h, f.h); }
    else rows.push({ items: [f], top: f.y, bottom: f.y + f.h, h: f.h });
  }
  const lines = [];
  for (const row of rows.sort((a, b) => a.top - b.top)) {
    row.items.sort((a, b) => a.x - b.x);
    let cur = null;
    for (const f of row.items) {
      const size = Math.min(f.h, cur?.h ?? f.h);
      const gap = cur ? f.x - (cur.x + cur.w) : 0;
      if (cur && gap > columnGap * size * 2) { lines.push(cur); cur = null; }
      if (!cur) { cur = { text: f.str, x: f.x, y: f.y, w: f.w, h: f.h, bottom: f.y + f.h }; continue; }
      const glue = /\s$/.test(cur.text) || /^\s/.test(f.str) || gap > 0.18 * size ? " " : "";
      cur.text += glue + f.str;
      cur.w = Math.max(cur.x + cur.w, f.x + f.w) - cur.x;
      cur.y = Math.min(cur.y, f.y); cur.bottom = Math.max(cur.bottom, f.y + f.h); cur.h = Math.min(cur.h, f.h);
    }
    if (cur) lines.push(cur);
  }
  return lines.map(l => ({ text: l.text.replace(/\s+/g, " ").trim(), x: l.x, y: l.y, w: l.w, h: l.bottom - l.y })).filter(l => l.text);
}

export const linesText = lines => lines.map(l => l.text).join("\n");

