/* Private supplier certificates for the existing profile, independent of legacy evidence. */
(function(){
 const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
 const cleanDate=v=>v&&/^\d{4}-\d{2}-\d{2}$/.test(v)?v.split('-').reverse().join('/'):'—';
 const make=(tag,value)=>{const n=document.createElement(tag);if(value)n.textContent=value;return n};
 async function request(db,action,body){
  const {data}=await db.auth.getSession();if(!data?.session?.access_token)throw Error('Sign in required');
  const r=await fetch('/api/scorm/learner/'+action,{method:'POST',headers:{Authorization:'Bearer '+data.session.access_token,'Content-Type':'application/json'},body:JSON.stringify(body),cache:'no-store'});
  if(r.status===404)return null;if(!r.ok)throw Error('Certificates unavailable');return r.json();
 }
 function mount({db,profileId}){
  const panel=document.getElementById('scormProfileCertificates');if(!panel||!db)return;
  const self=panel.dataset.self==='true';if(!self&&!uuid.test(profileId||''))return;
  const key=self?'self':profileId;if(panel.dataset.loaded===key)return;
  panel.dataset.loaded=key;panel.hidden=true;panel.replaceChildren();
  const body=self?{}:{profile_id:profileId};
  let next=0;
  async function load(){
   try{
    const result=await request(db,'certificate-list',{...body,offset:next});
    if(panel.dataset.loaded!==key||!result)return;
    if(next===0){panel.append(make('h2','Online learning certificates'));if(!result.certificates.length)panel.append(make('p','No verified online learning certificates yet.'))}
    for(const c of result.certificates){
     const row=make('div');row.style.cssText='padding:12px 0;border-bottom:1px solid #d9dfe6;display:flex;flex-wrap:wrap;gap:12px;align-items:center;justify-content:space-between';
     const words=make('div');words.append(make('strong',c.title||'Online learning certificate'),make('p','Certificate '+(c.certificate_number||'—')+' · Issued '+cleanDate(c.issue_date)+' · Expiry '+cleanDate(c.expiry_date)));
     const button=make('button','Open original PDF');button.type='button';button.className='btn';const status=make('p');status.setAttribute('role','status');
     button.onclick=async()=>{button.disabled=true;status.textContent='';const popup=window.open('about:blank','_blank');if(popup)popup.opener=null;
      try{const d=await request(db,'certificate-open',{...body,attempt_id:c.attempt_id});if(!d)throw Error();const u=new URL(d.url);if(u.origin!=='https://qgbpotjqggeodxqcwkgj.supabase.co'||!u.pathname.startsWith('/storage/v1/object/sign/rrta-scorm-certificates/scorm/'))throw Error();if(popup)popup.location.replace(u.href);else location.assign(u.href);}
      catch(_){if(popup)popup.close();status.textContent='Unable to open this certificate. Please try again.'}finally{button.disabled=false}};
     row.append(words,button,status);panel.append(row);
    }
    next=result.next_offset;panel.hidden=false;if(next!==null){const more=make('button','Load more certificates');more.type='button';more.onclick=()=>{more.remove();load()};panel.append(more)}
   }catch(_){panel.dataset.loaded='';panel.hidden=false;panel.replaceChildren(make('p','Online learning certificates are currently unavailable.'));const retry=make('button','Retry');retry.type='button';retry.onclick=()=>mount({db,profileId});panel.append(retry)}
  }load();
 }
 window.RRTAProfileCertificates={mount};
 document.addEventListener('DOMContentLoaded',()=>{const panel=document.getElementById('scormProfileCertificates');if(panel?.dataset.self==='true'&&typeof db!=='undefined')mount({db});});
})();
