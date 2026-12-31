import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runMonitor,monitorSummary} from '../netlify/lib/control/monitor.mjs';
import {makeReviewHandler} from '../netlify/lib/control/ai-review.mjs';
const clock=new Date('2026-12-31T12:00:00Z');
function setup(){
  const records=new Map(),calls=[];
  const store={async get(k){return records.get(k)??null;},async setJSON(k,v){records.set(k,v);}};
  const fetcher=async(url,opts)=>{
    calls.push({url,opts});
    if(url.endsWith('/portal.html'))return new Response('<html><section id="loginZone"></section></html>');
    if(url.endsWith('/control-centre/'))return new Response('<html><form id="login"></form></html>');
    if(url.endsWith('/auth/v1/health'))return Response.json({name:'GoTrue',version:'v2.test'});
    if(url.endsWith('/api/control-ai-review')||url.endsWith('/api/control-operations'))return Response.json({error:'Administrator authentication required.'},{status:401});
    if(url.endsWith('/api/v2/status.json'))return Response.json({status:{indicator:'none'}});
    throw Error('Unexpected request');
  };
  return {records,calls,store,fetcher};
}
test('scheduled probes use only fixed GET targets, no secrets or AI provider calls',async()=>{
  const {store,calls,fetcher}=setup(),result=await runMonitor({store,fetcher,now:()=>clock});
  assert.equal(result.checks.length,8);assert.ok(result.checks.every(c=>c.status==='Pass'));
  assert.equal(calls.length,8);
  for(const {url,opts} of calls){assert.equal(opts.method,'GET');assert.equal(opts.redirect,'manual');assert.ok(!opts.headers.Authorization);assert.ok(!url.includes('openai.com'));if(opts.headers.apikey)assert.match(url,/supabase.co\/auth\/v1\/health$/);}
  assert.doesNotMatch(JSON.stringify(result),/sb_publishable|v2.test|<html>/);
});
test('unexpected pages, login health errors and missing denial create review findings, not false passes',async()=>{
  const {store}=setup();
  const result=await runMonitor({store,now:()=>clock,fetcher:async(url)=>{
    if(url.endsWith('/portal.html'))return new Response('wrong page');
    if(url.endsWith('/control-centre/'))return new Response('redirect',{status:302});
    if(url.endsWith('/health'))throw Error('secret or network detail');
    return new Response('unexpected success');
  }});
  assert.ok(result.checks.every(c=>c.status===(['netlify','github','expo'].includes(c.id)?'Unknown':'Review')));assert.doesNotMatch(JSON.stringify(result),/secret or network detail/);
  const summary=await monitorSummary(store,clock);assert.equal(summary.status,'Review');assert.equal(summary.failedRuns,1);
});
test('no sample and stale sample are distinct from passed checks',async()=>{
  const {store,fetcher}=setup();assert.equal((await monitorSummary(store,clock)).status,'Pending');
  await runMonitor({store,fetcher,now:()=>clock});
  assert.equal((await monitorSummary(store,new Date(clock.getTime()+9*3600000))).status,'Stale');
});
test('history is bounded to seven days, duplicate runs in a slot replace the sample',async()=>{
  const {store,records,fetcher}=setup();
  for(let i=0;i<680;i++)await runMonitor({store,fetcher,now:()=>new Date(clock.getTime()+i*15*60000)});
  const last=new Date(clock.getTime()+679*15*60000+1000);
  await runMonitor({store,fetcher,now:()=>last});
  assert.ok(records.size<=8);assert.ok([...records.values()].every(x=>x.runs.length<=96));
  const summary=await monitorSummary(store,last);assert.equal(summary.runCount,672);assert.equal(summary.failedRuns,0);assert.equal(summary.history[0].checkedAt,last.toISOString());
});
test('anonymous endpoint cannot access stored monitor history',async()=>{
  let accessed=false;
  const handler=makeReviewHandler({getKey:()=>'',getStore:()=>({}),getMonitorStore:()=>{accessed=true;throw Error('Denied');}});
  assert.equal((await handler(new Request('https://rrta.example/api/control-ai-review'))).status,401);assert.equal(accessed,false);
});
test('scheduled route is not public and UI states limitations',()=>{
  const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
  const config=read('netlify/functions/control-monitor.mjs'),ui=read('control-centre/control.js');
  assert.match(config,/schedule:'\*\/15 \* \* \* \*'/);assert.doesNotMatch(config,/path:|OPENAI|service_role/);
  assert.match(ui,/Missing samples are not counted as passes/);assert.match(ui,/Alerts are displayed here only/);
});

test('two consecutive RRTA failures become critical, provider problems do not',async()=>{
  const {store,fetcher}=setup();
  const failed=async(url,opts)=>url.endsWith('/portal.html')?new Response('down',{status:503}):url.includes('githubstatus')?Response.json({status:{indicator:'major'}}):fetcher(url,opts);
  await runMonitor({store,fetcher:failed,now:()=>clock});
  assert.equal((await monitorSummary(store,clock)).severity,'Attention');
  const t=new Date(+clock+15*60000);
  await runMonitor({store,fetcher:failed,now:()=>t});
  let summary=await monitorSummary(store,t);
  assert.equal(summary.severity,'Critical');
  assert.equal(summary.services.find(s=>s.id==='github').status,'Review');
  assert.equal(summary.incidents.find(x=>x.id==='portal').observations,2);
  const later=new Date(+t+15*60000);
  await runMonitor({store,fetcher,now:()=>later});
  summary=await monitorSummary(store,later);
  assert.equal(summary.severity,'Healthy');assert.equal(summary.incidents.find(x=>x.id==='portal').recoveredAt,later.toISOString());
});
