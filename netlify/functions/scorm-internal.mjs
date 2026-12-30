// Academy-only internal learning workflow. Disabled until isolated storage,
// production content guard and the shared learner service have been verified.
import { getStore } from '@netlify/blobs';
import { drizzleRepo } from '../lib/scorm/repo-drizzle.mjs';
import { productionSandbox } from '../lib/scorm/production-sandbox.generated.mjs';
import { academyAdmin, json, readJson, requireSameOrigin, errorResponse } from '../lib/scorm/http.mjs';
import { prepareInternalTest, internalCourseStorage } from '../lib/scorm/internal-course.mjs';
export default async req=>{
 try{
  const url=new URL(req.url);
  if(process.env.RRTA_SCORM_LEARNER_ENABLED!=='true'||!productionSandbox||url.origin!==productionSandbox.appOrigin)return json(404,{error:'Internal learning is not enabled yet.'});
  requireSameOrigin(req);
  const {user,sb}=await academyAdmin(req);
  const storage=internalCourseStorage({supabaseUrl:process.env.RRTA_SCORM_SUPABASE_URL,secretKey:process.env.RRTA_SCORM_STORAGE_SECRET});
  if(req.method==='GET'&&url.pathname==='/api/scorm/internal/usage')return json(200,{courses:await storage.usage()});
  if(req.method==='POST'&&url.pathname==='/api/scorm/internal/test'){
   const body=await readJson(req,8192);
   return json(200,await prepareInternalTest({repo:drizzleRepo(),store:getStore({name:'scorm-validation-status',consistency:'strong'}),contentStore:getStore({name:'scorm-pilot-content',consistency:'strong'}),sb,user,body,createAssignment:storage.createAssignment}));
  }
  return json(405,{error:'Method not allowed.'});
 }catch(e){return errorResponse(e,'[scorm-internal]');}
};
export const config={path:['/api/scorm/internal/test','/api/scorm/internal/usage']};
