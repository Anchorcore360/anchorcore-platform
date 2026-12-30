import test from 'node:test';
import assert from 'node:assert/strict';
import { createLearnerAuth } from '../netlify/lib/scorm/learner-auth.mjs';
import { authorizeAssignment } from '../netlify/lib/scorm/learner-runtime.mjs';
const USER='10000000-0000-4000-8000-000000000001',ASSIGNMENT='20000000-0000-4000-8000-000000000001',COURSE='30000000-0000-4000-8000-000000000001';
const base='https://example.supabase.co';
const token='test.header.signature-longer-than-20';
const request=new Request('https://example.net/api/scorm/learner/session',{headers:{authorization:'Bearer '+token}});
const baseOptions={request,supabaseUrl:base,publishableKey:'sb_publishable_test'};
test('verified user identity and read-only RLS-scoped learner assignment queries',async()=>{
 const calls=[];
 const auth=createLearnerAuth({...baseOptions,fetchImpl:async (url,options)=>{
  calls.push([url,options]);
  const paths={'/auth/v1/user':{id:USER},'/rest/v1/profiles':[{role:'learner',account_status:'active',login_enabled:true}],'/rest/v1/portal_access':[], '/rest/v1/online_course_assignments':[{id:ASSIGNMENT,learner_id:USER,course_id:COURSE,online_courses:{id:COURSE,is_active:true,is_test:false,scorm_version:'1.2'}}]};
  return Response.json(paths[url.pathname]);
 }});
 assert.deepEqual(await authorizeAssignment({auth,assignmentId:ASSIGNMENT}),{userId:USER,assignmentId:ASSIGNMENT,courseId:COURSE});
 assert.equal(calls.length,4);
 for(const [url,options] of calls){assert.equal(url.origin,base);assert.equal(options.headers.Authorization,'Bearer '+token);assert.equal(options.redirect,'error');assert.equal(options.method,undefined);}
 const assign=calls.find(([url])=>url.pathname.endsWith('online_course_assignments'))[0];
 assert.equal(assign.searchParams.get('learner_id'),'eq.'+USER);
 assert.equal(assign.searchParams.get('id'),'eq.'+ASSIGNMENT);
});
test('no auth token, HTTP origin, privileged key rejected before network',()=>{
 assert.throws(()=>createLearnerAuth({...baseOptions,request:new Request('https://example.net')}),e=>e.code==='sign_in_required');
 assert.throws(()=>createLearnerAuth({...baseOptions,supabaseUrl:'http://example.net'}),e=>e.code==='invalid_auth_configuration');
 assert.throws(()=>createLearnerAuth({...baseOptions,publishableKey:'sb_secret_example'}),e=>e.code==='invalid_auth_configuration');
});
test('auth service failure and expired token fail closed',async()=>{
 for(const [status,code] of [[401,'sign_in_required'],[403,'learner_access_required'],[500,'auth_service_unavailable']]){
 const auth=createLearnerAuth({...baseOptions,fetchImpl:async()=>new Response('',{status})});
 await assert.rejects(auth.getUser(),e=>e.code===code);
 }
});
test('anonymous auth user is rejected',async()=>{
 const auth=createLearnerAuth({...baseOptions,fetchImpl:async()=>Response.json({id:USER,is_anonymous:true})});
 assert.equal(await auth.getUser(),null);
});
