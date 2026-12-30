/* Own-card wallet links only. Issuer credentials never leave the server. */
window.RRTAWallet = function mountWallet(db,host){
  const url='https://qgbpotjqggeodxqcwkgj.supabase.co/functions/v1/wallet-pass';
  const panel=document.createElement('div');panel.hidden=true;panel.style.cssText='margin-top:16px;display:none;gap:10px;flex-wrap:wrap;align-items:center';
  host.append(panel);
  async function call(action){
    const {data,error}=await db.auth.getSession();
    if(error||!data.session)throw Error('Sign in required');
    const r=await fetch(url,{method:'POST',headers:{Authorization:'Bearer '+data.session.access_token,'Content-Type':'application/json'},body:JSON.stringify({action}),cache:'no-store',referrerPolicy:'no-referrer'});
    if(!r.ok)throw Error('Wallet unavailable');
    return r;
  }
  async function setup(){
    const available=await (await call('capabilities')).json();
    if(!panel.isConnected||(!available.apple&&!available.google))return;
    panel.hidden=false;panel.style.display='flex';
    const note=document.createElement('p');note.className='muted';note.style.flexBasis='100%';note.textContent='Save your card to your device. A live QR check is always required.';panel.append(note);
    for(const provider of ['apple','google']){
      if(available[provider]!==true)continue;
      const btn=document.createElement('button');btn.type='button';btn.className='btn';btn.textContent=provider==='apple'?'Add to Apple Wallet':'Add to Google Wallet';
      btn.onclick=async()=>{
        btn.disabled=true;
        try{
          const r=await call(provider);
          if(!panel.isConnected)return;
          if(provider==='google'){
            const {url}=await r.json();
            if(!/^https:\/\/pay\.google\.com\/gp\/v\/save\/[A-Za-z0-9_.-]+$/.test(url||''))throw Error('Invalid response');
            location.assign(url);
          }else{
            if(!r.headers.get('content-type')?.includes('application/vnd.apple.pkpass'))throw Error('Invalid pass');
            const objectUrl=URL.createObjectURL(await r.blob());
            const link=document.createElement('a');link.href=objectUrl;link.download='RRTA-card.pkpass';link.className='btn';link.textContent='Open Apple Wallet pass';panel.append(link);
            link.addEventListener('click',()=>setTimeout(()=>{URL.revokeObjectURL(objectUrl);link.remove()},60000),{once:true});
            setTimeout(()=>{URL.revokeObjectURL(objectUrl);link.remove()},120000);
          }
        }catch(_){note.textContent='Wallet temporarily unavailable. Refresh your card and try again.';}
        finally{btn.disabled=false;}
      };
      panel.append(btn);
    }
  }
  setup().catch(()=>{});
};
