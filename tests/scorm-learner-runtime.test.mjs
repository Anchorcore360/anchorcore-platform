import test from 'node:test';
import assert from 'node:assert/strict';
import { learnerRuntime, authorizeAssignment, requirePublication } from '../netlify/lib/scorm/learner-runtime.mjs';
import { scorm12Runtime } from '../netlify/lib/scorm/runtime12.mjs';
const USER = '10000000-0000-4000-8000-000000000001';
const OTHER = '10000000-0000-4000-8000-000000000002';
const ASSIGNMENT = '20000000-0000-4000-8000-000000000001';
const COURSE = '30000000-0000-4000-8000-000000000001';
const PUB = '40000000-0000-4000-8000-000000000001';
const PACKAGE = '50000000-0000-4000-8000-000000000001';
const publication = {id:PUB,course_id:COURSE,package_id:PACKAGE,sha256:'a'.repeat(64),enabled:true,licence_confirmed:true,data_sharing_reviewed:true,desktop_playback_verified:true,android_playback_verified:true,reporting_verified:true,supplier_approved:true,mastery_score:80,max_attempts:3};
const course = {id:COURSE,is_active:true,is_test:false,scorm_version:'1.2'};
const assignment = {id:ASSIGNMENT,learner_id:USER,course_id:COURSE,online_courses:course};
const profile = {account_status:'active',login_enabled:true,role:'learner'};
function auth({user=USER,profileRow=profile,assignmentRow=assignment,portal=null}={}) {
  return {getUser:async()=>user?{id:user}:null,getProfile:async()=>profileRow,getPortalAccess:async()=>portal,getAssignment:async()=>assignmentRow};
}
function setup(verification) {
  let record=null, pub=publication, time=1000;
  const store={load:async()=>structuredClone(record),compareAndSwap:async(id,rev,next)=>{
    assert.equal(id,ASSIGNMENT);
    if((record?.revision??null)!==rev)return false;
    record=structuredClone(next);return true;
  }};
  const runtime=learnerRuntime({store,verification,publications:{getActive:async()=>pub},now:()=>time});
  const launch=(opts={})=>runtime.launch({auth:auth(),assignmentId:ASSIGNMENT,...opts});
  const send=(token,message,opts={})=>runtime.commit({auth:auth(),assignmentId:ASSIGNMENT,token,message,...opts});
  return {launch,send,store,status:(opts={})=>runtime.status({auth:auth(),assignmentId:ASSIGNMENT,...opts}),setPub:p=>{pub=p;},expire:()=>{time+=4*60*60*1000;}};
}
const rejects=(promise,code)=>assert.rejects(promise,e=>e.code===code);
test('authorises active learner and assigned course',async()=>assert.deepEqual(await authorizeAssignment({auth:auth(),assignmentId:ASSIGNMENT}), {userId:USER,assignmentId:ASSIGNMENT,courseId:COURSE}));
test('denies missing user',async()=>rejects(authorizeAssignment({auth:auth({user:null}),assignmentId:ASSIGNMENT}),'sign_in_required'));
test('denies disabled, password-change and external accounts',async()=>{for(const patch of [{login_enabled:false},{must_change_password:true},{portal_access_role:'external'},{account_status:'inactive'}])await rejects(authorizeAssignment({auth:auth({profileRow:{...profile,...patch}}),assignmentId:ASSIGNMENT}),'learner_access_required')});
test('denies cross-user assignment even with broad RLS',async()=>rejects(authorizeAssignment({auth:auth({user:OTHER}),assignmentId:ASSIGNMENT}),'assignment_not_found'));
test('denies inactive, test and SCORM 2004 courses',async()=>{for(const patch of [{is_active:false},{is_test:true},{scorm_version:'2004'}])await rejects(authorizeAssignment({auth:auth({assignmentRow:{...assignment,online_courses:{...course,...patch}}}),assignmentId:ASSIGNMENT}),'course_unavailable')});
test('publication requires every approval',()=>{for(const field of ['enabled','licence_confirmed','data_sharing_reviewed','desktop_playback_verified','android_playback_verified','reporting_verified','supplier_approved'])assert.throws(()=>requirePublication({...publication,[field]:false},COURSE),e=>e.code==='publication_not_approved')});
test('real SCORM shim initializes, saves, suspends and resumes with bookmark and suspend data',async()=>{
  const {launch,send,store}=setup(), first=await launch(), messages=[];
  assert.notEqual(first.initial.student_id,USER);assert.equal(first.initial.student_name,'RRTA Learner');
  const api=scorm12Runtime(first.initial,msg=>messages.push(msg));
  assert.equal(api.LMSInitialize(''),'true');
  assert.equal(api.LMSSetValue('cmi.core.lesson_status','incomplete'),'true');
  assert.equal(api.LMSSetValue('cmi.core.lesson_location','page-3'),'true');
  assert.equal(api.LMSSetValue('cmi.suspend_data','saved-session'),'true');
  assert.equal(api.LMSCommit(''),'true');
  assert.equal(api.LMSSetValue('cmi.core.exit','suspend'),'true');
  assert.equal(api.LMSSetValue('cmi.core.session_time','00:05:00'),'true');
  assert.equal(api.LMSFinish(''),'true');
  for(const msg of messages) await send(first.session_token,msg);
  const next=await launch(), resumed=scorm12Runtime(next.initial,()=>{});
  assert.equal(next.initial.student_id,first.initial.student_id);
  assert.equal(next.initial.entry,'resume');
  assert.equal(resumed.LMSInitialize(''),'true');
  assert.equal(resumed.LMSGetValue('cmi.core.lesson_location'),'page-3');
  assert.equal(resumed.LMSGetValue('cmi.suspend_data'),'saved-session');
  assert.equal(next.attempt.total_time,'0000:05:00.00');
  const persisted=await store.load(ASSIGNMENT);
  assert.notEqual(persisted.session.tokenHash,next.session_token);
});
test('finish records reported pass, never verified completion or certificate',async()=>{
  const {launch,send}=setup(), s=await launch();
  await send(s.session_token,{type:'initialize',seq:1});
  const result=await send(s.session_token,{type:'finish',seq:2,values:[['cmi.core.lesson_status','completed'],['cmi.core.score.raw','85']]});
  assert.equal(result.attempt.reported_status,'passed');assert.equal(result.attempt.verified,false);assert.equal(result.attempt.certificate_eligible,false);
  await rejects(launch(),'attempt_already_finished');
});
test('failed mastery score is reported failed',async()=>{const {launch,send}=setup(),s=await launch();await send(s.session_token,{type:'initialize',seq:1});const r=await send(s.session_token,{type:'finish',seq:2,values:[['cmi.core.lesson_status','passed'],['cmi.core.score.raw','50']]});assert.equal(r.attempt.reported_status,'failed');assert.equal(r.attempt.certificate_eligible,false)});
test('rejects forged read-only CMI and leaves sequence available for valid retry',async()=>{
 const {launch,send}=setup(),s=await launch();await send(s.session_token,{type:'initialize',seq:1});
 await rejects(send(s.session_token,{type:'commit',seq:2,values:[['cmi.core.student_name','Someone Else']]}),'invalid_cmi');
 const r=await send(s.session_token,{type:'commit',seq:2,values:[['cmi.core.lesson_location','p2']]});assert.equal(r.attempt.bookmark,'p2');
});
test('rejects skipped sequence and conflicting duplicate, accepts identical retry',async()=>{
 const {launch,send}=setup(),s=await launch(),init={type:'initialize',seq:1};
 await rejects(send(s.session_token,{type:'initialize',seq:2}),'session_sequence_conflict');
 await send(s.session_token,init);assert.equal((await send(s.session_token,init)).duplicate,true);
 await rejects(send(s.session_token,{type:'commit',seq:1,values:[]}),'session_sequence_conflict');
});
test('new launch invalidates old token',async()=>{const {launch,send}=setup();const a=await launch();await launch();await rejects(send(a.session_token,{type:'initialize',seq:1}),'session_not_found')});
test('rejects expired token and disabled or revoked publication on subsequent commit',async()=>{
 const {launch,send,expire,setPub}=setup(),s=await launch();
 await rejects(send(s.session_token,{type:'initialize',seq:1},{auth:auth({profileRow:{...profile,account_status:'inactive'}})}),'learner_access_required');
 setPub({...publication,enabled:false});await rejects(send(s.session_token,{type:'initialize',seq:1}),'publication_not_approved');
 setPub(publication);expire();await rejects(send(s.session_token,{type:'initialize',seq:1}),'session_expired');
});
test('parallel launches leave only one token current; CAS prevents stale writes',async()=>{
 const {launch,send}=setup(),sessions=await Promise.all([launch(),launch()]);
 const settled=await Promise.allSettled(sessions.map(s=>send(s.session_token,{type:'initialize',seq:1})));
 assert.equal(settled.filter(x=>x.status==='fulfilled').length,1);
});
test('accepts a visibility-change commit from existing shim',async()=>{
 const {launch,send}=setup(),s=await launch();await send(s.session_token,{type:'initialize',seq:1});
 const r=await send(s.session_token,{type:'commit',seq:2,reason:'hidden',values:[['cmi.core.lesson_location','x']]});assert.equal(r.attempt.bookmark,'x');
});

