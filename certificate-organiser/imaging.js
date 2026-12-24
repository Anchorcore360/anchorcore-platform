// Pure image-analysis helpers operating on RGBA pixel arrays (ImageData.data).
// They decide *whether* to crop, split or enhance. Every decision is conservative:
// when the evidence is not clear, the whole image is kept unchanged.

const dist = (d, i, bg) => Math.max(Math.abs(d[i] - bg[0]), Math.abs(d[i + 1] - bg[1]), Math.abs(d[i + 2] - bg[2]));

/** Median border colour and how uniform the border is (0–1). */
export function borderColour(d, w, h) {
  const samples = [];
  const take = (x, y) => { const i = (y * w + x) * 4; samples.push([d[i], d[i + 1], d[i + 2]]); };
  const step = Math.max(1, Math.floor(Math.min(w, h) / 60));
  for (let x = 0; x < w; x += step) { take(x, 0); take(x, 1); take(x, h - 1); take(x, h - 2); }
  for (let y = 0; y < h; y += step) { take(0, y); take(1, y); take(w - 1, y); take(w - 2, y); }
  const median = [0, 1, 2].map(c => samples.map(s => s[c]).sort((a, b) => a - b)[samples.length >> 1]);
  const close = samples.filter(s => Math.max(...s.map((v, c) => Math.abs(v - median[c]))) <= 32).length;
  return { colour: median, uniformity: close / samples.length };
}

/**
 * Find separate cards/documents on a plain background.
 * Returns { kind: "none" | "crop" | "split", boxes: [[x,y,w,h] normalised 0–1], reason }.
 */
export function analyseLayout(d, w, h) {
  const none = reason => ({ kind: "none", boxes: [], reason });
  if (w < 40 || h < 40) return none("Image too small to analyse");
  const { colour: bg, uniformity } = borderColour(d, w, h);
  if (uniformity < 0.85) return none("Background is not plain enough to find edges reliably");

  // Foreground mask, then dilate by 2px so text inside a card joins the card.
  const mask = new Uint8Array(w * h);
  for (let p = 0, i = 0; p < w * h; p++, i += 4) if (dist(d, i, bg) > 40) mask[p] = 1;
  const grown = new Uint8Array(w * h);
  const r = 2;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (!mask[y * w + x]) continue;
    for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
      const X = x + dx, Y = y + dy;
      if (X >= 0 && Y >= 0 && X < w && Y < h) grown[Y * w + X] = 1;
    }
  }

  // Connected components (4-neighbour) on the grown mask.
  const label = new Int32Array(w * h);
  const comps = [];
  const stack = [];
  for (let s = 0; s < w * h; s++) {
    if (!grown[s] || label[s]) continue;
    const c = { x0: w, y0: h, x1: 0, y1: 0, n: 0, raw: 0 };
    label[s] = comps.length + 1;
    stack.push(s);
    while (stack.length) {
      const p = stack.pop(), x = p % w, y = (p / w) | 0;
      c.n++; if (mask[p]) c.raw++;
      if (x < c.x0) c.x0 = x; if (x > c.x1) c.x1 = x; if (y < c.y0) c.y0 = y; if (y > c.y1) c.y1 = y;
      for (const q of [p - 1, p + 1, p - w, p + w]) {
        if (q < 0 || q >= w * h) continue;
        if ((q === p - 1 && x === 0) || (q === p + 1 && x === w - 1)) continue;
        if (grown[q] && !label[q]) { label[q] = comps.length + 1; stack.push(q); }
      }
    }
    comps.push(c);
  }

  const total = w * h;
  const big = comps.filter(c => c.n >= total * 0.04);
  if (!big.length) return none("No clear document edges found");
  let outside = 0;
  for (const c of comps) if (!big.includes(c)) outside += c.raw;
  if (outside > total * 0.03) return none("Too much detail outside the detected area");

  for (const c of big) {
    const bw = c.x1 - c.x0 + 1, bh = c.y1 - c.y0 + 1;
    if (c.n / (bw * bh) < 0.6) return none("Detected area is not a solid rectangle");
    if (c.x0 <= 1 || c.y0 <= 1 || c.x1 >= w - 2 || c.y1 >= h - 2) return none("Document touches the photo edge; kept whole");
    const aspect = bw / bh;
    if (big.length > 1 && (aspect < 0.35 || aspect > 2.9)) return none("Detected areas are not card-shaped");
  }
  for (let i = 0; i < big.length; i++) for (let j = i + 1; j < big.length; j++) {
    const a = big[i], b = big[j];
    if (a.x0 <= b.x1 && b.x0 <= a.x1 && a.y0 <= b.y1 && b.y0 <= a.y1) return none("Detected areas overlap");
  }
  if (big.length > 8) return none("Too many separate areas");

  const pad = Math.max(2, Math.round(Math.min(w, h) * 0.02));
  const boxes = big
    .map(c => {
      const x0 = Math.max(0, c.x0 - pad), y0 = Math.max(0, c.y0 - pad);
      const x1 = Math.min(w - 1, c.x1 + pad), y1 = Math.min(h - 1, c.y1 + pad);
      return [x0 / w, y0 / h, (x1 - x0 + 1) / w, (y1 - y0 + 1) / h];
    })
    // Reading order: rows top-to-bottom, then left-to-right.
    .sort((a, b) => (Math.abs(a[1] - b[1]) < Math.min(a[3], b[3]) / 2 ? a[0] - b[0] : a[1] - b[1]));

  if (boxes.length === 1) {
    const [, , bw, bh] = boxes[0];
    if (bw * bh > 0.88) return none("Document already fills the image");
    return { kind: "crop", boxes, reason: "Background trimmed" };
  }
  return { kind: "split", boxes, reason: boxes.length + " separate cards found" };
}

