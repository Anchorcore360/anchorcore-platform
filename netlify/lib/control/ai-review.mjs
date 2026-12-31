// No arbitrary prompts or employee records. Access is checked with the existing
// MFA-protected database RPC, using the caller's own bearer token.
const DB='https://qgbpotjqggeodxqcwkgj.supabase.co';
const PUBLISHABLE='sb_publishable_J1yPM1Hi7INCX2m7rp3PdA_JdQ46FRS';
const MODEL='gpt-6-luna';
const fields=['private_tables','private_table_issues','enabled_admins','pending_password_changes','audit_events_7d','open_items'];
const dailyLimit=4;
function json(payload,status=200){return Response.json(payload,{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','X-Robots-Tag':'noindex,nofollow'}});}
export function sanitiseHealth(raw){
  if(!raw||raw.database!=='Responding')throw Error('Unexpected health data');
  const result={database:'Responding'};
  for(const field of fields){if(!Number.isSafeInteger(raw[field])||raw[field]<0)throw Error('Unexpected health count');result[field]=raw[field];}
  return result;
}
export function makeReviewHandler({fetcher=fetch,getKey,getStore,now=()=>new Date()}){
  return async req=>{
    if(!['GET','POST'].includes(req.method))return json({error:'Method not allowed.'},405);
    const token=req.headers.get('authorization');
    if(!token||!/^Bearer [A-Za-z0-9._-]{20,8192}$/.test(token))return json({error:'Administrator authentication required.'},401);
    const origin=req.headers.get('origin');
    if(origin&&origin!==new URL(req.url).origin)return json({error:'Request origin not allowed.'},403);
    let health;
    try{
      const r=await fetcher(DB+'/rest/v1/rpc/rrta_control_system_health',{method:'POST',headers:{apikey:PUBLISHABLE,Authorization:token,'Content-Type':'application/json'},body:'{}',signal:AbortSignal.timeout(8000)});
      if(r.status===401||r.status===403)return json({error:'Administrator access or MFA verification required.'},403);
      if(!r.ok)return json({error:'Could not verify administrator access and retrieve system health.'},503);
      health=sanitiseHealth(await r.json());
    }catch{return json({error:'Could not verify administrator access and retrieve system health.'},503);}
    const day=now().toISOString().slice(0,10);
    try{
      const store=getStore();
      if(req.method==='GET'){
        const latest=await store.get('latest',{type:'json'});
        return json({latest:latest||null,dailyLimit,configured:!!getKey()});
      }
      const key=getKey();
      if(!key)return json({error:'AI assistance is not configured for this deployment.'},503);
      // Atomic, site-wide reservation: fail closed; failed attempts consume a slot.
      let reserved=false;
      for(let slot=1;slot<=dailyLimit;slot++){
        const result=await store.set(day+'/attempt-'+slot,'reserved',{onlyIfNew:true});
        if(result.modified===true){reserved=true;break;}
      }
      if(!reserved)return json({error:'Daily review allowance reached (4 attempts per UTC day). Try tomorrow.'},429);
      const response=await fetcher('https://api.openai.com/v1/responses',{
        method:'POST',headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},
        body:JSON.stringify({model:MODEL,store:false,max_output_tokens:1200,
          instructions:'You are an RRTA system maintenance reviewer. Use only the supplied aggregate point-in-time database metrics. Provide concise plain-text findings, priorities and specific safe follow-up checks. Distinguish observed facts from recommendations and unknowns. Do not claim a security audit, uptime measurement, backup verification, code scan, or external system inspection. Do not propose automatic production changes. No credentials, personal data, or tool calls. Keep under 450 words.',
          input:JSON.stringify(health)}),signal:AbortSignal.timeout(30000)});
      if(response.status===429)return json({error:'AI usage limit or API quota reached. Existing RRTA features are unaffected.'},429);
      if(!response.ok)return json({error:'AI service could not complete the review. Check API configuration and key permissions.'},502);
      const result=await response.json();
      if(result.status!=='completed')return json({error:'AI review did not complete. Try again later.'},502);
      const report=(result.output??[]).filter(x=>x.type==='message').flatMap(x=>x.content??[]).filter(x=>x.type==='output_text'&&typeof x.text==='string').map(x=>x.text).join('\n').trim();
      if(!report)return json({error:'AI returned no review. Try again later.'},502);
      const latest={checkedAt:now().toISOString(),report:report.slice(0,8000),health,model:MODEL};
      try{await store.setJSON('latest',latest);}catch{return json({latest,saved:false,dailyLimit});}
      return json({latest,saved:true,dailyLimit});
    }catch{return json({error:'AI review could not be completed safely. Existing RRTA features are unaffected.'},503);}
  };
}
