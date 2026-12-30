import test from 'node:test';
import assert from 'node:assert/strict';
import { learnerPersistence } from '../netlify/lib/scorm/learner-persistence.mjs';
const ID='20000000-0000-4000-8000-000000000001', COURSE='30000000-0000-4000-8000-000000000001', SHA='a'.repeat(64);
const state=(revision,contentHash=SHA)=>({assignmentId:ID,revision,session:{contentHash}});
function setup(){
 let row=null, governance={sha256:SHA,supplier_id:ID,licence_confirmed:true,data_sharing_reviewed:true,supplier_approved:true,allowed_origins:['https://supplier.example']};
 const publication={course_id:COURSE,package_id:ID,supplier_id:ID,sha256:SHA,enabled:true,licence_confirmed:true,data_sharing_reviewed:true};
 const fetchImpl=async(url,opts)=>{
  assert.equal(opts.headers.apikey,'sb_secret_test');assert.equal(opts.redirect,'error');
  let result=[];
  if(url.pathname.endsWith('rrta_scorm_publications'))result=[publication];
  else if(opts.method==='GET'){
   if(row && (url.searchParams.get('assignment_id')==='eq.'+row.assignment_id||url.searchParams.get('content_hash')==='eq.'+row.content_hash))result=[row];
  }else if(opts.method==='POST'){
   assert.match(opts.headers.Prefer,/ignore-duplicates/);if(!row){row=JSON.parse(opts.body);result=[row];}
  }else if(opts.method==='PATCH'){
   assert.equal(url.searchParams.get('assignment_id'),'eq.'+ID);
   if(url.searchParams.get('revision')==='eq.'+row?.revision){row=JSON.parse(opts.body);result=[row];}
  }
  return Response.json(result);
 };
 return {...learnerPersistence({supabaseUrl:'https://database.example',secretKey:'sb_secret_test',lookupGovernance:async()=>governance,fetchImpl}),revoke:()=>{governance={...governance,licence_confirmed:false,supplier_approved:false};}};
}
test('persistent adapter inserts once, checks revision atomically and invalidates changed content hash',async()=>{
 const {store}=setup();
 assert.equal(await store.load(ID),null);
 assert.equal(await store.compareAndSwap(ID,null,state(1)),true);
 assert.equal(await store.compareAndSwap(ID,null,state(1)),false);
 assert.deepEqual(await store.loadByContentHash(SHA),state(1));
 const next=state(2,'b'.repeat(64));assert.equal(await store.compareAndSwap(ID,1,next),true);
 assert.equal(await store.compareAndSwap(ID,1,state(2)),false);
 assert.equal(await store.loadByContentHash(SHA),null);
 assert.deepEqual(await store.load(ID),next);
});
test('publications reflect revoked supplier approval without changing a publication row',async()=>{
 const {publications,revoke}=setup();assert.equal((await publications.getActive(COURSE)).supplier_approved,true);
 revoke();const p=await publications.getActive(COURSE);assert.equal(p.supplier_approved,false);assert.equal(p.licence_confirmed,false);
});
test('rejects unsafe storage configuration and references',async()=>{
 const {store}=setup();assert.throws(()=>learnerPersistence({supabaseUrl:'http://database.example',secretKey:'sb_secret_test'}));
 assert.throws(()=>store.load('not-uuid'));await assert.rejects(store.compareAndSwap(ID,null,state(2)),e=>e.code==='invalid_state_transition');
});
const verifiedRecord={
 attempt_id:ID,assignment_id:ID,learner_id:ID,online_course_id:COURSE,publication_id:ID,
 catalogue_course_id:'9007199254740993',supplier_id:ID,provider_record_id:'trusted-result',
 evidence_sha256:SHA,verified_score:85,verified_completed_at:'2026-01-01T12:00:00.000Z',template_version:'rrta-v1'
};
function verificationFixture(){
 let saved=null,posts=0;
 const fetchImpl=async(url,opts)=>{
  assert.equal(opts.headers.apikey,'sb_secret_test');
  if(url.pathname.endsWith('rrta_scorm_verified_completions')){
   assert.equal(opts.method,'POST');assert.equal(url.searchParams.get('on_conflict'),'attempt_id');
   assert.match(opts.headers.Prefer,/ignore-duplicates/);posts++;
   if(saved)return Response.json([]);
   saved={...JSON.parse(opts.body),certificate_job:'pending'};
   return Response.json([{attempt_id:saved.attempt_id}]);
  }
  if(url.pathname.endsWith('rrta_scorm_verified_read'))return Response.json(saved?[saved]:[]);
  if(url.pathname.endsWith('rrta_scorm_mapping_read'))return Response.json([{publication_id:ID,online_course_id:COURSE,catalogue_course_id:'9007199254740993',approved:true,template_version:'rrta-v1'}]);
  return Response.json([]);
 };
 return {...learnerPersistence({supabaseUrl:'https://database.example',secretKey:'sb_secret_test',lookupGovernance:async()=>null,fetchImpl}),posts:()=>posts};
}
test('verification persistence handles bigint ID and exact idempotent replay without overwriting',async()=>{
 const {verification,posts}=verificationFixture();
 assert.equal((await verification.getApprovedMapping(ID)).catalogue_course_id,verifiedRecord.catalogue_course_id);
 const first=await verification.recordVerifiedCompletion(verifiedRecord),again=await verification.recordVerifiedCompletion(verifiedRecord);
 assert.deepEqual(first,again);assert.equal(first.certificate_job,'pending');assert.equal(posts(),2);
 assert.equal((await verification.getAssignmentVerification(ID)).attempt_id,ID);
 await assert.rejects(verification.recordVerifiedCompletion({...verifiedRecord,provider_record_id:'different'}),e=>e.code==='verified_completion_conflict');
 await assert.rejects(verification.recordVerifiedCompletion({...verifiedRecord,catalogue_course_id:9007199254740992}),e=>e.code==='invalid_catalogue_reference');
});
test('certificate finalization calls only the narrow RPC with exact private object reference',async()=>{
 let calls=0;
 const {verification}=learnerPersistence({supabaseUrl:'https://database.example',secretKey:'sb_secret_test',lookupGovernance:async()=>null,fetchImpl:async(url,opts)=>{
  calls++;assert.equal(url.pathname,'/rest/v1/rpc/rrta_scorm_finalize_certificate');assert.equal(opts.method,'POST');
  const body=JSON.parse(opts.body);assert.equal(body.p_attempt_id,ID);assert.equal(body.p_pdf_sha256,SHA);assert.equal(body.p_certificate_number,'TEST-123');
  return Response.json([{certificate_id:'9007199254740993',certificate_job:'issued'}]);
 }});
 const input={attempt_id:ID,certificate_number:'TEST-123',issue_date:'2026-01-01',expiry_date:null,object_key:'scorm/'+ID+'/'+SHA+'.pdf',pdf_sha256:SHA};
 assert.equal((await verification.finalizeCertificate(input)).certificate_id,'9007199254740993');
 await assert.rejects(verification.finalizeCertificate({...input,object_key:'other/file.pdf'}));assert.equal(calls,1);
});
