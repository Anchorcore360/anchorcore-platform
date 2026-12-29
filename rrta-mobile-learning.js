/* RRTA in-app learning: native retains session ownership. No token storage or URL credentials. */
(function(){
  const enabled=new URLSearchParams(location.search).get('rrta_mobile')==='1';
  const paths=['/online-learning','/customer-service-online'];
  const allowed=location.origin==='https://rrtalearningplatform.netlify.app'&&paths.includes(location.pathname.replace(/\.html$/,''));
  const post=msg=>{if(!allowed||!window.ReactNativeWebView?.postMessage)throw Error('Open learning from the RRTA app.');window.ReactNativeWebView.postMessage(JSON.stringify(msg));};
  let pending=null;
  function requestToken(){
    if(pending)return pending.promise;
    const id=crypto.randomUUID();
    let resolve,reject;
    const promise=new Promise((ok,err)=>{resolve=ok;reject=err;});
    const timer=setTimeout(()=>finish(null,Error('RRTA could not connect to your app session.')),10000);
    function finish(token,error){clearTimeout(timer);pending=null;error?reject(error):resolve(token);}
    pending={id,promise,finish};
    try{post({type:'rrta-token',id});}catch(e){finish(null,e);}
    return promise;
  }
  const bridge={enabled,
    receive(id,token){if(!pending||pending.id!==id)return;const valid=typeof token==='string'&&token.length>0;pending.finish(valid?token:null,valid?null:Error('Your RRTA session is unavailable. Return to the app.'));},
    ready(){if(enabled){try{post({type:'rrta-ready'});}catch{}}},
    createClient(url,key){
      if(!enabled)return supabase.createClient(url,key);
      const auth=supabase.createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}});
      const data=supabase.createClient(url,key,{accessToken:requestToken});
      return {from:data.from.bind(data),auth:{getUser:async()=>auth.auth.getUser(await requestToken())}};
    }
  };
  window.RRTAMobileLearning=bridge;
  if(!enabled)return;
  document.documentElement.classList.add('rrta-mobile-learning');
  document.addEventListener('click',event=>{
    const a=event.target.closest?.('a[href]');
    if(!a)return;
    const u=new URL(a.href,location.href);
    if(u.origin!==location.origin)return;
    const path=u.pathname.replace(/\.html$/,'');
    if(paths.includes(path)){event.preventDefault();u.search='?rrta_mobile=1';location.assign(u.href);}
    else if(path==='/learner-portal'){event.preventDefault();post({type:'rrta-close'});}
    else if(path==='/scorm-player'){event.preventDefault();post({type:'rrta-scorm',assignment:u.searchParams.get('assignment')});}
  });
})();