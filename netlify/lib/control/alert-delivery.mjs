// Intentional opt-in, one critical notification per UTC day at most.
// No names, emails, IPs or credentials are included in alert history.
import {monitorSummary} from './monitor.mjs';
const get=(env,key)=>{try{return env(key)||'';}catch{return '';}};
const email=/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/;
export async function deliverCriticalAlert({store,getEnv=()=>'',fetcher=fetch,now=()=>new Date()}){
  const instant=now(),day=instant.toISOString().slice(0,10),checkedAt=instant.toISOString();
  const enabled=get(getEnv,'RRTA_MONITOR_EMAIL_ENABLED')==='true';
  const to=get(getEnv,'RRTA_MONITOR_EMAIL_TO'),from=get(getEnv,'RRTA_MONITOR_EMAIL_FROM'),key=get(getEnv,'RRTA_MONITOR_EMAIL_SEND_KEY');
  const configured=enabled&&email.test(to)&&email.test(from)&&!!key;
  const result={checkedAt,status:!enabled?'Disabled':!configured?'Not configured':'Waiting for critical alert',lastAttempt:null};
  if(!configured)return result;
  const previous=await store.get('email/daily',{type:'json'});
  if(previous?.day===day)return {...result,status:previous.status,lastAttempt:previous.at};
  const m=await monitorSummary(store,instant);
  if(m.stale||m.severity!=='Critical')return result;
  const critical=m.services.filter(x=>x.status==='Critical').map(x=>x.label);
  if(!critical.length)return result;
  // Reserve the daily attempt prior to sending; fail closed on uncertain delivery.
  await store.setJSON('email/daily',{day,status:'Attempt reserved; delivery not confirmed',at:checkedAt});
  let status='Delivery not confirmed';
  try{
    const r=await fetcher('https://api.resend.com/emails',{method:'POST',redirect:'error',headers:{Authorization:'Bearer '+key,'Content-Type':'application/json','Idempotency-Key':'rrta-critical-'+day},body:JSON.stringify({from,to:[to],subject:'RRTA critical system monitoring alert',text:'Repeated RRTA availability checks require attention: '+critical.join(', ')+'. Review Operations monitoring in the Control Centre. This is a sampled availability alert, not proof of a security incident.'}),signal:AbortSignal.timeout(6500)});
    status=r.ok?'Accepted by email provider':'Email provider rejected request';
    await r.body?.cancel().catch(()=>{});
  }catch{}
  await store.setJSON('email/daily',{day,status,at:checkedAt});
  return {...result,status,lastAttempt:checkedAt};
}
