import {monitorSummary} from './monitor.mjs';
// No arbitrary prompts or employee records. Access is checked with the existing
// MFA-protected database RPC, using the caller's own bearer token.
const DB='https://qgbpotjqggeodxqcwkgj.supabase.co';
const PUBLISHABLE='sb_publishable_J1yPM1Hi7INCX2m7rp3PdA_JdQ46FRS';
const MODEL='gpt-6-luna';
const fields=['private_tables','private_table_issues','enabled_admins','pending_password_changes','audit_events_7d','open_items'];
const dailyLimit=4;
const historyDays=7;
const utcDayNumber=d=>Math.floor(d.getTime()/86400000);
const historyKey=n=>'history/day-'+((n%historyDays+historyDays)%historyDays);
function reviewDay(review){
  const ms=Date.parse(review?.checkedAt??'');
  return Number.isFinite(ms)?Math.floor(ms/86400000):null;
}
// Deterministic interpretation of the narrow database snapshot, never an AI verdict.
export function healthFindings(health){
  return [
    {label:'Database response',status:'Pass',detail:'The protected database health request returned successfully.'},
    {label:'Control Centre table protections',status:health.private_table_issues?'Review':'Pass',detail:health.private_table_issues+' of '+health.private_tables+' private tables flagged by the RLS and direct-grant check.'},
    {label:'Enabled administrator memberships',status:health.enabled_admins<2?'Review':'Information',detail:health.enabled_admins+' enabled; confirm recovery access and review membership necessity.'},
    {label:'Pending password changes',status:health.pending_password_changes?'Review':'Information',detail:health.pending_password_changes+' linked accounts have an existing password-change flag; confirm unexpected or overdue cases.'},
    {label:'Recorded admin audit activity',status:'Information',detail:health.audit_events_7d+' Control Centre events over seven days; not complete login or system activity.'},
    {label:'Development work items',status:'Information',detail:health.open_items+' open items in the existing development roadmap.'}
  ];
}
async function readState(store,instant,latestOverride){
  const day=instant.toISOString().slice(0,10),n=utcDayNumber(instant);
  const [latest,attempts,history]=await Promise.all([
    latestOverride===undefined?store.get('latest',{type:'json'}):latestOverride,
    Promise.all(Array.from({length:dailyLimit},(_,i)=>store.get(day+'/attempt-'+(i+1)))),
    Promise.all(Array.from({length:historyDays},(_,i)=>store.get(historyKey(n-i),{type:'json'})))
  ]);
  const reviews=[latest,...history].filter(r=>r&&typeof r.report==='string'&&reviewDay(r)!==null&&reviewDay(r)>=n-historyDays+1&&reviewDay(r)<=n)
    .sort((a,b)=>Date.parse(b.checkedAt)-Date.parse(a.checkedAt));
  // At most one most recent completed review for each UTC date. Older ring slots
  // are excluded by their embedded date; physical storage is bounded to seven slots.
  const unique=new Map();
  for(const review of reviews)if(!unique.has(reviewDay(review)))unique.set(reviewDay(review),review);
  return {latest:latest||null,history:[...unique.values()],dailyLimit,remaining:attempts.filter(v=>v===null).length};
}
function json(payload,status=200){return Response.json(payload,{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','X-Robots-Tag':'noindex,nofollow'}});}
export function sanitiseHealth(raw){
  if(!raw||raw.database!=='Responding')throw Error('Unexpected health data');
  const result={database:'Responding'};
  for(const field of fields){if(!Number.isSafeInteger(raw[field])||raw[field]<0)throw Error('Unexpected health count');result[field]=raw[field];}
  if(result.private_table_issues>result.private_tables||result.private_tables===0)throw Error('Unexpected table check');
  return result;
}
export function makeReviewHandler({fetcher=fetch,getKey,getStore,getMonitorStore,now=()=>new Date()}){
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
    const instant=now(),day=instant.toISOString().slice(0,10);
    try{
      const store=getStore();
      if(req.method==='GET'){
        const snapshot={health,findings:healthFindings(health),checkedAt:instant.toISOString()};
        if(getMonitorStore){try{snapshot.monitor=await monitorSummary(getMonitorStore(),instant);}catch{snapshot.monitor={status:'Unavailable'};}}
        try{return json({...await readState(store,instant),...snapshot,configured:!!getKey()});}
        catch{return json({...snapshot,latest:null,history:[],dailyLimit,remaining:null,configured:false,storageUnavailable:true});}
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
      let saved=true,historySaved=true;
      try{await store.setJSON('latest',latest);}catch{saved=false;}
      try{await store.setJSON(historyKey(utcDayNumber(new Date(latest.checkedAt))),latest);}catch{historySaved=false;}
      const snapshot={health,findings:healthFindings(health),checkedAt:instant.toISOString(),configured:true};
      try{return json({...await readState(store,now(),latest),...snapshot,saved,historySaved});}
      catch{return json({...snapshot,latest,history:[],remaining:null,dailyLimit,saved,historySaved,storageUnavailable:true});}
    }catch{return json({error:'AI review could not be completed safely. Existing RRTA features are unaffected.'},503);}
  };
}
