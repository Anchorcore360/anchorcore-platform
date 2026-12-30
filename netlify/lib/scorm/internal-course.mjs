// Scoped self-test publication and internal usage reporting. No external provider API.
// The caller must already have been authenticated by academyAdmin.
import { HttpError } from './service.mjs';
import { ensureSnapshot } from './pilot.mjs';
import { allowedOriginsFor } from './origins.mjs';
import { isGatewayToken, gatewayFetch } from './storage-gateway.mjs';
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SHA=/^[a-f0-9]{64}$/;
const fail=(status,code,message)=>{throw new HttpError(status,code,message);};
export async function prepareInternalTest({repo,store,sb,contentStore,user,body,createAssignment,snapshot=ensureSnapshot}){
  const pkg=String(body?.package||'').toLowerCase();
  if(!UUID.test(pkg)||!UUID.test(user?.id||''))fail(400,'invalid_package','Invalid package reference.');
  if(body.confirm!=='ASSIGN TEST')fail(400,'confirmation_required','Confirm the private test assignment.');
  const [record,status]=await Promise.all([repo.getPackage(pkg),store.get(user.id+'/'+pkg,{type:'json'})]);
  if(!record||record.owner_id!==user.id||record.archived||status?.status!=='validated'||status.extracted!==true||
      !SHA.test(status.sha256||'')||record.sha256!==status.sha256)fail(409,'package_not_ready','Validate this exact package in your private staging folder first.');
  const supplier=record.supplier_id&&await repo.getSupplier(record.supplier_id);
  if(!supplier||supplier.licensing_confirmed!==true||supplier.data_sharing_reviewed!==true||supplier.status!=='approved')fail(409,'licence_required','Link the approved supplier and record the licence and data-sharing review in Academy.');
  const index=await snapshot({sb,contentStore,userId:user.id,pkg,expectedSha:status.sha256});
  if(!index?.complete||index.sha256!==status.sha256||!Array.isArray(index.files)||!index.files.includes(index.launch_path))fail(409,'snapshot_unavailable','The validated content snapshot is unavailable.');
  const title=String(record.display_name||status.report?.title||'').replace(/[\u0000-\u001f\u007f]/g,' ').trim().slice(0,160);
  if(!title)fail(409,'title_required','A validated course title is required.');
  // Reuse only existing explicit exact-origin approvals. Do not auto-approve
  // scanned hosts. A private test does not certify or publish to other staff.
  const approvedOrigins=allowedOriginsFor({supplier,origins:await repo.listOrigins(supplier.id)});
  const result=await createAssignment({p_actor:user.id,p_package:pkg,p_supplier:supplier.id,p_sha:status.sha256,
    p_title:title,p_provider:String(supplier.name||'').trim().slice(0,120)});
  if(!UUID.test(result?.course_id||'')||!UUID.test(result?.assignment_id||''))fail(503,'assignment_unavailable','Unable to confirm the test assignment.');
  await repo.audit(user.id,'internal_scorm_test_assigned','package',pkg,{course_id:result.course_id,assignment_id:result.assignment_id,sha256:status.sha256});
  return {...result,external_origins:approvedOrigins,test_only:true};
}
export function internalCourseStorage({supabaseUrl,secretKey,fetchImpl=fetch}){
  const root=new URL(supabaseUrl);
  if(root.protocol!=='https:'||root.username||root.password||root.pathname!=='/'||root.hash||root.search||(!secretKey?.startsWith('sb_secret_')&&!isGatewayToken(secretKey)))fail(503,'storage_config','Internal learning storage is not configured.');
  async function request(path,method,body){
    const r=isGatewayToken(secretKey)?await gatewayFetch(root,secretKey,path,method,{},body,null,fetchImpl):await fetchImpl(new URL('/rest/v1/'+path,root),{method,headers:{apikey:secretKey,Accept:'application/json',...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{}),redirect:'error',cache:'no-store',signal:AbortSignal.timeout(10000)});
    if(!r.ok)fail(503,'internal_storage','Internal learning storage is unavailable.');
    const result=await r.json();
    if(!Array.isArray(result))fail(503,'internal_storage','Internal learning storage returned an invalid result.');
    return result;
  }
  return {
    async createAssignment(body){const rows=await request('rpc/rrta_scorm_assign_internal_test','POST',body);if(rows.length!==1)fail(503,'internal_storage','The test assignment could not be confirmed.');return rows[0];},
    async usage(){const rows=await request('rpc/rrta_scorm_internal_usage','POST',{});if(rows.length===1000)fail(503,'report_limit','Usage report requires pagination.');return rows;}
  };
}
