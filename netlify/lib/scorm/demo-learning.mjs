// Test assignments live exclusively in existing SCORM pilot attempt tables.
// The longer synthetic identifier binds an assignment to a fixed demo operative,
// package, owner and validated ZIP fingerprint. No live learning tables are written.
import { demoSlot, demoLearnerId } from './demo-identity.mjs';
import { HttpError } from './service.mjs';
import { listManagedPackages, integrationDraft } from './governance.mjs';
import { attemptSummary, SYNTHETIC_NAME } from './pilot.mjs';

const UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
export const DEMO_OPERATIVES=Object.freeze([{id:'01',name:'Demo Operative 01'},{id:'02',name:'Demo Operative 02'},{id:'03',name:'Demo Operative 03'}]);
async function validatedPackage({repo,store,user,pkg}){
  if(!UUID.test(pkg||''))throw new HttpError(400,'invalid_package','Choose a valid SCORM package.');
  const [record,status]=await Promise.all([repo.getPackage(pkg),store.get(user.id+'/'+pkg,{type:'json'})]);
  if(!record||record.owner_id!==user.id||record.archived||status?.status!=='validated'||!status.sha256||record.sha256!==status.sha256)throw new HttpError(409,'package_unavailable','Choose an unarchived, validated package from your staging folder.');
  return {record,status};
}
export async function makeDemoAssignment({repo,store,user,body}){
  const pkg=body?.package,slot=body?.operative;
  if(!DEMO_OPERATIVES.some(o=>o.id===slot))throw new HttpError(400,'invalid_operative','Choose a synthetic demo operative.');
  const {status}=await validatedPackage({repo,store,user,pkg});
  const learnerId=demoLearnerId(user.id,pkg,status.sha256,slot);
  // The existing unique (owner, package, attempt_no) constraint serialises parallel creates.
  for(let n=0;n<4;n++){
    const attempts=await repo.listAttempts(user.id,pkg),existing=attempts.find(a=>a.synthetic_learner_id===learnerId);
    if(existing)return {assignment:attemptSummary(existing),already_assigned:true,official:false};
    try{
      const a=await repo.createAttempt({owner_id:user.id,package_id:pkg,attempt_no:(attempts[0]?.attempt_no||0)+1,synthetic_learner_id:learnerId,synthetic_learner_name:SYNTHETIC_NAME});
      await repo.audit(user.id,'demo_learning_assigned','package',pkg,{attempt_id:a.id,operative:slot,official:false});
      return {assignment:attemptSummary(a),already_assigned:false,official:false};
    }catch(e){if(e.code!=='23505'&&e.cause?.code!=='23505')throw e}
  }
  throw new HttpError(409,'assignment_retry','Another assignment was created at the same time. Refresh and retry.');
}
// This is an intended catalogue mapping, not an assignment or accreditation write.
async function filingMapping(record,sb){
  const d=integrationDraft(record);
  if(!d)return {state:'not_prepared',online:null,accreditation:null,official:false};
  async function target(kind,id,title){
    if(!id)return {state:'new_required',id:null,title};
    try{
      const current=await sb.integrationTarget(kind,id);
      if(current)return {state:'existing',id,title:kind==='online'?current.title:current.description};
    }catch{}
    return {state:'unavailable',id,title};
  }
  const [online,accreditation]=await Promise.all([target('online',d.online_course_id,d.online_course_title||d.title),target('accreditation',d.accreditation_catalog_id,d.accreditation_title||d.title)]);
  const state=[online,accreditation].some(x=>x.state==='unavailable')?'review_required':[online,accreditation].some(x=>x.state==='new_required')?'new_entries_required':'draft_mapped';
  return {state,online,accreditation,official:false};
}
export async function demoLearningMatrix({sb,repo,store,evidenceStore,user}){
  const managed=await listManagedPackages({sb,repo,store,user});
  const courses=managed.filter(p=>!p.archived&&p.validation_status==='validated').map(p=>({id:p.package,title:p.display_name,supplier:p.supplier?.name||'RRTA / not specified'}));
  const assignments=[],previous=[];
  for(const course of courses){
    const {record,status}=await validatedPackage({repo,store,user,pkg:course.id});
    course.original_title=status.report?.title||course.title;
    course.mapping=await filingMapping(record,sb);
    const attempts=await repo.listAttempts(user.id,course.id);
    for(const a of attempts){
      const slot=demoSlot(a.synthetic_learner_id);
      if(slot&&a.synthetic_learner_id!==demoLearnerId(user.id,course.id,status.sha256,slot))continue;
      const passed=['passed','completed'].includes(a.lesson_status)&&Number(a.commit_count)>0;
      // Existing private supplier PDF is read by its exact attempt and ZIP key.
      const ev=await evidenceStore.get(user.id+'/'+course.id+'/'+a.id+'/'+record.sha256+'/record',{type:'json'});
      const certificate=ev&&ev.package_sha256===record.sha256&&ev.official===false?{number:ev.certificate_number,issued:ev.issued,renewal:ev.renewal,official:false,source:ev.source}:null;
      if(!slot&&!passed&&!certificate)continue;
      const row={package:course.id,course:course.title,operative:slot||null,learner_id:a.synthetic_learner_id,attempt_id:a.id,assigned_at:slot?a.started_at:null,status:a.lesson_status,score:a.score_raw,commits:a.commit_count,closed:a.closed,certificate,passed,filing_state:!passed?'result_pending':!certificate?'certificate_pending':course.mapping.state==='draft_mapped'?'draft_mapped_unverified':course.mapping.state,official:false};
      (slot?assignments:previous).push(row);
    }
  }
  return {official:false,operatives:DEMO_OPERATIVES,courses,assignments,previous};
}

