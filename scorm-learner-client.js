/* First-party learner player helpers. The supplier frame gets neither Supabase
   credentials nor the commit token. Existing pilot MessageChannel is reused. */
(function(global){
 'use strict';
 const prefix='/api/scorm/learner/content/',guard='rrta-content-only-v1';
 function cleanMessage(msg){
  if(msg.type==='csp')return null;
  if(!['initialize','commit','finish'].includes(msg.type))throw Error('Unsupported course message.');
  const clean={type:msg.type,seq:msg.seq};
  if(msg.values!==undefined)clean.values=msg.values;
  if(msg.reason!==undefined)clean.reason=msg.reason;
  return clean;
 }
 async function verifyIsolation(s,appOrigin,fetchImpl=fetch){
  const app=new URL(appOrigin),url=new URL(s.launch_url),origin=new URL(s.content_origin);
  if(url.protocol!=='https:'||app.hostname===origin.hostname||url.origin!==origin.origin||origin.origin!==s.expected_message_origin||
    !url.pathname.startsWith(prefix)||s.iframe_sandbox!=='allow-scripts allow-forms allow-same-origin'||
    typeof s.expected_launch_csp!=='string'||!s.expected_launch_csp.startsWith('sandbox ')||
    url.username||url.password)throw Error('The isolated course player is not available.');
  const options={method:'HEAD',cache:'no-store',credentials:'omit',referrerPolicy:'no-referrer',redirect:'error'};
  const probe=await fetchImpl(origin.origin+'/portal.html',options);
  if(probe.status!==404||probe.headers.get('x-rrta-sandbox-guard')!==guard)throw Error('Course hosting isolation check failed.');
  const response=await fetchImpl(url.href,options);
  if(!response.ok||response.headers.get('x-rrta-sandbox-guard')!==guard||response.headers.get('content-security-policy')!==s.expected_launch_csp)throw Error('Course content security policy check failed.');
  return url.href;
 }
 // Preserve serial order and retry identical messages after transport failure.
 // Once retries are exhausted the queue stays blocked, until a learner retries.
 function createSaveQueue({send,onState=()=>{},delay=ms=>new Promise(r=>setTimeout(r,ms))}){
  let pending=[],running=false,blocked=false,waiters=[];
  function settled(){if(!running&&!pending.length){for(const r of waiters)r();waiters=[];}}
  async function drain(){
   if(running||blocked)return;
   running=true;
   while(pending.length){
    const item=pending[0];onState('saving');
    let result,error;
    for(let i=0;i<3;i++){
     try{result=await send(item.message);if(!result?.ok)throw Error('Save not acknowledged.');error=null;break;}
     catch(e){error=e;if(e.status&&e.status<500&&e.status!==429)break;if(i<2)await delay((i+1)*500);}
    }
    if(error){blocked=true;onState('failed');break;}
    pending.shift();item.resolve(result);onState(pending.length?'saving':'saved',result);
   }
   running=false;settled();
  }
  return {
   enqueue(message){return new Promise(resolve=>{pending.push({message,resolve});void drain();});},
   retry(){blocked=false;void drain();},
   idle(){return new Promise(resolve=>{waiters.push(resolve);settled();});},
   status(){return {pending:pending.length,blocked,running};}
  };
 }
 const api={cleanMessage,verifyIsolation,createSaveQueue};
 if(typeof module==='object'&&module.exports)module.exports=api;
 global.RRTALearnerScorm=api;
})(typeof window!=='undefined'?window:globalThis);
