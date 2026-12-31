import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {makeReviewHandler,sanitiseHealth,healthFindings} from '../netlify/lib/control/ai-review.mjs';
const health={database:'Responding',private_tables:5,private_table_issues:0,enabled_admins:1,pending_password_changes:2,audit_events_7d:8,open_items:4,email:'not-for-model@example.invalid',secret:'must-not-leak'};
const req=(method='POST',auth=true,origin)=>new Request('https://rrta.example/api/control-ai-review',{method,headers:{...(auth?{authorization:'Bearer signed.test.token-with-enough-characters'}:{}),...(origin?{origin}:{})}});
function setup({gate=200,key='test-key',provider=200,storageError=false}={}){
  const data=new Map(),calls=[];let clock=new Date('2026-12-31T12:00:00Z');
  const store={async set(k,v,{onlyIfNew}={}){if(storageError)throw Error('Storage unavailable');if(onlyIfNew&&data.has(k))return {modified:false};data.set(k,v);return {modified:true};},async get(k){if(storageError)throw Error('Storage unavailable');return data.get(k)||null;},async setJSON(k,v){data.set(k,v);}};
  const handler=makeReviewHandler({getKey:()=>key,getStore:()=>store,now:()=>clock,fetcher:async(url,opts)=>{
    calls.push({url,opts});
    if(url.includes('supabase.co'))return Response.json(health,{status:gate});
    return Response.json({status:'completed',output:[{type:'message',content:[{type:'output_text',text:'Review the backup schedule.'}]}]},{status:provider});
  }});
  return {handler,calls,data,setClock:v=>{clock=new Date(v);}};
}
test('only approved numeric health fields are passed to the model',()=>{
  const safe=sanitiseHealth(health);assert.equal(safe.private_tables,5);assert.equal(safe.email,undefined);assert.equal(safe.secret,undefined);
  assert.throws(()=>sanitiseHealth({...health,private_tables:'injected text'}));
});
test('missing token or cross-origin request cannot call database or AI',async()=>{
  const {handler,calls}=setup();assert.equal((await handler(req('POST',false))).status,401);assert.equal((await handler(req('POST',true,'https://evil.example'))).status,403);assert.equal(calls.length,0);
});
test('database gate rejects unauthorized user before using AI or quota',async()=>{
  const {handler,calls,data}=setup({gate:403});assert.equal((await handler(req())).status,403);assert.equal(calls.length,1);assert.equal(data.size,0);
});
test('GET reads review state without paid AI request',async()=>{
  const {handler,calls}=setup();const res=await handler(req('GET'));assert.equal(res.status,200);const result=await res.json();assert.equal(result.latest,null);assert.equal(result.dailyLimit,4);assert.equal(result.remaining,4);assert.equal(result.configured,true);assert.deepEqual(result.history,[]);assert.equal(result.findings.length,6);assert.equal(calls.length,1);
});
test('paid review sends aggregate values only, uses bounded output and stores latest',async()=>{
  const {handler,calls}=setup();const res=await handler(req());assert.equal(res.status,200);
  const posted=JSON.parse(calls[1].opts.body);assert.equal(posted.store,false);assert.equal(posted.max_output_tokens,1200);assert.doesNotMatch(posted.input,/example.invalid|must-not-leak|signed.test.token/);
  const answer=await res.json();assert.equal(answer.saved,true);assert.equal(answer.latest.report,'Review the backup schedule.');assert.equal(res.headers.get('cache-control'),'no-store');
  const latest=await (await handler(req('GET'))).json();assert.equal(latest.latest.report,answer.latest.report);assert.equal(latest.remaining,3);assert.equal(latest.history.length,1);
});
test('no key means no paid request or quota consumed',async()=>{
  const {handler,calls,data}=setup({key:''});assert.equal((await handler(req())).status,503);assert.equal(calls.length,1);assert.equal(data.size,0);
});
test('four concurrent daily review attempts maximum, fail closed',async()=>{
  const {handler,calls}=setup();const results=await Promise.all(Array.from({length:9},()=>handler(req())));assert.equal(results.filter(x=>x.status===200).length,4);assert.equal(results.filter(x=>x.status===429).length,5);assert.equal(calls.filter(x=>x.url.includes('openai.com')).length,4);
});
test('AI provider limits return safe message, not raw errors',async()=>{
  const {handler}=setup({provider:429});const response=await handler(req());assert.equal(response.status,429);assert.doesNotMatch(JSON.stringify(await response.json()),/test-key|must-not-leak/);
});
test('admin UI uses same-origin route and plain text rendering, not secrets',()=>{
  const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
  const js=read('control-centre/control.js'),html=read('control-centre/index.html'),config=read('netlify.toml');
  assert.match(js,/fetch\('\/api\/control-ai-review'/);assert.match(js,/create\('p',x.report/);assert.doesNotMatch(js,/RRTA_OPENAI_API_KEY|innerHTML/);
  assert.match(html,/data-section="ai"/);assert.match(html,/connect-src 'self'/);assert.match(config,/connect-src 'self'/);
});

test('deterministic health findings identify flags but do not claim complete security',()=>{
  const findings=healthFindings(sanitiseHealth({...health,private_table_issues:2}));
  assert.equal(findings[1].status,'Review');
  assert.match(findings[1].detail,/2 of 5/);
  assert.equal(findings[4].status,'Information');
  assert.throws(()=>sanitiseHealth({...health,private_table_issues:6}));
  assert.throws(()=>sanitiseHealth({...health,private_tables:0}));
});
test('daily allowance includes a failed paid attempt and resets UTC midnight',async()=>{
  const {handler,setClock}=setup({provider:429});assert.equal((await handler(req())).status,429);
  assert.equal((await (await handler(req('GET'))).json()).remaining,3);
  setClock('2027-01-01T00:01:00Z');
  assert.equal((await (await handler(req('GET'))).json()).remaining,4);
});
test('review history shows one latest review per day and filters older ring slots',async()=>{
  const {handler,setClock,data}=setup();
  assert.equal((await handler(req())).status,200);
  setClock('2026-12-31T13:00:00Z');assert.equal((await handler(req())).status,200);
  setClock('2027-01-02T12:00:00Z');assert.equal((await handler(req())).status,200);
  let result=await (await handler(req('GET'))).json();
  assert.equal(result.history.length,2);assert.equal(result.history[1].checkedAt,'2026-12-31T13:00:00.000Z');
  setClock('2027-01-07T12:00:00Z');result=await (await handler(req('GET'))).json();
  assert.equal(result.history.length,1);assert.equal(result.history[0].checkedAt,'2027-01-02T12:00:00.000Z');
  for(let day=8;day<=18;day++){setClock('2027-01-'+day.toString().padStart(2,'0')+'T12:00:00Z');assert.equal((await handler(req())).status,200);}
  assert.equal([...data.keys()].filter(k=>k.startsWith('history/')).length,7);
});
test('storage failure leaves free database findings visible and prevents paid calls',async()=>{
  const {handler,calls}=setup({storageError:true});
  const data=await (await handler(req('GET'))).json();
  assert.equal(data.storageUnavailable,true);assert.equal(data.configured,false);assert.equal(data.remaining,null);assert.equal(data.findings.length,6);
  assert.equal((await handler(req())).status,503);assert.equal(calls.filter(x=>x.url.includes('openai.com')).length,0);
});