test('content capability is distinct from commit token and only hashes are persisted',async()=>{
 const {launch,send,store}=setup(),s=await launch();
 assert.notEqual(s.session_token,s.content_token);
 await rejects(send(s.content_token,{type:'initialize',seq:1}),'session_not_found');
 const saved=await store.load(ASSIGNMENT);
 assert.notEqual(saved.session.contentHash,s.content_token);
 assert.notEqual(saved.session.tokenHash,s.session_token);
 assert.equal(JSON.stringify(saved).includes(s.content_token),false);
 assert.equal(JSON.stringify(saved).includes(s.session_token),false);
});
test('explicit retry after a failed result starts fresh, preserves learner pseudonym and invalidates old session',async()=>{
 const {launch,send,status,store}=setup(),a=await launch();
 await send(a.session_token,{type:'initialize',seq:1});
 const result=await send(a.session_token,{type:'finish',seq:2,values:[['cmi.core.lesson_status','failed'],['cmi.core.score.raw','50'],['cmi.core.lesson_location','last']]});
 assert.equal(result.attempt.can_retry,true);assert.equal(result.attempt.attempt_number,1);
 await rejects(launch(),'attempt_already_finished');
 const b=await launch({mode:'retry',previousAttemptId:a.attempt.attempt_id});
 assert.equal(b.attempt.attempt_number,2);assert.notEqual(b.attempt.attempt_id,a.attempt.attempt_id);
 assert.equal(b.initial.student_id,a.initial.student_id);assert.equal(b.initial.entry,'ab-initio');assert.deepEqual(b.initial.values,[]);
 assert.equal(b.attempt.reported_status,'not attempted');assert.equal((await status()).attempt.attempt_number,2);
 await rejects(send(a.session_token,{type:'initialize',seq:1}),'session_not_found');
 assert.equal((await store.load(ASSIGNMENT)).sessionCount,1);
});
test('retry permission is version-pinned, respects the configured cap and cannot overwrite a passing result',async()=>{
 const {launch,send,setPub}=setup();setPub({...publication,max_attempts:2});
 const a=await launch();await send(a.session_token,{type:'initialize',seq:1});
 await send(a.session_token,{type:'finish',seq:2,values:[['cmi.core.lesson_status','failed']]});
 const b=await launch({mode:'retry',previousAttemptId:a.attempt.attempt_id});
 await send(b.session_token,{type:'initialize',seq:1});
 const r=await send(b.session_token,{type:'finish',seq:2,values:[['cmi.core.lesson_status','failed']]});
 assert.equal(r.attempt.can_retry,false);await rejects(launch({mode:'retry',previousAttemptId:b.attempt.attempt_id}),'retry_not_available');
 const c=setup(),p=await c.launch();await c.send(p.session_token,{type:'initialize',seq:1});
 await c.send(p.session_token,{type:'finish',seq:2,values:[['cmi.core.lesson_status','passed'],['cmi.core.score.raw','90']]});
 await rejects(c.launch({mode:'retry',previousAttemptId:p.attempt.attempt_id}),'retry_not_available');
});
test('simultaneous explicit retries cannot displace the winning retry',async()=>{
 const {launch,send}=setup(),a=await launch();await send(a.session_token,{type:'initialize',seq:1});
 await send(a.session_token,{type:'finish',seq:2,values:[['cmi.core.lesson_status','failed']]});
 const options={mode:'retry',previousAttemptId:a.attempt.attempt_id};
 const results=await Promise.allSettled([launch(options),launch(options)]);
 assert.equal(results.filter(x=>x.status==='fulfilled').length,1);
});
test('device switch carries forward only acknowledged time, even if no LMSFinish',async()=>{
 const {launch,send}=setup(),a=await launch();await send(a.session_token,{type:'initialize',seq:1});
 await send(a.session_token,{type:'commit',seq:2,values:[['cmi.core.session_time','00:05:00'],['cmi.core.lesson_location','page2']]});
 const b=await launch(),c=await launch();
 assert.equal(b.attempt.total_time,'0000:05:00.00');assert.equal(c.attempt.total_time,'0000:05:00.00');
 await send(c.session_token,{type:'initialize',seq:1});
 const done=await send(c.session_token,{type:'finish',seq:2,values:[['cmi.core.lesson_status','passed'],['cmi.core.session_time','00:02:00']]});
 assert.equal(done.attempt.total_time,'0000:07:00.00');
});

