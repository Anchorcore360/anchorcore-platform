import test from 'node:test';
import assert from 'node:assert/strict';
import {makeIntegrationsHandler} from '../netlify/lib/control/integrations.mjs';
const url='https://rrtalearningplatform.netlify.app/api/control-integrations';
const token='Bearer mock-authorized-token-123456789';
const request=(method='GET',auth=token,extra={})=>new Request(url,{method,headers:{authorization:auth,...extra}});
const mock=(allowed=true,openai=200,resend=403,keys=true)=>{
  const calls=[];
  const handler=makeIntegrationsHandler({
    fetcher:async(u,opts)=>{
      calls.push([u,opts]);
      if(u.includes('/rpc/'))return Response.json(allowed);
      const status=u.includes('api.openai.com')?openai:resend;
      return Response.json({private:'never return provider data'},{status});
    },
    getEnv:name=>keys?'secret-test-'+name:'',
    now:()=>new Date('2026-12-31T14:40:00Z')
  });
  return {calls,handler};
};
test('no unauthenticated, cross-origin or write requests reach suppliers',async()=>{
  const {calls,handler}=mock();
  assert.equal((await handler(request('GET',''))).status,401);
  assert.equal((await handler(request('GET',token,{origin:'https://other.example'}))).status,403);
  assert.equal((await handler(request('POST'))).status,405);
  assert.equal(calls.length,0);
});
test('ordinary staff denied, no provider probes',async()=>{
  const {calls,handler}=mock(false);assert.equal((await handler(request())).status,403);assert.equal(calls.length,1);
});
test('authorized checks fixed GET endpoints, distinguish partial status and no leakage',async()=>{
  const {calls,handler}=mock();const response=await handler(request());
  assert.equal(response.headers.get('cache-control'),'no-store');
  const body=await response.json();
  assert.equal(body.services.length,10);
  const by=Object.fromEntries(body.services.map(x=>[x.id,x]));
  assert.equal(by.openai.status,'Verified');assert.equal(by.resend.status,'Permission restricted');
  assert.equal(by.supabase.status,'Verified');assert.equal(by["github-web"].status,"Dashboard");
  assert.deepEqual(calls.slice(1).map(([url,opts])=>[url,opts.method,opts.redirect]),[['https://api.openai.com/v1/models','GET','error'],['https://api.resend.com/domains','GET','error']]);
  assert.doesNotMatch(JSON.stringify(body),/secret-test|mock-authorized|never return provider data/);
});
test('missing key never initiates external call, SMTP uncertainty preserved',async()=>{
  const {calls,handler}=mock(true,200,200,false);const body=await (await handler(request())).json();
  assert.equal(calls.length,1);assert.match(body.services.find(x=>x.id==='resend').detail,/SMTP/);
});
test('rejected or rate-limited provider requests not labeled verified',async()=>{
  const {handler}=mock(true,401,429);const body=await(await handler(request())).json();
  assert.equal(body.services.find(x=>x.id==='openai').status,'Credential rejected');
  assert.equal(body.services.find(x=>x.id==='resend').status,'Rate limited');
});
test('directory exposes only validated account email and fixed links to entitled admin',async()=>{
  const handler=makeIntegrationsHandler({fetcher:async()=>Response.json(true),getEnv:name=>name==='RRTA_SERVICE_ACCOUNT_DIRECTORY'?JSON.stringify({github:{email:'owner@example.org',verifiedAt:'2026-12-31',password:'hidden-password',url:'https://evil.example'},expo:{email:'invalid email',username:'example_admin'},microsoft365:{email:'office@example.org',username:'<invalid>'},unknown:{email:'hidden@example.org'}}):''});
  const body=await(await handler(request())).json();
  assert.equal(body.accounts.length,11);
  const github=body.accounts.find(x=>x.id==='github');
  assert.equal(github.email,'owner@example.org');
  assert.equal(github.verifiedAt,'2026-12-31');
  assert.equal(github.url,'https://github.com/Anchorcore360/anchorcore-platform');
  assert.equal(body.accounts.find(x=>x.id==='expo').email,null);
  assert.equal(body.accounts.find(x=>x.id==='expo').username,'example_admin');
  const office=body.accounts.find(x=>x.id==='microsoft365');
  assert.equal(office.email,'office@example.org');
  assert.equal(office.username,null);
  assert.equal(office.url,'https://www.microsoft365.com/');
  assert.doesNotMatch(JSON.stringify(body),/hidden|evil.example/);
});

test('cost register distinguishes budgets, price references and missing invoices',async()=>{
  const {handler}=mock();const b=await(await handler(request())).json();
  assert.equal(b.costs.length,11);assert.equal(b.costs.find(x=>x.id==='openai').status,'Budget limit · user configured');
  assert.match(b.costs.find(x=>x.id==='chatgpt').detail,/API billed separately/);assert.equal(b.costs.find(x=>x.id==='github').amount,'Not confirmed');
});

test('reported account costs distinguish previous payments, budgets and unverified ongoing fees',async()=>{
  const {handler}=mock();const b=await(await handler(request())).json();
  const by=Object.fromEntries(b.costs.map(x=>[x.id,x]));
  assert.match(by.github.detail,/\$10 Codespaces budget, \$0 spend shown at that time/);
  assert.equal(by.github.amount,'Not confirmed');
  assert.equal(by.expo.status,'Past payments reported');
  assert.equal(by.microsoft365.status,'No ongoing cost reported');
  assert.equal(by.resend.status,'Login exists · no paid plan reported');
  for(const id of ['expo','microsoft365','resend'])assert.equal(by[id].amount,'Not confirmed');
  assert.match(by.chatgpt.detail,/500 ChatGPT\/Codex credits/);
  assert.match(by.openai.detail,/\$30 prepaid API credit/);
});