/** Luminance percentiles, used to decide on a gentle contrast stretch. */
export function levels(d) {
  const hist = new Uint32Array(256);
  let n = 0, sum = 0;
  for (let i = 0; i < d.length; i += 16) { const l = (0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]) | 0; hist[l]++; sum += l; n++; }
  const pct = p => { let acc = 0; for (let v = 0; v < 256; v++) { acc += hist[v]; if (acc >= n * p) return v; } return 255; };
  // Extreme percentiles: sparse dark text on a clean page must still count as full contrast.
  return { lo: pct(0.002), hi: pct(0.998), mean: sum / Math.max(1, n) };
}

/** Returns a stretch plan when the image is washed out or dark; null when it is already fine. */
export function contrastPlan(d) {
  const { lo, hi, mean } = levels(d);
  if (hi - lo >= 170 && mean > 60) return null;
  if (hi - lo < 25) return null; // nearly blank: stretching would only amplify noise
  return { lo, hi };
}

/** Linear per-channel stretch from [lo, hi] to [0, 255]. Mutates `d`. */
export function applyStretch(d, { lo, hi }) {
  const k = 255 / Math.max(1, hi - lo);
  for (let i = 0; i < d.length; i += 4) {
    d[i] = (d[i] - lo) * k; d[i + 1] = (d[i + 1] - lo) * k; d[i + 2] = (d[i + 2] - lo) * k;
  }
  return d;
}

/** Find a light rectangular card against a darker, possibly textured background.
 * Conservative multi-threshold connected components; return null when ambiguous.
 */
export function findLightCard(d,w,h){
 if(w<40||h<40)return null;
 const candidates=[],n=w*h;
 for(const threshold of [125,150,175,200]){
  const mask=new Uint8Array(n),seen=new Uint8Array(n);
  for(let p=0;p<n;p++){const i=p*4;mask[p]=(d[i]*.299+d[i+1]*.587+d[i+2]*.114)>=threshold?1:0;}
  for(let p=0;p<n;p++){
   if(!mask[p]||seen[p])continue;
   const stack=[p];seen[p]=1;let x0=w,y0=h,x1=0,y1=0,count=0;
   while(stack.length){const q=stack.pop(),x=q%w,y=Math.floor(q/w);count++;x0=Math.min(x0,x);x1=Math.max(x1,x);y0=Math.min(y0,y);y1=Math.max(y1,y);
    for(const v of [x>0?q-1:-1,x<w-1?q+1:-1,y>0?q-w:-1,y<h-1?q+w:-1])if(v>=0&&mask[v]&&!seen[v]){seen[v]=1;stack.push(v);}
   }
   const bw=x1-x0+1,bh=y1-y0+1,area=bw*bh/n,ratio=Math.max(bw/bh,bh/bw),fill=count/(bw*bh);
   if(area<.035||area>.82||ratio<1.25||ratio>2.05||fill<.56||x0<2||y0<2||x1>w-3||y1>h-3)continue;
   // Include margin for coloured card bands and minor camera tilt. Require contrast outside.
   let inside=0,outside=0,ni=0,no=0;
   const pad=Math.max(2,Math.round(Math.min(bw,bh)*.08));
   for(let y=Math.max(0,y0-pad);y<=Math.min(h-1,y1+pad);y+=2)for(let x=Math.max(0,x0-pad);x<=Math.min(w-1,x1+pad);x+=2){
    const i=(y*w+x)*4,l=.299*d[i]+.587*d[i+1]+.114*d[i+2];
    if(x>=x0&&x<=x1&&y>=y0&&y<=y1){inside+=l;ni++;}else{outside+=l;no++;}
   }
   const contrast=inside/Math.max(1,ni)-outside/Math.max(1,no);
   if(contrast<32)continue;
   candidates.push({x0,y0,x1,y1,score:area*fill*(1-Math.abs(ratio-1.59)*.45)*Math.min(1,contrast/70)});
  }
 }
 candidates.sort((a,b)=>b.score-a.score);const a=candidates[0];if(!a)return null;
 const overlap=b=>{const inter=Math.max(0,Math.min(a.x1,b.x1)-Math.max(a.x0,b.x0)+1)*Math.max(0,Math.min(a.y1,b.y1)-Math.max(a.y0,b.y0)+1);return inter/((a.x1-a.x0+1)*(a.y1-a.y0+1)+(b.x1-b.x0+1)*(b.y1-b.y0+1)-inter);};
 if(candidates.some(b=>b.score>a.score*.7&&overlap(b)<.45))return null;
 const pad=Math.max(3,Math.round(Math.min(a.x1-a.x0+1,a.y1-a.y0+1)*.12));
 const x=Math.max(0,a.x0-pad),y=Math.max(0,a.y0-pad),right=Math.min(w,a.x1+1+pad),bottom=Math.min(h,a.y1+1+pad);
 return [x/w,y/h,(right-x)/w,(bottom-y)/h];
}

