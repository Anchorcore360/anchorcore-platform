// Read-only, fixed-destination diagnostics. Never return secrets or supplier payloads.
const DB='https://qgbpotjqggeodxqcwkgj.supabase.co';
const PUBLIC='sb_publishable_J1yPM1Hi7INCX2m7rp3PdA_JdQ46FRS';
const json=(value,status=200)=>Response.json(value,{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','X-Robots-Tag':'noindex,nofollow'}});
const row=(id,name,purpose,status,detail,url)=>({id,name,purpose,status,detail,url});
// Only these fixed services and destinations are returned. Never accept arbitrary
// account-directory fields, credentials, URLs or provider payloads.
const directory=[
  ['supabase','Supabase','Anchor Core 360 · RRTA database','https://supabase.com/dashboard/project/qgbpotjqggeodxqcwkgj'],
  ['netlify','Netlify','Wes · rrtalearningplatform','https://app.netlify.com/projects/rrtalearningplatform/deploys'],
  ['github','GitHub','Anchorcore360 · desktop & mobile repositories','https://github.com/Anchorcore360/anchorcore-platform'],
  ['expo','Expo / EAS','RRTA · iOS TestFlight & Android test channels','https://expo.dev/'],
  ['apple','App Store Connect','RRTA · TestFlight','https://appstoreconnect.apple.com/'],
  ['microsoft365','Microsoft 365','Microsoft account · productivity tools','https://www.microsoft365.com/'],
  ['chatgpt','ChatGPT Plus','Personal subscription · development','https://chatgpt.com/'],
  ['openai','OpenAI','RRTA – AI Security & Maintenance','https://platform.openai.com/api-keys'],
  ['resend','Resend','Email delivery · login exists (user reported)','https://resend.com/domains'],
  ['protrainings','Pro-Trainings','SCORM / training supplier','https://www.protrainings.uk/login'],
  ['staffology','Staffology HR','HR / workforce · tenant to confirm','https://app.staffologyhr.co.uk/portal/']
];
function accountDirectory(raw){
  let values={};
  try{values=JSON.parse(raw)||{};}catch{}
  return directory.map(([id,name,workspace,url])=>{
    const entry=Object.hasOwn(values,id)?values[id]:null;
    const email=typeof entry?.email==='string'&&entry.email.length<=254&&/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(entry.email)?entry.email:null;
    const verifiedAt=email&&typeof entry?.verifiedAt==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(entry.verifiedAt)?entry.verifiedAt:null;
    const username=typeof entry?.username==='string'&&/^[A-Za-z0-9_.-]{1,100}$/.test(entry.username)?entry.username:null;
    return {id,name,workspace,url,email,verifiedAt,username};
  });
}
// A dated register of plan evidence, not live invoices or spending. Do not total
// mixed currencies, quoted costs, budgets or shared-account prices.
const costInfo={
  supabase:['From $25/month','Published base · Pro confirmed','Organisation plan, shared project costs and extras may apply.','https://supabase.com/pricing'],
  netlify:['From $20/month','Published base · Pro confirmed','Team plan; credit tier, top-ups and RRTA allocation not verified.','https://www.netlify.com/pricing/'],
  github:['Not confirmed','Budget set · payment unverified','29 Dec: $10 Codespaces budget, $0 spend shown at that time. Current usage and any actual payment not verified. Budget is not a charge.',null],
  expo:['Not confirmed','Past payments reported','Prior Expo payments reported by owner on 31 Dec. Amount, billing frequency and current EAS plan need invoice confirmation.','https://expo.dev/pricing'],
  microsoft365:['Not confirmed','No ongoing cost reported','Owner believes there is no ongoing Microsoft 365 cost as of 31 Dec. Verify subscription and renewal status before recording £0.',null],
  resend:['Not confirmed','Login exists · no paid plan reported','Owner reports an existing login but no paid subscription as of 31 Dec. Actual usage, billing and API configuration are not verified.',null],
  apple:['$99/year','Published reference','Apple Developer Program published US annual fee; actual UK amount and renewal date not confirmed.','https://developer.apple.com/programs/'],
  chatgpt:['$20/month','Published reference · Plus','Actual local subscription fee not confirmed; owner reported purchasing 500 ChatGPT/Codex credits on 29 Dec. Credit purchases are separate from subscriptions; API billed separately.','https://help.openai.com/en/articles/6950777-what-is-chatgpt-plus'],
  openai:['$5/month','Budget limit · user configured','Project limit shown on 31 Dec; not actual usage or a guaranteed exact cutoff. Separate $30 prepaid API credit was reported in earlier setup; invoice not checked.','https://platform.openai.com/settings/organization/billing/overview'],
  protrainings:['£6,000/year','Previously reported quote','Not an invoice or confirmed contract; verify with supplier.',null]
};
const costRegister=()=>directory.map(([id,name,,url])=>{
  const [amount,status,detail,sourceUrl]=costInfo[id]||['Not confirmed','Invoice required','Actual billing and renewal details not available.',null];
  return {id,name,amount,status,detail,sourceUrl,url,asOf:'2026-12-31'};
});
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
    return json({checkedAt:now().toISOString(),accounts:accountDirectory(key('RRTA_SERVICE_ACCOUNT_DIRECTORY')),costs:costRegister(),services:[
      row('supabase','Supabase','Database & authentication','Verified','Protected administrator database request succeeded; not a full database or backup audit.','https://supabase.com/dashboard/project/qgbpotjqggeodxqcwkgj'),
      row('netlify','Netlify','Website & functions','Verified','This deployed diagnostic function is responding; not a check of all deployments.','https://app.netlify.com/projects/rrtalearningplatform/deploys'),
      row('openai','OpenAI','AI security & maintenance',...openai,'https://platform.openai.com/api-keys'),
      row('resend','Resend','Email delivery',...resend,'https://resend.com/domains'),
      row('github-web','GitHub · desktop','Website source & deployment','Dashboard','Repository reference; live GitHub credentials not checked.','https://github.com/Anchorcore360/anchorcore-platform'),
      row('github-mobile','GitHub · mobile','App source & releases','Dashboard','Repository reference; live GitHub credentials not checked.','https://github.com/Anchorcore360/rrta-mobile'),
      row('expo','Expo / EAS','iOS & Android updates','Dashboard','Check updates, build channels and releases in Expo.','https://expo.dev/'),
      row('apple','App Store Connect','iPhone / TestFlight','Dashboard','Check TestFlight releases and distribution.','https://appstoreconnect.apple.com/'),
      row('protrainings','Pro-Trainings','SCORM online learning','Manual check','Existing course package and reporting workflow; supplier API not verified.','https://www.protrainings.uk/login'),
      row('staffology','Staffology','HR / workforce data','Manual check','Import and future integration review; live HR API not verified.','https://app.staffologyhr.co.uk/portal/')
    ]});
  };
}
