// A profile certificate is not a public asset. The API must prove self,
// Academy role or explicit direct management scope for every read/link.
import {LearnerError} from './learner-runtime.mjs';
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SHA=/^[a-f0-9]{64}$/;
const deny=(status,code)=>{throw new LearnerError(status,code);};
async function authorize(auth,profileId){
 const user=await auth.getUser();
 if(!UUID.test(user?.id||''))deny(401,'sign_in_required');
 const target=profileId??user.id;
 if(!UUID.test(target||''))deny(400,'invalid_profile');
 const [p,access]=await Promise.all([auth.getProfile(user.id),auth.getPortalAccess(user.id)]);
 if(!p||p.account_status!=='active'||p.login_enabled===false||p.must_change_password===true||
 [p.organisational_access_role,p.portal_access_role].some(r=>String(r||'').toLowerCase()==='external'))deny(403,'profile_access_required');
 if(access?.academy_admin===true)return target;
 if(target===user.id&&(access?.learner_portal===true||String(p.role||'').toLowerCase()==='learner'||p.permission_level==='super_user'))return target;
 if(access?.workforce_manager===true){
  const member=await auth.getManagedMember(user.id,target);
  if(member?.id===target&&[member.manager_1_id,member.manager_2_id,member.manager_3_id].includes(user.id))return target;
 }
 deny(404,'profile_not_found');
}
export function profileCertificates({repository,storage}){
 return {
  async list({auth,profileId,offset=0}){
   if(!Number.isSafeInteger(offset)||offset<0||offset>10000)deny(400,'invalid_offset');
   const id=await authorize(auth,profileId),rows=await repository.listProfileCertificates(id,offset);
   if(!Array.isArray(rows)||rows.length>51||rows.some(r=>r.learner_id!==id||!UUID.test(r.attempt_id||'')||typeof r.certificate_id!=='string'))deny(503,'invalid_certificate_response');
   await authorize(auth,id);
   return {profile_id:id,next_offset:rows.length>50?offset+50:null,certificates:rows.slice(0,50).map(r=>({
    attempt_id:r.attempt_id,certificate_id:r.certificate_id,title:r.course_title,certificate_number:r.certificate_number,issue_date:r.issue_date,expiry_date:r.expiry_date
   }))};
  },
  async open({auth,profileId,attemptId}){
   if(!UUID.test(attemptId||''))deny(400,'invalid_attempt');
   const id=await authorize(auth,profileId),r=await repository.getProfileCertificate(id,attemptId);
   if(!r||r.learner_id!==id||r.attempt_id!==attemptId||!SHA.test(r.pdf_sha256||'')||
      r.object_key!=='scorm/'+attemptId+'/'+r.pdf_sha256+'.pdf')deny(404,'certificate_not_found');
   await authorize(auth,id);
   if(!storage)deny(503,'certificate_storage_unavailable');
   return {url:await storage.signPrivatePdf(r.object_key),expires_in:60};
  }
 };
}
// Fixed private bucket, no arbitrary URL, no client-side service secret.
// Storage connector is disabled until the pilot's private bucket and
// scanner have been reviewed. The bucket must have cache-control: 0.
export function profileCertificateStorage({supabaseUrl,secretKey,bucket,fetchImpl=fetch}){
 const root=new URL(supabaseUrl);
 if(root.protocol!=='https:'||root.pathname!=='/'||root.username||root.password||root.search||root.hash||
  typeof secretKey!=='string'||!secretKey.startsWith('sb_secret_')||bucket!=='rrta-scorm-certificates')deny(500,'invalid_certificate_storage_config');
 return {async signPrivatePdf(key){
  if(!/^scorm\/[0-9a-f-]{36}\/[a-f0-9]{64}\.pdf$/i.test(key))deny(400,'invalid_certificate_reference');
  const path='/storage/v1/object/sign/'+bucket+'/'+key;
  let response;
  try{response=await fetchImpl(new URL(path,root),{method:'POST',headers:{apikey:secretKey,'Content-Type':'application/json'},body:JSON.stringify({expiresIn:60}),redirect:'error',cache:'no-store',signal:AbortSignal.timeout(10000)});}catch(_){deny(503,'certificate_storage_unavailable');}
  if(!response.ok)deny(503,'certificate_storage_unavailable');
  let body;try{body=await response.json();}catch(_){deny(503,'certificate_storage_unavailable');}
  // Supabase Storage returns a relative signedURL. Accept only this exact
  // object on the configured database origin, never a third-party URL.
  const raw=body?.signedURL;
  if(typeof raw!=='string'||!raw.startsWith('/object/sign/'))deny(503,'invalid_certificate_link');
  const signed=new URL('/storage/v1'+raw,root);
  if(signed.origin!==root.origin||signed.pathname!==path||!signed.searchParams.get('token')||signed.searchParams.getAll('token').length!==1||[...signed.searchParams.keys()].some(k=>k!=='token')||signed.hash)deny(503,'invalid_certificate_link');
  signed.searchParams.set('download','certificate.pdf');
  return signed.href;
 }};
}
