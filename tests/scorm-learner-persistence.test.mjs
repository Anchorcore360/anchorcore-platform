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
