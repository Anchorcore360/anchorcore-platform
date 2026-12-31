// Public, fixed, read-only probes. No administrator, service-role or OpenAI
// credential is available to this module. Response bodies never leave memory.
const SITE='https://rrtalearningplatform.netlify.app';
const DB='https://qgbpotjqggeodxqcwkgj.supabase.co';
const PUBLIC_KEY='sb_publishable_J1yPM1Hi7INCX2m7rp3PdA_JdQ46FRS';
const interval=6*3600000,window=7*86400000;
const targets=[
  {id:'portal',label:'Workforce portal',url:SITE+'/portal.html',marker:'id="loginZone"'},
  {id:'control',label:'Admin sign-in page',url:SITE+'/control-centre/',marker:'id="login"'},
  {id:'auth',label:'Supabase Auth response',url:DB+'/auth/v1/health',auth:true},
  {id:'gate',label:'Anonymous AI request blocked',url:SITE+'/api/control-ai-review',denial:true}
];
const statuses=new Set(['Pass','Review']);
async function readLimited(response){
  const reader=response.body?.getReader();if(!reader)throw Error('No body');
  const decoder=new TextDecoder();let total=0,body='';
  try{for(;;){const {value,done}=await reader.read();if(done)break;total+=value.byteLength;if(total>262144)throw Error('Response too large');body+=decoder.decode(value,{stream:true});}return body+decoder.decode();}
  finally{await reader.cancel().catch(()=>{});}
}
async function probe(target,fetcher){
  const start=Date.now();
  try{
    const response=await fetcher(target.url,{method:'GET',redirect:'manual',cache:'no-store',headers:{Accept:target.auth||target.denial?'application/json':'text/html',...(target.auth?{apikey:PUBLIC_KEY}:{})},signal:AbortSignal.timeout(7000)});
    let valid=false,detail='';
    if(target.denial){
      valid=response.status===401;
      detail=valid?'Unauthenticated review request rejected.':'Expected HTTP 401; received '+response.status+'.';
      await response.body?.cancel().catch(()=>{});
    }else if(response.status===200){
      const body=await readLimited(response);
      if(target.auth){const payload=JSON.parse(body);valid=typeof payload.version==='string'&&typeof payload.name==='string';detail=valid?'Auth health endpoint responded. Sign-in itself is not tested.':'Unexpected Auth health response.';}
      else{valid=body.includes(target.marker);detail=valid?'Expected sign-in page returned.':'Expected sign-in page marker missing.';}
    }else{detail='Unexpected HTTP status '+response.status+'.';await response.body?.cancel().catch(()=>{});}
    return {id:target.id,label:target.label,status:valid?'Pass':'Review',detail,durationMs:Math.max(0,Date.now()-start)};
  }catch{return {id:target.id,label:target.label,status:'Review',detail:'Request failed, timed out or returned an invalid response.',durationMs:Math.max(0,Date.now()-start)};}
}
function validRuns(value,instant){
  return (Array.isArray(value)?value:[]).filter(x=>{
    const time=Date.parse(x?.checkedAt??'');
    return Number.isFinite(time)&&time<=instant.getTime()&&time>instant.getTime()-window&&Array.isArray(x.checks)&&x.checks.length===targets.length&&targets.every(t=>x.checks.some(c=>c.id===t.id&&statuses.has(c.status)));
  }).sort((a,b)=>Date.parse(b.checkedAt)-Date.parse(a.checkedAt)).slice(0,28);
}
export async function runMonitor({fetcher=fetch,store,now=()=>new Date()}){
  const instant=now(),checks=await Promise.all(targets.map(t=>probe(t,fetcher)));
  const current={checkedAt:instant.toISOString(),checks};
  const previous=validRuns(await store.get('runs',{type:'json'}),instant);
  const slot=Math.floor(instant.getTime()/interval);
  const recent=[current,...previous.filter(x=>Math.floor(Date.parse(x.checkedAt)/interval)!==slot)].slice(0,28);
  await store.setJSON('runs',recent);
  return current;
}
export async function monitorSummary(store,instant=new Date()){
  const runs=validRuns(await store.get('runs',{type:'json'}),instant);
  const latest=runs[0]??null;
  const stale=!latest||instant.getTime()-Date.parse(latest.checkedAt)>8*3600000;
  const review=latest?.checks.filter(x=>x.status==='Review').length??0;
  return {latest,stale,runCount:runs.length,expectedRuns:28,
    failedRuns:runs.filter(x=>x.checks.some(c=>c.status==='Review')).length,
    status:!latest?'Pending':stale?'Stale':review?'Review':'Pass',
    history:runs.map(x=>({checkedAt:x.checkedAt,review:x.checks.filter(c=>c.status==='Review').length}))};
}
