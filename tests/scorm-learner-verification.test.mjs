import test from 'node:test';
import assert from 'node:assert/strict';
import { reconcileVerifiedAttempt } from '../netlify/lib/scorm/learner-verification.mjs';
const id=n=>String(n).padStart(8,'0')+'-0000-4000-8000-000000000001';
const a={attempt_id:id(1),assignment_id:id(2),learner_id:id(3),course_id:id(4),publication_id:id(5),package_sha256:'a'.repeat(64),external_learner_id:'RRTA-synthetic',reported_status:'passed',reported_score:'85',started_at:'2026-01-01T12:00:00Z',finished_at:'2026-01-01T12:15:00Z'};
const p={id:id(5),course_id:id(4),package_id:id(6),supplier_id:id(7),sha256:a.package_sha256,enabled:true,licence_confirmed:true,data_sharing_reviewed:true,desktop_playback_verified:true,android_playback_verified:true,reporting_verified:true,supplier_approved:true,mastery_score:80,provider_course_reference:'example-course'};
const m={publication_id:p.id,online_course_id:a.course_id,catalogue_course_id:'9007199254740993',approved:true,template_version:'rrta-v1'};
const e={attempt_id:a.attempt_id,external_learner_id:a.external_learner_id,supplier_id:p.supplier_id,course_reference:p.provider_course_reference,provider_record_id:'supplier-result-1',evidence_sha256:'b'.repeat(64),status:'passed',score:85,completed_at:'2026-01-01T12:15:00Z'};
function setup({attempt=a,publication=p,mapping=m,evidence=e}={}){
 let writes=0,stored=null;
 const repository={getFinalAttempt:async()=>attempt,getActivePublication:async()=>publication,getApprovedMapping:async()=>mapping,recordVerifiedCompletion:async x=>{if(stored)return stored;writes++;return stored={...x,certificate_job:'pending'};}};
 const verifier={fetchConfirmedResult:async req=>{assert.equal(req.externalLearnerId,a.external_learner_id);return evidence;}};
 return {run:()=>reconcileVerifiedAttempt({attemptId:a.attempt_id,repository,verifier,now:()=>Date.parse('2026-01-02T00:00:00Z')}),writes:()=>writes};
}
test('independent evidence, exact identity and approved bigint mapping produce one queued verification',async()=>{
 const s=setup(),one=await s.run(),two=await s.run();assert.equal(s.writes(),1);assert.deepEqual(one,two);assert.equal(one.catalogue_course_id,'9007199254740993');assert.equal(one.verified_score,85);assert.equal(one.certificate_job,'pending');
});
test('reported pass alone, mismatched or replayed supplier result never requests issuance',async()=>{
 for(const evidence of [null,{...e,attempt_id:id(9)},{...e,external_learner_id:'RRTA-other'},{...e,supplier_id:id(8)},{...e,course_reference:'other-course'},{...e,score:82},{...e,completed_at:'2025-12-01T00:00:00Z'},{...e,evidence_sha256:'not-a-digest'},{...e,status:'failed'}]){
  const s=setup({evidence});await assert.rejects(s.run());assert.equal(s.writes(),0);
 }
});
test('unapproved mapping, UUID misuse, inactive publication and failed course never issue',async()=>{
 for(const options of [{mapping:{...m,approved:false}},{mapping:{...m,catalogue_course_id:a.course_id}},{mapping:null},{publication:{...p,enabled:false}},{attempt:{...a,reported_status:'failed'}},{publication:{...p,mastery_score:90}}]){
  const s=setup(options);await assert.rejects(s.run());assert.equal(s.writes(),0);
 }
});
