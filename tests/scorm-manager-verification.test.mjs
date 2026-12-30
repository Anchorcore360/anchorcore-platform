import test from 'node:test';
import assert from 'node:assert/strict';
import {managerVerification} from '../netlify/lib/scorm/manager-verification.mjs';
const id=n=>String(n).padStart(8,'0')+'-0000-4000-8000-000000000001';
const manager=id(1),member=id(2),assignment=id(3),course=id(4);
const profile={account_status:'active',login_enabled:true}, access={workforce_manager:true};
const relationship={id:member,manager_2_id:manager};
const assigned={id:assignment,learner_id:member,course_id:course,online_courses:{id:course,title:'Synthetic course',is_active:true,is_test:false,scorm_version:'1.2'}};
const result={assignment_id:assignment,attempt_id:id(5),learner_id:member,online_course_id:course,verified_score:90,verified_completed_at:'2026-01-01T00:00:00Z',certificate_job:'issued',evidence_sha256:'hidden',provider_record_id:'hidden'};
function setup(changes={},results=[result]){
 let reads=0;
 const auth={getUser:async()=>({id:manager}),getProfile:async()=>profile,getPortalAccess:async()=>access,getManagedMember:async()=>relationship,getMemberAssignments:async()=>[assigned],...changes};
 return {reads:()=>reads,run:()=>managerVerification({auth,memberId:member,verification:{listAssignmentVerifications:async ids=>{reads++;assert.deepEqual(ids,[assignment]);return results;}}})};
}
test('manager sees only assigned team course verified result and safe fields',async()=>{
 const s=setup();const r=await s.run();assert.equal(s.reads(),1);
 assert.deepEqual(r.courses,[{assignment_id:assignment,course_id:course,title:'Synthetic course',verified:true,score:90,completed_at:result.verified_completed_at,certificate_status:'issued'}]);
});
test('a reported result without verification is not reported as compliant',async()=>{
 const r=await setup({},[]).run();assert.equal(r.courses[0].verified,false);assert.equal(r.courses[0].score,null);
});
test('manager role and team relationship required before privileged lookup',async()=>{
 for(const patch of [{getPortalAccess:async()=>({workforce_manager:false})},{getProfile:async()=>({...profile,account_status:'inactive'})},{getManagedMember:async()=>({...relationship,manager_2_id:id(9)})},{getMemberAssignments:async()=>[{...assigned,learner_id:id(9)}]}]){
  const s=setup(patch);await assert.rejects(s.run());assert.equal(s.reads(),0);
 }
});
test('wrong result association and revoked team relationship fail closed',async()=>{
 await assert.rejects(setup({},[{...result,learner_id:id(9)}]).run(),e=>e.code==='invalid_verification_response');
 let n=0;const s=setup({getManagedMember:async()=>++n===1?relationship:null});await assert.rejects(s.run(),e=>e.code==='manager_access_required');
});
