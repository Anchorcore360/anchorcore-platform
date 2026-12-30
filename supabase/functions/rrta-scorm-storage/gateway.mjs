// Private SCORM storage gateway: no arbitrary SQL, tables, URLs or headers.
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SHA=/^[a-f0-9]{64}$/;
const TOKEN=/^rrta_scorm_[a-f0-9]{64}$/;
const keys=(o,expected)=>o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).sort().join(',')===expected.slice().sort().join(',');
const eq=(s,re)=>typeof s==='string'&&s.startsWith('eq.')&&re.test(s.slice(3));
const response=(status,body)=>new Response(JSON.stringify(body),{status,headers:{'content-type':'application/json','cache-control':'no-store','x-content-type-options':'nosniff','referrer-policy':'no-referrer'}});
export async function tokenDigest(s){return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s))),x=>x.toString(16).padStart(2,'0')).join('');}
function equalHash(a,b){if(!SHA.test(a)||!SHA.test(b))return false;let n=0;for(let i=0;i<64;i++)n|=a.charCodeAt(i)^b.charCodeAt(i);return n===0;}
function requestSpec(input){
 if(!keys(input,['resource','method','params','body','prefer']))return null;
 const {resource,method,params:p,body:b,prefer}=input;
 if(resource==='rrta_scorm_publications'&&method==='GET'&&keys(p,['select','course_id','enabled','limit'])&&p.select==='*'&&eq(p.course_id,UUID)&&p.enabled==='eq.true'&&p.limit==='2'&&b===null&&prefer===null)return input;
 if(resource==='rrta_scorm_runtime_states'){
  if(method==='GET'&&p?.select==='assignment_id,revision,content_hash,state'&&p.limit==='2'&&b===null&&prefer===null&&((keys(p,['select','limit','assignment_id'])&&eq(p.assignment_id,UUID))||(keys(p,['select','limit','content_hash'])&&eq(p.content_hash,SHA))))return input;
  const validRow=keys(b,['assignment_id','revision','content_hash','state','updated_at'])&&UUID.test(b.assignment_id)&&Number.isSafeInteger(b.revision)&&b.revision>0&&SHA.test(b.content_hash)&&b.state?.testCourse===true&&b.state.assignmentId===b.assignment_id&&b.state.revision===b.revision&&b.state.session?.contentHash===b.content_hash&&typeof b.updated_at==='string';
  if(validRow&&method==='POST'&&keys(p,['on_conflict','select'])&&p.on_conflict==='assignment_id'&&p.select==='assignment_id,revision'&&prefer==='resolution=ignore-duplicates,return=representation'&&b.revision===1)return input;
  if(validRow&&method==='PATCH'&&keys(p,['assignment_id','revision','select'])&&p.assignment_id==='eq.'+b.assignment_id&&p.revision==='eq.'+(b.revision-1)&&b.revision>1&&p.select==='assignment_id,revision'&&prefer==='return=representation')return input;
 }
 if(resource==='rpc/rrta_scorm_assign_internal_test'&&method==='POST'&&keys(p,[])&&prefer===null&&keys(b,['p_actor','p_package','p_supplier','p_sha','p_title','p_provider'])&&UUID.test(b.p_actor)&&UUID.test(b.p_package)&&UUID.test(b.p_supplier)&&SHA.test(b.p_sha)&&typeof b.p_title==='string'&&b.p_title.length<=160&&typeof b.p_provider==='string'&&b.p_provider.length<=120)return input;
 if(resource==='rpc/rrta_scorm_internal_usage'&&method==='POST'&&keys(p,[])&&keys(b,[])&&prefer===null)return input;
 return null;
}
export function gateway({expectedHash,supabaseUrl,serviceKey,fetchImpl=fetch}){
 const root=new URL(supabaseUrl);
 if(root.protocol!=='https:'||root.pathname!=='/'||root.username||root.password||!serviceKey||!SHA.test(expectedHash))throw Error('Invalid gateway configuration');
 return async req=>{
  if(req.method!=='POST')return response(405,{error:'method_not_allowed'});
  const token=req.headers.get('x-rrta-storage-token')||'';
  if(!TOKEN.test(token)||!equalHash(await tokenDigest(token),expectedHash))return response(401,{error:'unauthorised'});
  if(!/^application\/json(?:;|$)/i.test(req.headers.get('content-type')||''))return response(415,{error:'json_required'});
  try{
   let size=0;const chunks=[];const reader=req.body?.getReader();if(!reader)return response(400,{error:'invalid_body'});
   for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>800*1024){await reader.cancel();return response(413,{error:'body_too_large'});}chunks.push(value);}
   const all=new Uint8Array(size);let off=0;for(const c of chunks){all.set(c,off);off+=c.length;}
   const input=requestSpec(JSON.parse(new TextDecoder().decode(all)));if(!input)return response(403,{error:'operation_not_allowed'});
   const url=new URL('/rest/v1/'+input.resource,root);for(const [k,v] of Object.entries(input.params))url.searchParams.set(k,v);
   const headers={apikey:serviceKey,Accept:'application/json'};
   if(serviceKey.startsWith('eyJ'))headers.Authorization='Bearer '+serviceKey;
   if(input.body!==null)headers['Content-Type']='application/json';
   if(input.prefer)headers.Prefer=input.prefer;
   const result=await fetchImpl(url,{method:input.method,headers,redirect:'error',signal:AbortSignal.timeout(10000),...(input.body!==null?{body:JSON.stringify(input.body)}:{})});
   if(!result.ok)return response(503,{error:'storage_unavailable'});
   const rows=await result.json();if(!Array.isArray(rows)||rows.length>1000)return response(503,{error:'storage_unavailable'});
   return response(200,rows);
  }catch(_){return response(503,{error:'storage_unavailable'});}
 };
}
