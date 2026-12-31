// Read-only, fixed-destination diagnostics. Never return secrets or supplier payloads.
const DB='https://qgbpotjqggeodxqcwkgj.supabase.co';
const PUBLIC='sb_publishable_J1yPM1Hi7INCX2m7rp3PdA_JdQ46FRS';
const json=(value,status=200)=>Response.json(value,{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','X-Robots-Tag':'noindex,nofollow'}});
const row=(id,name,purpose,status,detail,url)=>({id,name,purpose,status,detail,url});
async function probe(fetcher,key,url,missing){
  if(!key)return ['Not in Netlify',missing];
  try{
    const result=await fetcher(url,{method:'GET',headers:{Authorization:'Bearer '+key},redirect:'error',signal:AbortSignal.timeout(7000)});
    // No provider body (models, domains or identifiers) is retained or returned.
    if(result.ok)return ['Verified','Authenticated read request accepted; no generation or email sent.'];
    if(result.status===401)return ['Credential rejected','Review expiration or key permissions in the provider dashboard.'];
    if(result.status===403)return ['Permission restricted','This key cannot read the diagnostic endpoint; service operation is not verified. Do not broaden access solely for monitoring.'];
    if(result.status===429)return ['Rate limited','Provider limited the diagnostic request. Try later.'];
    return ['Check unavailable','Provider did not complete the diagnostic request.'];
  }catch{return ['Check unavailable','Provider could not be reached by this check.'];}
}
export function makeIntegrationsHandler({fetcher=fetch,getEnv,now=()=>new Date()}){
  return async req=>{
    if(req.method!=='GET')return json({error:'Method not allowed.'},405);
    const auth=req.headers.get('authorization');
    if(!auth||!/^Bearer [A-Za-z0-9._-]{20,8192}$/.test(auth))return json({error:'Administrator authentication required.'},401);
    const origin=req.headers.get('origin');
    if(origin&&origin!==new URL(req.url).origin)return json({error:'Request origin not allowed.'},403);
    // Existing server-side entitlement including the narrowly scoped mobile
    // read-only development exception; no staff access, no new permissions.
    try{
      const r=await fetcher(DB+'/rest/v1/rpc/rrta_control_mobile_read_ready',{method:'POST',headers:{apikey:PUBLIC,Authorization:auth,'Content-Type':'application/json'},body:'{}',redirect:'error',signal:AbortSignal.timeout(7000)});
      if(r.status===401||r.status===403)return json({error:'Administrator access required.'},403);
      if(!r.ok)return json({error:'Administrator check unavailable.'},503);
      if(await r.json()!==true)return json({error:'Administrator access required.'},403);
    }catch{return json({error:'Administrator check unavailable.'},503);}
    const key=name=>{try{return getEnv(name)||'';}catch{return '';}};
    const [openai,resend]=await Promise.all([
      probe(fetcher,key('RRTA_OPENAI_API_KEY'),'https://api.openai.com/v1/models','AI review key is not available to this deployed function.'),
      probe(fetcher,key('RRTA_RESEND_API_KEY')||key('RESEND_API_KEY'),'https://api.resend.com/domains','No Resend API credential available to this function. Email may use Supabase SMTP; check Auth email settings.')
    ]);
    return json({checkedAt:now().toISOString(),services:[
      row('supabase','Supabase','Database & authentication','Verified','Protected administrator database request succeeded; not a full database or backup audit.','https://supabase.com/dashboard/project/qgbpotjqggeodxqcwkgj'),
      row('netlify','Netlify','Website & functions','Verified','This deployed diagnostic function is responding; not a check of all deployments.','https://app.netlify.com/projects/rrtalearningplatform/deploys'),
      row('openai','OpenAI','AI security & maintenance',...openai,'https://platform.openai.com/api-keys'),
      row('resend','Resend','Email delivery',...resend,'https://resend.com/domains'),
      row('github-web','GitHub · desktop','Website source & deployment','Dashboard','Repository reference; live GitHub credentials not checked.','https://github.com/Anchorcore360/anchorcore-platform'),
      row('github-mobile','GitHub · mobile','App source & releases','Dashboard','Repository reference; live GitHub credentials not checked.','https://github.com/Anchorcore360/rrta-mobile'),
      row('expo','Expo / EAS','iOS & Android updates','Dashboard','Check updates, build channels and releases in Expo.','https://expo.dev/'),
      row('apple','App Store Connect','iPhone / TestFlight','Dashboard','Check TestFlight releases and distribution.','https://appstoreconnect.apple.com/'),
      row('protrainings','Pro-Trainings','SCORM online learning','Manual check','Existing course package and reporting workflow; supplier API not verified.',null),
      row('staffology','Staffology','HR / workforce data','Manual check','Import and future integration review; live HR API not verified.',null)
    ]});
  };
}
