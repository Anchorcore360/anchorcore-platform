import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { learnerContent } from '../netlify/lib/scorm/learner-content.mjs';
import { learnerHandler } from '../netlify/lib/scorm/learner-http.mjs';
import { buildCsp } from '../netlify/lib/scorm/pilot.mjs';
const app='https://rrta.example.com',sandbox='https://isolated.example.com',token='a'.repeat(43),writeToken='b'.repeat(43),sha='c'.repeat(64);
const id='10000000-0000-4000-8000-000000000001',course='20000000-0000-4000-8000-000000000001';
const rec={courseId:course,publicationId:id,sha256:sha,session:{contentHash:createHash('sha256').update(token).digest('hex'),nonce:'bridge-test',expiresAt:9999,initial:{student_id:'RRTA-synthetic',student_name:'RRTA Learner',values:[]}}};
const pub={id,course_id:course,package_id:id,sha256:sha,enabled:true,licence_confirmed:true,data_sharing_reviewed:true,desktop_playback_verified:true,android_playback_verified:true,reporting_verified:true,supplier_approved:true,allowed_origins:['https://supplier.example.com',app]};
const index={complete:true,sha256:sha,files:['index.html','nested.html','picture.png'],launch_path:'index.html',launch_query:'mode=test',runtime:{launch_data:'package-setting'}};
function setup(){
 let publication=pub,record=rec,clock=1000;
 const store={loadByContentHash:async h=>h===rec.session.contentHash?record:null};
 const publications={getActive:async()=>publication};
 const contentStore={get:async(key)=>key===sha+'/__index.json'?index:key.startsWith(sha+'/f/')?new TextEncoder().encode('<html><head></head><body>test</body></html>').buffer:null};
 const config={store,publications,contentStore,appOrigin:app,sandboxOrigin:sandbox,now:()=>clock};
 const content=learnerContent(config);
 const launch={session_token:writeToken,content_token:token,nonce:'bridge-test',expires_at:9999,publication_id:id,attempt:{verified:false},initial:{secret:'not-returned'}};
 let calls=0;
 const runtime={launch:async()=>{calls++;return launch;},status:async()=>({available:true}),commit:async x=>({ok:x.token===writeToken})};
 const handler=learnerHandler({enabled:true,appOrigin:app,sandboxOrigin:sandbox,runtime,content,makeAuth:()=>({})});
 return {config,content,launch,handler,disable:()=>{publication={...pub,enabled:false}},end:()=>{record={...rec,closed:true}},expire:()=>{clock=9999},calls:()=>calls};
}
const reject=(promise,code)=>assert.rejects(promise,e=>e.code===code);
test('launch descriptor hides internal state; launch content has shim, pinned CSP and pseudonym only',async()=>{
 const {content,launch}=setup(), d=await content.describe(launch);
 assert.equal(d.content_token,undefined);assert.equal(d.initial,undefined);
 assert.equal(new URL(d.launch_url).origin,sandbox);assert.match(d.launch_url,/mode=test/);
 const r=await content.serve({token,path:'index.html',requestOrigin:sandbox}),html=new TextDecoder().decode(r.body);
 assert.equal(r.headers['Content-Security-Policy'],d.expected_launch_csp);
 assert.match(html,/RRTA-synthetic/);assert.match(html,/package-setting/);assert.doesNotMatch(html,new RegExp(writeToken));
 assert.match(d.expected_launch_csp,/https:\/\/supplier.example.com/);assert.doesNotMatch(d.expected_launch_csp,/connect-src[^;]*https:\/\/rrta.example.com/);
 assert.match(d.expected_launch_csp,/frame-ancestors https:\/\/rrta.example.com/);
 assert.equal(r.headers['Cache-Control'],'private, no-store');
 const nested=await content.serve({token,path:'nested.html',requestOrigin:sandbox});
 assert.doesNotMatch(new TextDecoder().decode(nested.body),/bridge-test/);
});
test('content fails closed on wrong host, write token, paths outside index, revoked publication and expired/closed state',async()=>{
 const s=setup(), serve=(patch={})=>s.content.serve({token,path:'index.html',requestOrigin:sandbox,...patch});
 await reject(serve({requestOrigin:app}),'content_unavailable');
 await reject(serve({token:writeToken}),'content_unavailable');
 await reject(serve({path:'%2e%2e/secret'}),'content_unavailable');
 await reject(serve({path:'missing.html'}),'content_unavailable');
 s.disable();await reject(serve(),'publication_not_approved');
 const e=setup();e.expire();await reject(e.content.describe(e.launch),'content_unavailable');
 const c=setup();c.end();await reject(c.content.describe(c.launch),'content_unavailable');
 assert.throws(()=>learnerContent({...s.config,sandboxOrigin:app}),e=>e.code==='isolated_content_origin_required');
});
test('transport fails closed until enabled and never accepts app API on content host',async()=>{
 const s=setup(),req=(origin,path,method='POST',body={assignment_id:id})=>new Request(origin+path,{method,headers:{'content-type':'application/json'},...(['GET','HEAD'].includes(method)?{}:{body:JSON.stringify(body)})});
 const disabled=learnerHandler({enabled:false,appOrigin:app,sandboxOrigin:sandbox});
 assert.equal((await disabled(req(app,'/api/scorm/learner/launch'))).status,404);
 assert.equal((await s.handler(req(sandbox,'/api/scorm/learner/launch'))).status,404);assert.equal(s.calls(),0);
 const response=await s.handler(req(app,'/api/scorm/learner/launch'));assert.equal(response.status,200);
 const desc=await response.json();assert.equal(desc.session_token,writeToken);
 const content=await s.handler(new Request(desc.launch_url));assert.equal(content.status,200);
 assert.equal((await s.handler(req(app,new URL(desc.launch_url).pathname,'GET'))).status,404);
 assert.equal((await s.handler(new Request(app+'/api/scorm/learner/status',{method:'POST',headers:{origin:'https://other.example.com','content-type':'application/json'},body:'{}'}))).status,403);
 const commit=await s.handler(req(app,'/api/scorm/learner/commit','POST',{assignment_id:id,session_token:writeToken,message:{}}));assert.deepEqual(await commit.json(),{ok:true});
});
test('existing pilot CSP remains unchanged by default',()=>{
 const csp=buildCsp({contentOrigin:sandbox,token,appOrigin:app,allowed:[],separateOrigin:true});
 assert.match(csp,/\/api\/scorm\/pilot\/content\//);assert.match(csp,/\/api\/scorm\/pilot\/csp-report\//);
});
test('existing content-only guard admits learner content but never learner API',async()=>{
 const {guardContentSandbox}=await import('../netlify/lib/scorm/production-sandbox.mjs');
 const s=setup(),pair={appOrigin:app,sandboxOrigin:sandbox};
 const next=async req=>{assert.equal(req.headers.has('authorization'),false);assert.equal(req.headers.has('cookie'),false);return s.handler(req);};
 const d=await s.content.describe(s.launch);
 const response=await guardContentSandbox(new Request(d.launch_url,{headers:{authorization:'Bearer fake',cookie:'secret'}}),{next},pair);
 assert.equal(response.status,200);assert.equal(response.headers.get('X-RRTA-Sandbox-Guard'),'rrta-content-only-v1');
 const refused=await guardContentSandbox(new Request(sandbox+'/api/scorm/learner/launch',{method:'POST'}),{next},pair);
 assert.equal(refused.status,404);
});
test('governance adapter requires current supplier approval and approved exact origins',async()=>{
 const {learnerGovernance}=await import('../netlify/lib/scorm/learner-governance.mjs');
 const lookup=learnerGovernance({getPackage:async()=>({supplier_id:id,sha256:sha}),getSupplier:async()=>({id,status:'approved',licensing_confirmed:true,data_sharing_reviewed:true}),listOrigins:async()=>[{supplier_id:id,status:'approved',origin:'https://supplier.example.com'},{supplier_id:id,status:'revoked',origin:'https://old.example.com'}]});
 const result=await lookup(id);assert.equal(result.licence_confirmed,true);assert.deepEqual(result.allowed_origins,['https://supplier.example.com']);
});
