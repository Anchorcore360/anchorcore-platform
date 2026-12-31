// Public, fixed, read-only probes. No administrator, service-role or OpenAI
// credential is available to this module. Response bodies never leave memory.
const SITE='https://rrtalearningplatform.netlify.app';
const DB='https://qgbpotjqggeodxqcwkgj.supabase.co';
const PUBLIC_KEY='sb_publishable_J1yPM1Hi7INCX2m7rp3PdA_JdQ46FRS';
const interval=15*60000,window=7*86400000,dayMs=86400000;
const targets=[
  {id:'portal',label:'Workforce portal',url:SITE+'/portal.html',marker:'id="loginZone"'},
  {id:'control',label:'Admin sign-in page',url:SITE+'/control-centre/',marker:'id="login"'},
  {id:'auth',label:'Supabase Auth response',url:DB+'/auth/v1/health',auth:true},
  {id:'gate',label:'Anonymous AI request blocked',url:SITE+'/api/control-ai-review',denial:true},
  {id:'operations-gate',label:'Operations access blocked for anonymous users',url:SITE+'/api/control-operations',denial:true},
  {id:'netlify',label:'Netlify',url:'https://www.netlifystatus.com/api/v2/status.json',provider:true},
  {id:'github',label:'GitHub',url:'https://www.githubstatus.com/api/v2/status.json',provider:true},
  {id:'expo',label:'Expo / EAS',url:'https://status.expo.dev/api/v2/status.json',provider:true}
];
const statuses=new Set(['Pass','Review','Unknown']);
async function readLimited(response){
  const reader=response.body?.getReader();if(!reader)throw Error('No body');
  const decoder=new TextDecoder();let total=0,body='';
  try{for(;;){const {value,done}=await reader.read();if(done)break;total+=value.byteLength;if(total>262144)throw Error('Response too large');body+=decoder.decode(value,{stream:true});}return body+decoder.decode();}
  finally{await reader.cancel().catch(()=>{});}
}
async function probe(target,fetcher){
  const start=Date.now();
  try{
    const response=await fetcher(target.url,{method:'GET',redirect:'manual',cache:'no-store',headers:{Accept:target.auth||target.denial||target.provider?'application/json':'text/html',...(target.auth?{apikey:PUBLIC_KEY}:{})},signal:AbortSignal.timeout(7000)});
    let valid=false,detail='';
    if(target.denial){
      valid=response.status===401;
      detail=valid?'Unauthenticated review request rejected.':'Expected HTTP 401; received '+response.status+'.';
      await response.body?.cancel().catch(()=>{});
    }else if(response.status===200){
      const body=await readLimited(response);
      if(target.provider){
        const indicator=JSON.parse(body)?.status?.indicator;
        const known=['none','minor','major','critical','maintenance'].includes(indicator);
        return {id:target.id,label:target.label,status:!known?'Unknown':indicator==='none'?'Pass':'Review',detail:!known?'Provider status format not recognised.':indicator==='none'?'Provider reports no known incident.':'Provider reports '+indicator+' disruption or maintenance; RRTA impact not established.',durationMs:Math.max(0,Date.now()-start)};
      }else if(target.auth){const payload=JSON.parse(body);valid=typeof payload.version==='string'&&typeof payload.name==='string';detail=valid?'Auth health endpoint responded. Sign-in itself is not tested.':'Unexpected Auth health response.';}
      else{valid=body.includes(target.marker);detail=valid?'Expected sign-in page returned.':'Expected sign-in page marker missing.';}
    }else{detail='Unexpected HTTP status '+response.status+'.';await response.body?.cancel().catch(()=>{});}
    return {id:target.id,label:target.label,status:valid?'Pass':target.provider?'Unknown':'Review',detail,durationMs:Math.max(0,Date.now()-start)};
  }catch{return {id:target.id,label:target.label,status:target.provider?'Unknown':'Review',detail:'Request failed, timed out or returned an invalid response.',durationMs:Math.max(0,Date.now()-start)};}
}
function validRuns(value,instant){
  return (Array.isArray(value)?value:[]).filter(x=>{
    const time=Date.parse(x?.checkedAt??'');
    return Number.isFinite(time)&&time<=instant.getTime()&&time>instant.getTime()-window&&Array.isArray(x.checks)&&x.checks.length===targets.length&&targets.every(t=>x.checks.some(c=>c.id===t.id&&statuses.has(c.status)));
  }).sort((a,b)=>Date.parse(b.checkedAt)-Date.parse(a.checkedAt));
}
const key=day=>'v2/day-'+(day%8);
export async function runMonitor({fetcher=fetch,store,now=()=>new Date()}){
  const instant=now(),day=Math.floor(instant.getTime()/dayMs),slot=Math.floor(instant.getTime()/interval);
  const checks=await Promise.all(targets.map(t=>probe(t,fetcher)));
  const current={checkedAt:instant.toISOString(),checks};
  const previous=await store.get(key(day),{type:'json'});
  const recent=previous?.day===day?validRuns(previous.runs,instant):[];
  await store.setJSON(key(day),{day,runs:[current,...recent.filter(x=>Math.floor(Date.parse(x.checkedAt)/interval)!==slot)].slice(0,96)});
  return current;
}
export async function monitorSummary(store,instant=new Date()){
  const day=Math.floor(instant.getTime()/dayMs);
  const buckets=await Promise.all(Array.from({length:8},(_,i)=>store.get(key(day-i),{type:'json'})));
  const runs=validRuns(buckets.flatMap(b=>Array.isArray(b?.runs)?b.runs:[]),instant).slice(0,672);
  const latest=runs[0]??null;
  const stale=!latest||instant.getTime()-Date.parse(latest.checkedAt)>35*60000;
  const incidents=[];
  const services=targets.map(t=>{
    const samples=runs.map(r=>({...r.checks.find(c=>c.id===t.id),checkedAt:r.checkedAt}));
    const first=samples[0], second=samples[1];
    const confirmed=!t.provider&&first?.status==='Review'&&second?.status==='Review'&&Date.parse(first.checkedAt)-Date.parse(second.checkedAt)<=2*interval;
    let active=null;
    for(const sample of [...samples].reverse()){
      if(sample.status==='Pass'){if(active){active.recoveredAt=sample.checkedAt;incidents.push(active);active=null;}continue;}
      if(active&&Date.parse(sample.checkedAt)-Date.parse(active.lastSeen)>2*interval){incidents.push(active);active=null;}
      if(!active)active={id:t.id,label:t.label,scope:t.provider?'Provider-wide':'RRTA probe',startedAt:sample.checkedAt,lastSeen:sample.checkedAt,observations:0,recoveredAt:null};
      active.lastSeen=sample.checkedAt;active.observations++;active.status=sample.status;
    }
    if(active)incidents.push(active);
    return {id:t.id,label:t.label,scope:t.provider?'Provider-wide':'RRTA probe',status:stale?'Unknown':confirmed?'Critical':first?.status??'Unknown',detail:first?.detail??'Waiting for scheduled sample.',pass:samples.filter(c=>c.status==='Pass').length,review:samples.filter(c=>c.status==='Review').length,unknown:samples.filter(c=>c.status==='Unknown').length,durationMs:first?.durationMs??null};
  });
  const severity=!latest||stale?'Unknown':services.some(s=>s.status==='Critical')?'Critical':services.some(s=>s.status!=='Pass')?'Attention':'Healthy';
  return {latest,stale,runCount:runs.length,expectedRuns:672,missingRuns:672-runs.length,
    failedRuns:runs.filter(x=>x.checks.some(c=>c.status!=='Pass')).length,
    status:!latest?'Pending':stale?'Stale':severity==='Healthy'?'Pass':'Review',severity,services,
    incidents:incidents.sort((a,b)=>Date.parse(b.lastSeen)-Date.parse(a.lastSeen)).slice(0,30),
    history:runs.slice(0,32).map(x=>({checkedAt:x.checkedAt,review:x.checks.filter(c=>c.status!=='Pass').length}))};
}
