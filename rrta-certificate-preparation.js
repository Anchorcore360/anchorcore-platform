/* RRTA browser-only preparation queue. No network, storage or database access. */
(function(root){
'use strict';
const MAX_FILE=20*1024*1024, MAX_TOTAL=500*1024*1024, MAX_ENTRIES=500;
const accepted=name=>/\.(pdf|jpe?g|png|webp)$/i.test(name);
async function hash(file){
 const bytes=await crypto.subtle.digest('SHA-256',await file.arrayBuffer());
 return Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('');
}
function createQueue({digest=hash,maxTotal=MAX_TOTAL,maxEntries=MAX_ENTRIES,maxDerived=125*1024*1024}={}){
 const items=new Map(),seen=new Set();let total=0,derived=0;
 return {
  get items(){return Array.from(items.values())},get total(){return total},get derivedTotal(){return derived},
  async add(file,source=''){
   if(!accepted(file.name)||!file.size||file.size>MAX_FILE)throw Error('Unsupported, empty or oversized certificate (20 MB limit).');
   const key=await digest(file);
   if(items.has(key)||seen.has(key))return {duplicate:true,name:file.name};
   if(items.size>=maxEntries||total+file.size>maxTotal)throw Error('Preparation queue limit reached. Read this batch before adding more files.');
   const entry={key,file,readingFile:file,source,rotation:0,prepNote:''};items.set(key,entry);total+=file.size;
   return {duplicate:false,entry};
  },
  remove(key){const e=items.get(key);if(!e)return false;total-=e.file.size;derived-=e.readingFile===e.file?0:e.readingFile.size;items.delete(key);return true},
  complete(key){if(!items.has(key))return false;seen.add(key);return this.remove(key)},
  clear(){items.clear();total=0;derived=0},
  setRotation(key,readingFile,rotation,note=''){const e=items.get(key);if(!e)return false;const next=derived-(e.readingFile===e.file?0:e.readingFile.size)+(readingFile===e.file?0:readingFile.size);if(next>maxDerived||readingFile.size>MAX_FILE)throw Error('Reading copy memory limit reached; original remains available.');derived=next;e.readingFile=readingFile;e.rotation=rotation;e.prepNote=note;return true}
 };
}

/* Conservative image preparation: a crop needs four well-defined document edges.
   Changes apply only to a separate OCR copy; the source is never modified. */
function planImage(rgba,w,h){
 const whole={x:0,y:0,width:w,height:h};if(w<40||h<40||rgba.length!==w*h*4)return {crop:whole,contrast:null};
 const px=(x,y)=>{const i=(y*w+x)*4;return [rgba[i],rgba[i+1],rgba[i+2]]};
 const samples=[];for(let x=0;x<w;x+=Math.max(1,Math.floor(w/64))){samples.push(px(x,0),px(x,h-1))}
 for(let y=0;y<h;y+=Math.max(1,Math.floor(h/64))){samples.push(px(0,y),px(w-1,y))}
 const bg=[0,1,2].map(k=>samples.map(p=>p[k]).sort((a,b)=>a-b)[Math.floor(samples.length/2)]);
 const different=(p)=>Math.max(...p.map((v,k)=>Math.abs(v-bg[k])))>35;
 const hist=new Uint32Array(256),rows=new Uint32Array(h),cols=new Uint32Array(w),mask=new Uint8Array(w*h);let fg=0;
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){
  const i=(y*w+x)*4;const r=rgba[i],g=rgba[i+1],b=rgba[i+2];hist[Math.round(.299*r+.587*g+.114*b)]++;
  if(Math.max(Math.abs(r-bg[0]),Math.abs(g-bg[1]),Math.abs(b-bg[2]))>35){mask[y*w+x]=1;rows[y]++;cols[x]++;fg++}
 }
 let crop=whole;
 if(samples.filter(p=>!different(p)).length>=samples.length*.96){
  const ys=Array.from(rows).map((v,i)=>v>=w*.16?i:-1).filter(i=>i>=0),xs=Array.from(cols).map((v,i)=>v>=h*.16?i:-1).filter(i=>i>=0);
  if(ys.length&&xs.length){
   let y0=ys[0],y1=ys.at(-1),x0=xs[0],x1=xs.at(-1);const bw=x1-x0+1,bh=y1-y0+1;
   if(x0>=3&&y0>=3&&x1<=w-4&&y1<=h-4&&bw>=w*.42&&bh>=h*.30&&bw/bh>=.4&&bw/bh<=3.5){
    const edge=(horizontal,fixed,lo,hi)=>{let n=0;for(let j=lo;j<=hi;j++)n+=mask[horizontal?fixed*w+j:j*w+fixed];return n/(hi-lo+1)};
    const solid=[edge(true,y0+1,x0,x1),edge(true,y1-1,x0,x1),edge(false,x0+1,y0,y1),edge(false,x1-1,y0,y1)].every(v=>v>=.78);
    let inside=0;for(let y=y0;y<=y1;y++)for(let x=x0;x<=x1;x++)inside+=mask[y*w+x];
    if(solid&&xs.length>=bw*.98&&ys.length>=bh*.98&&inside>=fg*.985){const pad=Math.ceil(Math.min(w,h)*.025);x0=Math.max(0,x0-pad);y0=Math.max(0,y0-pad);x1=Math.min(w-1,x1+pad);y1=Math.min(h-1,y1+pad);crop={x:x0,y:y0,width:x1-x0+1,height:y1-y0+1}}
   }
  }
 }
 const percentile=q=>{let count=0;for(let i=0;i<256;i++){count+=hist[i];if(count>=w*h*q)return i}return 255};
 const lo=percentile(.025),hi=percentile(.975),range=hi-lo;
 const contrast=range>=35&&range<155?{lo,hi,gain:Math.min(1.65,210/range)}:null;
 return {crop,contrast};
}
async function prepareImage(file){
 if(/\.pdf$/i.test(file.name))return {file,note:'PDF ready'};
 const bitmap=await createImageBitmap(file,{imageOrientation:'from-image'});
 let sample,canvas;
 try{
  const s=Math.min(1,600/Math.max(bitmap.width,bitmap.height));sample=document.createElement('canvas');sample.width=Math.max(1,Math.round(bitmap.width*s));sample.height=Math.max(1,Math.round(bitmap.height*s));
  const ctx=sample.getContext('2d',{willReadFrequently:true});ctx.fillStyle='#fff';ctx.fillRect(0,0,sample.width,sample.height);ctx.drawImage(bitmap,0,0,sample.width,sample.height);
  const {crop,contrast}=planImage(ctx.getImageData(0,0,sample.width,sample.height).data,sample.width,sample.height);
  const cropped=crop.width<sample.width||crop.height<sample.height;if(!cropped&&!contrast)return {file,note:'Original ready · no safe automatic adjustment'};
  const sx=Math.floor(crop.x*bitmap.width/sample.width),sy=Math.floor(crop.y*bitmap.height/sample.height),sw=Math.min(bitmap.width-sx,Math.ceil(crop.width*bitmap.width/sample.width)),sh=Math.min(bitmap.height-sy,Math.ceil(crop.height*bitmap.height/sample.height));
  const scale=Math.min(1,3800/Math.max(sw,sh),Math.sqrt(12e6/(sw*sh)));canvas=document.createElement('canvas');canvas.width=Math.max(1,Math.round(sw*scale));canvas.height=Math.max(1,Math.round(sh*scale));
  const out=canvas.getContext('2d',{willReadFrequently:true});out.fillStyle='#fff';out.fillRect(0,0,canvas.width,canvas.height);out.drawImage(bitmap,sx,sy,sw,sh,0,0,canvas.width,canvas.height);
  if(contrast){const img=out.getImageData(0,0,canvas.width,canvas.height);const midpoint=(contrast.lo+contrast.hi)/2;for(let i=0;i<img.data.length;i+=4)for(let k=0;k<3;k++)img.data[i+k]=Math.max(0,Math.min(255,128+(img.data[i+k]-midpoint)*contrast.gain));out.putImageData(img,0,0)}
  const blob=await new Promise((resolve,reject)=>canvas.toBlob(b=>b?resolve(b):reject(Error('Image encoding failed')),'image/jpeg',.94));
  return {file:new File([blob],file.name,{type:'image/jpeg',lastModified:file.lastModified}),note:[cropped?'Trimmed clear surrounding border':'',contrast?'Enhanced faded contrast':''].filter(Boolean).join(' · ')};
 }finally{bitmap.close();if(sample){sample.width=0;sample.height=0}if(canvas){canvas.width=0;canvas.height=0}}
}
/* Fuzzy suggestions only: require a plausible labelled recipient plus near surname.
   Never return an automatic person assignment. */
const nameTokens=s=>String(s||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z' -]+/g,' ').trim().split(/\s+/).filter(Boolean);
function editDistance(a,b){let prev=Array.from({length:b.length+1},(_,i)=>i);for(let i=1;i<=a.length;i++){const row=[i];for(let j=1;j<=b.length;j++)row[j]=Math.min(row[j-1]+1,prev[j]+1,prev[j-1]+(a[i-1]===b[j-1]?0:1));prev=row}return prev[b.length]}
function personSuggestions(text,people){
 const labels=String(text||'').matchAll(/(?:^|\n)\s*(?:(?:learner|candidate|delegate|employee|participant|full)\s*name|awarded\s+to|presented\s+to|certifies\s+that)\s*[:\-]?\s*([^\n]{3,75})/gi);
 const names=[...labels].map(m=>nameTokens(m[1].split(/\b(?:has|successfully|completed|date|certificate|number)\b/i)[0])).filter(a=>a.length>=2&&a.length<=5&&a[0].length>=2&&a.at(-1).length>=3);
 const candidates=new Map();
 for(const a of names)for(const p of people){const b=nameTokens(p.full_name);if(b.length<2)continue;const surname=editDistance(a.at(-1),b.at(-1)),first=editDistance(a[0],b[0]);if(surname>1||first>1||surname+first>1)continue;const score=surname+first;const exact=a.join(' ')===b.join(' ');candidates.set(String(p.id),{id:String(p.id),score:exact?-1:score})}
 return [...candidates.values()].sort((a,b)=>a.score-b.score).slice(0,3).map(x=>x.id);
}

const api={createQueue,hash,accepted,planImage,prepareImage,personSuggestions,editDistance};
if(typeof module==='object'&&module.exports)module.exports=api;else root.RRTACertificatePreparation=api;
})(typeof globalThis==='object'?globalThis:this);
