import test from 'node:test';
import assert from 'node:assert/strict';
import { harness, seedValidated, USER, OTHER, PKG, APP } from './helpers/pilot-harness.mjs';
import { buildZip } from './helpers/zip-writer.mjs';
import { syntheticScoFiles } from './fixtures/scorm12-synthetic-sco.mjs';
import { pilotHandler } from '../netlify/lib/scorm/handlers.mjs';
import { HttpError } from '../netlify/lib/scorm/service.mjs';
const third='33333333-2222-4333-8444-555555555555', aid='22222222-2222-4333-8444-555555555555';
test('existing authenticated learner assignment persists; other account cannot access; passed result populates automatic test record',async()=>{
 const h=harness(),zip=buildZip(syntheticScoFiles()),sha=await seedValidated(h.store,USER,PKG,zip);
 h.zips[USER+'/'+PKG+'.zip']=zip;
 await h.repo.upsertPackage({package_id:PKG,owner_id:USER,sha256:sha,display_name:'Test SCORM',dependency_scan:{}});
 const records=[];
 const authenticate=async req=>{
  const token=req.headers.get('authorization')?.split(' ')[1],id={admin:USER,learner:OTHER,outsider:third}[token];
  if(!id)throw new HttpError(401,'not_signed_in','Sign in.');
  return {user:{id},sb:{...h.sb,canManageAcademy:async()=>id===USER,activeProfile:async p=>({id:p,full_name:'Existing account'}),previewAssignments:async(p,key)=>records.filter(a=>(id===USER||a.learner_id===id)&&(!p||a.learner_id===p)&&(!key||a.id===key)),insertPreviewAssignment:async a=>{let r=records.find(x=>x.learner_id===a.learner_id&&x.package_id===a.package_id);if(!r){r={...a,id:aid,created_at:new Date().toISOString()};records.push(r)}return r}}};
 };
 const handle=pilotHandler({...h,authenticate,authenticateLearner:authenticate,previewSandbox:{appOrigin:APP,sandboxOrigin:'https://content.example.com'},sandboxOriginEnv:'https://content.example.com'});
 const base='/api/scorm/pilot/assigned';
 async function call(method,path,token,body){return handle(new Request(APP+path,{method,headers:{authorization:'Bearer '+token,...(body?{'content-type':'application/json'}:{})},body:body?JSON.stringify(body):undefined}))}
 assert.equal((await call('POST',base,'learner',{package:PKG,learner:OTHER})).status,403);
 assert.equal((await call('POST',base,'admin',{package:PKG,learner:OTHER})).status,200);
 assert.equal((await call('POST',base,'admin',{package:PKG,learner:OTHER})).status,200);assert.equal(records.length,1);
 const route=action=>base+'/'+action+'?assignment='+aid;
 assert.equal((await call('GET',route('details'),'outsider')).status,404);
 assert.equal((await call('POST',route('session'),'admin',{})).status,403);
 assert.equal((await call('GET',route('completion'),'learner')).status,409);
 const launch=await call('POST',route('session'),'learner',{});assert.equal(launch.status,200);
 const s=await launch.json();assert.equal(s.learner.name,'Pilot, Synthetic Learner');assert.match(s.learner.id,/^PILOT-A/);
 assert.equal((await call('POST',route('commit'),'outsider',{token:s.token,message:{type:'initialize',seq:1}})).status,404);
 const values=[['cmi.core.lesson_status','passed'],['cmi.core.score.raw','91']];
 assert.equal((await call('POST',route('commit'),'learner',{token:s.token,message:{type:'commit',seq:1,values}})).status,200);
 const list=await (await call('GET',base+'?admin=1','admin')).json();assert.equal(list.assignments[0].completed,true);assert.equal(list.assignments[0].certificate.type,'rrta_test_completion');assert.equal(list.assignments[0].supplier_certificate,null);
 const pdf=await call('GET',route('completion'),'learner');assert.equal(pdf.status,200);assert.match(await pdf.text(),/TEST COMPLETION RECORD/);
 assert.equal((await call('GET',route('completion'),'outsider')).status,404);
 assert.equal((await call('POST',route('session'),'learner',{})).status,409);
 assert.equal((await call('POST','/api/scorm/pilot/commit','learner',{token:s.token,message:{type:'commit',seq:2,values}})).status,403);
});
