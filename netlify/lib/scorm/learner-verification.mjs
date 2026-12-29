// Server-side orchestration only. No public endpoint or provider adapter is
// registered until RRTA verifies the supplier's actual evidence contract.
// A course-reported pass on its own is never sufficient.
import { LearnerError, requirePublication } from './learner-runtime.mjs';
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SHA=/^[a-f0-9]{64}$/;
const BIGINT=/^[1-9][0-9]{0,18}$/;
const goodReference=v=>typeof v==='string'&&v.length>0&&v.length<=250&&!/[\x00-\x1f\x7f]/.test(v);
const fail=(status,code)=>{throw new LearnerError(status,code);};
const parseScore=x=>{
 if(x==null||x==='')return null;
 if(typeof x!=='number'&&typeof x!=='string')fail(422,'invalid_provider_score');
 const n=Number(x);if(!Number.isFinite(n)||n<0||n>100||String(x).trim()==='')fail(422,'invalid_provider_score');return n;
};
const passed=x=>x==='passed'||x==='completed';
export async function reconcileVerifiedAttempt({attemptId,repository,verifier,now=()=>Date.now()}){
 if(!UUID.test(attemptId||''))fail(400,'invalid_attempt');
 const a=await repository.getFinalAttempt(attemptId);
 if(!a||a.attempt_id!==attemptId)fail(404,'attempt_not_found');
 if(!passed(a.reported_status))fail(409,'attempt_not_passed');
 const p=requirePublication(await repository.getActivePublication(a.course_id),a.course_id);
 if(p.id!==a.publication_id||p.sha256!==a.package_sha256||!UUID.test(p.supplier_id||'')||!goodReference(p.provider_course_reference))fail(409,'verification_not_configured');
 const m=await repository.getApprovedMapping(p.id);
 // Bigint identifiers are strings, never cast online UUIDs to catalogue IDs.
 if(!m||m.publication_id!==p.id||m.online_course_id!==a.course_id||!BIGINT.test(m.catalogue_course_id||'')||
    BigInt(m.catalogue_course_id)>9223372036854775807n||m.approved!==true||!goodReference(m.template_version))
    fail(409,'certificate_mapping_missing');
 // The verifier must independently obtain and authenticate supplier evidence.
 // It is an injected trusted server adapter, never supplied by a learner request.
 const e=await verifier.fetchConfirmedResult({attemptId:a.attempt_id,externalLearnerId:a.external_learner_id,supplierId:p.supplier_id,courseReference:p.provider_course_reference});
 if(!e||e.attempt_id!==a.attempt_id||e.external_learner_id!==a.external_learner_id||
    e.supplier_id!==p.supplier_id||e.course_reference!==p.provider_course_reference||
    !goodReference(e.provider_record_id)||!SHA.test(e.evidence_sha256||'')||!passed(e.status))fail(409,'provider_evidence_mismatch');
 const completed=Date.parse(e.completed_at),started=Date.parse(a.started_at),finished=Date.parse(a.finished_at);
 if(!Number.isFinite(completed)||!Number.isFinite(started)||!Number.isFinite(finished)||completed<started||completed>now()||completed>finished+5*60*1000)
  fail(409,'provider_evidence_time_mismatch');
 const local=parseScore(a.reported_score),provider=parseScore(e.score);
 if(local!==provider|| (p.mastery_score!=null&&p.mastery_score!==''&&(provider===null||provider<Number(p.mastery_score))))fail(409,'provider_score_mismatch');
 // The persistence contract is transactional and idempotent by attempt,
 // provider-record identity and assignment. It must lock/recheck publication,
 // mapping and assignment identity; no direct write to legacy result columns.
 return repository.recordVerifiedCompletion({
  attempt_id:a.attempt_id,assignment_id:a.assignment_id,learner_id:a.learner_id,
  online_course_id:a.course_id,publication_id:p.id,catalogue_course_id:m.catalogue_course_id,
  supplier_id:p.supplier_id,provider_record_id:e.provider_record_id,evidence_sha256:e.evidence_sha256,
  verified_score:provider,verified_completed_at:new Date(completed).toISOString(),
  template_version:m.template_version
 });
}
