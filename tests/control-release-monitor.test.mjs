import {test} from 'node:test';
import assert from 'node:assert/strict';
import {checkReleases,releaseSnapshot,runtimeRelease} from '../netlify/lib/control/release-monitor.mjs';
import {deliverCriticalAlert} from '../netlify/lib/control/alert-delivery.mjs';
import {runMonitor} from '../netlify/lib/control/monitor.mjs';
const now=()=>new Date('2026-12-31T12:00:00Z');
const context={site:{id:'b2fc3f03-a60d-4cda-96b9-ade5ede5ca8c'},deploy:{id:'a'.repeat(24),published:true}};
test('runtime deployment is verified; optional checks do not run without credentials',async()=>{
 const x=await checkReleases({context,now,fetcher:()=>{throw Error('must not call');}});
 assert.equal(x.services[0].status,'Verified');assert.equal(x.services.filter(x=>x.status==='Not configured').length,3);
 assert.equal(runtimeRelease({...context,site:{id:'other'}}).status,'Unknown');
});
test('read-only scoped API checks whitelist data, distinguish failed build and stale backup',async()=>{
 const x=await checkReleases({context,now,getEnv:()=> 'secret',fetcher:async(url,opt)=>{
 assert.equal(opt.method,'GET');assert.equal(opt.redirect,'error');
 if(url.includes('netlify.com'))return Response.json([{state:'error',commit_ref:'a'.repeat(40),error_message:'private build log'}]);
 if(url.includes('github.com'))return Response.json({workflow_runs:[{status:'completed',conclusion:'success',head_sha:'b'.repeat(40),updated_at:'2026-12-31T11:00:00Z'}]});
 return Response.json({backups:[{status:'COMPLETED',inserted_at:'2026-12-29T12:00:00Z'}]});
 }});
 assert.equal(x.services.find(x=>x.id==='netlify-build').status,'Review');
 assert.equal(x.services.find(x=>x.id==='mobile').status,'Verified');
 assert.equal(x.services.find(x=>x.id==='backup').status,'Review');
 assert.doesNotMatch(JSON.stringify(x),/secret|private build log/);
 assert.equal(releaseSnapshot(x,context,new Date(+now()+3*3600000)).services.find(x=>x.id==='mobile').status,'Unknown');
});
test('email disabled by default, even with other keys; no recipient leaked',async()=>{
 const r=await deliverCriticalAlert({getEnv:k=>k==='RRTA_MONITOR_EMAIL_TO'?'private@example.test':'some-key',store:{get(){throw Error('must not access');}},fetcher(){throw Error('must not send');},now});
 assert.equal(r.status,'Disabled');assert.doesNotMatch(JSON.stringify(r),/private@example/);
});
test('one critical notification attempt daily, opt-in only, no repeated email',async()=>{
 const map=new Map(),store={get:async k=>map.get(k)??null,setJSON:async(k,v)=>map.set(k,v)};
 const failed=async()=>new Response('down',{status:503});
 await runMonitor({store,fetcher:failed,now:()=>new Date(+now()-15*60000)});
 await runMonitor({store,fetcher:failed,now});
 const env={RRTA_MONITOR_EMAIL_ENABLED:'true',RRTA_MONITOR_EMAIL_TO:'owner@example.test',RRTA_MONITOR_EMAIL_FROM:'alerts@example.test',RRTA_MONITOR_EMAIL_SEND_KEY:'secret'};
 let sent=0;const fetcher=async(url,opts)=>{sent++;assert.equal(url,'https://api.resend.com/emails');assert.equal(opts.headers['Idempotency-Key'],'rrta-critical-2026-12-31');return Response.json({id:'email-id'});};
 const args={store,getEnv:k=>env[k],fetcher,now};
 assert.equal((await deliverCriticalAlert(args)).status,'Accepted by email provider');await deliverCriticalAlert(args);assert.equal(sent,1);
 assert.doesNotMatch(JSON.stringify(map.get('email/daily')),/example|secret/);
});
