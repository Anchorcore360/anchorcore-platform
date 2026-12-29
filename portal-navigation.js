(function () {
  document.documentElement.classList.add('rrta-nav-pending');
  if (window.__rrtaPortalNavigationLoaded) return;
  window.__rrtaPortalNavigationLoaded = true;
  const currentPage=(location.pathname.split('/').pop()||'').toLowerCase();
  // Honour disabled login status even when an existing browser session navigates directly to a portal page.
  let loginGuardBusy=false;
  async function verifyPlatformLoginEnabled(){
    if(loginGuardBusy||currentPage==='portal.html'||currentPage==='change-password.html')return;
    if(!window.supabase?.createClient)return;
    loginGuardBusy=true;
    try{
      const client=window.supabase.createClient('https://qgbpotjqggeodxqcwkgj.supabase.co','sb_publishable_J1yPM1Hi7INCX2m7rp3PdA_JdQ46FRS');
      const auth=await client.auth.getUser();
      if(!auth.data?.user)return;
      const check=await client.from('profiles').select('login_enabled').eq('id',auth.data.user.id).maybeSingle();
      if(!check.error&&check.data?.login_enabled===false){
        await client.auth.signOut();
        location.replace('portal.html');
      }
    }catch(e){console.warn('Login status check could not complete',e)}
    finally{loginGuardBusy=false}
  }
  function scheduleLoginGuard(){
    let attempts=0;
    const tick=()=>{if(window.supabase?.createClient){verifyPlatformLoginEnabled()}else if(++attempts<40)setTimeout(tick,150)};
    tick();
    window.addEventListener('focus',verifyPlatformLoginEnabled);
  }
  if(document.readyState==='loading')window.addEventListener('DOMContentLoaded',scheduleLoginGuard,{once:true});
  else scheduleLoginGuard();
  const addScript=(src,key)=>{if(document.querySelector(`script[data-${key}]`))return null;const s=document.createElement('script');s.src=src;s.setAttribute('data-'+key,'1');document.body.appendChild(s);return s};
  const loadArchivedGuard=()=>addScript('archived-selector-guard.js?v=20260917-1','rrta-archive-guard');
  const loadPersonLinks=()=>addScript('person-profile-links.js?v=20260917-2','rrta-person-links');
  const loadPasswordGuard=()=>addScript('password-change-guard.js?v=20261006-1','rrta-password-guard');
  if(document.readyState==='loading'){window.addEventListener('DOMContentLoaded',loadArchivedGuard,{once:true});window.addEventListener('DOMContentLoaded',loadPersonLinks,{once:true});window.addEventListener('DOMContentLoaded',loadPasswordGuard,{once:true})}else{loadArchivedGuard();loadPersonLinks();loadPasswordGuard()}
  if (currentPage === 'certification-queue.html') {const loadCompletedTools=()=>{addScript('completed-bookings-company-pill.js?v=20260917-1','rrta-company-pills');addScript('completed-bookings-certificate-upload.js?v=20260917-1','rrta-certificate-upload');addScript('completed-bookings-bulk-dates.js?v=20260917-1','rrta-bulk-dates');addScript('completed-bookings-process-fix.js?v=20260917-1','rrta-process-fix')};if(document.readyState==='loading')window.addEventListener('DOMContentLoaded',loadCompletedTools,{once:true});else loadCompletedTools()}
  if (currentPage === 'booked-courses.html') {const loadBookingPolish=()=>{addScript('booking-ui-polish.js?v=20260917-4','rrta-booking-polish');addScript('joining-instructions-simple.js?v=20260917-1','rrta-simple-ji');addScript('booking-course-outcomes.js?v=20260917-3','rrta-outcomes');addScript('confirmed-bookings-card-ui.js?v=20260917-2','rrta-booking-cards');addScript('booking-learner-guard.js?v=20260917-1','rrta-learner-guard');addScript('confirmed-booking-edit.js?v=20260917-1','rrta-booking-edit');const p=addScript('external-learner-booking-profile.js?v=20260917-3','rrta-external-profile');const unified=()=>addScript('unified-learner-picker.js?v=20260917-2','rrta-unified-learner');if(p)p.onload=unified;else unified()};if(document.readyState==='loading')window.addEventListener('DOMContentLoaded',loadBookingPolish,{once:true});else loadBookingPolish()}
  if (currentPage === 'manage-people.html') {['search','company','manager','status'].forEach(function(id){var el=document.getElementById(id);if(!el)return;try{Object.defineProperty(window,id,{value:el,writable:true,configurable:true});}catch(e){try{window[id]=el;}catch(_){}}});const loadPeopleTools=()=>{addScript('duplicate-record-guard.js?v=20260917-1','rrtadup');addScript('manage-people-delete.js?v=20260917-1','rrtadelete');addScript('leaver-notifications.js?v=20260917-2','rrtaleaver')};window.addEventListener('load',loadPeopleTools,{once:true})}
  function addSharedPolish(){if(document.getElementById('rrta-shared-polish'))return;const s=document.createElement('style');s.id='rrta-shared-polish';s.textContent=`.portal-side{font-family:Inter,Arial,sans-serif!important}.portal-side>.brand{flex:0 0 auto!important}.portal-side>.portal-nav-label{flex:0 0 auto!important}.portal-side>.portal-nav{flex:0 1 auto!important}.portal-side>.spacer{display:block!important;flex:1 1 auto!important;min-height:18px!important}.rrta-account-panel{flex:0 0 auto!important;margin-top:auto!important;border-top:1px solid rgba(255,255,255,.10);padding:10px 4px 3px;color:#fff}.rrta-account-user{padding:7px 9px 9px}.rrta-account-user strong{display:block;font-size:11px}.rrta-account-user span{display:block;color:#8f9aaa;font-size:8px;margin-top:4px}.rrta-account-actions{display:grid;gap:3px}.rrta-account-actions a,.rrta-account-actions button{display:flex;align-items:center;gap:9px;border:0;background:transparent;color:#c7ced8;text-decoration:none;padding:8px 9px;border-radius:8px;font:inherit;font-size:10px;font-weight:800;cursor:pointer;text-align:left}.rrta-account-actions a:hover,.rrta-account-actions button:hover{background:rgba(255,255,255,.07);color:#fff}.rrta-portal-choices{display:none;padding:3px 8px 7px}.rrta-portal-choices.open{display:grid;gap:4px}.portal-side .legacy-account,.portal-side .account,.portal-side .user-box,.portal-side>[data-account-panel],.portal-side>.signout,.portal-side>.sign-out{display:none!important}`;document.head.appendChild(s)}
  function ensureSide(type){let side=document.querySelector('aside.portal-side');if(!side)side=type==='learner'?document.querySelector('aside.sidebar,.shell > .sidebar,.portal-shell > .sidebar'):document.querySelector('aside.side,aside.booking-side,.shell > aside.sidebar,.portal-shell > aside.sidebar');if(side)return side;const shell=document.querySelector('.shell,.portal-shell,.rrta-generated-shell');if(!shell)return null;side=document.createElement('aside');side.className=type==='learner'?'sidebar':'side';shell.insertBefore(side,shell.firstChild);return side}
  function brand(side,type){let b=side.querySelector(':scope > .brand');if(!b){b=document.createElement('div');b.className='brand';side.insertBefore(b,side.firstChild)}b.className='brand';b.innerHTML=`<a class="rrta-brand-image-link ${type==='learner'?'telecom':'academy'}" href="${type==='learner'?'learner-portal.html':'compliance-dashboard.html'}" aria-label="RRTA"><span class="rrta-3d-logo"></span></a>`}
  function account(side){side.querySelectorAll('.rrta-account-panel').forEach(n=>n.remove());const p=document.createElement('div');p.className='rrta-account-panel';p.innerHTML=`<div class="rrta-account-user"><strong>Signed in</strong><span>RRTA account</span></div><div class="rrta-account-actions"><button type="button" data-switch>↔ Switch Portal</button><div class="rrta-portal-choices"><a href="compliance-dashboard.html">Academy Portal</a><a href="learner-portal.html" data-personal-portal>Your Portal</a><a href="portal.html?choose=1">Portal Home</a></div><button type="button" data-signout>↪ Sign Out</button></div>`;side.appendChild(p);
    const personalLink=p.querySelector('[data-personal-portal]');
    (async()=>{for(let n=0;n<40&&!window.supabase?.createClient;n++)await new Promise(resolve=>setTimeout(resolve,150));if(!window.supabase?.createClient||!p.isConnected)return;try{const client=window.__rrtaNavDb||(window.__rrtaNavDb=window.supabase.createClient('https://qgbpotjqggeodxqcwkgj.supabase.co','sb_publishable_J1yPM1Hi7INCX2m7rp3PdA_JdQ46FRS'));const auth=await client.auth.getUser();if(!auth.data?.user)return;const result=await client.from('profiles').select('full_name').eq('id',auth.data.user.id).maybeSingle();if(result.error||!p.isConnected)return;const name=String(result.data?.full_name||'').trim();personalLink.textContent=name?name+"'s Portal":'Your Portal';}catch(e){console.warn('Personal portal label unavailable',e)}})();
    p.querySelector('[data-switch]').onclick=()=>p.querySelector('.rrta-portal-choices').classList.toggle('open');p.querySelector('[data-signout]').onclick=async()=>{try{if(window.supabase?.createClient){const db=window.__rrtaNavDb||(window.__rrtaNavDb=window.supabase.createClient('https://qgbpotjqggeodxqcwkgj.supabase.co','sb_publishable_J1yPM1Hi7INCX2m7rp3PdA_JdQ46FRS'));await db.auth.signOut()}}finally{location.href='portal.html'}}}
  function compactAcademyHeader(side){
    const header=document.querySelector('header.site-header');
    if(header&&!header.contains(side)&&header.querySelector('.brand-logo')){
      header.style.setProperty('display','none','important');
      header.setAttribute('aria-hidden','true');
    }
    const user=side.querySelector('.rrta-account-user');
    if(!user)return;
    const update=()=>{const label=document.getElementById('headerUser')?.textContent?.trim();if(!label)return;const parts=label.split(' · ');user.querySelector('strong').textContent=parts[0];user.querySelector('span').textContent=parts.slice(1).join(' · ')||'Training & Compliance';};
    update();
    const source=document.getElementById('headerUser');if(source)new MutationObserver(update).observe(source,{childList:true,characterData:true,subtree:true});
    (async()=>{for(let n=0;n<40&&!window.supabase?.createClient;n++)await new Promise(resolve=>setTimeout(resolve,150));if(!window.supabase?.createClient||!user.isConnected)return;try{const client=window.__rrtaNavDb||(window.__rrtaNavDb=window.supabase.createClient('https://qgbpotjqggeodxqcwkgj.supabase.co','sb_publishable_J1yPM1Hi7INCX2m7rp3PdA_JdQ46FRS'));const auth=await client.auth.getUser();if(!auth.data?.user)return;const result=await client.from('profiles').select('full_name,organisational_access_role,portal_access_role').eq('id',auth.data.user.id).maybeSingle();if(result.error||!result.data||!user.isConnected)return;user.querySelector('strong').textContent=result.data.full_name||'Signed in';const role=result.data.organisational_access_role||result.data.portal_access_role;user.querySelector('span').textContent=role?role.replaceAll('_',' ').replace(/\b\w/g,c=>c.toUpperCase()):'Training & Compliance'}catch(e){console.warn('Account display unavailable',e)}})();
  }
  // The academy sidebar occupies one narrow grid track. Expansion overlays the
  // workspace without changing its width, scroll position or table columns.
  function installAcademyRail(side,shell,closeFlyout,getFlyout){
    if(!shell)return null;
    shell.classList.add('rrta-icon-rail-shell');
    side.classList.add('rrta-icon-rail');
    const brand=side.querySelector(':scope > .brand');
    brand.innerHTML='<button class="rrta-rail-brand" type="button" aria-label="Expand navigation" aria-expanded="false" aria-controls="rrta-academy-menu"><span class="rrta-rail-mark" aria-hidden="true"></span><span class="rrta-rail-full-logo" aria-hidden="true"></span></button>';
    const toggle=brand.querySelector('button'),nav=side.querySelector(':scope > .portal-nav');
    nav.id='rrta-academy-menu';nav.setAttribute('aria-label','Training and compliance navigation');
    for(const item of nav.querySelectorAll('.portal-nav-link,.portal-nav-parent')){
      // Templates remain unchanged; live rail controls retain accessible labels
      // even when their text is hidden visually.
      const label=item.children[1]?.textContent?.trim();
      if(label)item.setAttribute('aria-label',label);
      if(item.matches('.portal-nav-parent')){item.setAttribute('aria-haspopup','true');item.setAttribute('aria-expanded','false');}
    }
    const switchBtn=side.querySelector('[data-switch]'),signoutBtn=side.querySelector('[data-signout]');
    const actionIcons={
      switch:'<svg viewBox="0 0 24 24"><path d="M3 7h17m-4-4 4 4-4 4M21 17H4m4-4-4 4 4 4"/></svg>',
      logout:'<svg viewBox="0 0 24 24"><path d="M10 4H4v16h6m-1-8h13m-5-5 5 5-5 5"/></svg>'
    };
    if(switchBtn){switchBtn.innerHTML='<span class="portal-nav-icon" aria-hidden="true">'+actionIcons.switch+'</span><span>Switch Portal</span>';switchBtn.setAttribute('aria-label','Switch Portal');}
    if(signoutBtn){signoutBtn.innerHTML='<span class="portal-nav-icon" aria-hidden="true">'+actionIcons.logout+'</span><span>Sign Out</span>';signoutBtn.setAttribute('aria-label','Sign Out');}
    let expanded=false,pointerOnRail=false,pointerOnFlyout=false,keyboardFocus=false,closeTimer;
    const cancelClose=()=>{clearTimeout(closeTimer);};
    const setExpanded=next=>{
      cancelClose();expanded=!!next;side.classList.toggle('rrta-rail-expanded',expanded);
      toggle.setAttribute('aria-expanded',String(expanded));toggle.setAttribute('aria-label',expanded?'Collapse navigation':'Expand navigation');
      if(!expanded){closeFlyout();side.querySelector('.rrta-portal-choices')?.classList.remove('open');pointerOnFlyout=false;}
    };
    const maybeCollapse=()=>{cancelClose();closeTimer=setTimeout(()=>{
      const active=document.activeElement,fly=getFlyout();
      if(!pointerOnRail&&!pointerOnFlyout&&!(keyboardFocus&&(side.contains(active)||fly?.contains(active))))setExpanded(false);
    },220)};
    side.addEventListener('pointerenter',e=>{if(e.pointerType==='touch')return;pointerOnRail=true;setExpanded(true);});
    side.addEventListener('pointerleave',e=>{if(e.pointerType==='touch')return;pointerOnRail=false;maybeCollapse();});
    side.addEventListener('focusin',e=>{if(e.target.matches(':focus-visible')){keyboardFocus=true;setExpanded(true);}});
    side.addEventListener('focusout',maybeCollapse);
    toggle.addEventListener('click',()=>setExpanded(!expanded));
    document.addEventListener('pointerdown',e=>{keyboardFocus=false;if(!side.contains(e.target)&&!getFlyout()?.contains(e.target))setExpanded(false);},{passive:true});
    document.addEventListener('keydown',e=>{if(e.key==='Tab')keyboardFocus=true;if(e.key==='Escape'&&expanded&&!getFlyout()){toggle.focus();setExpanded(false);}});
    // Touch users can expand using the R, or tap a group directly.
    side.addEventListener('click',e=>{if(e.target.closest('[data-switch]'))setExpanded(true);});
    window.addEventListener('pageshow',()=>{pointerOnRail=false;pointerOnFlyout=false;keyboardFocus=false;setExpanded(false);});
    const bindFlyout=fly=>{
      fly.addEventListener('pointerenter',e=>{if(e.pointerType==='touch')return;pointerOnFlyout=true;cancelClose();});
      fly.addEventListener('pointerleave',e=>{if(e.pointerType==='touch')return;pointerOnFlyout=false;maybeCollapse();});
      fly.addEventListener('focusout',maybeCollapse);
      fly.addEventListener('click',e=>{if(e.target.closest('a')){pointerOnFlyout=false;setExpanded(false);}});
    };
    return {expand:()=>setExpanded(true),bindFlyout,closed:()=>{pointerOnFlyout=false;},edge:()=>side.getBoundingClientRect().left+(parseFloat(getComputedStyle(side).getPropertyValue('--rrta-rail-expanded-width'))||258)};
  }
  function boot(){if(currentPage==='training-matrix.html'){document.documentElement.classList.remove('rrta-nav-pending');document.documentElement.classList.add('rrta-nav-ready');return true}const nav=window.RRTAPlatformNavigation;if(!nav)return false;addSharedPolish();const type=document.body.dataset.portalNav||((location.pathname||'').toLowerCase().includes('learner')?'learner':'academy');document.body.dataset.portalNav=type;const side=ensureSide(type);if(!side)return false;side.classList.add('portal-side');const shell=side.closest('.shell,.portal-shell,.rrta-generated-shell');shell?.classList.add('portal-shell-standard');brand(side,type);const page=(location.pathname.split('/').pop()||'').toLowerCase();
const active=href=>{
 const current=new URL(location.href),u=new URL(href,location.href);
 const p=(u.pathname.split('/').pop()||'').toLowerCase();
 const actual=(current.pathname.split('/').pop()||'').toLowerCase();
 if(p!==actual){
  const aliases={'learner-profile.html':'manage-people.html','add-person.html':'manage-people.html','compliance-operatives.html':'compliance.html'};
  return aliases[actual]===p&&!u.search&&!u.hash;
 }
 const defaults={'academy-online-learning.html':{view:'dashboard'},'learning-matrix.html':{view:'matrix'},'training-matrix.html':{view:'rrt'},'manage-people.html':{status:'active'}};
 for(const [k,v] of Object.entries(defaults[p]||{})){if((u.searchParams.get(k)||v)!==(current.searchParams.get(k)||v))return false;}
 for(const [k,v] of u.searchParams){if(current.searchParams.get(k)!==v&&!(k in (defaults[p]||{})))return false;}
 if(p==='learner-portal.html'){
  const normalize=h=>({'#overview':'','#compliance':'#accreditations','#training-needs':'#accreditations','#certificates':'#accreditations','#evidence':'#requests'}[h]??h);
  return normalize(u.hash)===normalize(current.hash);
 }
 if(p==='staff-access.html')return (u.hash||'#team')===(current.hash||'#team');
 return !u.hash||u.hash===current.hash;
};
const link=(l,i,h)=>`<a class="portal-nav-link${active(h)?' active':''}" href="${h}"${active(h)?' aria-current="page"':''}>${nav.icon(i)}<span>${l}</span></a>`;const html=nav.menus[type].map(x=>x.type==='section'?`<div class="portal-nav-label">${x.label}</div>`:x.type==='link'?link(x.label,x.icon,x.href):x.type==='group'?`<div class="portal-nav-group${x.items.some(z=>active(z[2]))?' current':''}"><button class="portal-nav-parent${x.items.some(z=>active(z[2]))?' active':''}" type="button">${nav.icon(x.icon)}<span>${x.label}</span><span class="portal-nav-chevron">›</span></button><template class="portal-nav-template">${x.items.map(z=>link(z[0],z[1],z[2])).join('')}</template></div>`:'').join('');side.querySelectorAll(':scope > .portal-nav,:scope > .portal-nav-label,:scope > .portal-nav-group,:scope > .rrta-account-panel,:scope > .rrta-shared-brand').forEach(n=>n.remove());const wrap=document.createElement('div');wrap.innerHTML=`<div class="portal-nav-label">${type==='academy'?'Training & Compliance':'RRT Learner Portal'}</div><nav class="portal-nav">${html}</nav>`;let spacer=side.querySelector(':scope > .spacer');if(!spacer){spacer=document.createElement('div');spacer.className='spacer';side.appendChild(spacer)}while(wrap.firstChild)side.insertBefore(wrap.firstChild,spacer);let fly=null,open=null,rail=null;const close=()=>{fly?.remove();fly=null;rail?.closed();open?.classList.remove('open');open?.querySelector('[aria-expanded]')?.setAttribute('aria-expanded','false');open=null};side.querySelectorAll('.portal-nav-parent').forEach(btn=>btn.onclick=e=>{e.stopPropagation();const g=btn.closest('.portal-nav-group');if(open===g)return close();close();rail?.expand();g.classList.add('open');open=g;btn.setAttribute('aria-expanded','true');fly=document.createElement('div');fly.className='portal-nav-global-flyout';fly.innerHTML=g.querySelector('.portal-nav-template').innerHTML;document.body.appendChild(fly);rail?.bindFlyout(fly);syncNavigation();const r=btn.getBoundingClientRect();fly.style.left=Math.max(8,Math.min((rail?rail.edge():r.right)+8,innerWidth-fly.offsetWidth-8))+'px';fly.style.top=Math.max(8,Math.min(r.top-4,innerHeight-fly.offsetHeight-10))+'px';if(e.detail===0&&rail)fly.querySelector('a')?.focus()});document.addEventListener('click',e=>{if(!e.target.closest('.portal-nav-global-flyout')&&!e.target.closest('.portal-nav-group'))close()},{once:false});document.addEventListener('keydown',e=>{if(e.key==='Escape'&&open){const btn=open.querySelector('.portal-nav-parent');close();btn?.focus()}});window.addEventListener('resize',close);account(side);addScript('message-notification.js?v=20261229-1','rrta-message-notification');addScript('announcement-notification.js?v=20261229-1','rrta-announcement-notification');if(type==='academy'){compactAcademyHeader(side);rail=installAcademyRail(side,shell,close,()=>fly);}
  if(type==='learner'){
    // The Staff Access entry is granted by role or the independent RRT compliance permission.
    // This is navigation only: database RLS and the destination page enforce access.
    (async()=>{
      for(let attempt=0;attempt<30&&!window.supabase?.createClient;attempt++)await new Promise(resolve=>setTimeout(resolve,150));
      if(!window.supabase?.createClient)return;
      try{
        const db=window.__rrtaNavDb||(window.__rrtaNavDb=window.supabase.createClient('https://qgbpotjqggeodxqcwkgj.supabase.co','sb_publishable_J1yPM1Hi7INCX2m7rp3PdA_JdQ46FRS'));
        const au=await db.auth.getUser();const uid=au.data?.user?.id;if(!uid)return;
        const [p,a]=await Promise.all([db.from('profiles').select('organisational_access_role,portal_access_role,account_status,login_enabled').eq('id',uid).maybeSingle(),db.from('portal_access').select('compliance_all').eq('user_id',uid).maybeSingle()]);
        const role=String(p.data?.organisational_access_role||p.data?.portal_access_role||'').toLowerCase();
        let team=['supervisor','manager','operations_manager'].includes(role);
        if(!team&&['academy','academy_staff'].includes(role)&&p.data?.account_status==='active'&&p.data?.login_enabled!==false){
          const checks=await Promise.all([db.from('person_relationships').select('person_id').eq('manager_profile_id',uid).eq('active',true).limit(1),db.from('profiles').select('id').or('manager_1_id.eq.'+uid+',manager_2_id.eq.'+uid+',manager_3_id.eq.'+uid).eq('account_status','active').limit(1),db.from('company_manager_links').select('company_id').eq('manager_profile_id',uid).eq('active',true).limit(1)]);
          team=checks.some(r=>!r.error&&r.data?.length>0);
        }
        const compliance=a.data?.compliance_all===true&&['manager','supervisor','operations_manager','academy','academy_staff','administrator'].includes(role);
        if(p.data?.account_status!=='active'||p.data?.login_enabled===false||(!team&&!compliance))return;
        const navEl=side.querySelector(':scope > .portal-nav');
        function addGroup(key,label,icon,items){
          if(!navEl||navEl.querySelector('[data-'+key+'-nav]'))return;
          const g=document.createElement('div');g.setAttribute('data-'+key+'-nav','true');g.className='portal-nav-group';
          g.innerHTML='<button type="button" class="portal-nav-parent" aria-expanded="false">'+nav.icon(icon)+'<span>'+label+'</span><span class="portal-nav-chevron">›</span></button><template class="portal-nav-template">'+items.map(([l,i,h])=>link(l,i,'staff-access.html#'+h)).join('')+'</template>';
          navEl.appendChild(g);const btn=g.querySelector('button');
          btn.onclick=e=>{e.stopPropagation();if(open===g){close();return}close();open=g;g.classList.add('open');btn.setAttribute('aria-expanded','true');fly=document.createElement('div');fly.className='portal-nav-global-flyout';fly.innerHTML=g.querySelector('template').innerHTML;document.body.appendChild(fly);syncNavigation();const r=btn.getBoundingClientRect();fly.style.left=Math.max(8,Math.min(r.right+10,innerWidth-fly.offsetWidth-8))+'px';fly.style.top=Math.max(8,Math.min(r.top-4,innerHeight-fly.offsetHeight-10))+'px';fly.addEventListener('click',e=>{if(e.target.closest('a'))close()});};
        }
        if(compliance)addGroup('company','Company Matrix','matrix',[['RRT Employee Matrix','matrix','company'],['Job Role / Contract Matrix','matrix','company-roles']]);
        if(team)addGroup('team','Manage My Team','people',[['Team Dashboard','dashboard','team'],['My Team Matrix','matrix','matrix'],['Team Learning Matrix','course','learning'],['Training Needs','report','needs'],['New Starters','people','starters']]);
        syncNavigation();
        if(team){const home=document.getElementById('homeTeamLink');if(home)home.hidden=false;}
      }catch(e){console.warn('Staff access navigation unavailable',e)}
    })();
  }
  function syncNavigation(){
    const mark=a=>{const yes=active(a.getAttribute('href'));a.classList.toggle('active',yes);if(yes)a.setAttribute('aria-current','page');else a.removeAttribute('aria-current');return yes};
    side.querySelectorAll('.portal-nav-link').forEach(mark);
    side.querySelectorAll('.portal-nav-group').forEach(g=>{
      const t=g.querySelector('template'),links=t?[...t.content.querySelectorAll('a')]:[];
      const flags=links.map(mark);
      const yes=flags.some(Boolean);
      g.classList.toggle('current',yes);
      g.querySelector('.portal-nav-parent')?.classList.toggle('active',yes);
    });
    if(fly)fly.querySelectorAll('.portal-nav-link').forEach(mark);
  }
  syncNavigation();
  window.addEventListener('hashchange',syncNavigation);
  window.addEventListener('popstate',syncNavigation);
  window.addEventListener('pageshow',syncNavigation);
  for(const method of ['pushState','replaceState']){
    const original=history[method];
    history[method]=function(...args){const result=original.apply(this,args);syncNavigation();return result};
  }
  const navRoot=side.querySelector('.portal-nav');
  if(navRoot)new MutationObserver(syncNavigation).observe(navRoot,{childList:true,subtree:true});
  document.documentElement.classList.remove('rrta-nav-pending');document.documentElement.classList.add('rrta-nav-ready');return true}
  function start(){if(boot())return;let tries=0;const t=setInterval(()=>{tries++;if(boot()||tries>40)clearInterval(t)},100)}
  if(window.RRTAPlatformNavigation)start();else{const s=document.createElement('script');s.src='platform-navigation.js?v=20261229-announcements';s.onload=start;document.head.appendChild(s)}
})();
