// Only bounded metadata from fixed official read endpoints is retained.
const SITE_ID='b2fc3f03-a60d-4cda-96b9-ade5ede5ca8c';
const PROJECT='qgbpotjqggeodxqcwkgj';
const row=(id,label,status,detail,at=null)=>({id,label,status,detail,at});
const timestamp=x=>typeof x==='string'&&Number.isFinite(Date.parse(x))?new Date(x).toISOString():null;
const commit=x=>typeof x==='string'&&/^[a-f0-9]{7,64}$/i.test(x)?x.slice(0,12):null;
const get=(env,key)=>{try{return env(key)||'';}catch{return '';}};
export function runtimeRelease(context){
  const d=context?.deploy;
  if(context?.site?.id!==SITE_ID||typeof d?.id!=='string'||!(/^[a-f0-9]{24}$/i.test(d.id)))return row('netlify-live','Netlify live deployment','Unknown','Deployment context unavailable.');
  return row('netlify-live','Netlify live deployment',d.published===true?'Verified':'Review','Deploy '+d.id+(d.published===true?' · published':' · not confirmed published'));
}
async function requestJSON(fetcher,url,key){
  const response=await fetcher(url,{method:'GET',headers:{Authorization:'Bearer '+key,Accept:'application/json'},redirect:'error',cache:'no-store',signal:AbortSignal.timeout(6500)});
  if(!response.ok){await response.body?.cancel().catch(()=>{});throw Error('API unavailable');}
  const reader=response.body?.getReader();if(!reader)throw Error('Missing body');
  let size=0,body='';const decoder=new TextDecoder();
  try{for(;;){const {value,done}=await reader.read();if(done)break;size+=value.byteLength;if(size>512*1024)throw Error('Limit');body+=decoder.decode(value,{stream:true});}return JSON.parse(body+decoder.decode());}
  finally{await reader.cancel().catch(()=>{});}
}
export async function checkReleases({fetcher=fetch,getEnv=()=>'',now=()=>new Date(),context}){
  const instant=now(),github=get(getEnv,'RRTA_MONITOR_GITHUB_READ_TOKEN'),supabase=get(getEnv,'RRTA_MONITOR_SUPABASE_BACKUPS_READ_TOKEN'),netlify=get(getEnv,'RRTA_MONITOR_NETLIFY_READ_TOKEN');
  const mobile=async()=>{
    if(!github)return row('mobile','GitHub mobile OTA workflow','Not configured','Needs a fine-grained Actions read token for the RRTA mobile repository.');
    try{
      const p=await requestJSON(fetcher,'https://api.github.com/repos/Anchorcore360/rrta-mobile/actions/workflows/rrta-045-ios-system-admin.yml/runs?branch=feature%2Fnative-system-admin-20261231&event=push&per_page=1',github);
      const r=p.workflow_runs?.[0];if(!r)return row('mobile','GitHub mobile OTA workflow','Unknown','No matching workflow run returned.');
      const s=r.status==='completed'?(r.conclusion==='success'?'Verified':'Review'):['queued','in_progress','requested','waiting','pending'].includes(r.status)?'In progress':'Unknown';
      return row('mobile','GitHub mobile OTA workflow',s,(s==='Verified'?'OTA workflow completed; actual installation is not verified.':s==='In progress'?'Workflow is running or queued.':'Review workflow result.')+(commit(r.head_sha)?' · '+commit(r.head_sha):''),timestamp(r.updated_at));
    }catch{return row('mobile','GitHub mobile OTA workflow','Unknown','Unable to read workflow; check token and GitHub status.');}
  };
  const backups=async()=>{
    if(!supabase)return row('backup','Supabase database backups','Not configured','Requires project-scoped backups_read permission.');
    try{
      const d=await requestJSON(fetcher,'https://api.supabase.com/v1/projects/'+PROJECT+'/database/backups',supabase);
      if(!Array.isArray(d.backups))throw Error('Invalid response');
      const latest=d.backups.filter(b=>b.status==='COMPLETED').map(b=>timestamp(b.inserted_at)).filter(Boolean).sort().at(-1);
      if(!latest)return row('backup','Supabase database backups','Review','No completed backup returned. Check retention and backup plan.');
      const age=instant.getTime()-Date.parse(latest);
      return row('backup','Supabase database backups',age<0?'Unknown':age>36*3600000?'Review':'Verified','Latest completed database backup. Does not verify restores or Storage files.',latest);
    }catch{return row('backup','Supabase database backups','Unknown','Unable to verify backups; check scoped permission and provider.');
    }
  };
  const deployments=async()=>{
    if(!netlify)return row('netlify-build','Netlify production build history','Not configured','Optional deployment-read credential; current deployed function is shown separately.');
    try{
      const d=await requestJSON(fetcher,'https://api.netlify.com/api/v1/sites/'+SITE_ID+'/deploys?production=true&branch=main&per_page=5',netlify);
      if(!Array.isArray(d)||!d[0])throw Error('No deploy');
      const r=d[0],s=r.state==='ready'?'Verified':['error','rejected'].includes(r.state)?'Review':['building','processing','enqueued','pending_review','new','uploading','preparing','retrying'].includes(r.state)?'In progress':'Unknown';
      return row('netlify-build','Netlify production build history',s,(s==='Verified'?'Latest production deploy ready.':s==='In progress'?'Production deployment pending.':'Review latest production deploy.')+(commit(r.commit_ref)?' · '+commit(r.commit_ref):''),timestamp(r.updated_at)||timestamp(r.created_at));
    }catch{return row('netlify-build','Netlify production build history','Unknown','Unable to read production deployment history.');}
  };
  return {checkedAt:instant.toISOString(),services:[runtimeRelease(context),...await Promise.all([deployments(),mobile(),backups()]),row('expo-installed','Installed iOS / Android release','Manual check','OTA workflow success does not confirm every device installed the update.'),row('storage-backup','Certificate / file backups','Manual check','Database backup does not cover stored certificate files; separate restore evidence is needed.')]};
}
export function releaseSnapshot(snapshot,context,instant=new Date()){
  const live=runtimeRelease(context);
  if(!snapshot||!Array.isArray(snapshot.services))return {checkedAt:null,stale:true,services:[live,row('pending','Release and backup checks','Unknown','Waiting for the hourly scheduler.')]};
  const checked=Date.parse(snapshot.checkedAt),stale=!Number.isFinite(checked)||checked>instant.getTime()||instant.getTime()-checked>2*3600000;
  return {checkedAt:timestamp(snapshot.checkedAt),stale,services:[live,...snapshot.services.filter(r=>r.id!=='netlify-live').map(r=>({...r,status:stale&&!['Manual check','Not configured'].includes(r.status)?'Unknown':r.status,detail:stale&&!['Manual check','Not configured'].includes(r.status)?'Last check is stale. '+r.detail:r.detail}))]};
}
