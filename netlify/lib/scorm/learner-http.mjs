// Transport adapter for authenticated desktop/native requests. No production route
// is registered here until isolation, actual package playback and reporting pass.
import { LearnerError } from './learner-runtime.mjs';
import { LEARNER_CONTENT_PREFIX } from './learner-content.mjs';
const API='/api/scorm/learner/';
const JSON_HEADERS={'Cache-Control':'no-store','Content-Type':'application/json; charset=utf-8','X-Content-Type-Options':'nosniff','Content-Security-Policy':"sandbox; default-src 'none'; frame-ancestors 'none'",'Referrer-Policy':'no-referrer'};
const json=(status,payload)=>new Response(JSON.stringify(payload),{status,headers:JSON_HEADERS});
const fail=(status,code)=>{throw new LearnerError(status,code);};
async function body(req){
 if(!/^application\/json(?:;|$)/i.test(req.headers.get('content-type')||''))fail(415,'json_required');
 const limit=600*1024,reader=req.body?.getReader();if(!reader)fail(400,'invalid_request');
 let size=0;const chunks=[];
 for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>limit){await reader.cancel();fail(413,'message_too_large');}chunks.push(Buffer.from(value));}
 try{return JSON.parse(Buffer.concat(chunks).toString('utf8'));}catch(_){fail(400,'invalid_request');}
}
export function learnerHandler({enabled=false,appOrigin,sandboxOrigin,runtime,content,makeAuth,managerReport,profileDocuments,privateTestOnly=false}){
 return async req=>{
  try{
   const url=new URL(req.url);if(!enabled)fail(404,'not_found');
   if(url.origin===sandboxOrigin){
    if(!url.pathname.startsWith(LEARNER_CONTENT_PREFIX)||!['GET','HEAD'].includes(req.method))fail(404,'not_found');
    const rest=url.pathname.slice(LEARNER_CONTENT_PREFIX.length),slash=rest.indexOf('/');
    if(slash<1)fail(404,'not_found');
    const response=await content.serve({token:rest.slice(0,slash),path:rest.slice(slash+1),requestOrigin:url.origin});
    return new Response(req.method==='HEAD'?null:response.body,{status:response.status,headers:response.headers});
   }
   if(url.origin!==appOrigin||!['status','launch','commit','manager-report','certificate-list','certificate-open'].includes(url.pathname.slice(API.length))||!url.pathname.startsWith(API))fail(404,'not_found');
   if(req.method!=='POST')fail(405,'method_not_allowed');
   const origin=req.headers.get('origin');
   if(origin&&origin!==appOrigin)fail(403,'origin_not_allowed');
   const auth=makeAuth(req),input=await body(req);
   if(!input||Array.isArray(input)||typeof input!=='object')fail(400,'invalid_request');
   const common={auth,assignmentId:input.assignment_id};
   const type=url.pathname.slice(API.length);
   if(privateTestOnly&&['manager-report','certificate-list','certificate-open'].includes(type))fail(404,'not_found');
   if(type==='certificate-list'||type==='certificate-open'){
    if(!profileDocuments)fail(404,'not_found');
    const args={auth,profileId:input.profile_id};
    return json(200,type==='certificate-list'?await profileDocuments.list({...args,offset:input.offset??0}):await profileDocuments.open({...args,attemptId:input.attempt_id}));
   }
   if(type==='manager-report'){
    if(!managerReport)fail(404,'not_found');
    return json(200,await managerReport({auth,memberId:input.member_id,offset:input.offset??0}));
   }
   if(type==='status')return json(200,await runtime.status(common));
   if(type==='launch')return json(200,await content.describe(await runtime.launch({...common,mode:input.mode,previousAttemptId:input.previous_attempt_id})));
   return json(200,await runtime.commit({...common,token:input.session_token,message:input.message}));
  }catch(e){return json(e instanceof LearnerError?e.status:503,{error:e instanceof LearnerError?e.code:'learner_service_unavailable'});}
 };
}

