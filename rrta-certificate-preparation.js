/* RRTA browser-only preparation queue. No network, storage or database access. */
(function(root){
'use strict';
const MAX_FILE=20*1024*1024, MAX_TOTAL=500*1024*1024, MAX_ENTRIES=500;
const accepted=name=>/\.(pdf|jpe?g|png|webp)$/i.test(name);
async function hash(file){
 const bytes=await crypto.subtle.digest('SHA-256',await file.arrayBuffer());
 return Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('');
}
function createQueue({digest=hash,maxTotal=MAX_TOTAL,maxEntries=MAX_ENTRIES}={}){
 const items=new Map(),seen=new Set();let total=0;
 return {
  get items(){return Array.from(items.values())},get total(){return total},
  async add(file,source=''){
   if(!accepted(file.name)||!file.size||file.size>MAX_FILE)throw Error('Unsupported, empty or oversized certificate (20 MB limit).');
   const key=await digest(file);
   if(items.has(key)||seen.has(key))return {duplicate:true,name:file.name};
   if(items.size>=maxEntries||total+file.size>maxTotal)throw Error('Preparation queue limit reached. Read this batch before adding more files.');
   const entry={key,file,readingFile:file,source,rotation:0};items.set(key,entry);total+=file.size;
   return {duplicate:false,entry};
  },
  remove(key){const e=items.get(key);if(!e)return false;total-=e.file.size;items.delete(key);return true},
  complete(key){if(!items.has(key))return false;seen.add(key);return this.remove(key)},
  clear(){items.clear();total=0},
  setRotation(key,readingFile,rotation){const e=items.get(key);if(!e)return false;e.readingFile=readingFile;e.rotation=rotation;return true}
 };
}
const api={createQueue,hash,accepted};
if(typeof module==='object'&&module.exports)module.exports=api;else root.RRTACertificatePreparation=api;
})(typeof globalThis==='object'?globalThis:this);
