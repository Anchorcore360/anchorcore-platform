'use strict';
(() => {
 const $=id=>document.getElementById(id);
 const token=new URLSearchParams(location.search).get('t');
 const site='https://qgbpotjqggeodxqcwkgj.supabase.co';
 const anon='eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InFnYnBvdGpxZ2dlb2R4cWN3a2dqIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODg5NDMxMDYsImV4cCI6MjEwNDUxOTEwNn0.h2XT1YQNXQNbPRxTvKvtH7btTpD1_eJpe4iAy8p32c4';
 const escapeHtml=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#039;'}[c]));
 const safeStatus=v=>['valid','expiring','expired'].includes(String(v).toLowerCase())?String(v).toLowerCase():'unknown';
 const statusText=v=>({valid:'Valid',expiring:'Expiring',expired:'Expired',unknown:'Status unavailable'}[safeStatus(v)]);
 const fmt=d=>{if(!d)return 'Not recorded';const date=new Date(String(d).slice(0,10)+'T00:00:00');return Number.isFinite(date.getTime())?date.toLocaleDateString('en-GB',{day:'2-digit',month:'short',year:'numeric'}):'Not recorded';};
 const assetUrl=(type,id)=>{const u=new URL(site+'/functions/v1/verification-asset');u.searchParams.set('token',token||'');u.searchParams.set('type',type);if(id!==undefined&&id!==null&&String(id)!=='')u.searchParams.set('accreditation_id',String(id));return u.toString();};
 const schemeKey=body=>{const name=String(body||'').toLowerCase();return /\b(?:nrswa|street\s*works)\b/.test(name)?'nrswa':name.includes('smart award')?'smart':name.includes('npors')?'npors':name.includes('eusr')?'eusr':name.includes('ipaf')?'ipaf':name.includes('openreach')?'openreach':null;};
 let rows=[],filter='all',loading=false,sequence=0;
 let person=null,checked=null;
 function recordName(a){
   const code=String(a.module_no||'').trim(),module=String(a.module||a.accreditation_name||'').trim();
   if(!module)return code||'Accreditation';
   // Keep the report's full supplied qualification name when the catalogue description is less specific.
   if(code&&code.toLowerCase().includes(module.toLowerCase()))return code;
   if(/^\s*[a-z]+\s*\d+[a-z]?\s*$/i.test(module)&&code.length>module.length)return code;
   return module;
 }
 function canView(a){return a.has_certificate===true&&a.id!=null&&String(a.id).trim()!=='';}
 function row(a){
   const title=recordName(a);
   const code=a.module_no&&String(a.module_no)!==String(title)&&/^[A-Za-z0-9 -]{1,16}$/.test(String(a.module_no))?String(a.module_no):'';
   const status=safeStatus(a.status),name=escapeHtml(title),body=a.awarding_body||'Awarding body not recorded';
   const key=schemeKey(body),logo=key&&window.RRTA_DEFAULT_AWARD_LOGOS?.[key];
   return `<article class="register-row">
     <div class="register-title">${logo?`<img class="register-logo" src="${escapeHtml(logo)}" alt="" loading="lazy">`:''}<div class="register-title-text">${code?`<p class="module-code">${escapeHtml(code)}</p>`:''}<h3 class="record-title">${name}</h3><div class="register-award">${escapeHtml(body)}</div></div></div>
     <span class="register-status status-pill ${status}">${statusText(status)}</span>
     <div class="register-meta"><span>Issued <strong>${fmt(a.issue_date)}</strong></span><span>Expires <strong>${fmt(a.expiry_date)}</strong></span></div>
     ${canView(a)?`<a class="register-link" href="${escapeHtml(assetUrl('certificate',a.id))}" target="_blank" rel="noopener noreferrer" aria-label="View certificate: ${name}">View certificate ↗</a>`:'<span class="register-no-evidence">No evidence available</span>'}
   </article>`;
 }
 function render(){
   const q=$('search').value.trim().toLowerCase();
   const counts={all:rows.length,valid:0,expiring:0,expired:0};
   for(const row of rows){const key=safeStatus(row.status);if(key!=='unknown')counts[key]++;}
   for(const k of Object.keys(counts)){$('count'+k[0].toUpperCase()+k.slice(1)).textContent=counts[k];}
   const visible=rows.filter(a=>(filter==='all'||safeStatus(a.status)===filter)&&[a.module_no,a.module,a.accreditation_name,a.awarding_body].some(v=>String(v||'').toLowerCase().includes(q)));
   $('recordCount').textContent=visible.length+' of '+rows.length+' records';
   $('records').innerHTML=visible.length?visible.map(row).join(''):'<div class="message">No accreditations match this view.</div>';
   for(const btn of $('filters').querySelectorAll('[data-filter]'))btn.setAttribute('aria-pressed',String(btn.dataset.filter===filter));
 }
 function renderPerson(p){
   $('personName').textContent=p.full_name||[p.forename,p.surname].filter(Boolean).join(' ')||'Workforce member';
   $('organisation').textContent=p.organisation||'Employer not recorded';
   $('employeeNo').hidden=!p.employee_number;$('employeeNo').textContent=p.employee_number?'Employee '+p.employee_number:'';
   const status=String(p.account_status||'unknown').toLowerCase();
   const el=$('companyStatus');el.className='company-status'+(status==='active'?' active':status==='unknown'?'':' inactive');el.textContent=status==='unknown'?'Company status not recorded':'Company status: '+status[0].toUpperCase()+status.slice(1);
   const wrap=$('photoWrap');wrap.replaceChildren();
   const fallback=()=>{const span=document.createElement('span');span.className='photo-placeholder';span.textContent='Photo unavailable';wrap.replaceChildren(span);};
   if(p.has_photo){const image=document.createElement('img');image.className='person-photo';image.alt='Workforce member photo';image.referrerPolicy='no-referrer';image.addEventListener('error',fallback,{once:true});image.src=assetUrl('photo');wrap.appendChild(image);}else fallback();
   $('checkedAt').textContent='Checked '+new Date().toLocaleTimeString('en-GB',{hour:'2-digit',minute:'2-digit'});
 }
 async function request(){
   const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),10000);
   try{
     const result=await fetch(site+'/rest/v1/rpc/get_public_learner_verification',{method:'POST',headers:{'Content-Type':'application/json','apikey':anon,'Authorization':'Bearer '+anon},body:JSON.stringify({p_token:token,p_include_expired:true}),cache:'no-store',signal:controller.signal});
     if(!result.ok)throw Error('Verification record unavailable');
     const data=await result.json();if(!data?.learner)throw Error('Verification record unavailable');return data;
   }finally{clearTimeout(timer);}
 }
 async function load(){
   if(loading)return;
   const requestId=++sequence;loading=true;person=null;checked=null;$('verifyApp').hidden=true;$('verifyError').hidden=true;$('loading').hidden=false;rows=[];
   try{
     if(!token)throw Error('This QR verification link is incomplete.');
     const data=await request();if(requestId!==sequence)return;
     person=data.learner;checked=new Date();renderPerson(person);rows=Array.isArray(data.accreditations)?data.accreditations:[];render();$('verifyApp').hidden=false;
   }catch(e){
     if(requestId!==sequence)return;
     $('errorText').textContent=token?'This verification record could not be loaded. Check your connection or ask the Academy for a current QR code.':'This QR verification link is incomplete. Scan a valid RRTA QR code.';
     $('verifyError').hidden=false;
   }finally{if(requestId===sequence){loading=false;$('loading').hidden=true;}}
 }
 if(window.RRPortalAssets?.telecoms)$('verifyBrandLogo').src=window.RRPortalAssets.telecoms;
 $('filters').addEventListener('click',e=>{const b=e.target.closest('button[data-filter]');if(b){filter=b.dataset.filter;render();}});
 $('search').addEventListener('input',render);
 $('refresh').addEventListener('click',load);$('retry').addEventListener('click',load);
 $('downloadPdf').addEventListener('click',async()=>{
   if(!person||loading||!window.RRTARegisterPdf)return;
   const button=$('downloadPdf');button.disabled=true;button.textContent='Preparing…';
   try{
     const report={name:person.full_name||[person.forename,person.surname].filter(Boolean).join(' ')||'Workforce member',employer:person.organisation||'Employer not recorded',employee:person.employee_number||'',checked:checked?.toLocaleString('en-GB')||'',qrUrl:new URL(location.href).origin+'/verify.html?t='+encodeURIComponent(token),rows:rows.map(a=>({title:recordName(a),body:a.awarding_body||'Not recorded',issued:fmt(a.issue_date),expires:fmt(a.expiry_date),status:statusText(a.status),url:canView(a)?assetUrl('certificate',a.id):null,logo:schemeKey(a.awarding_body)}))};
     await window.RRTARegisterPdf.download(report,window.RRPortalAssets?.telecoms,window.RRTA_DEFAULT_AWARD_LOGOS||{});
   }catch(_){alert('The PDF could not be prepared. Please try again.');}
   finally{button.disabled=false;button.textContent='Download PDF';}
 });
 load();
})();
