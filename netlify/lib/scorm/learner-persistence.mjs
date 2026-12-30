// Staged durable state adapter. Server-only; never import in web/native bundles.
// Uses single-row, revision-conditional updates for atomic compare-and-swap.
import { LearnerError } from './learner-runtime.mjs';
import { isGatewayToken, gatewayFetch } from './storage-gateway.mjs';
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SHA=/^[a-f0-9]{64}$/;
const valid=(v,pattern)=>{if(!pattern.test(v||''))throw new LearnerError(400,'invalid_storage_reference');return v;};
const stateTable='rrta_scorm_runtime_states', publicationTable='rrta_scorm_publications';

export function learnerPersistence({supabaseUrl,secretKey,lookupGovernance,fetchImpl=fetch}) {
  const root=new URL(supabaseUrl);
  if(root.protocol!=='https:'||root.username||root.password||root.pathname!=='/'||root.hash||root.search||
     typeof secretKey!=='string'||(!secretKey.startsWith('sb_secret_')&&!isGatewayToken(secretKey)))throw new LearnerError(500,'invalid_storage_configuration');
  async function request(table,method,params,body,prefer,maxRows=1) {
    const url=new URL('/rest/v1/'+table,root);
    for(const [k,v] of Object.entries(params||{}))url.searchParams.set(k,v);
    const headers={apikey:secretKey,Accept:'application/json'};
    if(body!==undefined)headers['Content-Type']='application/json';
    if(prefer)headers.Prefer=prefer;
    let r;
    try{r=isGatewayToken(secretKey)?await gatewayFetch(root,secretKey,table,method,params,body,prefer,fetchImpl):await fetchImpl(url,{method,headers,redirect:'error',cache:'no-store',signal:AbortSignal.timeout(10000),...(body!==undefined?{body:JSON.stringify(body)}:{})});}
    catch(_){throw new LearnerError(503,'runtime_storage_unavailable');}
    if(!r.ok)throw new LearnerError(503,'runtime_storage_unavailable');
    let rows;
    try{rows=await r.json();}catch(_){throw new LearnerError(503,'invalid_storage_response');}
    if(!Array.isArray(rows)||rows.length>maxRows)throw new LearnerError(503,'invalid_storage_response');
    return maxRows===1?rows[0]||null:rows;
  }
  const getState=async filters=>{
    const row=await request(stateTable,'GET',{select:'assignment_id,revision,content_hash,state',limit:'2',...filters});
    if(!row)return null;
    if(row.state?.assignmentId!==row.assignment_id||row.state?.revision!==row.revision||
       row.state?.session?.contentHash!==row.content_hash)throw new LearnerError(503,'invalid_storage_response');
    return row.state;
  };
  const store={
    load(id){return getState({assignment_id:'eq.'+valid(id,UUID)});},
    loadByContentHash(hash){return getState({content_hash:'eq.'+valid(hash,SHA)});},
    async compareAndSwap(id,expectedRevision,next){
      valid(id,UUID);
      if(next?.assignmentId!==id||next.revision!==(expectedRevision??0)+1||
         !Number.isSafeInteger(next.revision)||next.revision<1||!SHA.test(next.session?.contentHash||''))
        throw new LearnerError(500,'invalid_state_transition');
      const row={assignment_id:id,revision:next.revision,content_hash:next.session.contentHash,state:next,updated_at:new Date().toISOString()};
      const changed=expectedRevision===null
        ?await request(stateTable,'POST',{on_conflict:'assignment_id',select:'assignment_id,revision'},row,'resolution=ignore-duplicates,return=representation')
        :await request(stateTable,'PATCH',{assignment_id:'eq.'+id,revision:'eq.'+expectedRevision,select:'assignment_id,revision'},row,'return=representation');
      if(changed&&(changed.assignment_id!==id||changed.revision!==next.revision))throw new LearnerError(503,'invalid_storage_response');
      return Boolean(changed);
    }
  };
  const publications={
    async getActive(courseId){
      const row=await request(publicationTable,'GET',{select:'*',course_id:'eq.'+valid(courseId,UUID),enabled:'eq.true',limit:'2'});
      if(!row)return null;
      // Recheck live Academy supplier/package approval; a stale publication row is insufficient.
      const governance=await lookupGovernance(row.package_id);
      const validGovernance=governance?.sha256===row.sha256&&governance?.supplier_id===row.supplier_id;
      return {...row,archived:!validGovernance||governance.archived===true,
        licence_confirmed:row.licence_confirmed===true&&validGovernance&&governance.licence_confirmed===true,
        data_sharing_reviewed:row.data_sharing_reviewed===true&&validGovernance&&governance.data_sharing_reviewed===true,
        supplier_approved:validGovernance&&governance.supplier_approved===true,
        supplier_suspended:!validGovernance||governance.supplier_suspended===true,
        allowed_origins:validGovernance&&governance.supplier_approved===true?governance.allowed_origins||[]:[]};
    }
  };
  // Verification remains server-only. The SQL draft returns bigint IDs
  // as text through restricted views, avoiding silent JSON precision loss.
  const getFinalAttempt=async id=>request('rrta_scorm_attempt_results','GET',{select:'*',attempt_id:'eq.'+valid(id,UUID),limit:'2'});
  const getVerified=async id=>request('rrta_scorm_verified_read','GET',{select:'*',attempt_id:'eq.'+valid(id,UUID),limit:'2'});
  const verification={
    getFinalAttempt,
    getCertificateJob:getVerified,
    async listProfileCertificates(learnerId,offset=0){
      if(!Number.isSafeInteger(offset)||offset<0||offset>10000)throw new LearnerError(400,'invalid_offset');
      return request('rrta_scorm_profile_certificates','GET',{select:'learner_id,attempt_id,certificate_id,course_title,certificate_number,issue_date,expiry_date',learner_id:'eq.'+valid(learnerId,UUID),order:'issue_date.desc,attempt_id.asc',limit:'51',offset:String(offset)},undefined,undefined,51);
    },
    getProfileCertificate(learnerId,attemptId){
      return request('rrta_scorm_profile_certificates','GET',{select:'learner_id,attempt_id,certificate_id,object_key,pdf_sha256',learner_id:'eq.'+valid(learnerId,UUID),attempt_id:'eq.'+valid(attemptId,UUID),limit:'2'});
    },
    async finalizeCertificate(input){
      const attempt=valid(input.attempt_id,UUID);
      const hash=valid(input.pdf_sha256,SHA);
      if(input.object_key!=='scorm/'+attempt+'/'+hash+'.pdf')throw new LearnerError(400,'invalid_certificate_reference');
      const row=await request('rpc/rrta_scorm_finalize_certificate','POST',{},{
        p_attempt_id:attempt,p_certificate_number:input.certificate_number,p_issue_date:input.issue_date,
        p_expiry_date:input.expiry_date,p_object_key:input.object_key,p_pdf_sha256:hash
      });
      if(row?.certificate_job!=='issued'||typeof row.certificate_id!=='string'||!/^[1-9][0-9]{0,18}$/.test(row.certificate_id))throw new LearnerError(503,'invalid_certificate_response');
      return row;
    },
    getActivePublication:publications.getActive,
    getApprovedMapping(id){return request('rrta_scorm_mapping_read','GET',{select:'*',publication_id:'eq.'+valid(id,UUID),approved:'eq.true',limit:'2'});},
    async recordVerifiedCompletion(input){
      // Coordinator supplies an exact whitelisted record, never a request body.
      const fields=['attempt_id','assignment_id','learner_id','online_course_id','publication_id','catalogue_course_id','supplier_id','provider_record_id','evidence_sha256','verified_score','verified_completed_at','template_version'];
      const record=Object.fromEntries(fields.map(k=>[k,input[k]]));
      for(const k of ['attempt_id','assignment_id','learner_id','online_course_id','publication_id','supplier_id'])valid(record[k],UUID);
      valid(record.evidence_sha256,SHA);
      if(typeof record.catalogue_course_id!=='string'||!/^[1-9][0-9]{0,18}$/.test(record.catalogue_course_id)||BigInt(record.catalogue_course_id)>9223372036854775807n)
        throw new LearnerError(400,'invalid_catalogue_reference');
      // Conflict on another attempt's provider record or assignment is an error.
      // Exact attempt replay can be accepted only if every recorded field matches.
      const inserted=await request('rrta_scorm_verified_completions','POST',{on_conflict:'attempt_id',select:'attempt_id'},record,'resolution=ignore-duplicates,return=representation');
      if(inserted&&inserted.attempt_id!==record.attempt_id)throw new LearnerError(503,'invalid_storage_response');
      const row=await getVerified(record.attempt_id);
      const same=(k)=>k==='verified_completed_at'?Date.parse(row?.[k])===Date.parse(record[k]):k==='verified_score'?row?.[k]===record[k]:row?.[k]===record[k];
      if(!row||!fields.every(same))throw new LearnerError(409,'verified_completion_conflict');
      if(!['pending','failed','issued'].includes(row.certificate_job))throw new LearnerError(503,'invalid_storage_response');
      return row;
    },
    async listAssignmentVerifications(ids){
      if(!Array.isArray(ids)||ids.length>50)throw new LearnerError(400,'invalid_storage_reference');
      if(!ids.length)return [];
      const unique=[...new Set(ids.map(x=>valid(x,UUID)))];
      const rows=await request('rrta_scorm_verified_read','GET',{select:'attempt_id,assignment_id,learner_id,online_course_id,verified_score,verified_completed_at,certificate_job',assignment_id:'in.('+unique.join(',')+')',limit:'51'},undefined,undefined,50);
      if(rows.some(r=>!unique.includes(r.assignment_id))||new Set(rows.map(r=>r.assignment_id)).size!==rows.length)throw new LearnerError(503,'invalid_storage_response');
      return rows;
    },
    async getAssignmentVerification(assignmentId){
      const row=await request('rrta_scorm_verified_read','GET',{select:'attempt_id,assignment_id,learner_id,online_course_id,verified_score,verified_completed_at,certificate_job',assignment_id:'eq.'+valid(assignmentId,UUID),limit:'2'});
      if(row&&row.assignment_id!==assignmentId)throw new LearnerError(503,'invalid_storage_response');
      return row;
    }
  };
  return {store,publications,verification};
}


