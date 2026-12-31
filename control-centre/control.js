'use strict';
(() => {
  const $ = id => document.getElementById(id);
  const sections = {overview:'Overview',users:'User management',usage:'Usage & audit',learning:'Learning reports',policies:'Policies',security:'Security',health:'System health',operations:'Operations monitoring',integrations:'API & integrations',ai:'AI security & maintenance',development:'Development'};
  const create = (tag, text, cls) => {const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n;};
  const message=(id,text='',bad=false)=>{$(id).textContent=text;$(id).classList.toggle('error',bad);};
  const date=(v)=>v?new Date(v).toLocaleString('en-GB',{timeZone:'Europe/London'}):'—';
  const day=(d)=>{const p=Object.fromEntries(new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/London',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(d).map(x=>[x.type,x.value]));return p.year+'-'+p.month+'-'+p.day;};
  const now=new Date();let from=day(new Date(now.getTime()-30*86400000)),to=day(now),section='overview',factorId=null,active=false,epoch=0,client=null,filter='',provider='all';
  let signInBusy=false, setupAuthorized=false;
  // An invitation/recovery callback is accepted only for an existing, permitted administrator.
  const callback = new URLSearchParams(window.location.hash.slice(1));
  const callbackType=callback.get('type');
  const setupTokens=['invite','recovery'].includes(callbackType)&&callback.has('access_token')&&callback.has('refresh_token') ? {access_token:callback.get('access_token'),refresh_token:callback.get('refresh_token')} : null;
  if(callback.has('access_token')||callback.has('refresh_token')||callback.has('error')) history.replaceState(null,'',window.location.pathname+window.location.search);
  callback.delete('access_token');callback.delete('refresh_token');
  function failGate(text){setNavExpanded(false);setupAuthorized=false;$('passwordSetup').hidden=true;$('setupPassword').reset();active=false;epoch++;$('workspace').hidden=true;$('output').replaceChildren();$('gate').hidden=false;$('login').hidden=false;$('mfa').hidden=true;$('qr').hidden=true;$('qr').removeAttribute('src');$('secret').hidden=true;$('secret').textContent='';$('verify').reset();$('verify').hidden=true;$('signout').hidden=true;message('gateStatus',text,true);}
  async function signOut(text='Signed out.'){failGate(text);if(client)await client.auth.signOut({scope:'local'}).catch(()=>{});}
  if(!window.supabase?.createClient){failGate('Secure sign-in library could not load. Please reload.');return;}
  // Separate, memory-only admin session: never reuse a workforce login or store admin tokens on the device.
  client=window.supabase.createClient('https://qgbpotjqggeodxqcwkgj.supabase.co','sb_publishable_J1yPM1Hi7INCX2m7rp3PdA_JdQ46FRS',{auth:{persistSession:false,autoRefreshToken:true,detectSessionInUrl:false,storageKey:'rrta-system-control'}});
  async function rpc(name,args={}){const {data,error}=await client.rpc(name,args);if(error)throw error;return data;}
  function clearMfa(){factorId=null;$('qr').hidden=true;$('qr').removeAttribute('src');$('secret').hidden=true;$('secret').textContent='';$('verify').reset();$('verify').hidden=true;$('enrol').hidden=true;}
  async function checkAccess(){
    if(await rpc('rrta_control_entitled')!==true)throw Error('This account is not authorised for the control centre.');
    const {data,error}=await client.auth.mfa.getAuthenticatorAssuranceLevel();if(error)throw error;
    if(data.currentLevel==='aal2'){
      await rpc('rrta_control_log_access');
      active=true;last=Date.now();clearMfa();$('gate').hidden=true;$('workspace').hidden=false;$('signout').hidden=false;await render();return;
    }
    $('login').hidden=true;$('mfa').hidden=false;$('signout').hidden=false;clearMfa();
    const f=await client.auth.mfa.listFactors();if(f.error)throw f.error;
    const verified=f.data.totp.find(x=>x.status==='verified');
    if(verified){factorId=verified.id;$('mfaHelp').textContent='Enter the code from your authenticator app.';$('verify').hidden=false;}
    else{$('mfaHelp').textContent='Set up an authenticator app on your phone. Do not share the setup key.';$('enrol').hidden=false;}
  }
  $('login').addEventListener('submit',async e=>{
    e.preventDefault();if(signInBusy)return;signInBusy=true;last=Date.now();const b=e.target.querySelector('button');b.disabled=true;message('gateStatus','Checking credentials…');
    try{const {email,password}=Object.fromEntries(new FormData(e.target));const r=await client.auth.signInWithPassword({email,password});e.target.reset();if(r.error)throw Error('Sign-in failed. Check your email and password.');await checkAccess();message('gateStatus');}
    catch(err){await signOut(err.message||'Access could not be verified.');}finally{b.disabled=false;signInBusy=false;}
  });
  $('recoverPassword').addEventListener('click',async()=>{
    if(signInBusy)return;const emailField=$('login').elements.email;
    if(!emailField.reportValidity())return;
    signInBusy=true;const b=$('recoverPassword');b.disabled=true;
    message('gateStatus','Requesting password setup email…');
    try{
      // Auth owns email delivery and rate limits. This must not create users or grant membership.
      const {error}=await client.auth.resetPasswordForEmail(emailField.value.trim(),{redirectTo:'https://rrtalearningplatform.netlify.app/control-centre/'});
      if(error?.code==='over_email_send_rate_limit'||error?.code==='over_request_rate_limit'||error?.status===429){message('gateStatus','Email requests are temporarily limited. Please try again later.',true);return;}
      message('gateStatus','If this email is eligible, a password setup link will be sent. Check your inbox and junk folder.');
    }catch{message('gateStatus','Could not contact the sign-in service. Try again later.',true);}
    finally{b.disabled=false;signInBusy=false;}
  });
  $('setupPassword').addEventListener('submit',async e=>{
    e.preventDefault();if(!setupAuthorized||signInBusy)return;
    const {password,confirmPassword}=Object.fromEntries(new FormData(e.target));
    if(password.length<14||password!==confirmPassword){message('gateStatus','Passwords must match and contain at least 14 characters.',true);return;}
    signInBusy=true;const b=e.target.querySelector('button');b.disabled=true;
    try{if(await rpc('rrta_control_entitled')!==true)throw Error('Administrator access is not authorised.');
      const r=await client.auth.updateUser({password});if(r.error)throw r.error;
      e.target.reset();setupAuthorized=false;$('passwordSetup').hidden=true;await checkAccess();message('gateStatus','');
    }catch{await signOut('Password setup could not be completed. Request a new administrator invitation or recovery link.');}
    finally{b.disabled=false;signInBusy=false;}
  });
  $('enrol').addEventListener('click',async()=>{
    $('enrol').disabled=true;try{const r=await client.auth.mfa.enroll({factorType:'totp',friendlyName:'RRTA Control Centre'});if(r.error)throw r.error;factorId=r.data.id;
      const qr=r.data.totp.qr_code;
      if(typeof qr==='string'&&qr.startsWith('data:image/svg+xml')){$('qr').src=qr;$('qr').hidden=false;}
      $('secret').textContent='Manual setup key: '+r.data.totp.secret;$('secret').hidden=false;$('verify').hidden=false;$('enrol').hidden=true;message('gateStatus');
    }catch{message('gateStatus','Authenticator setup failed. Try again or contact the administrator.',true);}finally{$('enrol').disabled=false;}
  });
  $('verify').addEventListener('submit',async e=>{
    e.preventDefault();const b=e.target.querySelector('button');b.disabled=true;
    try{const code=new FormData(e.target).get('code');const r=await client.auth.mfa.challengeAndVerify({factorId,code});e.target.reset();if(r.error)throw r.error;clearMfa();await checkAccess();message('gateStatus');}catch{message('gateStatus','Verification failed. Enter a fresh authenticator code, or sign out and retry.',true);}finally{b.disabled=false;}
  });
  $('signout').onclick=()=>signOut();
  client.auth.onAuthStateChange(event=>{if(event==='SIGNED_OUT'&&active)failGate('Session ended. Sign in again.');});
  // Clear rendered data and admin session after inactivity; server additionally checks AAL and membership on every request.
  let last=Date.now();for(const event of ['pointerdown','keydown'])window.addEventListener(event,()=>{last=Date.now();},{passive:true});
  setInterval(()=>{if((active||!$('signout').hidden)&&Date.now()-last>15*60*1000)void signOut('Session locked after inactivity.');},15000);
  window.addEventListener('pagehide',()=>{$('output').replaceChildren();});
  window.addEventListener('pageshow',e=>{if(e.persisted)void signOut('Sign in again.');});
  // Academy-style icon rail; expansion overlays the content without shifting it.
  function setNavExpanded(expanded){
    $('controlSidebar').classList.toggle('expanded',expanded);
    $('navToggle').setAttribute('aria-expanded',String(expanded));
    $('navToggle').setAttribute('aria-label',expanded?'Collapse navigation':'Expand navigation');
  }
  const sidebar=$('controlSidebar');
  $('navToggle').addEventListener('click',()=>setNavExpanded(!$('controlSidebar').classList.contains('expanded')));
  sidebar.addEventListener('pointerenter',e=>{if(active&&e.pointerType==='mouse')setNavExpanded(true);});
  sidebar.addEventListener('pointerleave',e=>{if(e.pointerType==='mouse')setNavExpanded(false);});
  sidebar.addEventListener('focusin',e=>{if(e.target.matches(':focus-visible')&&e.target!==$('navToggle'))setNavExpanded(true);});
  sidebar.addEventListener('focusout',e=>{if(!sidebar.contains(e.relatedTarget))setNavExpanded(false);});
  document.addEventListener('pointerdown',e=>{if(!sidebar.contains(e.target))setNavExpanded(false);});
  document.addEventListener('keydown',e=>{if(e.key==='Escape'&&sidebar.classList.contains('expanded')){setNavExpanded(false);$('navToggle').focus();}});
  $('nav').addEventListener('click',e=>{const b=e.target.closest('button[data-section]');if(!b||!active)return;section=b.dataset.section;filter='';setNavExpanded(false);render();});
  $('refresh').onclick=()=>render();
  setInterval(()=>{if(active&&['overview','operations'].includes(section)&&!document.hidden)void render();},120000);
  function card(title,body){const c=create('div',undefined,'card');c.append(create('h2',title),create('p',body,'muted'));return c;}
  function table(headers,rows){const w=create('div',undefined,'table-wrap'),t=create('table'),head=create('thead'),hr=create('tr');for(const h of headers)hr.append(create('th',h));head.append(hr);t.append(head);const body=create('tbody');for(const row of rows){const tr=create('tr');for(const v of row){const td=create('td');if(v instanceof Node)td.append(v);else td.textContent=v??'—';tr.append(td);}body.append(tr);}t.append(body);w.append(t);return w;}
  function button(label,fn,cls){const b=create('button',label,cls);b.type='button';b.onclick=fn;return b;}
  function field(label,type,value,fn){const l=create('label',label),i=create('input');i.type=type;i.value=value;i.onchange=()=>fn(i.value);l.append(i);return l;}
  function csvCell(v){let s=String(v??'');if(/^[\s]*[=+@\-]/.test(s)||/^[\r\n\t]/.test(s))s="'"+s;return '"'+s.replaceAll('"','""')+'"';}
  function exportCsv(headers,rows,kind='learning'){const text=[headers,...rows].map(row=>row.map(csvCell).join(',')).join('\r\n');const url=URL.createObjectURL(new Blob([text],{type:'text/csv;charset=utf-8'}));const a=create('a');a.href=url;a.download='rrta-'+kind+'-'+from+'-'+to+'.csv';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
  function link(label,url){const a=create('a',label);a.href=url;a.target='_blank';a.rel='noopener noreferrer';return a;}
  function serviceLinks(){
    const c=create('div',undefined,'card');c.append(create('h2','Connected services and review links'));
    const services=[
      ['Supabase','Database check above; full health, backup and Auth reviews in dashboard.','https://supabase.com/dashboard/project/qgbpotjqggeodxqcwkgj'],
      ['Netlify','Open website deployments. Live deployment status is not polled here.','https://app.netlify.com/projects/rrtalearningplatform/deploys'],
      ['GitHub · desktop','Source and change history.','https://github.com/Anchorcore360/anchorcore-platform'],
      ['GitHub · mobile','Source and change history.','https://github.com/Anchorcore360/rrta-mobile'],
      ['Expo / EAS','Mobile releases and builds; review manually.','https://expo.dev/'],
      ['Resend','Email delivery and domain verification pending; review manually.','https://resend.com/domains'],
      ['App Store Connect','iPhone TestFlight builds; review manually.','https://appstoreconnect.apple.com/']
    ];
    for(const [label,description,url] of services){const row=create('div',undefined,'service-row');const info=create('div');info.append(create('strong',label),create('p',description,'muted'));row.append(info,link('Open dashboard',url));c.append(row);}
    return c;
  }
  const categories=['Security','Mobile','Website','Learning','Infrastructure','Policy'],priorities=['High','Medium','Low'],states=['Planned','In progress','Waiting','Ready to test','Complete'];
  function choice(label,name,values,value){const l=create('label',label),s=create('select');s.name=name;for(const v of values){const o=create('option',v);o.value=v;s.append(o);}s.value=value;l.append(s);return l;}
  function renderWorkItems(out,data,stamp){
    const items=data.items??[],tiles=create('div',undefined,'tiles');
    for(const [label,value] of [['Open in displayed list',items.filter(x=>x.status!=='Complete').length],['Waiting',items.filter(x=>x.status==='Waiting').length],['Ready to test',items.filter(x=>x.status==='Ready to test').length],['Complete',items.filter(x=>x.status==='Complete').length]]){
      const c=create('div',undefined,'card');c.append(create('div',label,'muted'),create('div',value,'metric'));tiles.append(c);}
    const edit=create('div',undefined,'card'),list=create('div'),controls=create('div',undefined,'row');
    const q=field('Search development items','search','',()=>draw()),filter=choice('Status','workState',['All',...states],'All');
    q.querySelector('input').addEventListener('input',draw);filter.querySelector('select').onchange=draw;
    controls.append(q,filter,button('New item',()=>{editor(null);edit.scrollIntoView({behavior:'smooth',block:'nearest'});},'primary'));
    out.append(tiles,controls,create('p','Showing up to 500 of '+data.total+' items. Do not enter workforce personal information, passwords, tokens or secrets. Saving a task does not deploy anything.','muted'),edit,list);
    edit.hidden=true;
    function editor(item){
      edit.hidden=false;const form=create('form'),title=create('label','Title'),input=create('input');input.name='title';input.required=true;input.maxLength=120;input.value=item?.title??'';title.append(input);
      const details=create('label','Description'),ta=create('textarea');ta.name='description';ta.maxLength=2000;ta.value=item?.description??'';details.append(ta);
      const opts=create('div',undefined,'row');opts.append(choice('Category','category',categories,item?.category??'Website'),choice('Priority','priority',priorities,item?.priority??'Medium'),choice('Status','status',states,item?.status??'Planned'));
      const actions=create('div',undefined,'row'),save=create('button','Save item','primary');save.type='submit';actions.append(save,button('Cancel',()=>{edit.hidden=true;edit.replaceChildren();}));
      form.append(title,details,opts,actions);edit.replaceChildren(create('h2',item?'Edit development item':'New development item'),form);
      form.onsubmit=async e=>{e.preventDefault();if(!active||stamp!==epoch||save.disabled)return;save.disabled=true;
        try{const f=Object.fromEntries(new FormData(form));await rpc('rrta_control_save_work_item',{p_id:item?.id??null,p_title:f.title,p_description:f.description,p_category:f.category,p_priority:f.priority,p_status:f.status,p_version:item?.version??0});if(active&&stamp===epoch)await render();}
        catch(err){if(active&&stamp===epoch){if(err.code==='42501')await signOut('Administrator access expired or was revoked.');else message('status','Could not save. Refresh if another administrator changed this item.',true);}}
        finally{save.disabled=false;}
      };input.focus();
    }
    function draw(){
      const query=q.querySelector('input').value.trim().toLowerCase(),state=filter.querySelector('select').value;
      const rows=items.filter(x=>(state==='All'||x.status===state)&&[x.title,x.description,x.category,x.priority].some(v=>String(v).toLowerCase().includes(query)));
      list.replaceChildren();if(!rows.length){list.append(card('No matching items','Change the search or status filter.'));return;}
      for(const x of rows){const c=create('article',undefined,'card work-item'),head=create('div',undefined,'work-head'),info=create('div');info.append(create('h2',x.title),create('p',x.category+' · '+x.priority+' priority · '+x.status,'muted'));head.append(info,button('Edit',()=>{editor(x);edit.scrollIntoView({behavior:'smooth',block:'nearest'});}));c.append(head,create('p',x.description,'work-description'),create('p','Version '+x.version+' · Updated '+date(x.updated_at),'muted'));list.append(c);}
    }draw();
    const c=card('Development tools','Open the existing source repositories and ChatGPT to work on selected items. Use AI security & maintenance for an on-demand review. No automatic deployments.');c.append(link('Open ChatGPT','https://chatgpt.com/'),create('p'),link('Desktop repository','https://github.com/Anchorcore360/anchorcore-platform'),create('p'),link('Mobile repository','https://github.com/Anchorcore360/rrta-mobile'));out.append(c);
  }
  async function renderAi(out,stamp){
    const monitorPanel=card('Scheduled availability checks','Read-only checks run every 15 minutes (UTC) without OpenAI requests. They test public page responses and the Auth endpoint, not real login attempts, full application functionality or complete uptime.');
    const monitorBody=create('div');monitorBody.append(create('p','Checking scheduled monitoring…','muted'));monitorPanel.append(monitorBody);
    const statusPanel=card('Current system checks','These checks use the existing protected database health request, not AI. They do not assess the entire platform.');
    const checks=create('div'),comparison=create('div',undefined,'ai-comparison');
    statusPanel.append(checks,comparison);
    const panel=card('AI-assisted review','Generate prioritised maintenance recommendations from aggregate database counts only. No employee records, credentials or documents are submitted. The assistant cannot modify your systems.');
    const state=create('p','Checking review availability…','muted'),report=create('div',undefined,'ai-result'),history=create('div',undefined,'card');
    const allowance=create('p','Daily review allowance: checking…','ai-allowance');
    const run=button('Run AI review',()=>request('POST'),'primary');run.disabled=true;
    panel.append(allowance,create('p','Four review attempts per UTC day, including unsuccessful attempts. There is no automatic AI monitoring or repair. Scheduled availability checks do not call OpenAI.','muted'),run,state,report);
    history.append(create('h2','Recent AI reviews'),create('p','Loading review history…','muted'));
    out.append(monitorPanel,statusPanel,panel,history);
    const followup=card('Maintenance checklist','These checks need an authorised person to review the linked service. They are not automatically tested by the AI.');
    const tools=[
      ['Supabase security advisor','Review security advisor findings and access policies.','https://supabase.com/dashboard/project/qgbpotjqggeodxqcwkgj/advisors/security'],
      ['Database backups','Confirm retention and the date of the last successful restore test.','https://supabase.com/dashboard/project/qgbpotjqggeodxqcwkgj'],
      ['Netlify deployments','Check the published release, build results and function errors.','https://app.netlify.com/projects/rrtalearningplatform/deploys'],
      ['GitHub source','Review code changes, dependencies and security findings.','https://github.com/Anchorcore360/anchorcore-platform'],
      ['Resend email','Verify sending domain and review failures.','https://resend.com/domains'],
      ['Mobile releases','Check the installed test builds and latest EAS releases.','https://expo.dev/']
    ];
    for(const [label,description,url] of tools){const row=create('div',undefined,'service-row');const info=create('div');info.append(create('strong',label),create('p',description,'muted'));row.append(info,link('Open service',url));followup.append(row);}
    out.append(followup);
    function drawMonitor(m){
      monitorBody.replaceChildren();
      if(m.status==='Unavailable'){monitorBody.append(create('p','Monitoring data unavailable. Check Netlify scheduled function logs.','muted'));return;}
      if(!m.latest){monitorBody.append(create('p','Awaiting first scheduled check. No availability results have been recorded yet.','muted'));return;}
      const state=m.status==='Stale'?'Stale – scheduled check is overdue':m.status==='Review'?'Review – at least one probe needs attention':'Latest sampled checks passed';
      monitorBody.append(create('p',state,'ai-monitor-state '+(m.status==='Pass'?'pass':'review')),create('p','Last sampled '+date(m.latest.checkedAt)+' (UK).','muted'));
      for(const f of m.latest.checks){
        const row=create('div',undefined,'ai-check-row'),info=create('div');
        info.append(create('strong',f.label),create('p',f.detail+' · '+f.durationMs+' ms','muted'));
        row.append(info,create('span',f.status,'ai-check-status '+(f.status==='Pass'?'pass':'review')));monitorBody.append(row);
      }
      const recent=create('details');recent.append(create('summary','Seven-day monitoring summary'),create('p',m.runCount+' of up to '+m.expectedRuns+' scheduled samples recorded; '+m.failedRuns+' sample(s) contained a check needing review. Missing samples are not counted as passes.','muted'),table(['Sample (UK)','Result'],m.history.map(x=>[date(x.checkedAt),x.review?x.review+' check(s) to review':'All sampled checks passed'])));
      monitorBody.append(recent,create('p','Alerts are displayed here only; email alerts and backup, storage and deployment-log monitoring are not enabled.','muted'));
    }
    function draw(dataBody){
      if(dataBody.monitor)drawMonitor(dataBody.monitor);
      if(dataBody.health&&Array.isArray(dataBody.findings)){
        checks.replaceChildren(create('p','Checked '+date(dataBody.checkedAt)+' (UK) · point-in-time snapshot','muted'));
        for(const f of dataBody.findings){
          const row=create('div',undefined,'ai-check-row'),info=create('div');
          info.append(create('strong',f.label),create('p',f.detail,'muted'));
          row.append(info,create('span',f.status,'ai-check-status '+(f.status==='Pass'?'pass':f.status==='Review'?'review':'info')));checks.append(row);
        }
        const old=dataBody.latest?.health;
        comparison.replaceChildren(create('h2','Since last AI review'));
        if(!old)comparison.append(create('p','No previous review to compare.','muted'));
        else{
          const metrics=[['private_table_issues','Table protection flags'],['enabled_admins','Enabled admin memberships'],['pending_password_changes','Pending password changes'],['audit_events_7d','Recorded audit events (rolling 7 days)'],['open_items','Open development items']];
          const rows=metrics.filter(([k])=>Number.isSafeInteger(old[k])&&Number.isSafeInteger(dataBody.health[k])).map(([k,label])=>{const delta=dataBody.health[k]-old[k];return [label,old[k],dataBody.health[k],delta===0?'No change':(delta>0?'+':'')+delta];});
          comparison.append(create('p','Compared with the saved snapshot from '+date(dataBody.latest.checkedAt)+' (UK). Changes are not automatically classed as incidents.','muted'),table(['Metric','Previous','Current','Change'],rows));
        }
      }
      allowance.textContent=Number.isSafeInteger(dataBody.remaining)?dataBody.remaining+' of '+dataBody.dailyLimit+' review attempts remaining today (UTC)':'Daily review allowance unavailable.';
      if(dataBody.latest){
        const x=dataBody.latest;
        report.replaceChildren(create('h2','Latest AI review'),create('p','Generated '+date(x.checkedAt)+' (UK) · '+x.model,'muted'),create('p',x.report,'ai-review-text'));
      }else report.replaceChildren(create('p','No review generated yet.','muted'));
      history.replaceChildren(create('h2','Recent AI reviews'),create('p','Latest successful review for each of the past seven UTC dates.','muted'));
      if(dataBody.storageUnavailable)history.append(create('p','Review history is currently unavailable.','muted'));
      else if(!dataBody.history?.length)history.append(create('p','No recent saved reviews.','muted'));
      else for(const x of dataBody.history){
        const item=create('details',undefined,'ai-history-item');item.append(create('summary',date(x.checkedAt)+' (UK)'),create('p',x.report,'ai-review-text'));history.append(item);
      }
      run.disabled=!dataBody.configured||dataBody.storageUnavailable||dataBody.remaining===null||dataBody.remaining===0;
    }
    async function request(method){
      if(!active||stamp!==epoch)return;
      run.disabled=true;
      state.textContent=method==='POST'?'Running review…':'Checking review availability…';
      try{
        const {data,error}=await client.auth.getSession();if(error||!data.session)throw Error('Please sign in again.');
        const r=await fetch('/api/control-ai-review',{method,headers:{Authorization:'Bearer '+data.session.access_token},cache:'no-store'});
        if(!active||stamp!==epoch)return;
        if(r.status===401||r.status===403){await signOut('Administrator access expired or was revoked.');return;}
        const dataBody=await r.json().catch(()=>({}));
        if(!r.ok)throw Error(dataBody.error||'Review unavailable. Try again later.');
        draw(dataBody);
        state.textContent=dataBody.storageUnavailable?'Review storage or allowance is unavailable. AI requests are paused until it can be checked.':method==='POST'?(dataBody.saved===false||dataBody.historySaved===false?'Review completed, but some history could not be saved.':'Review completed and saved.'):!dataBody.configured?'AI is not configured for this deployment.':dataBody.remaining===0?'Daily review allowance reached.':'Ready for an on-demand review.';
      }catch(err){if(active&&stamp===epoch){state.textContent=(err.message||'Review unavailable.')+' Refresh to check availability again.';run.disabled=true;}}
    }
    await request('GET');
  }
  async function renderInvoices(out,stamp,costs){
    const c=card('Invoice library','Private supplier PDFs · maximum 3 MB. Verified administrator access required. Uploaded documents are not automatically treated as paid charges.');
    const status=create('p','','muted'),list=create('div'),supplier=create('select'),invoiceDate=create('input'),file=create('input');
    supplier.setAttribute('aria-label','Invoice supplier');
    for(const x of [...costs,{id:'other',name:'Other'}]){const o=create('option',x.name);o.value=x.id;supplier.append(o);}
    invoiceDate.type='date';invoiceDate.value=day(new Date());invoiceDate.setAttribute('aria-label','Invoice date');
    file.type='file';file.accept='application/pdf,.pdf';file.setAttribute('aria-label','Invoice PDF');
    const name=id=>costs.find(x=>x.id===id)?.name||'Other';
    const call=async(method,body,id)=>{
      const {data}=await client.auth.getSession();if(!data.session)throw Error('Sign in to manage invoices.');
      const r=await fetch('/api/control-invoices'+(id?'?id='+encodeURIComponent(id):''),{method,headers:{Authorization:'Bearer '+data.session.access_token,...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{}),cache:'no-store'});
      const x=await r.json();if(!r.ok)throw Error(x.error||'Invoice request failed.');return x;
    };
    const refresh=async()=>{const x=await call('GET');if(!active||stamp!==epoch)return;list.replaceChildren(create('p',x.total+' invoice(s) · latest 100','muted'),table(['Supplier','Invoice date','File','Download'],x.records.map(r=>[name(r.supplier),r.date,r.name,button('Download',async()=>{try{const result=await call('GET',null,r.id);if(!active||stamp!==epoch)return;const bytes=Uint8Array.from(atob(result.file),c=>c.charCodeAt(0));const u=URL.createObjectURL(new Blob([bytes],{type:'application/pdf'}));const a=create('a');a.href=u;a.download=result.name;a.click();setTimeout(()=>URL.revokeObjectURL(u),1000);}catch(e){status.textContent=e.message;}})])));};
    const upload=button('Upload PDF',async()=>{upload.disabled=true;try{const f=file.files[0];if(!f||f.size>3*1024*1024)throw Error('Choose a PDF up to 3 MB.');const bits=new Uint8Array(await f.arrayBuffer());let str='';for(let i=0;i<bits.length;i+=8192)str+=String.fromCharCode(...bits.subarray(i,i+8192));await call('POST',{supplier:supplier.value,date:invoiceDate.value,name:f.name,file:btoa(str)});file.value='';status.textContent='Invoice saved.';await refresh();}catch(e){status.textContent=e.message;}finally{upload.disabled=false;}});
    upload.disabled=true;c.append(supplier,invoiceDate,file,upload,status,list);out.append(c);
    try{await refresh();upload.disabled=false;}catch(e){status.textContent=e.message;}
  }
  async function renderIntegrations(out,stamp){
    const {data,error}=await client.auth.getSession();if(error)throw error;
    if(!data.session?.access_token)throw Object.assign(Error('Administrator sign-in required'),{status:401});
    const response=await fetch('/api/control-integrations',{method:'GET',headers:{Authorization:'Bearer '+data.session.access_token},cache:'no-store',redirect:'error'});
    if(!response.ok)throw Object.assign(Error('Connection check unavailable'),{status:response.status});
    const result=await response.json();if(stamp!==epoch||!active)return;
    out.append(create('p','Checked '+date(result.checkedAt)+' · Read-only checks. Refresh to run again. No emails or AI generations are triggered. API keys and billing settings stay in provider dashboards.','muted'));
    const allowed=new Set(['https://supabase.com/dashboard/project/qgbpotjqggeodxqcwkgj','https://app.netlify.com/projects/rrtalearningplatform/deploys','https://platform.openai.com/api-keys','https://resend.com/domains','https://github.com/Anchorcore360/anchorcore-platform','https://github.com/Anchorcore360/rrta-mobile','https://expo.dev/','https://appstoreconnect.apple.com/','https://www.protrainings.uk/login','https://app.staffologyhr.co.uk/portal/','https://www.microsoft365.com/','https://chatgpt.com/','https://supabase.com/pricing','https://www.netlify.com/pricing/','https://expo.dev/pricing','https://developer.apple.com/programs/','https://help.openai.com/en/articles/6950777-what-is-chatgpt-plus','https://platform.openai.com/settings/organization/billing/overview']);
    out.append(create('h2','Service account directory','section-title'),create('p','Confirmed account details only; unconfirmed accounts are labelled. Links open the provider’s own portal; sign in there if required. No passwords or API keys.','muted'));
    out.append(table(['Service','Project / workspace','Account email / username','Access'],(result.accounts||[]).map(x=>[x.name,x.workspace,[x.email||'Email not confirmed',x.username?'Username: '+x.username:null,x.verifiedAt?'Confirmed '+x.verifiedAt:null].filter(Boolean).join(' · '),allowed.has(x.url)?link('Open / sign in',x.url):'—'])));
    out.append(create('h2','Service costs & invoices','section-title'),create('p','Pricing reference as of 31 December 2026. Not live invoices; prices may exclude taxes, credits and overages. No combined total until actual costs are confirmed.','muted'));
    out.append(table(['Service','Cost / budget','Evidence','Notes','Pricing / account'],(result.costs||[]).map(x=>[x.name,x.amount,x.status,x.detail,allowed.has(x.sourceUrl)?link('View pricing / billing',x.sourceUrl):allowed.has(x.url)?link('Open account',x.url):'—'])));
    await renderInvoices(out,stamp,result.costs||[]);
    out.append(create('h2','Connection checks','section-title'));
    out.append(table(['Service','Purpose','Status','Connection check','Manage'],result.services.map(x=>[x.name,x.purpose,create('span',x.status,'ai-check-status '+(x.status==='Verified'?'pass':['Dashboard','Manual check'].includes(x.status)?'info':'review')),x.detail,allowed.has(x.url)?link('Open dashboard',x.url):'—'])));
  }
  async function loadOperations(){
    const {data,error}=await client.auth.getSession();if(error)throw error;
    if(!data.session?.access_token)throw Object.assign(Error('Administrator sign-in required'),{status:401});
    const response=await fetch('/api/control-operations',{method:'GET',headers:{Authorization:'Bearer '+data.session.access_token},cache:'no-store',redirect:'error'});
    if(!response.ok)throw Object.assign(Error('Monitoring unavailable'),{status:response.status});
    return response.json();
  }
  async function renderOperations(out,stamp){
    const result=await loadOperations();if(stamp!==epoch||!active)return;
    const m=result.monitor;
    out.append(card('Operations status: '+(m?.severity??'Unknown'),m?.latest?'Last sample '+date(m.latest.checkedAt)+' (UK). Every 15 minutes; refreshes while this page is open.':'Awaiting a scheduled sample or monitoring data unavailable.'));
    if(m){
      out.append(table(['Service','Scope','Latest status','Check'],m.services.map(x=>[x.label,x.scope,create('span',x.status,'ai-check-status '+(x.status==='Pass'?'pass':'review')),x.detail])));
      out.append(card('Seven-day summary',m.runCount+' of '+m.expectedRuns+' samples recorded · '+m.missingRuns+' missing · '+m.failedRuns+' with concerns. Missing samples are not counted as passes.'));
      out.append(table(['Service','Passed','Review','Unknown'],m.services.map(x=>[x.label,x.pass,x.review,x.unknown])));
      out.append(create('h2','Recent incidents','section-title'));
      out.append(m.incidents.length?table(['Service','Scope','First observed (UK)','Last observed (UK)','Observations','Recovery observed'],m.incidents.map(x=>[x.label,x.scope,date(x.startedAt),date(x.lastSeen),x.observations,x.recoveredAt?date(x.recoveredAt):'Not observed'])):create('p','No incidents in recorded samples.','muted'));
    }
    out.append(create('h2','Releases & backups','section-title'));
    if(result.release){out.append(create('p',result.release.checkedAt?'Hourly check '+date(result.release.checkedAt)+(result.release.stale?' · stale':''):'Waiting for hourly checks. Live deployment comes from this request.','muted'),table(['Service','Status','Detail','Last evidence (UK)'],result.release.services.map(x=>[x.label,create('span',x.status,'ai-check-status '+(x.status==='Verified'?'pass':'review')),x.detail,date(x.at)])));}
    out.append(card('Critical email alerts',result.alert?result.alert.status+(result.alert.lastAttempt?' · '+date(result.alert.lastAttempt):''):'Awaiting hourly alert check. Email requires explicit opt-in. Push notifications are not enabled.'));
    const u=result.usage,h=result.health;
    out.append(card('Live database & sign-in summary',h?'Database: '+(h.database??'Unknown')+' · private table flags: '+(h.private_table_issues??'—'):'Protected database summary unavailable.'));
    if(u)out.append(table(['Accounts','Login enabled','Signed in · 30 days','Control Centre events'],[[u.accounts??'—',u.login_enabled??'—',u.signed_in_30d??'—',u.audit_events??'—']]));
    out.append(create('p','Sign-ins are aggregate latest-account activity, not every login, device or failed attempt. Provider-wide status is not proof of RRTA availability. Critical means two consecutive RRTA probe failures. Operations alerts also appear on Overview. Email is opt-in and limited to one critical attempt per UTC day; push is not enabled.','muted'),serviceLinks());
  }
  async function render(){
    if(!active)return;const stamp=++epoch;const page=section;const out=$('output');out.replaceChildren();$('title').textContent=sections[page];document.querySelectorAll('#nav button').forEach(b=>{if(b.dataset.section===page)b.setAttribute('aria-current','page');else b.removeAttribute('aria-current');});message('status','Loading…');
    try{
      if(page==='ai'){
        await renderAi(out,stamp);
      }else if(page==='operations'){
        await renderOperations(out,stamp);
      }else if(page==='integrations'){
        await renderIntegrations(out,stamp);
      }else if(page==='health'){
        const data=await rpc('rrta_control_system_health');if(stamp!==epoch||!active)return;
        const tiles=create('div',undefined,'tiles');
        for(const [label,value] of [['Database',data.database],['Private table checks',data.private_table_issues===0?'Pass':data.private_table_issues+' to review'],['Admin memberships enabled',data.enabled_admins],['Password changes pending',data.pending_password_changes],['Admin audit events · 7 days',data.audit_events_7d],['Open development items',data.open_items]]){
          const c=create('div',undefined,'card');c.append(create('div',label,'muted'),create('div',value,'metric'));tiles.append(c);}
        out.append(create('p','Checked '+date(data.checked_at)+' (UK). This is a point-in-time database check of '+data.private_tables+' Control Centre tables, not full uptime or security monitoring.','muted'),tiles,serviceLinks());
      }else if(page==='development'){
        const data=await rpc('rrta_control_work_items');if(stamp!==epoch||!active)return;
        renderWorkItems(out,data,stamp);
      }else if(page==='security'){
        await rpc('rrta_control_system_health');if(stamp!==epoch||!active)return;
        out.append(card('Administrator protection','Separate administrator membership, verified email, authenticator verification and an active session are required for each protected request.'),card('Security review','Security checks are not a certification. Database access reviews, session revocation and incident response should be verified before production rollout.'),card('Usage visibility','The usage view combines existing audit records, latest account sign-ins, recorded learning milestones and control centre actions. It does not capture every login or routine app screens.'));
        const c=card('Security tools','Review findings and logs using your authorised Supabase account.');c.append(link('Security advisor','https://supabase.com/dashboard/project/qgbpotjqggeodxqcwkgj/advisors/security'));out.append(c);
      } else {
        const args={p_section:page};if(page==='learning'||page==='usage'){args.p_from=from;args.p_to=to;}
        const data=await (page==='users'?rpc('rrta_control_account_review'):rpc('rrta_control_read',args));if(stamp!==epoch||!active)return;
        if(page==='overview'){const tiles=create('div',undefined,'tiles');for(const [key,label] of [['accounts','Sign-in accounts'],['login_enabled','Login switch enabled'],['signed_in_30d','Accounts signed in · 30 days'],['learning_assignments','Non-test assignments'],['audit_events','Control centre events'],['existing_audit_events','Existing audit events'],['policy_drafts','Policy drafts']]){const c=create('div',undefined,'card');c.append(create('div',label,'muted'),create('div',data[key]??'—','metric'));tiles.append(c);}out.append(tiles);const alert=card('Operations monitoring','Checking latest status…');out.prepend(alert);const open=button('Open monitoring',()=>{section='operations';render();});alert.append(open);loadOperations().then(o=>{if(active&&stamp===epoch){alert.querySelector('p').textContent='Status: '+(o.monitor?.severity??'Unknown')+' · '+(o.monitor?.latest?date(o.monitor.latest.checkedAt):'Awaiting sample');}}).catch(()=>{if(active&&stamp===epoch)alert.querySelector('p').textContent='Monitoring data unavailable.';});}
        if(page==='users'){
          const accounts=data.accounts,unlinked=data.unlinked;
          const tiles=create('div',undefined,'tiles');
          for(const [label,n] of [['Linked logins',data.account_total],['People without linked sign-in',data.unlinked_total],['Password change pending',accounts.filter(u=>u.must_change_password).length],['Email needs review',accounts.filter(u=>!u.email_matches||!u.email_confirmed).length]]){
            const c=create('div',undefined,'card');c.append(create('div',label,'muted'),create('div',n,'metric'));tiles.append(c);
          }
          const search=field('Search name, email, company or role','search',filter,v=>{filter=v;draw();});
          const i=search.querySelector('input');i.addEventListener('input',()=>{filter=i.value;draw();});
          const l=create('label','Account filter'),select=create('select');
          for(const [v,t] of [['all','All linked accounts'],['manager','Managers'],['password','Password change pending'],['email','Email needs review'],['disabled','Login disabled'],['unlinked','People without linked sign-in']]){
            const o=create('option',t);o.value=v;select.append(o);
          }
          l.append(select);select.onchange=draw;
          const controls=create('div',undefined,'row');controls.append(search,l);
          const list=create('div');
          out.append(tiles,controls,create('p','Existing password-change flags are shown for review. Passwords are never visible. Creating logins and issuing temporary passwords from the control centre is not enabled yet. The existing portal switch does not revoke authentication tokens.','muted'),list);
          function draw(){
            const q=filter.trim().toLowerCase(),match=vals=>vals.some(v=>String(v??'').toLowerCase().includes(q));
            if(select.value==='unlinked'){
              const rows=unlinked.filter(u=>match([u.full_name,u.organisation,u.status]));
              list.replaceChildren(create('h2','People without a linked sign-in'),create('p','Check for an existing login under another record before creating one. These people have no linked Auth account; this is not proof they have never registered.','muted'),create('p',rows.length+' of '+data.unlinked_total+' matching records shown','muted'),table(['Name','Company','Workforce status','Email on record'],rows.map(u=>[u.full_name,u.organisation,u.status,u.has_contact_email?'Yes':'No'])));
              return;
            }
            const rows=accounts.filter(u=>{
              if(!match([u.full_name,u.email,u.login_email,u.access_role,u.organisation,u.worker_type]))return false;
              return select.value==='all'||select.value==='manager'&&String(u.access_role??'').includes('manager')||select.value==='password'&&u.must_change_password||select.value==='email'&&(!u.email_matches||!u.email_confirmed)||select.value==='disabled'&&(u.login_enabled===false||u.auth_blocked);
            });
            list.replaceChildren(create('p',rows.length+' of '+data.account_total+' matching accounts shown','muted'),table(['Name','Login email','Company','Access','Status','Password change','Latest sign-in (UK)','Login switch','Action'],rows.map(u=>[
              u.full_name,u.email_matches?u.login_email:(u.login_email||'—')+' · profile email differs',u.organisation,u.access_role,
              [u.account_status,!u.email_confirmed?'Email unconfirmed':null,u.auth_blocked?'Auth blocked':null].filter(Boolean).join(' · '),
              u.must_change_password?'Pending':'Not requested',date(u.last_sign_in_at),u.login_enabled===null?'Not set':u.login_enabled?'Enabled':'Disabled',
              u.protected?'Protected':button(u.login_enabled===false?'Enable':'Disable',async()=>{
                const enable=u.login_enabled===false;if(!confirm((enable?'Enable':'Disable')+' the portal login switch for '+u.full_name+'?'))return;
                try{await rpc('rrta_control_set_login',{p_user:u.id,p_enabled:enable});await render();}catch{message('status','Change failed or account is protected. Refresh and try again.',true);}
              })
            ])));
          }draw();
        }
        if(page==='usage'){
          const controls=create('div',undefined,'row');
          let nextFrom=from,nextTo=to;controls.append(field('From','date',from,v=>nextFrom=v),field('To','date',to,v=>nextTo=v),button('Apply period',()=>{if(!nextFrom||!nextTo||nextFrom>nextTo||(Date.parse(nextTo)-Date.parse(nextFrom))/86400000>366){message('status','Select a valid reporting period of up to 367 days.',true);return;}from=nextFrom;to=nextTo;render();}));
          const source=create('label','Source'),select=create('select');
          for(const v of ['All sources',...new Set(data.events.map(e=>e.source))]){const o=create('option',v);o.value=v;select.append(o);}
          source.append(select);controls.append(source);
          const list=create('div');out.append(controls,create('p','Showing the latest '+data.events.length+' of '+data.total+' recorded items in this period. Authentication shows the most recent sign-in per account, not every login; learning shows recorded assignment milestones. No sensitive event payloads or screen activity are collected.','muted'),list);
          function draw(){const events=data.events.filter(e=>select.value==='All sources'||select.value===e.source);list.replaceChildren(table(['Time (UK)','Action','Actor','Source'],events.map(e=>[date(e.created_at),e.action,e.actor,e.source])));}
          select.onchange=draw;draw();
        }
        if(page==='learning'){
          const controls=create('div',undefined,'row');
          let nextFrom=from,nextTo=to;controls.append(field('From','date',from,v=>nextFrom=v),field('To','date',to,v=>nextTo=v),button('Apply period',()=>{if(!nextFrom||!nextTo||nextFrom>nextTo||(Date.parse(nextTo)-Date.parse(nextFrom))/86400000>366){message('status','Select a valid reporting period of up to 367 days.',true);return;}from=nextFrom;to=nextTo;render();}));
          const l=create('label','Provider'),select=create('select');
          for(const p of ['all',...new Set(data.providers.map(r=>r.provider))]){const o=create('option',p==='all'?'All providers':p);o.value=p;select.append(o);}if(![...select.options].some(o=>o.value===provider))provider='all';select.value=provider;select.onchange=()=>{provider=select.value;draw();};l.append(select);controls.append(l);
          const list=create('div');out.append(controls,create('p','Non-test courses only. Counts are assignment records within the selected UK dates. Unique learners in provider totals are counted once across that provider’s courses. Confirm ProTrainings reporting and billing rules before submitting.','muted'),list);
          const headers=['Course','Provider','Supplier reference','Assigned','Started','Completed','Distinct learners started'];
          const summaryHeaders=['Provider','Assigned','Started','Completed','Unique learners started','Unique learners completed'];
          function draw(){
            const chosen=r=>provider==='all'||r.provider===provider;
            const summaries=data.providers.filter(chosen).map(r=>[r.provider,r.assigned,r.started,r.completed,r.distinct_learners_started,r.distinct_learners_completed]);
            const rows=data.courses.filter(chosen).map(r=>[r.title,r.provider,r.external_course_reference,r.assigned,r.started,r.completed,r.distinct_learners_started]);
            const scope=()=>['Period start (UK)','Period end (UK)'];
            const withPeriod=items=>items.map(r=>[from,to,...r]);
            const buttons=create('div',undefined,'row');
            buttons.append(button('Export Excel',()=>{try{const file=window.RRTALearningWorkbook.build(data,from,to,provider);const url=URL.createObjectURL(new Blob([file.bytes],{type:file.mime}));const a=create('a');a.href=url;a.download=file.filename;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);}catch{message('status','Could not export the Excel report. Refresh and try again.',true);}},'primary'));
            buttons.append(button('Export provider totals',()=>exportCsv([...scope(),...summaryHeaders],withPeriod(summaries),'provider-totals')),button('Export course detail',()=>exportCsv([...scope(),...headers],withPeriod(rows),'course-detail')));
            list.replaceChildren(buttons,create('h2','Provider totals'),table(summaryHeaders,summaries),create('h2','Course detail','section-title'),table(headers,rows));
          }draw();
        }
        if(page==='policies'){out.append(create('p','Working drafts only. These are not published to the workforce and do not change first-login acceptance.','muted'));for(const p of data){const c=create('div',undefined,'card'),ta=create('textarea');ta.value=p.body;ta.maxLength=12000;ta.setAttribute('aria-label',p.title+' draft');c.append(create('h2',p.title),create('p','Draft version '+p.version+' · '+date(p.updated_at),'muted'),ta,button('Save draft',async()=>{try{await rpc('rrta_control_save_policy',{p_id:p.id,p_body:ta.value,p_version:p.version});await render();}catch{message('status','Draft could not be saved. Refresh to check for a newer version.',true);}},'primary'));const details=create('details');details.append(create('summary','Version history (latest 20)'));for(const h of p.history??[]){const history=create('div',undefined,'revision');history.append(create('strong','Version '+h.version+' · '+date(h.saved_at)),create('p',h.body));details.append(history);}c.append(details);out.append(c);}}
      }
      if(stamp===epoch)message('status','');
    }catch(err){if(stamp!==epoch||!active)return;out.replaceChildren();if(err.code==='42501'||err.status===401||err.status===403){await signOut('Administrator access expired or was revoked.');}else message('status','Could not load this section. Check the connection or administrator setup and retry.',true);}
  }
  // Never trust the link itself to grant membership; confirm the session with the database gate.
  if(setupTokens){
    void (async()=>{
      const login=$('login');login.hidden=true;message('gateStatus','Checking administrator invitation…');
      try{const r=await client.auth.setSession(setupTokens);if(r.error)throw r.error;
        if(await rpc('rrta_control_entitled')!==true)throw Error('Unauthorised account');
        last=Date.now();setupAuthorized=true;$('passwordSetup').hidden=false;$('signout').hidden=false;message('gateStatus','');
      }catch{await signOut('The administrator invitation is invalid, expired or not authorised.');}
      finally{setupTokens.access_token='';setupTokens.refresh_token='';}
    })();
  }
})();


