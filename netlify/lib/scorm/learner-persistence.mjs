// Staged durable state adapter. Server-only; never import in web/native bundles.
// Uses single-row, revision-conditional updates for atomic compare-and-swap.
import { LearnerError } from './learner-runtime.mjs';
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SHA=/^[a-f0-9]{64}$/;
const valid=(v,pattern)=>{if(!pattern.test(v||''))throw new LearnerError(400,'invalid_storage_reference');return v;};
const stateTable='rrta_scorm_runtime_states', publicationTable='rrta_scorm_publications';

export function learnerPersistence({supabaseUrl,secretKey,lookupGovernance,fetchImpl=fetch}) {
  const root=new URL(supabaseUrl);
  if(root.protocol!=='https:'||root.username||root.password||root.pathname!=='/'||root.hash||root.search||
     typeof secretKey!=='string'||!secretKey.startsWith('sb_secret_'))throw new LearnerError(500,'invalid_storage_configuration');
  async function request(table,method,params,body,prefer) {
    const url=new URL('/rest/v1/'+table,root);
    for(const [k,v] of Object.entries(params||{}))url.searchParams.set(k,v);
    const headers={apikey:secretKey,Accept:'application/json'};
    if(body!==undefined)headers['Content-Type']='application/json';
    if(prefer)headers.Prefer=prefer;
    let r;
    try{r=await fetchImpl(url,{method,headers,redirect:'error',cache:'no-store',signal:AbortSignal.timeout(10000),...(body!==undefined?{body:JSON.stringify(body)}:{})});}
    catch(_){throw new LearnerError(503,'runtime_storage_unavailable');}
    if(!r.ok)throw new LearnerError(503,'runtime_storage_unavailable');
    let rows;
    try{rows=await r.json();}catch(_){throw new LearnerError(503,'invalid_storage_response');}
    if(!Array.isArray(rows)||rows.length>1)throw new LearnerError(503,'invalid_storage_response');
    return rows[0]||null;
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
        allowed_origins:validGovernance?governance.allowed_origins||[]:[]};
    }
  };
  return {store,publications};
}

