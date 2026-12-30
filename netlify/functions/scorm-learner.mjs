// Disabled by default, including preview deploys. A production release requires
// the approved isolated host, storage configuration and the reviewed migration.
import { getStore } from '@netlify/blobs';
import { drizzleRepo } from '../lib/scorm/repo-drizzle.mjs';
import { productionSandbox } from '../lib/scorm/production-sandbox.generated.mjs';
import { learnerRuntime } from '../lib/scorm/learner-runtime.mjs';
import { createLearnerAuth } from '../lib/scorm/learner-auth.mjs';
import { learnerPersistence } from '../lib/scorm/learner-persistence.mjs';
import { learnerGovernance } from '../lib/scorm/learner-governance.mjs';
import { learnerContent } from '../lib/scorm/learner-content.mjs';
import { managerVerification } from '../lib/scorm/manager-verification.mjs';
import { profileCertificates, profileCertificateStorage } from '../lib/scorm/profile-certificates.mjs';
import { learnerHandler } from '../lib/scorm/learner-http.mjs';

const unavailable=(status)=>new Response(JSON.stringify({error:status===404?'not_found':'learner_service_unavailable'}),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store','Content-Security-Policy':"sandbox; default-src 'none'; frame-ancestors 'none'",'X-Content-Type-Options':'nosniff'}});
export default async req=>{
 if(process.env.RRTA_SCORM_LEARNER_ENABLED!=='true'||!productionSandbox)return unavailable(404);
 try{
  const {appOrigin,sandboxOrigin}=productionSandbox;
  const supabaseUrl=process.env.RRTA_SCORM_SUPABASE_URL,publishableKey=process.env.RRTA_SCORM_SUPABASE_PUBLISHABLE_KEY,secretKey=process.env.RRTA_SCORM_STORAGE_SECRET;
  if(!supabaseUrl||!publishableKey||!secretKey)return unavailable(503);
  const persistence=learnerPersistence({supabaseUrl,secretKey,lookupGovernance:learnerGovernance(drizzleRepo())});
  // General assignments and certificate/manager endpoints remain disabled during private test.
  const privateTestOnly=process.env.RRTA_SCORM_GENERAL_RELEASE!=='true';
  const runtime=learnerRuntime({...persistence,privateTestOnly});
  const content=learnerContent({...persistence,privateTestOnly,appOrigin,sandboxOrigin,contentStore:getStore({name:'scorm-pilot-content',consistency:'strong'})});
  const storage=process.env.RRTA_SCORM_CERTIFICATE_BUCKET==='rrta-scorm-certificates'?profileCertificateStorage({supabaseUrl,secretKey,bucket:process.env.RRTA_SCORM_CERTIFICATE_BUCKET}):undefined;
  const profileDocuments=profileCertificates({repository:persistence.verification,storage});
  return await learnerHandler({enabled:true,privateTestOnly,appOrigin,sandboxOrigin,runtime,content,profileDocuments,managerReport:args=>managerVerification({...args,verification:persistence.verification}),makeAuth:request=>createLearnerAuth({request,supabaseUrl,publishableKey})})(req);
 }catch(_){return unavailable(503);}
};
export const config={path:['/api/scorm/learner/status','/api/scorm/learner/launch','/api/scorm/learner/commit','/api/scorm/learner/manager-report','/api/scorm/learner/certificate-list','/api/scorm/learner/certificate-open','/api/scorm/learner/content/*']};

