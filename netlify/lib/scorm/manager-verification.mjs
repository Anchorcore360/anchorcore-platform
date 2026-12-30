// Read-only manager report: use the caller's own RLS scope, then confirm
// the explicit manager relationship and only query those assignment IDs.
import { LearnerError } from './learner-runtime.mjs';
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const deny=(status,code)=>{throw new LearnerError(status,code);};
export async function managerVerification({auth,verification,memberId,offset=0}){
 if(!UUID.test(memberId||'')||!Number.isSafeInteger(offset)||offset<0||offset>10000)deny(400,'invalid_member_request');
 const manager=await auth.getUser();
 if(!UUID.test(manager?.id||''))deny(401,'sign_in_required');
 const [profile,access]=await Promise.all([auth.getProfile(manager.id),auth.getPortalAccess(manager.id)]);
 if(!profile||profile.account_status!=='active'||profile.login_enabled===false||profile.must_change_password===true||
    [profile.organisational_access_role,profile.portal_access_role].some(r=>String(r||'').toLowerCase()==='external')||
    access?.workforce_manager!==true)deny(403,'manager_access_required');
 const member=await auth.getManagedMember(manager.id,memberId);
 if(!member||member.id!==memberId||![member.manager_1_id,member.manager_2_id,member.manager_3_id].includes(manager.id))deny(404,'member_not_found');
 const assignments=await auth.getMemberAssignments(memberId,offset);
 if(assignments.some(x=>x.learner_id!==memberId||!UUID.test(x.id||'')||!UUID.test(x.course_id||'')))deny(503,'invalid_assignment_response');
 const eligible=assignments.slice(0,50).filter(x=>x.online_courses?.id===x.course_id&&x.online_courses?.is_active===true&&x.online_courses?.is_test===false&&x.online_courses?.scorm_version==='1.2');
 const results=await verification.listAssignmentVerifications(eligible.map(x=>x.id));
 const byId=new Map(results.map(x=>[x.assignment_id,x]));
 if(byId.size!==results.length||results.some(x=>!eligible.some(y=>y.id===x.assignment_id&&y.course_id===x.online_course_id)||x.learner_id!==memberId||!['pending','failed','issued'].includes(x.certificate_job)))deny(503,'invalid_verification_response');
 // Reconfirm relationship and role after the privileged lookup; never return
 // supplier evidence, session state or unverified grades to a manager.
 const [again,latestAccess,latestProfile]=await Promise.all([auth.getManagedMember(manager.id,memberId),auth.getPortalAccess(manager.id),auth.getProfile(manager.id)]);
 if(again?.id!==memberId||![again.manager_1_id,again.manager_2_id,again.manager_3_id].includes(manager.id)||
    latestAccess?.workforce_manager!==true||latestProfile?.account_status!=='active'||latestProfile.login_enabled===false||
    latestProfile.must_change_password===true||[latestProfile.organisational_access_role,latestProfile.portal_access_role].some(r=>String(r||'').toLowerCase()==='external'))deny(403,'manager_access_required');
 return {member_id:memberId,next_offset:assignments.length>50?offset+50:null,courses:eligible.map(x=>{
  const r=byId.get(x.id);
  return {assignment_id:x.id,course_id:x.course_id,title:String(x.online_courses.title||'Online course'),
    verified:r!=null,score:r?.verified_score??null,completed_at:r?.verified_completed_at??null,certificate_status:r?.certificate_job??null};
 })};
}
