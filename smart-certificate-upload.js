
(function(){
const E=id=>document.getElementById(id),norm=s=>String(s||'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim(),esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const state={people:[],catalog:[],records:[],rows:[],busy:false,ready:false};let worker,pdf,seq=0;const max=20*1024*1024;
const unique=a=>a.length===1?a[0]:null;
const contains=(text,term)=>(' '+norm(text)+' ').includes(' '+norm(term)+' ');
function matchPerson(text){const names=state.people.filter(p=>p.full_name&&contains(text,p.full_name));const ids=state.people.filter(p=>p.learner_reference&&contains(text,p.learner_reference));if(names.length===1){if(ids.length===1&&ids[0].id!==names[0].id)return null;return names[0]}if(names.length>1)return unique(names.filter(p=>ids.some(i=>i.id===p.id)));return unique(ids)}
function matchQual(text){if(/\bbasic first aid\s+level\s*2\b/i.test(text)){return state.catalog.filter(q=>/^basic first aid level 2$/i.test(q.description||q.entry?.title||''))}const cleaned=String(text||'').replace(/\b[Ss][\s-]*[O0][\s-]*[O0][\s-]*([0-9])\b/g,'S00$1');return window.RRTAQualificationMaster.detect(cleaned,state.catalog.filter(q=>q.entry))}
function parseDate(s){const m=String(s||'').trim().replace(/\b(\d{1,2})(?:st|nd|rd|th)\b/gi,'$1').match(/^(\d{4})-(\d{1,2})-(\d{1,2})$|^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{4})$|^(\d{1,2})[\s-]+([A-Za-z]{3,9})[\s,-]+(\d{4})$/);if(!m)return'';const y=Number(m[1]||m[6]||m[9]),mo=Number(m[2]||m[5]||(['jan','feb','mar','apr','may','jun','jul','aug','sep','oct','nov','dec'].indexOf((m[8]||'').slice(0,3).toLowerCase())+1)),d=Number(m[3]||m[4]||m[7]);const dt=new Date(Date.UTC(y,mo-1,d));return y>=1900&&y<=2100&&dt.getUTCFullYear()===y&&dt.getUTCMonth()===mo-1&&dt.getUTCDate()===d?dt.toISOString().slice(0,10):''}
function labelledDate(t,label){const re=new RegExp('(?:'+label+')\\s*[:\\-]?\\s*(\\d{4}-\\d{1,2}-\\d{1,2}|\\d{1,2}[\\/.-]\\d{1,2}[\\/.-]\\d{4}|\\d{1,2}(?:st|nd|rd|th)?[\\s-]+[A-Za-z]{3,9}[\\s,-]+\\d{4})','gi');const matches=[...new Set([...t.matchAll(re)].map(m=>parseDate(m[1])).filter(Boolean))];return matches.length===1?matches[0]:''}
function stackedOpenreachDates(t){
 if(!/\bOpenreach\b/i.test(t)||!/\bCertificate\s+of\s+Accreditation\b/i.test(t))return null;
 const source=String(t).replace(/(\d)\s*([\/.-])\s*(?=\d)/g,'$1$2');
 const issue=labelledDate(source,'date\\s+of\\s+issue|issue\\s+date'),expiry=labelledDate(source,'expiry(?:\\s+date)?|date\\s+of\\s+expiry');
 if(issue&&expiry)return issue<expiry?{issue,expiry}:null;
 // PDF text layers may group labels ahead of their values. Accept only the known template
 // with exactly two dates in ascending order; otherwise leave the record for review.
 const m=source.match(/(?:Expiry\s*:\s*Date\s+of\s+issue|Date\s+of\s+issue\s*:\s*Expiry)\s*:\s*Learner\s+ID\s*:\s*Assessor\s+Name\s*:\s*(\d{1,2}[\/.-]\d{1,2}[\/.-]\d{4})\s+(\d{1,2}[\/.-]\d{1,2}[\/.-]\d{4})/i);
 if(!m)return null;const a=parseDate(m[1]),b=parseDate(m[2]);return a&&b&&a<b&&(!issue||issue===a)&&(!expiry||expiry===b)?{issue:a,expiry:b}:null
}
function extract(t){const stacked=stackedOpenreachDates(t),person=matchPerson(t),qs=matchQual(t),num=t.match(/(?:certificate|certification|accreditation|registration|card)\s*(?:number|no\.?|id|#)\s*[:\-]?\s*([A-Z0-9][A-Z0-9\/-]{2,35})/i);const awarding=['Smart Awards','EUSR','CITB','NRSWA','SWQR','Openreach','IPAF','NPORS','PASMA','ProTrainings','City & Guilds'].filter(x=>contains(t,x));return {person:person?.id||'',qual:qs.length===1?String(qs[0].id):'',suggestions:qs.map(q=>String(q.id)),issue:stacked?.issue||labelledDate(t,'awarded date|date awarded|presented on|date of accreditation|accreditation date|accreditation start date|date accredited|issue date|date of issue|issued on|date issued|achievement date|valid from|validity start date|certification date|date of certification|course completed on|course completion date|date assessed'),expiry:stacked?.expiry||labelledDate(t,'accreditation expiry date|expire date|expiry date|expiration date|valid until|expires on|expires|date of expiry|valid to|validity end date|expiry|expiration|retake this course before|retake course before'),number:num?.[1]||'',awarding:awarding.length===1?awarding[0]:(awarding.includes('Openreach')&&awarding.every(x=>['Openreach','Smart Awards'].includes(x))&&/\bS00[5-9]\b/i.test(t)?'Openreach':'')}}

function nporsRegister(t){
 const source=String(t||'');if(!/\bNPORS\s+Operator\s+Categories\b/i.test(source)||!/\bNPORS\s+Registration\s+Number\b/i.test(source))return null;
 const number=source.match(/\bNPORS\s+Registration\s+Number\s*[:#-]?\s*(\d{4,12})\b/i)?.[1]||'';
 const lines=source.split(/\r?\n/),rows=[];
 for(const line of lines){if(!/excavator\s*360/i.test(line)||!/above\s+and\s+below\s+10\s+tonnes/i.test(line))continue;
 const dates=[...line.matchAll(/\b\d{1,2}\s*\/\s*\d{1,2}\s*\/\s*\d{4}\b/g)].map(m=>parseDate(m[0].replace(/\s/g,''))).filter(Boolean);
 let expiry=dates.length===1?dates[0]:'';
 if(!expiry&&lines.filter(l=>/excavator\s*360/i.test(l)).length===1){const categorySection=source.split(/NPORS\s+Operator\s+Categories/i)[1].split(/\b(?:Card Name|Email|Date of Birth)\b/i)[0];const found=[...new Set([...categorySection.matchAll(/\b\d{1,2}\s*\/\s*\d{1,2}\s*\/\s*\d{4}\b/g)].map(m=>parseDate(m[0].replace(/\s/g,''))).filter(Boolean))];if(found.length===1)expiry=found[0]}
 const quick=/fully[ -]automatic\s+quick\s+hitch/i.test(source);
 for(const title of ['NPORS 360 excavator – over 10 tonnes','NPORS 360 excavator – up to 10 tonnes'])rows.push({title,expiry,quick});
 }
 return {number,rows};
}
function nporsRegisterRows(t){
 const parsed=nporsRegister(t);if(!parsed)return null;
 const person=matchPerson(t);
 return parsed.rows.map(u=>{const q=state.catalog.find(q=>norm(q.entry?.title||q.description)===norm(u.title));return {person:person?.id||'',qual:q?String(q.id):'',suggestions:q?[String(q.id)]:[],number:parsed.number,awarding:'NPORS',expiry:u.expiry,issue:u.expiry?addYears(u.expiry,-5):'',issueDerived:u.expiry?-5:null,note:'NPORS operator register · '+(u.expiry?'Issue calculated: expiry minus 5 years':'Verify expiry')+(u.quick?' · Fully-automatic quick hitch recorded on evidence':'')+' · excludes Micro 360; review scope before approval'}});
}
function swqrNumber(t){const m=String(t||'').match(/\bSWQR\s*(?:No\.?|Number|#)\s*[:\-]?\s*(\d{6,10})\b/i);return m?.[1]||''}
function swqrRows(t){
 const units=new Map(),seen=new Set(),conflicts=new Set(),blocks=[];
 const datePattern=/\b\d{1,2}\s*[\/.-]\s*\d{1,2}\s*[\/.-]\s*\d{4}\b/g;
 const descriptions=[['2',/excavation in (?:the )?(?:road|highway)/i],['3',/reinstatement and compaction of backfill/i],['4',/reinstatement of sub[ -]?base (?:and|&) base in non[ -]?bituminous/i],['5',/reinstatement in (?:cold[ -]?lay )?bituminous/i],['6',/reinstatement in hot[ -]?lay bituminous/i],['7',/reinstatement of concrete slabs/i],['8',/reinstatement of modular surfaces and concrete footways/i]];
 let block;
 function start(kind){block={kind,codes:[],dates:[],inline:new Map(),bad:false};blocks.push(block)}
 start('');
 function put(c,d){if(!d)return;if(units.has(c)&&units.get(c)!==d){conflicts.add(c);units.delete(c)}else if(!conflicts.has(c))units.set(c,d)}
 for(const line of String(t||'').split(/\r?\n/)){
  if(/qualified to monitor|if\s+LA\s+and\s+S1\s+current/i.test(line)){start('S');continue}
  if(/qualified in\s*:|if\s+LA\s+and\s+[O0]1\s+current/i.test(line)){start('O');continue}
  if(/key certificates/i.test(line)){start('F');continue}
  if(/date of birth|\bdob\b|SWQR\s*(?:No\.?|Number|#)/i.test(line))continue;
  const raw=line.match(/^\s*(LA|[O0][1-8]|S[1-7])(?=\s|$)/i)?.[1]?.toUpperCase().replace(/^0/,'O')||'';
  // Strip an explicit unit token before description inference. Dates alone are never unit codes.
  const desc=descriptions.filter(([,re])=>re.test(line));
  const prefix=raw.startsWith('S')?'S':raw.startsWith('O')?'O':block.kind==='S'?'S':block.kind==='O'?'O':'';
  let inferred='';if(prefix&&desc.length===1){let n=Number(desc[0][0]);if(prefix==='S'){if(n===6)n=5;else if(n>=7)n--}inferred=prefix+n}
  const c=raw||inferred;
  const dates=[...line.matchAll(datePattern)].map(x=>parseDate(x[0].replace(/\s/g,''))).filter(Boolean);
  block.dates.push(...dates);
  if(!c)continue;seen.add(c);
  if((raw&&inferred&&raw!==inferred)||(block.kind==='S'&&!/^S[2-7]$/.test(c))||(block.kind==='O'&&!/^O[2-8]$/.test(c))){conflicts.add(c);block.bad=true;continue}
  block.codes.push(c);if(dates.length===1){put(c,dates[0]);block.inline.set(c,dates[0])}else if(dates.length>1)block.bad=true;
 }
 for(const b of blocks){const expected=b.kind==='F'?['LA','O1','S1']:b.kind==='O'?['O2','O3','O4','O5','O6','O7','O8']:b.kind==='S'?['S2','S3','S4','S5','S6','S7']:null;
 const known=expected?[expected]:[['LA','O1','S1'],['O2','O3','O4','O5','O6','O7','O8','S2','S3','S4','S5','S6','S7']];
 if(!b.bad&&known.some(k=>k.join(',')===b.codes.join(','))&&b.dates.length===b.codes.length&&b.codes.every((c,i)=>!b.inline.has(c)||b.inline.get(c)===b.dates[i]))b.codes.forEach((c,i)=>put(c,b.dates[i]));
 }
 return {units:[...seen].map(code=>({code,expiry:conflicts.has(code)?'':units.get(code)||''})),conflicts:[...conflicts]};
}
function swqrQual(code){const qs=state.catalog.filter(q=>norm(q.module_code)===norm(code));return unique(qs)}
function swqrPerson(t){const names=state.people.filter(p=>p.full_name&&contains(t,p.full_name));return unique(names)}
function isSwqr(t){return !!swqrNumber(t)||(/\bSWQR\b/i.test(t)&&/key certificates|qualified to monitor|qualified in|expiring/i.test(t))}
async function swqrEvidence(files,number){
 if(files.length===1)return files[0];
 if(files.some(f=>/\.pdf$/i.test(f.name)))throw Error('Pair image files (JPG, PNG or WEBP) to create shared card evidence.');
 if(!window.jspdf){await new Promise((resolve,reject)=>{const script=document.createElement('script');script.src='https://cdn.jsdelivr.net/npm/jspdf@2.5.2/dist/jspdf.umd.min.js';script.onload=resolve;script.onerror=()=>reject(Error('PDF library unavailable'));document.head.append(script)})}
 const doc=new window.jspdf.jsPDF({orientation:'landscape',unit:'mm',format:'a4'});
 for(let i=0;i<files.length;i++){const bitmap=await createImageBitmap(files[i]);const canvas=document.createElement('canvas');const scale=Math.min(1,2200/Math.max(bitmap.width,bitmap.height));canvas.width=Math.round(bitmap.width*scale);canvas.height=Math.round(bitmap.height*scale);canvas.getContext('2d').drawImage(bitmap,0,0,canvas.width,canvas.height);bitmap.close();if(i)doc.addPage();const ratio=Math.min(277/canvas.width,190/canvas.height),w=canvas.width*ratio,h=canvas.height*ratio;doc.addImage(canvas.toDataURL('image/jpeg',.94),'JPEG',(297-w)/2,(210-h)/2,w,h);canvas.width=0;canvas.height=0}
 return new File([doc.output('blob')],'SWQR-'+number+'-card.pdf',{type:'application/pdf'});
}
async function expandSwqr(cards,report){
 const groups=new Map();for(const c of cards){const number=swqrNumber(c.text),key=number||'unpaired-'+c.id;if(!groups.has(key))groups.set(key,[]);groups.get(key).push(c)}
 for(const group of groups.values()){
 const number=swqrNumber(group[0].text),matches=[...new Set(group.map(c=>swqrPerson(c.text)?.id).filter(Boolean))],person=matches.length===1?matches[0]:'';
 const readings=group.map(c=>({...c,parsed:swqrRows(c.text)}));let evidence=null;
 if(number&&group.length===2&&matches.length<=1&&((readings.some(c=>c.parsed.units.some(u=>u.code==='LA'))&&readings.some(c=>c.parsed.units.some(u=>/^(?:O[2-8]|S[2-7])$/.test(u.code))))||(group.some(c=>/\b(?:F|FRONT)\b/i.test(c.file.name))&&group.some(c=>/\b(?:B|BACK)\b/i.test(c.file.name))))){try{evidence=await swqrEvidence(group.map(c=>c.file),number)}catch(e){report.errors.push('SWQR '+number+' — combined evidence unavailable; using individual sides. '+e.message)}}
 const merged=new Map();for(const c of readings)for(const u of c.parsed.units){const prev=merged.get(u.code);if(!prev)merged.set(u.code,{...u,file:c.file});else if(prev.expiry!==u.expiry)prev.expiry=''}
 if(!merged.size&&evidence){state.rows.push({id:++seq,file:evidence,text:group.map(c=>c.text).join('\n'),person,number,awarding:'SWQR',qual:'',issue:'',expiry:'',swqrCard:true,confirmed:false,done:false,error:'',note:'SWQR card — select units manually'});report.added++;continue}if(!merged.size){for(const c of group){Object.assign(c,extract(c.text),{person,number,awarding:'SWQR',qual:'',issue:'',expiry:'',swqrCard:true,note:'SWQR card detected; units could not be read. Select units manually.'});state.rows.push(c);report.added++}continue}
 for(const u of merged.values()){const q=swqrQual(u.code);state.rows.push({id:++seq,file:evidence||u.file,text:group.map(c=>c.text).join('\n\n'),person,qual:q?String(q.id):'',suggestions:q?[String(q.id)]:[],number,awarding:'SWQR',issue:u.expiry?addYears(u.expiry,-5):'',expiry:u.expiry,issueDerived:u.expiry?-5:null,noExpiry:false,confirmed:false,done:false,error:'',swqrCard:true,swqrUnit:u.code,note:'SWQR '+u.code+' · '+(u.expiry?'Issue date calculated: expiry minus 5 years':'Check expiry against card')+(evidence?' · both sides attached':' · individual side attached')+(person?'':' · select operative')+(q?'':' · select catalogue unit')});report.added++}
 }
}


function editSwqrUnits(r){
 if(state.busy||r.done||!r.file)return;
 const group=state.rows.filter(x=>!x.done&&x.file===r.file&&(x.swqrUnit||x.swqrCard));
 const dialog=document.createElement('dialog');dialog.style.cssText='width:min(660px,94vw);max-height:85vh;padding:18px;border:1px solid #b8c2ce;border-radius:9px;background:white;color:#17212c';
 const codes=['LA','O1','O2','O3','O4','O5','O6','O7','O8','S1','S2','S3','S4','S5','S6','S7'];
 dialog.innerHTML='<h2 style="margin-top:0">NRSWA card — select units held</h2><p>Check the original card. Tick only units shown on it and enter each printed expiry date. Issue dates are calculated minus five years.</p><label>Operative <select id="swqrPersonEdit"><option value="">Select operative</option>'+state.people.map(p=>'<option value="'+esc(p.id)+'" '+(p.id===r.person?'selected':'')+'>'+esc(personLabel(p))+'</option>').join('')+'</select></label><label>SWQR number <input id="swqrNumberEdit" value="'+esc(r.number||'')+'"></label><div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;margin:12px 0">'+codes.map(c=>{const old=group.find(x=>x.swqrUnit===c),q=swqrQual(c);return '<label style="display:flex;align-items:center;gap:6px;font-size:12px"><input type="checkbox" data-unit="'+c+'" '+(old?'checked':'')+'> <span title="'+esc(q?.description||c)+'" style="min-width:25px">'+c+'</span><input type="date" data-expiry="'+c+'" value="'+esc(old?.expiry||'')+'" aria-label="'+c+' expiry"></label>'}).join('')+'</div><p id="swqrEditError" style="color:#a00"></p><button type="button" class="btn secondary" data-cancel>Cancel</button> <button type="button" class="btn primary" data-save>Apply selected units</button>';
 document.body.append(dialog);dialog.addEventListener('close',()=>dialog.remove(),{once:true});dialog.querySelector('[data-cancel]').onclick=()=>dialog.close();
 dialog.querySelector('[data-save]').onclick=()=>{const person=dialog.querySelector('#swqrPersonEdit').value,number=dialog.querySelector('#swqrNumberEdit').value.trim(),chosen=codes.filter(c=>dialog.querySelector('[data-unit="'+c+'"]').checked),error=dialog.querySelector('#swqrEditError');if(!person||!/^\d{6,10}$/.test(number)||!chosen.length){error.textContent='Select operative, enter the registration number and tick at least one unit.';return}const updated=[];for(const c of chosen){const expiry=dialog.querySelector('[data-expiry="'+c+'"]').value,q=swqrQual(c);if(!q||!expiry||parseDate(expiry)!==expiry){error.textContent='Check qualification and expiry for '+c;return}updated.push({...r,id:++seq,person,number,awarding:'SWQR',qual:String(q.id),suggestions:[String(q.id)],swqrCard:true,swqrUnit:c,issue:addYears(expiry,-5),expiry,issueDerived:-5,expiryDerived:null,noExpiry:false,confirmed:false,done:false,error:'',note:'SWQR '+c+' · checked against card; issue calculated minus 5 years'})}state.rows=state.rows.filter(x=>!group.includes(x));state.rows.push(...updated);dialog.close();render()};dialog.showModal();
}

function isStreetworksCertificate(t){return /\bunit certificate\b/i.test(t)&&/new road(?:s)? and street works|street works unit/i.test(t)}
function streetworksCertificateRows(t){
 const base=extract(t),person=swqrPerson(t),units=swqrRows(t).units.map(u=>u.code);
 return [...new Set(units)].map(code=>{const q=swqrQual(code);return {...base,person:person?.id||'',qual:q?String(q.id):'',suggestions:q?[String(q.id)]:[],swqrUnit:code,streetworksCertificate:true,issue:base.issue||(base.expiry?addYears(base.expiry,-5):''),issueDerived:!base.issue&&base.expiry?-5:null,expiry:base.expiry||(base.issue?addYears(base.issue,5):''),expiryDerived:!base.expiry&&base.issue?5:null,note:'Streetworks '+code+' · '+(!base.issue||!base.expiry?'One date calculated using five years; verify':'Dates printed on certificate')+(q?'':' · select catalogue unit')}});
}
function additionalMatch(r){
 if(r.swqrUnit||r.personal||r.nops||r.codeConflict||!r.file||!r.person||!r.qual||!r.number||!r.issue||!r.awarding)return null;
 const p=state.people.find(x=>x.id===r.person),q=state.catalog.find(x=>String(x.id)===r.qual);if(!p||!q||q.personal||q.registration)return null;
 const matches=state.records.filter(a=>!a.superseded_by&&(a.person_id===p.id||(p.profile_id&&a.learner_id===p.profile_id))&&(q.catalogId!=null&&String(a.accreditation_catalog_id)===String(q.catalogId)||q.entry&&window.RRTAQualificationMaster.matches(q.entry,a.accreditation_name)||!q.entry&&norm(a.accreditation_name)===norm(q.module_code))&&norm(a.certificate_number)===norm(r.number));
 if(matches.length!==1)return null;const a=matches[0];return a.issue_date===r.issue&&(a.expiry_date||'')===(r.expiry||'')&&norm(a.awarding_body)===norm(r.awarding)?a:null
}
async function addAdditionalEvidence(r){
 if(state.busy||r.done)return;const a=additionalMatch(r);if(!a)return;
 if(!confirm('Attach this document to the existing accreditation? This will not create a new qualification or change its dates.'))return;
 const p=state.people.find(x=>x.id===r.person),bucket=db.storage.from('learner-documents');let path=null,uploaded=false;state.busy=true;render();
 try{
 const digest=async blob=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await blob.arrayBuffer()))).map(x=>x.toString(16).padStart(2,'0')).join('');
 const hash=await digest(r.file);
 const fresh=await db.from('accreditations').select('id,certificate_number,issue_date,expiry_date,awarding_body,certificate_url,supporting_documents,superseded_by').eq('id',a.id).is('archived_at',null).single();if(fresh.error)throw fresh.error;
 const current=fresh.data;if(current.superseded_by||norm(current.certificate_number)!==norm(r.number)||current.issue_date!==r.issue||(current.expiry_date||'')!==(r.expiry||'')||norm(current.awarding_body)!==norm(r.awarding))throw Error('Existing accreditation changed. Refresh and review.');
 const paths=[...new Set([current.certificate_url,...(current.supporting_documents||[]).map(d=>d.path)].filter(Boolean))];
 for(const old of paths){const result=await bucket.download(old);if(result.error)throw Error('Could not compare existing evidence: '+result.error.message);if(await digest(result.data)===hash){r.done=true;r.identicalEvidence=true;r.confirmed=false;E('smartMessage').textContent='Identical evidence already exists — no duplicate stored.';return}}
 path=(p.profile_id||p.id)+'/accreditations/'+crypto.randomUUID()+'-'+r.file.name.replace(/[^a-zA-Z0-9._-]/g,'_');
 const up=await bucket.upload(path,r.file,{upsert:false});if(up.error)throw up.error;uploaded=true;
 const res=await db.rpc('append_accreditation_document',{p_id:a.id,p_path:path,p_kind:'Additional evidence',p_name:r.file.name});if(res.error)throw res.error;uploaded=false;
 a.supporting_documents=[...(current.supporting_documents||[]),{path,name:r.file.name,kind:'Additional evidence'}];r.done=true;r.additionalSaved=true;r.confirmed=false;E('smartMessage').textContent='Additional evidence attached to existing accreditation.';
 }catch(e){if(uploaded&&path)await bucket.remove([path]);r.error=e.message||'Could not attach evidence';alert(r.error)}finally{state.busy=false;render()}
}

function evidenceMatch(r){
 if(!r.swqrUnit||!r.person||!r.qual||!r.expiry)return null;
 const p=state.people.find(x=>x.id===r.person),q=state.catalog.find(x=>String(x.id)===r.qual);if(!p||!q)return null;
 const matches=state.records.filter(a=>(a.person_id===p.id||(p.profile_id&&a.learner_id===p.profile_id))&&(q.catalogId!=null&&String(a.accreditation_catalog_id)===String(q.catalogId)||q.entry&&window.RRTAQualificationMaster.matches(q.entry,a.accreditation_name)||!q.entry&&norm(a.accreditation_name)===norm(q.module_code))&&a.expiry_date===r.expiry);
 return matches.length===1&&(!matches[0].issue_date||matches[0].issue_date===r.issue)?matches[0]:null;
}
function ambiguousEvidence(r){if(!r.swqrUnit||!r.person||!r.qual||!r.expiry)return false;const p=state.people.find(x=>x.id===r.person),q=state.catalog.find(x=>String(x.id)===r.qual);if(!p||!q)return false;return state.records.some(a=>(a.person_id===p.id||(p.profile_id&&a.learner_id===p.profile_id))&&(q.catalogId!=null&&String(a.accreditation_catalog_id)===String(q.catalogId)||q.entry&&window.RRTAQualificationMaster.matches(q.entry,a.accreditation_name)||!q.entry&&norm(a.accreditation_name)===norm(q.module_code))&&a.expiry_date===r.expiry)&&!evidenceMatch(r)}



const nopsOption={id:'registration:nops',catalogId:null,module_code:'NOPS',description:'NOPS registration',label:'NOPS card / Smart Awards profile',registration:true};
function isNops(t,name=''){if(openreachFields(t)&&/date of accreditation/i.test(t))return false;return /\bNOPS\b/i.test(name)||(/\bNOPS\b/i.test(t)&&/\b(?:user\s*id|card\s*id|card\s*number|registration|QR\s*code)\b/i.test(t))}
function nopsId(t,label){const re=new RegExp('(?:'+label+')\\s*[:#-]?\\s*(\\d{1,20})\\b','gi');const ids=[...new Set([...t.matchAll(re)].map(m=>m[1]))];return ids.length===1?ids[0]:''}
function nopsFields(t){return {person:unique(state.people.filter(p=>p.full_name&&contains(t,p.full_name)))?.id||'',qual:nopsOption.id,suggestions:[],issue:'',expiry:'',number:nopsId(t,'(?:NOPS\\s*)?User\\s*ID'),nopsCard:nopsId(t,'(?:NOPS\\s*)?Card\\s*(?:ID|Number|No\\.?)'),awarding:'Smart Awards',note:'NOPS registration picture — User ID must be explicitly labelled; check employee and IDs. Not a qualification.'}}
async function saveNops(r,p){const result=await db.from('people').select('smart_awards_user_id,smart_awards_card_id,smart_awards_qr_path').eq('id',p.id).single();if(result.error)throw result.error;const old=result.data;if(old.smart_awards_user_id&&r.number&&String(old.smart_awards_user_id)!==r.number)throw Error('Existing NOPS User ID conflicts. Review the Smart Awards profile before importing.');if(old.smart_awards_card_id&&r.nopsCard&&String(old.smart_awards_card_id)!==r.nopsCard)throw Error('Existing NOPS Card ID conflicts. Review the Smart Awards profile before importing.');const path=(p.profile_id||p.id)+'/nops/'+crypto.randomUUID()+'-'+r.file.name.replace(/[^a-zA-Z0-9._-]/g,'_'),bucket=db.storage.from('learner-documents');const up=await bucket.upload(path,r.file,{upsert:false});if(up.error)throw up.error;let update=db.from('people').update({smart_awards_user_id:r.number||old.smart_awards_user_id||null,smart_awards_card_id:r.nopsCard||old.smart_awards_card_id||null,smart_awards_qr_path:path}).eq('id',p.id);for(const key of ['smart_awards_user_id','smart_awards_card_id','smart_awards_qr_path'])update=old[key]==null?update.is(key,null):update.eq(key,old[key]);const saved=await update.select('id').single();if(saved.error){await bucket.remove([path]);throw saved.error}}

const licenceOption={id:'personal:driving',catalogId:null,module_code:'Driving licence',description:'Driving licence',label:'🔒 Driving licence — personal document',personal:true};
function isDrivingLicence(t,name=''){return /(?:^|[ _-])DL[ _-]*(?:front|back)(?:[ ._-]|$)/i.test(name)||/\b(?:driving licen[cs]e|driver'?s licen[cs]e|driving license)\b/i.test(t)||/\b(?:driving|driver)[ _-]*licen[cs]e\b/i.test(name)||(/\bDVLA\b/i.test(t)&&/\b4[ab]\b/i.test(t))}
function licencePerson(t){
 const text=String(t||'');
 function field(n,next){const re=new RegExp('(?:^|\\n|\\s)'+n+'\\s*[.\\):]?\\s*([\\p{L}][\\p{L}\\s\\x27’\\-]*?)(?=\\s+'+next+'\\s*[.\\):]?\\s*|\\n\\s*\\d|$)','iu');const m=text.match(re);return m?norm(m[1]):''}
 const surname=field('1','2'),forenames=field('2','3');
 if(surname&&forenames){
 const matches=state.people.filter(p=>{const full=norm(p.full_name).split(' '),last=norm(p.surname||full.at(-1)),first=norm(p.forename||full[0]).split(' ');return last===surname&&first[0]===forenames.split(' ')[0]&&first.every((v,i)=>v===forenames.split(' ')[i])});
 return unique(matches);
 }
 return matchPerson(text)
}
function licenceFields(t){return {person:licencePerson(t)?.id||'',qual:licenceOption.id,suggestions:[],issue:labelledDate(t,'4\\s*a\\.?|date of issue|valid from'),expiry:labelledDate(t,'4\\s*b\\.?|expiry date|date of expiry|valid until'),number:'',awarding:'',note:'Sensitive personal document — academy staff only; verify name and dates against the licence.'}}
async function saveLicence(r,p){if(!state.privateAccess)throw Error('Academy staff access required for personal documents.');const path=p.id+'/'+crypto.randomUUID()+'-'+r.file.name.replace(/[^a-zA-Z0-9._-]/g,'_');const bucket=db.storage.from('personal-documents');const up=await bucket.upload(path,r.file,{upsert:false});if(up.error)throw up.error;const result=await db.from('personal_documents').insert({person_id:p.id,document_type:'Driving licence',file_path:path,file_name:r.file.name,issue_date:r.issue||null,expiry_date:r.expiry||null}).select('id').single();if(result.error){await bucket.remove([path]);throw result.error}}

async function lib(){if(!pdf){pdf=await import('https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.mjs');pdf.GlobalWorkerOptions.workerSrc='https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.worker.mjs'}return pdf}
async function ocr(image){if(!worker){await new Promise((resolve,reject)=>{if(window.Tesseract)return resolve();const s=document.createElement('script');s.src='https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js';s.onload=resolve;s.onerror=()=>reject(Error('OCR library unavailable'));document.head.append(s)});worker=await window.Tesseract.createWorker('eng',1,{workerPath:'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/worker.min.js',corePath:'https://cdn.jsdelivr.net/npm/tesseract.js-core@5.1.1',langPath:'https://tessdata.projectnaptha.com/4.0.0'})}const r=await worker.recognize(image);return r.data.text||''}

// Preserve the original upload until a rotation has actually been selected.
async function rotateCertificateImage(file,degrees){
 const bitmap=await createImageBitmap(file),canvas=document.createElement('canvas');
 try{const turn=((degrees%360)+360)%360,swap=turn===90||turn===270;canvas.width=swap?bitmap.height:bitmap.width;canvas.height=swap?bitmap.width:bitmap.height;
 const ctx=canvas.getContext('2d');ctx.translate(canvas.width/2,canvas.height/2);ctx.rotate(turn*Math.PI/180);ctx.drawImage(bitmap,-bitmap.width/2,-bitmap.height/2);
 const type=file.type==='image/png'?'image/png':file.type==='image/webp'?'image/webp':'image/jpeg';
 const blob=await new Promise((resolve,reject)=>canvas.toBlob(b=>b?resolve(b):reject(Error('Unable to rotate image')),type,.97));
 if(blob.size>max)throw Error('Rotated image exceeds upload size limit');return new File([blob],file.name,{type:blob.type,lastModified:file.lastModified});
 }finally{bitmap.close();canvas.width=0;canvas.height=0}
}
function orientationScore(text){
 const t=String(text||''),words=t.match(/\b[A-Za-z]{3,}\b/g)||[];
 const anchors=[/\bSWQR\b/i,/\bkey certificates\b/i,/\bdate of birth\b/i,/\bqualified (?:in|to monitor)\b/i,/\bexpiring\b/i,/\bcertificate\b/i,/\bregistration\b/i,/\bissue date\b/i,/\bexpiry date\b/i,/\bvalid (?:from|until|to)\b/i,/\bsmart awards\b/i,/\bopenreach\b/i,/\bNRSWA\b/i];
 return anchors.filter(re=>re.test(t)).length*25+Math.min(words.length,100)+Math.min((t.match(/\b\d{1,2}[\/.-]\d{1,2}[\/.-]\d{4}\b/g)||[]).length,16)*3+(swqrNumber(t)?50:0);
}
async function readOrientedImage(file){
 let text=await ocr(file),score=orientationScore(text),best={text,note:''};
 // Clear, upright documents do not need repeated OCR. Try quarter turns only if
 // the first reading is weak or the image is portrait and may be a sideways card.
 let portrait=false;try{const bitmap=await createImageBitmap(file);portrait=bitmap.height>bitmap.width*1.1;bitmap.close()}catch{}
 if(score>=90&&!portrait)return best;
 if(score>=100&&isSwqr(text))return best;
 for(const angle of [90,270,180]){
  try{const rotated=await rotateCertificateImage(file,angle),candidate=await ocr(rotated),next=orientationScore(candidate);
   if(next>score+15){score=next;best={text:candidate,file:rotated,note:'Image automatically rotated '+angle+'°; verify orientation and details.'}}
   if(score>=120&&isSwqr(best.text))break;
  }catch(e){console.warn('Image orientation check failed',e)}
 }
 return best;
}
async function manualRotateCertificate(r,degrees){
 if(state.busy||r.done||!r.file||/\.pdf$/i.test(r.file.name))return;
 const old=r.file;state.busy=true;render();
 try{const file=await rotateCertificateImage(old,degrees);if(batchHashes.has(old))batchHashes.set(file,batchHashes.get(old));for(const row of state.rows.filter(x=>!x.done&&x.file===old)){row.file=file;row.confirmed=false;row.note=[row.note,'Image manually rotated '+degrees+'°'].filter(Boolean).join(' · ')}}
 catch(e){alert(e.message||'Unable to rotate image')}finally{state.busy=false;render()}
}
async function read(file){if(/\.pdf$/i.test(file.name)){const p=await lib(),doc=await p.getDocument({data:new Uint8Array(await file.arrayBuffer()),isEvalSupported:false}).promise;let text='';try{for(let n=1;n<=Math.min(doc.numPages,5);n++){const page=await doc.getPage(n),c=await page.getTextContent();const t=c.items.map(x=>x.str+(x.hasEOL?'\n':' ')).join('');const fields=extract(t);if(t.trim().length>=45&&fields.person&&fields.qual&&fields.issue&&fields.expiry)text+=t+'\n';else{const view=page.getViewport({scale:1.7}),canvas=document.createElement('canvas');canvas.width=Math.ceil(view.width);canvas.height=Math.ceil(view.height);await page.render({canvasContext:canvas.getContext('2d'),viewport:view}).promise;try{const scanned=await ocr(canvas);text+=t+'\n'+scanned+'\n'}catch(e){if(!t.trim())throw e;text+=t+'\n'}finally{canvas.width=0;canvas.height=0}}}return {text,note:doc.numPages>5?'First five pages read; review remaining pages.':''}}finally{await doc.destroy()}}return readOrientedImage(file)}
function personLabel(p){return [p.full_name,p.learner_reference,p.company].filter(Boolean).join(' · ')}
const qLabel=q=>q.label||[q.module_code,q.description].filter(Boolean).join(' — ');
async function addQualification(r){
 const title=prompt('Enter the qualification name as shown on the certificate:');if(!title?.trim())return;
 const label=title.trim();if(label.length>150){alert('Qualification name must be 150 characters or fewer.');return}
 const existing=state.catalog.find(q=>norm(q.description)===norm(label)||norm(q.module_code)===norm(label));if(existing){r.qual=String(existing.id);r.confirmed=false;render();return}
 const master=confirm('Add "'+label+'" to the approved master catalogue and matrix?\nOK = add to the matrix catalogue.\nCancel = store as an additional qualification only.');
 if(master){const code=prompt('Qualification code (leave blank for a generic qualification):','');if(code===null)return;const moduleCode=code.trim()||label;if(moduleCode.length>150){alert('Code too long.');return}
 if(state.rawCatalog.some(q=>norm(q.module_code)===norm(moduleCode))){alert('This code already exists in the source catalogue. Use an existing qualification or choose a distinct, verified name.');return}
 try{const res=await db.from('accreditation_catalog').insert({module_code:moduleCode,description:label,source:'RRTA master qualification',active:true}).select('id,module_code,description,source,active').single();if(res.error)throw res.error;state.rawCatalog.push(res.data);const opts=window.RRTAQualificationMaster.options(state.rawCatalog).filter(q=>q.module_code!=='NOPS'),q=opts.find(q=>q.catalogId===res.data.id);if(!q)throw Error('Qualification saved, but it matches an existing master entry. Refresh and choose the matching entry.');state.catalog=[...opts,...state.catalog.filter(q=>!q.entry)];r.qual=String(q.id)}catch(e){alert(e.message);return}
 }else{if(!confirm('Save this certificate under additional qualifications without adding a matrix column?'))return;const q={id:'additional:'+norm(label),catalogId:null,module_code:label,description:label,label:label+' (additional only)'};state.catalog.push(q);r.qual=q.id}
 r.confirmed=false;r.error='';render();
}

function isCardRecord(a){return String(a.awarding_body||'').trim().toUpperCase()==='SWQR'||/\/SWQR-\d+-card\.pdf$/i.test(a.certificate_url||'')}
function shouldPromoteCard(r,a){return !!(r.swqrUnit&&!r.streetworksCertificate&&r.awarding==='SWQR'&&!isCardRecord(a))}
function duplicate(r){if(duplicateBatchRecord(r))return true;if(r.nops||r.qual===nopsOption.id)return false;if(r.personal||r.qual===licenceOption.id)return false;if(evidenceMatch(r)&&r.file)return false;const p=state.people.find(x=>x.id===r.person),q=state.catalog.find(x=>String(x.id)===r.qual);if(!p||!q)return false;return state.records.some(a=>(a.person_id===p.id||(p.profile_id&&a.learner_id===p.profile_id))&&(q.catalogId!=null&&String(a.accreditation_catalog_id)===String(q.catalogId)||q.entry&&window.RRTAQualificationMaster.matches(q.entry,a.accreditation_name)||!q.entry&&norm(a.accreditation_name)===norm(q.module_code))&&((r.number&&norm(a.certificate_number)===norm(r.number)&&(!r.swqrUnit||(a.expiry_date||'')===(r.expiry||'')))||(r.issue&&a.issue_date===r.issue&&(a.expiry_date||'')===(r.expiry||''))))}
function valid(r){if(duplicateBatchRecord(r))return false;if(r.organiserPreview)return false;if(r.codeConflict||r.swqrCard&&(!r.swqrUnit||!r.expiry||r.noExpiry||!/^\d{6,10}$/.test(r.number||'')||String(swqrQual(r.swqrUnit)?.id)!==r.qual))return false;if(r.nops||r.qual===nopsOption.id)return !!(r.qual===nopsOption.id&&r.person&&r.file&&/^\d{1,20}$/.test(r.number||'')&&(!r.nopsCard||/^\d{1,20}$/.test(r.nopsCard))&&!r.done&&!r.error);if(r.personal||r.qual===licenceOption.id)return !!(state.privateAccess&&r.qual===licenceOption.id&&r.person&&r.file&&r.expiry&&parseDate(r.expiry)===r.expiry&&(!r.issue||parseDate(r.issue)===r.issue&&r.issue<=r.expiry)&&!r.done&&!r.error);return !!(r.person&&state.catalog.some(q=>String(q.id)===r.qual)&&parseDate(r.issue)===r.issue&&r.issue&&r.issue<=new Date().toISOString().slice(0,10)&&(r.noExpiry&&!r.expiry||r.expiry&&parseDate(r.expiry)===r.expiry&&r.expiry>=r.issue)&&!duplicate(r)&&!ambiguousEvidence(r)&&!r.error&&!r.done)}

function openreachFields(t){
 const source=String(t||'');
 if(isSwqr(source)||isStreetworksCertificate(source)||/\bNRSWA\b|\bstreet\s*works\b/i.test(source))return null;
 const template=/date of accreditation/i.test(source)&&/accreditation expiry date/i.test(source)&&/certification\s*id/i.test(source);
 const explicit=contains(source,'Openreach')||/\bPIA\b/i.test(source);
 if(!template&&!explicit)return null;
 const nums=[...new Set([...source.matchAll(/certification\s*id\s*[:\-]?\s*([A-Z]{2,12}\s*\d{2,12}|[A-Z0-9][A-Z0-9\/-]{2,35})/gi)].map(m=>m[1].replace(/\s/g,'')))];
 const catalog=state.catalog.filter(q=>q.entry&&['03 PIA','05 Openreach'].includes(q.entry.category));
 const section=source.split(/date of accreditation|accreditation expiry date|certification\s*id/i)[0];
 const normalized=norm(section);
 const codeCandidates=catalog.filter(q=>{const c=q.entry.code;const m=c.match(/^([A-Z])0*(\d+)$/);return contains(normalized,c)||(m&&contains(normalized,m[1]+Number(m[2])))});
 const piaDescriptions=[
 ['S007',/\bsub[\s-]*duct\s+(?:and|&)\s+cable\s+installation\b/i],
 ['S008',/\boverhead\s+cable\s+installation\b/i]
 ];
 const described=piaDescriptions.filter(([,re])=>re.test(section)).map(([c])=>catalog.find(q=>q.entry.code===c)).filter(Boolean);
 const conflict=codeCandidates.length===1&&described.length===1&&codeCandidates[0].entry.code!==described[0].entry.code;
 return {awarding:'Openreach',number:nums.length===1?nums[0]:'',conflict,codeCandidates,described};
}
function applyOpenreachFields(r){
 const x=openreachFields(r.text);if(!x)return r;
 r.awarding=x.awarding;if(x.number)r.number=x.number;const dates=stackedOpenreachDates(r.text);if(dates){r.issue=dates.issue;r.expiry=dates.expiry}
 if(x.conflict){
  r.qual='';r.suggestions=x.described.map(q=>String(q.id));r.note=[r.note,'CODE / DESCRIPTION CONFLICT: '+x.codeCandidates[0].entry.code+' vs '+x.described[0].label+'. Obtain corrected evidence before approval.'].filter(Boolean).join(' · ');r.codeConflict=true;
 }else if(x.codeCandidates.length===1){
  r.qual=String(x.codeCandidates[0].id);r.suggestions=[r.qual];
 }else if(x.codeCandidates.length>1){
  r.qual='';r.suggestions=x.codeCandidates.map(q=>String(q.id));r.note=[r.note,'Multiple Openreach codes; review qualification'].filter(Boolean).join(' · ');
 }else if(x.described.length===1){r.qual=String(x.described[0].id);r.suggestions=[r.qual]}
 return r
}
function applySmartAwardExpiry(r){if(r.expiry||!r.issue||r.noExpiry||r.personal||r.nops||r.swqrUnit)return r;const q=state.catalog.find(x=>String(x.id)===String(r.qual));const codes=[q?.entry?.code,...(q?.entry?.aliases||[])].filter(x=>/^SA\d{3}[A-Z]?$/i.test(x||''));const text=String(r.text||'');const detected=codes.some(c=>contains(text,c))||(/^SA\d{3}[A-Z]?$/i.test(q?.entry?.code||'')&&norm(r.awarding)==='smart awards');if(detected&&parseDate(r.issue)===r.issue){r.expiry=addYears(r.issue,3);r.expiryDerived=3;r.note=[r.note,'SA expiry calculated: issue + 3 years; verify before approval'].filter(Boolean).join(' · ')}return r}
function addYears(date,years){const [y,m,d]=date.split('-').map(Number);const last=new Date(Date.UTC(y+years,m,0)).getUTCDate();return new Date(Date.UTC(y+years,m-1,Math.min(d,last))).toISOString().slice(0,10)}
async function saveValidityCheck(r){
 if(state.busy||r.done||!state.privateAccess)return;
 const p=state.people.find(x=>x.id===r.person),q=state.catalog.find(x=>String(x.id)===r.qual);
 if(!p||!q||q.personal||q.registration||r.personal||r.nops||!r.file){alert('Select the employee and qualification first. Personal documents and NOPS registrations cannot use this option.');return}
 const reason=prompt('Reason for checking validity (evidence will NOT count as compliance):',r.codeConflict?'Conflicting qualification code and description — corrected certificate required.':'');if(!reason?.trim())return;if(reason.trim().length>2000){alert('Reason is too long.');return}
 state.busy=true;render();const bucket=db.storage.from('validity-evidence'),path=p.id+'/'+crypto.randomUUID()+'-'+r.file.name.replace(/[^a-zA-Z0-9._-]/g,'_');let uploaded=false;
 try{const up=await bucket.upload(path,r.file,{upsert:false});if(up.error)throw up.error;uploaded=true;const result=await db.from('accreditation_validity_checks').insert({person_id:p.id,accreditation_catalog_id:q.catalogId??null,qualification:q.module_code||q.description,awarding_body:r.awarding||null,certificate_number:r.number||null,issue_date:parseDate(r.issue)||null,expiry_date:parseDate(r.expiry)||null,file_path:path,file_name:r.file.name,reason:reason.trim()}).select('id').single();if(result.error)throw result.error;uploaded=false;r.done=true;r.validitySaved=true;r.confirmed=false;E('smartMessage').textContent='Evidence saved for validity check — not counted as compliance.'}catch(e){if(uploaded)await bucket.remove([path]);r.error=e.message;alert(e.message)}finally{state.busy=false;render()}
}

// Browser-local evidence previews. No certificate files are transmitted by the viewer.
const previewAssets=new Map();
const isPdf=f=>/\.pdf$/i.test(f?.name||'');
function previewAsset(file){
 let a=previewAssets.get(file);
 if(!a){a={url:URL.createObjectURL(file)};previewAssets.set(file,a)}
 return a;
}
function releaseUnusedPreviews(){
 const active=new Set(state.rows.map(r=>r.file).filter(Boolean));if(evidenceDialog?.open&&evidenceFile)active.add(evidenceFile);
 for(const [file,a] of previewAssets)if(!active.has(file)){URL.revokeObjectURL(a.url);previewAssets.delete(file)}
}
window.addEventListener('pagehide',e=>{if(!e.persisted){for(const a of previewAssets.values())URL.revokeObjectURL(a.url);previewAssets.clear()}});
async function renderPdfPage(file,n,maxSize){
 const p=await lib(),doc=await p.getDocument({data:new Uint8Array(await file.arrayBuffer()),isEvalSupported:false}).promise;
 try{
  const page=await doc.getPage(Math.max(1,Math.min(n,doc.numPages))),v=page.getViewport({scale:1});
  const view=page.getViewport({scale:maxSize/Math.max(v.width,v.height)}),canvas=document.createElement('canvas');
  canvas.width=Math.ceil(view.width);canvas.height=Math.ceil(view.height);
  await page.render({canvasContext:canvas.getContext('2d'),viewport:view}).promise;
  return {canvas,total:doc.numPages};
 }finally{await doc.destroy()}
}
let thumbChain=Promise.resolve(),thumbObserver;
function thumbnailFor(file,button){
 const a=previewAsset(file);
 function show(src){
  if(!button.isConnected)return;
  const img=document.createElement('img');img.alt='';img.loading='lazy';img.src=src;
  img.onerror=()=>{button.replaceChildren(Object.assign(document.createElement('span'),{textContent:'View file'}))};
  button.replaceChildren(img);
 }
 if(!isPdf(file)){const img=document.createElement('img');img.alt='';img.loading='lazy';img.src=a.url;img.onerror=()=>{button.replaceChildren(Object.assign(document.createElement('span'),{textContent:'View file'}))};button.replaceChildren(img);return}
 if(!thumbObserver&&'IntersectionObserver' in window)thumbObserver=new IntersectionObserver(entries=>{
  for(const entry of entries)if(entry.isIntersecting){thumbObserver.unobserve(entry.target);entry.target.loadPdfThumb?.()}
 },{root:null,rootMargin:'160px'});
 const load=()=>{
  if(!a.thumb){a.thumb=thumbChain.then(async()=>{if(!previewAssets.has(file))return null;const {canvas}=await renderPdfPage(file,1,460);return canvas.toDataURL('image/png')}).catch(()=>null);thumbChain=a.thumb.then(()=>{})}
  a.thumb.then(src=>{if(src)show(src)});
 };
 if(thumbObserver){button.loadPdfThumb=load;thumbObserver.observe(button)}else load();
}
let certStage='gallery',galleryScroll=0,reviewScroll=0;
// Batch-local fingerprints and explicit bulk selection. Neither is persisted to the database.
const batchHashes=new WeakMap(),batchSelection=new Set();
async function fingerprintFile(file){
 if(!file||batchHashes.has(file))return;
 try{const bytes=await crypto.subtle.digest('SHA-256',await file.arrayBuffer());batchHashes.set(file,[...new Uint8Array(bytes)].map(b=>b.toString(16).padStart(2,'0')).join(''))}catch{}
}
function sameBatchEvidence(a,b){return !!(a.file&&b.file&&(a.file===b.file||(batchHashes.get(a.file)&&batchHashes.get(a.file)===batchHashes.get(b.file))))}
function priorBatchRows(r){const i=state.rows.indexOf(r);return i<0?[]:state.rows.slice(0,i)}
function repeatedFile(r){return priorBatchRows(r).some(x=>x.file!==r.file&&sameBatchEvidence(x,r))}
function duplicateBatchRecord(r){return !!(r.person&&r.qual&&priorBatchRows(r).some(x=>x.person===r.person&&x.qual===r.qual&&sameBatchEvidence(x,r)))}
function rowStatus(r){
 if(r.done)return ['imported',r.validitySaved?'Validity check saved':r.additionalSaved?'Evidence added':r.identicalEvidence?'Identical evidence skipped':'Imported'];
 if(r.processing)return ['processing','Reading details'];
 if(r.error)return ['error',r.error];
 if(duplicateBatchRecord(r))return ['duplicate','Duplicate record in batch'];
 if(duplicate(r))return ['duplicate','Existing duplicate'];
 if(repeatedFile(r))return ['duplicate','Repeated file — check'];
 if(valid(r))return [r.confirmed?'approved':'ready',r.confirmed?'Approved':'Ready to approve'];
 return ['attention',ambiguousEvidence(r)?'Conflicting record':'Needs attention'];
}
function searchMatches(r,q){if(!q)return true;const p=state.people.find(p=>p.id===r.person),qual=state.catalog.find(x=>String(x.id)===r.qual);return norm([r.file?.name,p?.full_name,p?.learner_reference,qual?.description,qual?.module_code,r.number].join(' ')).includes(norm(q))}
function reviewMatches(r){
 const filter=E('smartFilter').value;if(filter==='imported'?!r.done:r.done)return false;
 if(!searchMatches(r,E('certReviewSearch').value))return false;
 if(filter==='review')return !valid(r)||repeatedFile(r);
 if(filter==='ready')return valid(r)&&!r.confirmed;
 if(filter==='approved')return valid(r)&&r.confirmed;
 if(filter==='duplicates')return duplicate(r)||repeatedFile(r);
 return true;
}
function selectableRows(){return state.rows.filter(r=>!r.done&&!r.processing&&!r.organiserPreview&&reviewMatches(r))}
function updateBulkControls(){
 const rows=selectableRows(),ids=new Set(rows.map(r=>r.id));
 for(const id of batchSelection)if(!ids.has(id))batchSelection.delete(id);
 const selected=rows.filter(r=>batchSelection.has(r.id));E('certSelectVisible').checked=!!rows.length&&selected.length===rows.length;E('certSelectVisible').indeterminate=!!selected.length&&selected.length<rows.length;E('certSelectVisible').disabled=state.busy||!rows.length;
 E('certSelectedCount').textContent=selected.length+' selected';
 E('certBulkAssign').disabled=state.busy||!selected.length||!E('certBulkPerson').value;
 E('certBulkClear').disabled=!selected.length;
 for(const el of E('smartRows').querySelectorAll('[data-bulk-id]'))el.checked=batchSelection.has(Number(el.dataset.bulkId));
}
function refreshBulkPeople(){
 const list=E('certBulkPerson'),prev=list.value,q=norm(E('certBulkSearch').value);
 const matches=state.people.filter(p=>!q||norm(personLabel(p)).includes(q));
 list.replaceChildren(new Option('Select operative',''),...matches.map(p=>new Option(personLabel(p),p.id)));
 if(matches.some(p=>p.id===prev))list.value=prev;
 updateBulkControls();
}
E('certBulkSearch').oninput=refreshBulkPeople;E('certBulkPerson').onchange=updateBulkControls;
E('certSelectVisible').onchange=e=>{if(state.busy)return;for(const r of selectableRows()){if(e.target.checked)batchSelection.add(r.id);else batchSelection.delete(r.id)}updateBulkControls()};
E('certBulkClear').onclick=()=>{batchSelection.clear();updateBulkControls()};
E('certBulkAssign').onclick=()=>{
 if(state.busy)return;
 const p=state.people.find(p=>p.id===E('certBulkPerson').value),rows=selectableRows().filter(r=>batchSelection.has(r.id));
 if(!p||!rows.length)return;
 const changed=rows.filter(r=>r.person&&r.person!==p.id).length;
 if(!confirm('Assign '+rows.length+' selected record(s) to '+personLabel(p)+'? '+(changed?changed+' existing operative match(es) will be replaced. ':'')+'This only changes the review queue; nothing is approved or imported.'))return;
 for(const r of rows){r.person=p.id;r.confirmed=false;r.error=''}
 batchSelection.clear();render();
 E('smartMessage').textContent=rows.length+' records assigned for review. Check each original certificate before approval.';
};
E('certReviewSearch').oninput=()=>{batchSelection.clear();closeEvidence();render()};
E('certGallerySearch').oninput=()=>render();
E('certGallerySize').onchange=e=>{E('certGalleryGrid').dataset.size=e.target.value};
E('certGalleryGrid').dataset.size='comfortable';
function iconAction(b,icon,label){b.classList.add('cert-icon-action');b.textContent=icon;b.title=label;b.setAttribute('aria-label',label)}
const actionIcons={'preview':['⌕','View certificate'],'rotate-left':['↶','Rotate image left'],'rotate-right':['↷','Rotate image right'],'text':['≡','Read extracted text'],'copy':['＋','Add qualification'],'newqual':['＋','New / additional qualification'],'remove':['×','Remove from batch'],'swqr-units':['☷','Select NRSWA units'],'validity':['⚠','Check validity'],'additional':['⊕','Add supporting evidence']};
function renderFocusEditor(){
 const panel=E('certFocusEditor'),fields=E('certFocusFields');
 if(certStage!=='review'||!evidenceDialog?.open||!evidenceDialog.classList.contains('cert-docked')){panel.hidden=true;return}
 const r=state.rows.find(x=>x.id===evidenceRow?.id),row=[...E('smartRows').rows].find(x=>x.dataset.rowId===String(r?.id));
 panel.hidden=false;E('certFocusName').textContent=r?.file?.name||'Record not in current filter';E('certFocusName').title=r?.file?.name||'';
 const [kind,label]=r?rowStatus(r):['attention','Not in current filter'];const badge=E('certFocusStatus');badge.className='cert-status '+kind;badge.textContent=label;
 fields.replaceChildren();
 const names={person:'Operative',qual:'Qualification',awarding:'Awarding body',number:r?.nops?'NOPS user ID':'Certificate number',nopsCard:'Card ID (optional)',issue:'Issued',expiry:'Expires',expiryPeriod:'Calculate dates'};
 if(row){
  row.classList.add('cert-current-row');
  for(const [key,name] of Object.entries(names)){
   const orig=row.querySelector('[data-field="'+key+'"]');if(!orig)continue;
   const label=document.createElement('label'),field=orig.cloneNode(true);label.textContent=name;field.removeAttribute('data-field');field.dataset.editField=key;field.value=orig.value;field.disabled=orig.disabled;
   field.onchange=()=>{if(orig.disabled)return;orig.value=field.value;orig.onchange()};
   label.append(field);fields.append(label)
  }
 }
 if(row){const extra=row.querySelector('[data-action="newqual"]');if(extra){const label=document.createElement('label'),btn=document.createElement('button');label.textContent='Catalogue';btn.type='button';btn.className='btn secondary small';btn.textContent='+ New / additional';btn.disabled=extra.disabled;btn.onclick=()=>extra.click();label.append(btn);fields.append(label)}}
 const rows=visibleEvidenceRows(),i=rows.findIndex(x=>x.id===r?.id);E('certFocusPrev').disabled=i<=0;E('certFocusNext').disabled=i<0||i>=rows.length-1;E('certFocusApprove').disabled=!r||!row||state.busy||!valid(r)||r.confirmed;
}
E('certFocusPrev').onclick=()=>navigateEvidence(-1);E('certFocusNext').onclick=()=>navigateEvidence(1);
E('certFocusApprove').onclick=()=>{
 const r=state.rows.find(x=>x.id===evidenceRow?.id);if(state.busy||!r||!valid(r)||r.confirmed)return;
 if(!confirm('Approve this record after checking the original certificate? No data will be imported yet.'))return;
 const rows=visibleEvidenceRows(),next=rows[rows.findIndex(x=>x.id===r.id)+1];r.confirmed=true;render();if(next)openEvidence(next)
};
function closeEvidence(){
 if(evidenceDialog?.open)evidenceDialog.close();
 E('certDock').hidden=true;E('certReviewSplit').classList.remove('has-dock');E('certFocusEditor').hidden=true;
}
function hasUnfinishedBatch(){
 let advanced=false;try{advanced=!!organiserFrame?.contentDocument?.querySelector('#tiles')?.children.length}catch{}
 return state.busy||state.rows.some(r=>!r.done)||advanced;
}
let explicitlyLeaving=false;
window.RRTACertificateConfirmLeave=e=>{if(hasUnfinishedBatch()){if(!confirm('Leave this page? Unimported documents and edits will be lost.')){e.preventDefault();return}explicitlyLeaving=true;setTimeout(()=>{explicitlyLeaving=false},1500)}};
window.addEventListener('beforeunload',e=>{if(!explicitlyLeaving&&hasUnfinishedBatch()){e.preventDefault();e.returnValue=''}});

function galleryRows(){
 const seen=new Set();
 return state.rows.filter(r=>{if(!r.file||seen.has(r.file))return false;seen.add(r.file);return true});
}
function setCertificateStage(stage,doRender=true){
 if(stage!=='gallery'&&stage!=='review')return;
 if(stage!==certStage){
  closeEvidence();batchSelection.clear();
  if(certStage==='gallery')galleryScroll=E('certGalleryScroll').scrollTop;
  else reviewScroll=E('smartRows').closest('.smart-preview').scrollTop;
  certStage=stage;
 }
 const gallery=stage==='gallery';
 E('certGalleryPanel').hidden=!gallery;E('certReviewPanel').hidden=gallery;
 E('certStageGallery').toggleAttribute('aria-current',gallery);
 if(gallery)E('certStageGallery').setAttribute('aria-current','step');
 E('certStageReview').toggleAttribute('aria-current',!gallery);
 if(!gallery)E('certStageReview').setAttribute('aria-current','step');
 E('certContinue').hidden=!gallery;
 if(doRender){render();if(gallery)E('certGalleryScroll').scrollTop=galleryScroll;else E('smartRows').closest('.smart-preview').scrollTop=reviewScroll}
}
function renderGallery(){
 const all=galleryRows(),rows=all.filter(r=>searchMatches(r,E('certGallerySearch').value)),grid=E('certGalleryGrid'),scroll=E('certGalleryScroll');
 E('certGalleryCount').textContent=all.length+' file'+(all.length===1?'':'s');
 E('certReviewCount').textContent=state.rows.length+' record'+(state.rows.length===1?'':'s');
 E('certContinue').disabled=!state.rows.length;
 E('certGalleryStatus').textContent=rows.length?rows.length+' document'+(rows.length===1?'':'s')+' · '+(state.busy?'processing…':'ready for review'):'';
 if(certStage!=='gallery'){grid.replaceChildren();return}
 const top=scroll.scrollTop;
 grid.replaceChildren();E('certGalleryEmpty').hidden=!!rows.length;E('certGalleryEmpty').querySelector('strong').textContent=all.length?'No matching certificates':'Choose or drop your certificates above';E('certGalleryEmpty').querySelector('p').textContent=all.length?'Clear your search to see all uploaded files.':'PDFs, photographs and ZIP archives will appear here as large previews.';
 for(const r of rows){
  const related=state.rows.filter(x=>x.file===r.file),card=document.createElement('article'),thumb=document.createElement('button'),copy=document.createElement('div'),name=document.createElement('strong'),info=document.createElement('small'),status=document.createElement('small');
  card.className='cert-gallery-card';card.dataset.rowId=String(r.id);card.dataset.galleryFile='true';
  thumb.type='button';thumb.className='cert-gallery-image';thumb.setAttribute('aria-label','Preview '+r.file.name);thumb.title='Click to enlarge';thumb.textContent=isPdf(r.file)?'Loading PDF preview…':'Loading image…';thumb.onclick=()=>openEvidence(r);
  name.textContent=r.file.name;name.title=r.file.name;
  info.textContent=(isPdf(r.file)?'PDF document':'Image')+(related.length>1?' · '+related.length+' accreditation records':'');
  const states=related.map(rowStatus),best=states.find(x=>['duplicate','error'].includes(x[0]))||states.find(x=>x[0]==='processing')||states.find(x=>x[0]==='attention')||states.find(x=>x[0]==='ready')||states[0];status.className='cert-status '+best[0];status.textContent=best[1];
  copy.className='cert-gallery-copy';copy.append(name,info,status);
  if(!isPdf(r.file)&&!related.every(x=>x.done)){
   const actions=document.createElement('div');actions.className='cert-gallery-card-actions';
   for(const [angle,label] of [[270,'↶ Rotate left'],[90,'↷ Rotate right']]){
    const b=document.createElement('button');b.type='button';b.className='btn secondary small';iconAction(b,angle===270?'↶':'↷',label.replace(/^[↶↷] /,''));b.disabled=state.busy;b.onclick=()=>void manualRotateCertificate(related.find(x=>!x.done),angle);actions.append(b)
   }
   copy.append(actions)
  }
  card.append(thumb,copy);grid.append(card);thumbnailFor(r.file,thumb);
 }
 scroll.scrollTop=top;
}
E('certStageGallery').onclick=()=>setCertificateStage('gallery');
E('certStageReview').onclick=()=>setCertificateStage('review');
E('certContinue').onclick=()=>setCertificateStage('review');

let evidenceDialog,evidenceRow,evidenceFile,evidencePage=1,evidenceTotal=1,evidenceToken=0;
function visibleEvidenceRows(){if(certStage==='gallery')return galleryRows().filter(r=>searchMatches(r,E('certGallerySearch').value));return [...E('smartRows').querySelectorAll('tr[data-row-id]')].map(tr=>state.rows.find(r=>String(r.id)===tr.dataset.rowId)).filter(r=>r?.file)}
function updateEvidenceNavigation(){
 if(!evidenceDialog?.open)return;
 const rows=visibleEvidenceRows(),i=rows.findIndex(r=>r.id===evidenceRow?.id||(certStage==='gallery'&&r.file===evidenceFile));
 E('certEvidencePosition').textContent=i<0?'Current file':(i+1)+' / '+rows.length;
 E('certEvidencePrev').disabled=i<=0;E('certEvidenceNext').disabled=i<0||i===rows.length-1;
}
function navigateEvidence(step){
 const rows=visibleEvidenceRows(),i=rows.findIndex(r=>r.id===evidenceRow?.id||(certStage==='gallery'&&r.file===evidenceFile));
 if(i>=0&&rows[i+step])openEvidence(rows[i+step]);
}
function scrollToEvidenceRow(){
 const current=visibleEvidenceRows().find(r=>r.id===evidenceRow?.id||r.file===evidenceFile);const candidates=certStage==='gallery'?[...E('certGalleryGrid').children]:[...E('smartRows').rows];const row=candidates.find(tr=>tr.dataset.rowId===String(current?.id));
 if(row){row.scrollIntoView({block:'nearest',inline:'nearest'});row.querySelector('.cert-thumb,.cert-gallery-image')?.focus({preventScroll:true})}
}
function setupEvidenceDialog(){
 evidenceDialog=document.createElement('dialog');evidenceDialog.className='cert-evidence-dialog';evidenceDialog.setAttribute('aria-label','Certificate evidence preview');
 evidenceDialog.innerHTML='<div class="cert-evidence-layout"><div class="cert-evidence-bar"><strong id="certEvidenceName"></strong><button type="button" id="certEvidencePrev">← Previous</button><span id="certEvidencePosition" aria-live="polite"></span><button type="button" id="certEvidenceNext">Next →</button><button type="button" id="certEvidenceExpand" title="Expand viewer" aria-label="Expand viewer">↗</button><button type="button" id="certEvidenceClose" aria-label="Close viewer" title="Close viewer">×</button></div><div class="cert-evidence-tools"><button type="button" id="certEvidenceZoom" aria-pressed="false">Zoom in</button><button type="button" id="certPagePrev" hidden>← Page</button><span id="certPageCount" hidden></span><button type="button" id="certPageNext" hidden>Page →</button><a class="cert-evidence-link" id="certEvidenceOriginal" target="_blank" rel="noopener">Open original ↗</a><label class="cert-dock-size">Width <input type="range" min="30" max="60" value="40" id="certViewerWidth" aria-label="Viewer width"></label></div><div class="cert-evidence-content"><div id="certEvidenceStage" class="cert-evidence-stage" aria-label="Original certificate"></div><aside class="cert-evidence-details"><h3>Record details</h3><dl id="certEvidenceFields"></dl><button type="button" id="certEvidenceEdit">Return to row</button></aside></div></div>';
 document.body.append(evidenceDialog);
 E('certEvidencePrev').onclick=()=>navigateEvidence(-1);E('certEvidenceNext').onclick=()=>navigateEvidence(1);
 E('certEvidenceClose').onclick=closeEvidence;E('certEvidenceEdit').onclick=closeEvidence;E('certEvidenceExpand').onclick=()=>{const on=evidenceDialog.classList.toggle('cert-expanded');E('certEvidenceExpand').textContent=on?'↙':'↗';E('certEvidenceExpand').title=on?'Shrink viewer':'Expand viewer';E('certEvidenceExpand').setAttribute('aria-label',E('certEvidenceExpand').title)};E('certViewerWidth').oninput=e=>E('certReviewSplit').style.setProperty('--cert-viewer-width',e.target.value+'%');
 E('certEvidenceZoom').onclick=()=>{const on=E('certEvidenceStage').classList.toggle('is-zoomed');E('certEvidenceZoom').textContent=on?'Fit to screen':'Zoom in';E('certEvidenceZoom').setAttribute('aria-pressed',String(on))};
 E('certPagePrev').onclick=()=>{if(evidencePage>1){evidencePage--;void displayEvidence()}};
 E('certPageNext').onclick=()=>{if(evidencePage<evidenceTotal){evidencePage++;void displayEvidence()}};
 evidenceDialog.addEventListener('close',()=>{if(evidenceDialog.open)return;evidenceToken++;E('certEvidenceStage').replaceChildren();scrollToEvidenceRow();evidenceRow=null;evidenceFile=null;E('certDock').hidden=true;E('certReviewSplit').classList.remove('has-dock');E('certFocusEditor').hidden=true;evidenceDialog.classList.remove('cert-expanded');releaseUnusedPreviews()});
 evidenceDialog.addEventListener('keydown',e=>{if(e.target.matches('input,select,textarea'))return;if(e.key==='ArrowLeft'||e.key==='ArrowRight'){e.preventDefault();navigateEvidence(e.key==='ArrowLeft'?-1:1)}});
}
function evidenceDetails(r){
 const people=state.people.find(p=>p.id===r.person),qual=state.catalog.find(q=>String(q.id)===r.qual),dl=E('certEvidenceFields');
 dl.replaceChildren();
 for(const [k,v] of [['Operative',people?.full_name],['Qualification',qual?.description||qual?.module_code],['Awarding body',r.awarding],['Certificate number',r.number],['Issued',r.issue],['Expires',r.noExpiry?'No expiry':r.expiry]]){
  const dt=document.createElement('dt'),dd=document.createElement('dd');dt.textContent=k;dd.textContent=v||'Not yet matched';dl.append(dt,dd)
 }
}
function openEvidence(r){
 if(!r?.file)return;
 if(!evidenceDialog)setupEvidenceDialog();
 evidenceRow=r;evidenceFile=r.file;evidencePage=1;evidenceTotal=1;
 E('certEvidenceName').textContent=r.file.name;E('certEvidenceOriginal').href=previewAsset(r.file).url;
 E('certEvidenceStage').classList.remove('is-zoomed');E('certEvidenceZoom').textContent='Zoom in';E('certEvidenceZoom').setAttribute('aria-pressed','false');
 E('certEvidenceEdit').textContent=certStage==='gallery'?'Return to gallery':'Return to row';evidenceDetails(r);
 if(!evidenceDialog.open){
  const docked=certStage==='review';evidenceDialog.classList.toggle('cert-docked',docked);evidenceDialog.classList.remove('cert-expanded');E('certEvidenceExpand').hidden=!docked;E('certEvidenceExpand').textContent='↗';E('certEvidenceExpand').title='Expand viewer';E('certEvidenceExpand').setAttribute('aria-label','Expand viewer');
  if(docked){E('certDock').hidden=false;E('certReviewSplit').classList.add('has-dock');E('certDock').append(evidenceDialog);evidenceDialog.show()}
  else{document.body.append(evidenceDialog);evidenceDialog.showModal()}
 }
 updateEvidenceNavigation();renderFocusEditor();void displayEvidence();
}
async function displayEvidence(){
 const file=evidenceFile,token=++evidenceToken,stage=E('certEvidenceStage');
 stage.replaceChildren();stage.scrollTop=0;stage.scrollLeft=0;
 const pdfFile=isPdf(file);
 for(const id of ['certPagePrev','certPageCount','certPageNext'])E(id).hidden=!pdfFile;
 E('certPagePrev').disabled=true;E('certPageNext').disabled=true;E('certPageCount').textContent='Loading page…';
 const error=()=>{if(token===evidenceToken)stage.textContent='Preview unavailable. Use Open original to inspect this file.'};
 if(!pdfFile){const img=document.createElement('img');img.alt='Original certificate '+file.name;img.onerror=error;img.src=previewAsset(file).url;stage.append(img);return}
 stage.textContent='Loading PDF preview…';
 try{const {canvas,total}=await renderPdfPage(file,evidencePage,1800);if(token!==evidenceToken)return;evidenceTotal=total;canvas.setAttribute('aria-label','Certificate PDF page '+evidencePage);stage.replaceChildren(canvas);E('certPageCount').textContent='Page '+evidencePage+' / '+total;E('certPagePrev').disabled=evidencePage<=1;E('certPageNext').disabled=evidencePage>=total}catch(e){error()}
}
function decorateEvidenceCell(tr,r){
 tr.dataset.rowId=String(r.id);
 const td=tr.cells[1],meta=document.createElement('div'),wrap=document.createElement('div'),actions=document.createElement('div');
 wrap.className='cert-file-row';meta.className='cert-file-meta';actions.className='cert-row-actions';
 const title=td.querySelector('strong'),note=td.querySelector('small');
 if(title){title.title=title.textContent;meta.append(title)}if(note){note.title=note.textContent;meta.append(note)}
 const select=document.createElement('label');select.className='cert-bulk-row';const cb=document.createElement('input');cb.type='checkbox';cb.dataset.bulkId=r.id;cb.setAttribute('aria-label','Select for bulk assignment '+(r.file?.name||'record'));cb.disabled=state.busy||r.done||r.processing||r.organiserPreview;cb.checked=batchSelection.has(r.id);cb.onchange=()=>{if(cb.checked)batchSelection.add(r.id);else batchSelection.delete(r.id);updateBulkControls()};select.append(cb,document.createTextNode('Select'));meta.append(select);
 for(const button of [...td.querySelectorAll('button')])actions.append(button);
 meta.append(actions);td.replaceChildren();
 if(r.file){
  const thumb=document.createElement('button');thumb.type='button';thumb.className='cert-thumb';thumb.dataset.action='preview';thumb.setAttribute('aria-label','Preview '+r.file.name);thumb.title='Click to enlarge';thumb.innerHTML='<span>'+ (isPdf(r.file)?'PDF':'Image')+'</span>';wrap.append(thumb);td.append(wrap);wrap.append(meta);thumbnailFor(r.file,thumb)
 }else{wrap.append(meta);td.append(wrap)}
}

function render(){document.documentElement.classList.toggle('rrta-certificate-busy',state.busy);const status=E('smartMessage');if(status){status.setAttribute('role','status');status.setAttribute('aria-live','polite')}const filter=E('smartFilter').value,box=E('smartRows');const scroll=box.closest('.smart-preview'),top=scroll.scrollTop,left=scroll.scrollLeft;if(thumbObserver)thumbObserver.disconnect();releaseUnusedPreviews();box.innerHTML='';if(certStage==='review')for(const r of state.rows){if(!reviewMatches(r))continue;const tr=document.createElement('tr');const input=(k,type='text')=>'<input aria-label="'+k+'" data-field="'+k+'" type="'+type+'" value="'+esc(r[k]||'')+'">';
const opts=(items,value,label)=>'<option value="">'+label+'</option>'+items.map(([id,n])=>'<option value="'+esc(id)+'" '+(String(id)===value?'selected':'')+'>'+esc(n)+'</option>').join('');
tr.innerHTML='<td><input type="checkbox" aria-label="Approve certificate" data-field="confirmed" '+(r.confirmed?'checked':'')+' '+(valid(r)?'':'disabled')+'></td><td><button type="button" class="btn secondary small" data-action="preview">View</button>'+(!r.done&&r.file&&!/\.pdf$/i.test(r.file.name)?' <button type="button" class="btn secondary small" data-action="rotate-left" title="Rotate image left 90 degrees" aria-label="Rotate left">↶</button> <button type="button" class="btn secondary small" data-action="rotate-right" title="Rotate image right 90 degrees" aria-label="Rotate right">↷</button>':'')+' <strong>'+esc(r.file?.name||'Spreadsheet row')+'</strong><small>'+esc(r.note||'')+'</small><button type="button" class="btn secondary small" data-action="text">Read text</button>'+(r.swqrCard?'<button type="button" class="btn secondary small" data-action="swqr-units">Select NRSWA units</button>':'<button type="button" class="btn secondary small" data-action="copy">+ Qualification</button>')+'</td><td><select aria-label="Operative" data-field="person">'+opts(state.people.map(p=>[p.id,personLabel(p)]),r.person,'Select person')+'</select></td><td><select aria-label="Qualification" data-field="qual">'+opts(state.catalog.map(q=>[q.id,qLabel(q)]),r.qual,'Select qualification')+'</select><button type="button" class="btn secondary small" data-action="newqual">+ New / additional</button>'+(r.suggestions?.length>1?'<small>Multiple possible qualifications: '+esc(r.suggestions.map(id=>qLabel(state.catalog.find(q=>String(q.id)===id)||{})).join('; '))+'</small>':'')+'</td><td>'+input('awarding')+'</td><td>'+((r.nops||r.qual===nopsOption.id)?'<small>NOPS User ID</small>'+input('number')+'<small>Card ID (optional)</small>'+input('nopsCard'):input('number'))+'</td><td>'+input('issue','date')+'</td><td>'+input('expiry','date')+'<select aria-label="Calculate issue or expiry date" data-field="expiryPeriod" title="Choose a validity period only after verifying the qualification requirements" style="margin-top:4px;font-size:11px;min-width:0;padding:4px"><option value="" '+(!r.noExpiry&&!r.expiryDerived&&!r.issueDerived?'selected':'')+'>Calculate dates…</option>'+[1,2,3,4,5].map(y=>'<option value="'+y+'" '+(r.expiryDerived===y?'selected':'')+' '+(!r.issue?'disabled':'')+'>+ '+y+' year'+(y===1?'':'s')+'</option>').join('')+[-1,-2,-3,-4,-5].map(y=>'<option value="'+y+'" '+(r.issueDerived===y?'selected':'')+' '+(!r.expiry?'disabled':'')+'>− '+Math.abs(y)+' year'+(y===-1?'':'s')+'</option>').join('')+'<option value="none" '+(r.noExpiry?'selected':'')+'>No expiry</option></select>'+'</td><td class="'+(r.done?'ok':duplicate(r)?'bad':valid(r)?'ok':'warn')+'">'+esc(r.done?(r.validitySaved?'⚠ Saved for validity check':r.identicalEvidence?'Identical evidence skipped':r.additionalSaved?'Evidence added':'Imported'):r.error|| (duplicate(r)?'Duplicate':valid(r)?r.confirmed?'Approved':evidenceMatch(r)?(shouldPromoteCard(r,evidenceMatch(r))?'Make SWQR card primary':'Add supporting evidence'):'Review & approve':ambiguousEvidence(r)?'Conflicting existing record — review manually':'Needs details'))+( !r.done&&additionalMatch(r)?'<button type="button" class="btn secondary small" data-action="additional" title="Attach to existing accreditation; identical files are skipped">+ Add evidence</button>':'')+'<button type="button" class="btn secondary small" data-action="remove">Remove</button>'+(!r.done&&state.privateAccess&&!r.personal&&!r.nops&&r.qual!==licenceOption.id&&r.qual!==nopsOption.id&&!valid(r)&&!additionalMatch(r)?'<button type="button" class="btn secondary small" style="color:#925600;border-color:#e6b94c" data-action="validity">⚠ Check validity</button>':'')+'</td>';
decorateEvidenceCell(tr,r);const statusCell=tr.cells[8],statusText=[...statusCell.childNodes].find(n=>n.nodeType===3);if(statusText){const [kind,label]=rowStatus(r),badge=document.createElement('span');badge.className='cert-status '+kind;badge.textContent=label;badge.title=statusText.textContent;statusText.replaceWith(badge)}for(const b of tr.querySelectorAll('[data-action]')){if(b.classList.contains('cert-thumb'))continue;const icon=actionIcons[b.dataset.action];if(icon)iconAction(b,...icon)}tr.querySelectorAll('[data-field]').forEach(el=>{el.disabled=el.disabled||state.busy||r.done;el.onchange=()=>{const k=el.dataset.field;if(k==='expiryPeriod'){const v=el.value;if(v==='none'){r.noExpiry=true;r.expiry='';r.expiryDerived=null;r.issueDerived=null}else if(/^[1-5]$/.test(v)&&r.issue){r.noExpiry=false;r.issueDerived=null;r.expiryDerived=Number(v);r.expiry=addYears(r.issue,r.expiryDerived)}else if(/^-[1-5]$/.test(v)&&r.expiry){r.noExpiry=false;r.expiryDerived=null;r.issueDerived=Number(v);r.issue=addYears(r.expiry,r.issueDerived)}else{if(r.expiryDerived)r.expiry='';if(r.issueDerived)r.issue='';r.noExpiry=false;r.expiryDerived=null;r.issueDerived=null}r.confirmed=false;r.error='';render();return}if(k==='qual'&&r.nops&&el.value!==nopsOption.id){render();return}if(k==='qual'&&r.personal&&el.value!==licenceOption.id){render();return}r[k]=el.type==='checkbox'?el.checked:el.value;if(k!=='confirmed'){r.confirmed=false;r.error='';if(k==='expiry'){r.expiryDerived=null;r.noExpiry=false;if(r.issueDerived){r.issue=r.expiry?addYears(r.expiry,r.issueDerived):'';if(!r.expiry)r.issueDerived=null}}if(k==='issue'){r.issueDerived=null;if(r.expiryDerived){r.expiry=r.issue?addYears(r.issue,r.expiryDerived):'';if(!r.issue)r.expiryDerived=null}}if(k==='noExpiry'&&r.noExpiry){r.expiry='';r.expiryDerived=null}}render()}});
tr.querySelectorAll('[data-action]').forEach(b=>{b.disabled=b.dataset.action==='preview'?!r.file:b.dataset.action==='text'?false:state.busy||(['additional','validity'].includes(b.dataset.action)&&duplicateBatchRecord(r))||(r.done&&['remove','copy','newqual','swqr-units'].includes(b.dataset.action));b.onclick=()=>{const a=b.dataset.action;if(r.organiserPreview&&['additional','validity','newqual'].includes(a)){alert('Preview only: database changes are disabled.');return;}if(a==='rotate-left'||a==='rotate-right'){void manualRotateCertificate(r,a==='rotate-left'?270:90);return}if(a==='swqr-units'){editSwqrUnits(r);return}if(a==='additional'){void addAdditionalEvidence(r);return}if(a==='validity'){void saveValidityCheck(r);return}if((r.personal||r.nops)&&['newqual','copy'].includes(a))return;if(a==='newqual'){void addQualification(r);return}if(a==='remove'){state.rows=state.rows.filter(x=>x!==r);render()}if(a==='copy'){state.rows.splice(state.rows.indexOf(r)+1,0,{...r,id:++seq,qual:'',confirmed:false,done:false,error:''});render()}if(a==='preview'&&r.file){openEvidence(r)}if(a==='text'){E('smartText').textContent=r.text||'No extracted text.';E('smartTextDialog').showModal()}}});box.append(tr)}
scroll.scrollTop=top;scroll.scrollLeft=left;renderGallery();updateEvidenceNavigation();if(evidenceDialog?.open&&evidenceRow){const current=state.rows.find(r=>r.id===evidenceRow.id);if(current)evidenceDetails(current)}renderFocusEditor();updateBulkControls();
const eligible=state.rows.filter(valid),master=E('smartApproveAll');if(master){master.disabled=state.busy||!eligible.length;master.checked=eligible.length>0&&eligible.every(r=>r.confirmed);master.indeterminate=eligible.some(r=>r.confirmed)&&!master.checked;master.onchange=()=>{const select=master.checked;if(select&&!confirm('Select all '+eligible.length+' rows that passed automated checks? Confirm you have reviewed the original evidence. Automated checks do not prove authenticity.')){render();return}eligible.forEach(r=>r.confirmed=select);render()}}const approved=state.rows.filter(r=>r.confirmed&&valid(r)).length;const remaining=state.rows.filter(r=>!r.done).length,imported=state.rows.filter(r=>r.done).length;E('smartCount').textContent=remaining+' remaining · '+approved+' approved · '+imported+' imported';if(E('certRemaining'))E('certRemaining').textContent=remaining;if(E('certApproved'))E('certApproved').textContent=approved;if(E('certImported'))E('certImported').textContent=imported;if(E('certEmpty')){E('certEmpty').hidden=!!box.children.length;E('certEmptyTitle').textContent=filter==='imported'?'Nothing imported this session':filter==='duplicates'?'No duplicate certificates':filter==='review'?'No records need review':'No certificates to review';E('certEmptyText').textContent=filter==='imported'?'Imported records will appear here.':filter==='duplicates'?'Duplicate matches will appear here if detected.':filter==='review'?'Records needing attention will appear here.':'Open the certificate reader or choose files above to get started.';}E('smartImport').disabled=state.busy||!approved;E('smartApprove').disabled=state.busy||!state.rows.some(valid);E('smartFiles').disabled=state.busy||!state.ready;E('smartSheet').disabled=state.busy||!state.ready;if(E('organiserOpen'))E('organiserOpen').disabled=state.busy||!state.ready;
}
const zipMax=250*1024*1024,expandedMax=500*1024*1024,entryMax=500;
const accepted=n=>/\.(pdf|jpe?g|png|webp)$/i.test(n);
let zipLibrary;
async function unzip(file,onFile,report){
 if(file.size>zipMax)throw Error('ZIP exceeds 250 MB; split into smaller archives.');
 if(!zipLibrary)zipLibrary=import('https://cdn.jsdelivr.net/npm/@zip.js/zip.js@2.7.57/+esm').catch(e=>{zipLibrary=null;throw e});
 const {ZipReader,BlobReader,BlobWriter}=await zipLibrary;
 const reader=new ZipReader(new BlobReader(file),{useWebWorkers:false});
 try{
 const entries=await reader.getEntries();if(entries.length>5000)throw Error('Archive has too many entries; split it into smaller ZIPs.');
 const candidates=entries.filter(e=>!e.directory&&!e.filename.split('/').some(p=>p==='__MACOSX'||p.startsWith('.'))&&accepted(e.filename));
 report.skipped+=entries.filter(e=>!e.directory).length-candidates.length;
 if(candidates.length>entryMax)throw Error('ZIP contains over 500 certificates; split it into smaller archives.');
 let total=0;
 for(const e of candidates){if(!Number.isSafeInteger(e.uncompressedSize)||e.uncompressedSize<0)throw Error('Archive contains invalid file sizes.');if(e.uncompressedSize<=max)total+=e.uncompressedSize;}
 if(total>expandedMax)throw Error('Extracted certificates exceed 500 MB; split this ZIP.');
 for(let i=0;i<candidates.length;i++){
 const e=candidates[i];E('smartMessage').textContent='Extracting '+(i+1)+' / '+candidates.length+' from '+file.name;
 if(e.encrypted||e.uncompressedSize>max){report.errors.push(e.filename+' — '+(e.encrypted?'password protected':'over 20 MB'));continue}
 try{
 const blob=await e.getData(new BlobWriter(),{checkSignature:true,onprogress:loaded=>{if(loaded>max)throw Error('Extracted file exceeds size limit')}});
 if(blob.size>max)throw Error('Extracted file exceeds 20 MB');
 const name=e.filename.split(/[\\/]/).pop();if(!name)throw Error('Invalid filename');
 await onFile(new File([blob],name,{type:/\.pdf$/i.test(name)?'application/pdf':/\.png$/i.test(name)?'image/png':/\.webp$/i.test(name)?'image/webp':'image/jpeg'}),file.name+' / '+e.filename);
 }catch(err){report.errors.push(e.filename+' — '+(err.message||'Extraction failed'))}
 }
 }finally{await reader.close()}
}
async function addFiles(list){
 if(state.busy||!state.ready)return;setCertificateStage('gallery',false);state.busy=true;render();
 const report={added:0,skipped:0,errors:[]};const swqrCards=[];
 async function process(f,source=''){
 if(!accepted(f.name)||f.size>max){report.errors.push(f.name+' — unsupported format or over 20 MB');return}
 await fingerprintFile(f);const r={id:++seq,file:f,text:'',confirmed:false,done:false,error:'',noExpiry:false,processing:true};state.rows.push(r);report.added++;
 E('smartMessage').textContent='Reading certificate '+report.added+': '+f.name;render();
 try{const result=await read(f);r.processing=false;if(result.file){const hash=batchHashes.get(f);f=result.file;r.file=f;if(hash)batchHashes.set(f,hash)}const npors=nporsRegisterRows(result.text);if(npors){if(npors.length){state.rows=state.rows.filter(x=>x!==r);report.added--;for(const unit of npors){state.rows.push({...r,...result,...unit,id:++seq});report.added++}}else{Object.assign(r,result,{qual:'',suggestions:[],awarding:'NPORS',note:'NPORS register detected; category could not be matched. Review manually.'})}render();return}if(isNops(result.text,f.name)){Object.assign(r,result,nopsFields(result.text));r.nops=true;render();return}if(isDrivingLicence(result.text,f.name)){Object.assign(r,result,licenceFields(result.text));r.personal=true;render();return}if(isStreetworksCertificate(result.text)){const units=streetworksCertificateRows(result.text);if(units.length){state.rows=state.rows.filter(x=>x!==r);report.added--;for(const unit of units){state.rows.push({...r,...result,...unit,id:++seq});report.added++}render();return}}if(isSwqr(result.text)||(/\b(?:NRSWA|SWQR)\b/i.test(f.name)&&/\b(?:F|B|FRONT|BACK)\b/i.test(f.name)&&!isStreetworksCertificate(result.text))){state.rows=state.rows.filter(x=>x!==r);report.added--;swqrCards.push({...r,...result});return}Object.assign(r,extract(result.text),result);r.note=[source,r.note].filter(Boolean).join(' · ');applyOpenreachFields(r);applySmartAwardExpiry(r)}
 catch(e){r.processing=false;Object.assign(r,extract(''),{note:[source,'Reading failed; enter details manually.'].filter(Boolean).join(' · ')});if(isNops('',f.name)){Object.assign(r,nopsFields(''));r.nops=true}else if(isDrivingLicence('',f.name)){Object.assign(r,licenceFields(''));r.personal=true}}
 render();
 }
 try{for(const f of list){try{if(/\.zip$/i.test(f.name))await unzip(f,process,report);else await process(f)}catch(e){report.errors.push(f.name+' — '+(e.message||'Unable to extract ZIP'))}}await expandSwqr(swqrCards,report);for(const r of state.rows)await fingerprintFile(r.file)}
 finally{if(worker){try{await worker.terminate()}catch{}worker=null}state.busy=false;
 E('smartMessage').textContent=report.added+' accreditation rows added · '+report.skipped+' unsupported/hidden ZIP entries skipped · '+report.errors.length+' files could not be processed. Check suggested details before approving.';
 const box=E('smartArchiveErrors');if(box){box.hidden=!report.errors.length;box.textContent=report.errors.join('\n')}render()}
}
async function init(){const perm=await db.rpc('is_trainer');if(perm.error||perm.data!==true)throw Error('Academy access required.');const [p,c,a,co]=await Promise.all([db.from('people').select('id,profile_id,full_name,forename,surname,email,employee_number,learner_reference,default_company_id,person_type').eq('status','active').order('full_name'),db.from('accreditation_catalog').select('id,module_code,description,source,active').eq('active',true).order('module_code'),db.from('accreditations').select('id,person_id,learner_id,accreditation_catalog_id,accreditation_name,certificate_number,issue_date,expiry_date,certificate_url,supporting_documents,awarding_body,superseded_by').is('archived_at',null).order('id').range(0,999),db.from('external_customers').select('id,company_name,is_internal_rrt,is_rrt_subcontractor')]);for(const x of [p,c,a,co])if(x.error)throw x.error;const companies=new Map(co.data.filter(x=>x.is_internal_rrt||x.is_rrt_subcontractor).map(x=>[x.id,x.company_name]));state.people=p.data.filter(x=>x.person_type!=='external'&&companies.has(x.default_company_id)).map(x=>({...x,company:companies.get(x.default_company_id)}));state.rawCatalog=c.data;state.catalog=window.RRTAQualificationMaster.options(c.data).filter(q=>q.module_code!=='NOPS');state.catalog.unshift(nopsOption);const access=await db.rpc('can_manage_academy');state.privateAccess=!access.error&&access.data===true;if(state.privateAccess)state.catalog.push(licenceOption);state.records=a.data;let offset=a.data.length;while(offset&&offset%1000===0){const r=await db.from('accreditations').select('id,person_id,learner_id,accreditation_catalog_id,accreditation_name,certificate_number,issue_date,expiry_date,certificate_url,supporting_documents,awarding_body,superseded_by').is('archived_at',null).order('id').range(offset,offset+999);if(r.error)throw r.error;state.records.push(...r.data);if(r.data.length<1000)break;offset+=r.data.length}state.ready=true;E('smartMessage').textContent='Ready to select certificates.';render()}
async function importRows(){if(state.busy)return;const selected=state.rows.filter(r=>r.confirmed&&valid(r));if(!selected.length||!confirm('Import '+selected.length+' approved accreditation records?'))return;state.busy=true;render();const paths=new WeakMap();try{for(const r of selected){if(!valid(r)){r.confirmed=false;continue}const p=state.people.find(x=>x.id===r.person),q=state.catalog.find(x=>String(x.id)===r.qual);let path=null,uploaded=false;try{E('smartMessage').textContent='Importing '+p.full_name+' — '+q.module_code;if(r.nops||q.registration){await saveNops(r,p);r.done=true;r.confirmed=false;render();continue}if(r.personal||q.personal){await saveLicence(r,p);r.done=true;r.confirmed=false;render();continue}if(r.file){path=paths.get(r.file)?.get(p.id);if(!path){path=(p.profile_id||p.id)+'/accreditations/'+crypto.randomUUID()+'-'+r.file.name.replace(/[^a-zA-Z0-9._-]/g,'_');const up=await db.storage.from('learner-documents').upload(path,r.file,{upsert:false});if(up.error)throw up.error;uploaded=true}}const today=new Date().toISOString().slice(0,10),days=r.expiry?(Date.parse(r.expiry)-Date.parse(today))/86400000:null;const payload={person_id:p.id,learner_id:p.profile_id||null,accreditation_catalog_id:q.catalogId??null,accreditation_name:q.entry?window.RRTAQualificationMaster.evidenceName(q,r.text):q.module_code,awarding_body:r.awarding||null,certificate_number:r.number||null,issue_date:r.issue,expiry_date:r.noExpiry?null:r.expiry,certificate_url:path,status:days===null?'current':days<0?'expired':days<=90?'expiring':'current'};const existing=evidenceMatch(r);if(existing){if(!path)throw Error('Supporting evidence file missing');if(shouldPromoteCard(r,existing)){
const previous=existing.certificate_url;const originalDocs=existing.supporting_documents||[];const docs=[...originalDocs];if(previous&&!docs.some(d=>d.path===previous))docs.push({path:previous,kind:'Certificate',name:previous.split('/').pop(),certificate_number:existing.certificate_number,awarding_body:existing.awarding_body,issue_date:existing.issue_date,expiry_date:existing.expiry_date});
let update=db.from('accreditations').update({certificate_url:path,awarding_body:'SWQR',certificate_number:r.number||null,supporting_documents:docs}).eq('id',existing.id).is('archived_at',null).eq('supporting_documents',JSON.stringify(originalDocs));update=previous?update.eq('certificate_url',previous):update.is('certificate_url',null);const result=await update.select('id').single();if(result.error)throw Error('Could not promote card; existing evidence retained. '+result.error.message);Object.assign(existing,{certificate_url:path,awarding_body:'SWQR',certificate_number:r.number||null,supporting_documents:docs});
}else{const res=await db.rpc('append_accreditation_document',{p_id:existing.id,p_path:path,p_kind:r.streetworksCertificate?'Certificate':'Additional evidence',p_name:r.file.name});if(res.error)throw res.error;existing.supporting_documents=[...(existing.supporting_documents||[]),{path,name:r.file.name,kind:r.streetworksCertificate?'Certificate':'Additional evidence'}]}}else{const res=await db.from('accreditations').insert(payload).select('id').single();if(res.error)throw res.error;state.records.push({...payload,id:res.data.id})}if(path&&r.file){if(!paths.has(r.file))paths.set(r.file,new Map());paths.get(r.file).set(p.id,path)}r.done=true;r.confirmed=false}catch(e){if(uploaded&&path)await db.storage.from('learner-documents').remove([path]);r.error=e.message||'Import failed';r.confirmed=false}render()}}finally{state.busy=false;E('smartFilter').value='all';E('smartMessage').textContent=selected.filter(r=>r.done).length+' imported successfully · '+selected.filter(r=>!r.done).length+' not imported. Remaining certificates are shown below; choose Imported to view completed rows.';render()}}
E('smartFiles').onchange=e=>{addFiles([...e.target.files]);e.target.value=''};E('smartDrop').ondragover=e=>e.preventDefault();E('smartDrop').ondrop=e=>{e.preventDefault();addFiles([...e.dataTransfer.files])};E('smartFilter').onchange=()=>{batchSelection.clear();closeEvidence();E('smartRows').closest('.smart-preview').scrollTop=0;render()};E('smartImport').onclick=importRows;E('smartApprove').onclick=()=>{if(!confirm('Approve all complete, non-duplicate rows? Only do this after checking the details against the certificates.'))return;state.rows.forEach(r=>{if(valid(r))r.confirmed=true});render()};E('smartTextClose').onclick=()=>E('smartTextDialog').close();
E('smartSheet').onclick=()=>{E('smartMessage').textContent='Use the Spreadsheet Upload tab for spreadsheet imports.'};
// Advanced browser-local organiser. Evidence transfer is staged only; the existing
// trainer check, explicit ID selection, duplicate checks, and import approval remain in charge.
let organiserDialog,organiserFrame,organiserSession;
E('organiserOpen').onclick=()=>{
 if(!state.ready||state.busy)return;
 if(!organiserDialog){
  organiserSession=crypto.randomUUID();
  organiserDialog=document.createElement('dialog');organiserDialog.className='cert-reader-dialog';organiserDialog.setAttribute('aria-label','Certificate and card reader');organiserDialog.style.cssText='width:98vw;max-width:98vw;height:96vh;max-height:96vh;padding:0;border:1px solid #aeb8c2;border-radius:10px;overflow:hidden;background:white';
  const toolbar=document.createElement('div');toolbar.className='cert-reader-toolbar';toolbar.style.cssText='height:44px;display:flex;align-items:center;justify-content:space-between;padding:6px 12px;background:#20252b;color:white';
  const label=document.createElement('strong');label.textContent='RRTA  /  Certificate uploads';
  const close=document.createElement('button');close.type='button';close.className='btn secondary small';close.textContent='Return to bulk upload';close.onclick=()=>organiserDialog.close();toolbar.append(label,close);
  organiserFrame=document.createElement('iframe');organiserFrame.title='Certificate preparation and review';organiserFrame.style.cssText='display:block;width:100%;height:calc(100% - 44px);border:none';organiserFrame.src='certificate-organiser/index.html#'+organiserSession;
  organiserDialog.append(toolbar,organiserFrame);document.body.append(organiserDialog);
 }
 organiserDialog.showModal();
};
window.addEventListener('message',async e=>{
 if(e.origin!==location.origin||!organiserFrame||e.source!==organiserFrame.contentWindow||e.data?.type!=='rrta-organiser-stage'||e.data.session!==organiserSession)return;
 const respond=message=>e.source.postMessage({type:'rrta-organiser-result',session:organiserSession,message},location.origin);
 if(!state.ready||state.busy||!organiserDialog.open){respond('The RRTA queue is unavailable. Please try again.');return;}
 try{
  const result=window.RRTAOrganiserBridge.stage(e.data.records,{session:organiserSession,existing:state.rows,people:state.people,matchQual,swqrQual,host:location.hostname,addYears});
  state.busy=true;try{for(const r of result.rows)await fingerprintFile(r.file)}finally{state.busy=false}state.rows.push(...result.rows.map(r=>({...r,id:++seq})));
  E('smartFilter').value='all';if(result.rows.length)setCertificateStage('review');else render();
  const message=result.rows.length+' rows staged · '+result.skipped+' previously staged documents · '+result.errors.length+' issues. '+(result.errors.join(' ').slice(0,1000));
  respond(message);E('smartMessage').textContent=message+' Select the correct operative and qualification, then approve. No records have been imported.';
  if(result.rows.length)organiserDialog.close();
 }catch(err){respond('Could not stage records: '+err.message);}
});
init().then(refreshBulkPeople).catch(e=>{E('smartMessage').textContent=e.message;render()});
})();