test('learner status shows separately verified result only when identity matches',async()=>{
 let verified=null;
 const {launch,send,status}=setup({getAssignmentVerification:async()=>verified});
 const s=await launch();await send(s.session_token,{type:'initialize',seq:1});
 const done=await send(s.session_token,{type:'finish',seq:2,values:[['cmi.core.lesson_status','passed'],['cmi.core.score.raw','85']]});
 assert.equal((await status()).attempt.verified,false);
 verified={attempt_id:done.attempt.attempt_id,assignment_id:ASSIGNMENT,learner_id:USER,online_course_id:COURSE,verified_score:85,verified_completed_at:'2026-01-01T00:00:00Z',certificate_job:'issued'};
 const r=await status();assert.equal(r.attempt.verified,true);assert.equal(r.attempt.certificate_status,'issued');
 verified={...verified,learner_id:OTHER};await rejects(status(),'invalid_verification_response');
});


test('private-only release refuses general learner assignments',async()=>{
  const rt=learnerRuntime({privateTestOnly:true,store:{load:async()=>assert.fail('must not load')},publications:{getActive:async()=>publication}});
  await rejects(rt.launch({auth:auth(),assignmentId:ASSIGNMENT}),'publication_not_approved');
});

test('shared workspace trials allow assigned learners but never official certificate eligibility',async()=>{
 const s=setup({getAssignmentVerification:async()=>{throw Error('trial must not access official verification');}});
 s.setPub({...publication,workspace_trial:true,desktop_playback_verified:false,android_playback_verified:false,reporting_verified:false,allowed_origins:[]});
 const launched=await s.launch();
 assert.equal(launched.attempt.certificate_eligible,false);
 assert.equal((await s.store.load(ASSIGNMENT)).testCourse,true);
 await rejects(s.status({auth:auth({user:OTHER})}),'assignment_not_found');
 assert.equal((await s.status()).attempt.verified,false);
 assert.throws(()=>requirePublication({...publication,workspace_trial:true,allowed_origins:[],supplier_approved:false},COURSE,USER));
 assert.throws(()=>requirePublication({...publication,workspace_trial:true,allowed_origins:[],test_learner_id:OTHER},COURSE,USER));
});
