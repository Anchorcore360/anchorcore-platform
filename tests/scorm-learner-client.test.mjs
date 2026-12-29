import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require=createRequire(import.meta.url);
const {cleanMessage,verifyIsolation,createSaveQueue}=require('../scorm-learner-client.js');
const origin='https://isolated.example.com',app='https://rrta.example.com';
const s={content_origin:origin,expected_message_origin:origin,launch_url:origin+'/api/scorm/learner/content/token/index.html',iframe_sandbox:'allow-scripts allow-forms allow-same-origin',expected_launch_csp:"sandbox allow-scripts allow-forms allow-same-origin; default-src 'none'"};
test('client strips frame-only fields before authenticated server commit',()=>{
 const msg={type:'commit',seq:2,channel:'rrta-scorm-pilot-v1',nonce:'random',values:[['cmi.core.lesson_location','page2']]};
 assert.deepEqual(cleanMessage(msg),{type:msg.type,seq:2,values:msg.values});
 assert.equal(cleanMessage({type:'csp'}),null);
});
test('client verifies content guard and exact CSP using credential-free HEAD requests',async()=>{
 const fetchImpl=async(url,options)=>{
  assert.equal(options.method,'HEAD');assert.equal(options.credentials,'omit');assert.equal(options.redirect,'error');
  return new Response(null,{status:url.endsWith('portal.html')?404:200,headers:{'X-RRTA-Sandbox-Guard':'rrta-content-only-v1','Content-Security-Policy':s.expected_launch_csp}});
 };
 assert.equal(await verifyIsolation(s,app,fetchImpl),s.launch_url);
 await assert.rejects(verifyIsolation({...s,content_origin:app},app,fetchImpl));
 await assert.rejects(verifyIsolation(s,app,async()=>new Response(null,{status:404})));
});
test('save queue retries same message and preserves ordering after failure',async()=>{
 const calls=[];let fails=true,notify;
 const failed=new Promise(r=>notify=r);
 const queue=createSaveQueue({delay:async()=>{},send:async m=>{calls.push(m.seq);if(fails)throw Error('network');return {ok:true};},onState:s=>{if(s==='failed')notify();}});
 const a=queue.enqueue({seq:1}),b=queue.enqueue({seq:2});
 await failed;assert.deepEqual(calls,[1,1,1]);assert.equal(queue.status().blocked,true);
 fails=false;queue.retry();await Promise.all([a,b,queue.idle()]);assert.deepEqual(calls,[1,1,1,1,2]);assert.equal(queue.status().pending,0);
});
