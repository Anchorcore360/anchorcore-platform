import {monitorSummary} from './monitor.mjs';
import {releaseSnapshot} from './release-monitor.mjs';
const DB='https://qgbpotjqggeodxqcwkgj.supabase.co';
const PUBLIC='sb_publishable_J1yPM1Hi7INCX2m7rp3PdA_JdQ46FRS';
const json=(value,status=200)=>Response.json(value,{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','X-Robots-Tag':'noindex,nofollow'}});
export function makeOperationsHandler({fetcher=fetch,getStore,now=()=>new Date()}){
  return async (req,context)=>{
    if(req.method!=='GET')return json({error:'Method not allowed.'},405);
    const auth=req.headers.get('authorization');
    if(!auth||!/^Bearer [A-Za-z0-9._-]{20,8192}$/.test(auth))return json({error:'Administrator authentication required.'},401);
    const origin=req.headers.get('origin');
    if(origin&&origin!==new URL(req.url).origin)return json({error:'Request origin not allowed.'},403);
    const rpc=async(name,body={})=>fetcher(DB+'/rest/v1/rpc/'+name,{method:'POST',headers:{apikey:PUBLIC,Authorization:auth,'Content-Type':'application/json'},body:JSON.stringify(body),redirect:'error',signal:AbortSignal.timeout(7000)});
    try{
      const r=await rpc('rrta_control_mobile_read_ready');
      if(r.status===401||r.status===403)return json({error:'Administrator access required.'},403);
      if(!r.ok)return json({error:'Administrator check unavailable.'},503);
      if(await r.json()!==true)return json({error:'Administrator access required.'},403);
    }catch{return json({error:'Administrator check unavailable.'},503);}
    const aggregate=async(name,args,fields)=>{
      try{const r=await rpc(name,args);if(!r.ok)return null;const d=await r.json();return Object.fromEntries(fields.filter(k=>Number.isSafeInteger(d?.[k])||k==='database'&&typeof d?.[k]==='string').map(k=>[k,d[k]]));}catch{return null;}
    };
    const safeBlob=key=>Promise.resolve().then(()=>getStore().get(key,{type:'json'})).catch(()=>null);
    const [monitor,health,usage,release,alert]=await Promise.all([
      Promise.resolve().then(()=>monitorSummary(getStore(),now())).catch(()=>null),
      aggregate('rrta_control_mobile_system_health',{},['database','private_table_issues','enabled_admins','audit_events_7d']),
      aggregate('rrta_control_mobile_read',{p_section:'overview'},['accounts','login_enabled','signed_in_30d','audit_events','existing_audit_events']),safeBlob('release/latest'),safeBlob('email/status')
    ]);
    return json({checkedAt:now().toISOString(),monitor,health,usage,release:releaseSnapshot(release,context,now()),alert:alert?{status:alert.status,checkedAt:alert.checkedAt,lastAttempt:alert.lastAttempt}:null});
  };
}
