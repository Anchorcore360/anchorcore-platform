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
    if(url.endsWith('/api/control-ai-review'))return Response.json({error:'Administrator authentication required.'},{status:401});
    throw Error('Unexpected request');
  };
  return {records,calls,store,fetcher};
}
test('scheduled probes use only fixed GET targets, no secrets or AI provider calls',async()=>{
  const {store,calls,fetcher}=setup(),result=await runMonitor({store,fetcher,now:()=>clock});
  assert.equal(result.checks.length,4);assert.ok(result.checks.every(c=>c.status==='Pass'));
  assert.equal(calls.length,4);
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
  assert.ok(result.checks.every(c=>c.status==='Review'));assert.doesNotMatch(JSON.stringify(result),/secret or network detail/);
  const summary=await monitorSummary(store,clock);assert.equal(summary.status,'Review');assert.equal(summary.failedRuns,1);
});
test('no sample and stale sample are distinct from passed checks',async()=>{
  const {store,fetcher}=setup();assert.equal((await monitorSummary(store,clock)).status,'Pending');
  await runMonitor({store,fetcher,now:()=>clock});
  assert.equal((await monitorSummary(store,new Date(clock.getTime()+9*3600000))).status,'Stale');
});
test('history is bounded to seven days, duplicate runs in a slot replace the sample',async()=>{
  const {store,records,fetcher}=setup();
  for(let i=0;i<33;i++)await runMonitor({store,fetcher,now:()=>new Date(clock.getTime()+i*6*3600000)});
  const last=new Date(clock.getTime()+32*6*3600000+1000);
  await runMonitor({store,fetcher,now:()=>last});
  assert.equal(records.get('runs').length,28);
  const summary=await monitorSummary(store,last);assert.equal(summary.runCount,28);assert.equal(summary.failedRuns,0);assert.equal(summary.history[0].checkedAt,last.toISOString());
});
test('anonymous endpoint cannot access stored monitor history',async()=>{
  let accessed=false;
  const handler=makeReviewHandler({getKey:()=>'',getStore:()=>({}),getMonitorStore:()=>{accessed=true;throw Error('Denied');}});
  assert.equal((await handler(new Request('https://rrta.example/api/control-ai-review'))).status,401);assert.equal(accessed,false);
});
test('scheduled route is not public and UI states limitations',()=>{
  const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
  const config=read('netlify/functions/control-monitor.mjs'),ui=read('control-centre/control.js');
  assert.match(config,/schedule:'0 \*\/6 \* \* \*'/);assert.doesNotMatch(config,/path:|OPENAI|service_role/);
  assert.match(ui,/Missing samples are not counted as passes/);assert.match(ui,/Alerts are displayed here only/);
});
