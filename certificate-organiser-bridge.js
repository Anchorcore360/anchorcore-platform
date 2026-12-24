// Pure staging validation; no network or storage calls.
(function(root){
const date = value => {
 const s=String(value||'').trim(), m=s.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/);
 if(!m)return ''; const d=new Date(Date.UTC(+m[3],+m[2]-1,+m[1]));
 return d.getUTCDate()===+m[1]&&d.getUTCMonth()===+m[2]-1&&d.getUTCFullYear()===+m[3]?d.toISOString().slice(0,10):'';
};
const normal = s=>String(s||'').normalize('NFKD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
const prod = hostname => hostname==='rrtalearningplatform.netlify.app';
function stage(records,{session,existing,people,matchQual,swqrQual,host,addYears,allowDraft=false,classifySpecial}){
 if(!Array.isArray(records)||records.length>200)throw Error('Invalid or oversized transfer.');
 const rows=[],errors=[],seen=new Set(existing.map(r=>r.organiserKey).filter(Boolean));
 let bytes=0,skipped=0;
 for(const entry of records){
  const key=session+':'+String(entry?.key||'');
  if(seen.has(key)){skipped++;continue;}
  const file=entry?.file,v=entry?.values||{},as=entry?.accreditations;
  if(!entry?.key||!(file instanceof Blob)||!file.name||!/\.(pdf|jpe?g|png|webp)$/i.test(file.name)||file.size<1||file.size>20*1024*1024||(!allowDraft&&(!Array.isArray(as)||!as.length||!normal(v.name)))||(Array.isArray(as)&&as.length>40)){
    errors.push('Record '+String(entry?.key||'?')+': incomplete or evidence exceeds 20 MB.');continue;
  }
  bytes+=file.size;if(bytes>200*1024*1024)throw Error('Transfer exceeds 200 MB; use smaller batches.');
  const special=allowDraft&&classifySpecial?.(entry);
  if(special?.length){seen.add(key);rows.push(...special.map(r=>({...r,file,text:String(entry.raw||'').slice(0,50000),person:'',confirmed:false,done:false,error:'',organiserKey:key,organiserPreview:!prod(host)})));continue;}
  const candidates=people.filter(p=>normal(p.full_name)===normal(v.name));
  const nameNote='Read learner: '+String(v.name||'Not read').slice(0,150)+(candidates.length===1?' · exact name suggestion: '+candidates[0].full_name+' ('+(candidates[0].learner_reference||candidates[0].company||'select ID')+')':candidates.length?' · multiple people share this name':' · no exact name match');
  const batch=[];
  for(const a of (Array.isArray(as)&&as.some(a=>String(a?.title||'').trim())?as:[{}])){
   const title=String(a?.title||'').trim().slice(0,200);if(!title&&!allowDraft)continue;
   const body=String(v.body||'').slice(0,120), number=String(v.id||'').slice(0,100);
   const unit=title.match(/\bNRSWA\s+(LA|[OS][1-7])\b/i)?.[1]?.toUpperCase()||'';
   const card=/\bSWQR\b/i.test(body)||(/\bSWQR\b/i.test(String(entry.raw||''))&&!/unit certificate/i.test(String(entry.raw||'')));
   if(card&&!unit&&!allowDraft){errors.push('Record '+entry.key+': SWQR unit must be checked and corrected in the organiser.');continue;}
   const quals=(unit?[swqrQual(unit)].filter(Boolean):title&&!card?matchQual(title):[]).filter(q=>q&&!q.registration&&!q.personal);
   const expiryText=String(a?.expiry||v.expiry||''),expiry=date(expiryText),noExpiry=!card&&expiryText==='No expiry';
   let issue=date(a?.issue||v.issue), derived=null;
   if(card&&!issue&&expiry){issue=addYears(expiry,-5);derived=-5;}
   batch.push({file,text:String(entry.raw||'').slice(0,50000),person:'',qual:quals.length===1?String(quals[0].id):'',suggestions:quals.map(q=>String(q.id)),
      issue,expiry,noExpiry,issueDerived:derived,number,awarding:card?'SWQR':body,swqrCard:card,swqrUnit:unit||undefined,streetworksCertificate:!!(unit&&!card),
      confirmed:false,done:false,error:'',organiserKey:key,organiserPreview:!prod(host),
      note:['Organiser transfer',nameNote,'Read qualification: '+(title||'Not read — select manually'),derived?'Issue suggested: expiry minus five years':'',!prod(host)?'Preview only — import disabled':'Select employee and verify evidence'].filter(Boolean).join(' · ')});
  }
  if(batch.length){seen.add(key);rows.push(...batch);}
 }
 return {rows,errors,skipped};
}
const api={stage,date,prod};if(typeof module==='object')module.exports=api;else root.RRTAOrganiserBridge=api;
})(typeof window!=='undefined'?window:globalThis);
