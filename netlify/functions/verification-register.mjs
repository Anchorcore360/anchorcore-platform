import register from '../../verification-register-pdf.js';
import images from '../lib/verification-register-logos.json' with { type: 'json' };

const site="https://qgbpotjqggeodxqcwkgj.supabase.co";
// This is the existing public Supabase anon key; permissions are enforced by the token RPC.
const anon="eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InFnYnBvdGpxZ2dlb2R4cWN3a2dqIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODg5NDMxMDYsImV4cCI6MjEwNDUxOTEwNn0.h2XT1YQNXQNbPRxTvKvtH7btTpD1_eJpe4iAy8p32c4";
const origin='https://rrtalearningplatform.netlify.app';
const baseHeaders={'Cache-Control':'private, no-store, max-age=0','X-Robots-Tag':'noindex, nofollow, noarchive','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff'};
const unavailable=(code=404)=>new Response('Verification unavailable. Check the QR code or try again.',{status:code,headers:{...baseHeaders,'Content-Type':'text/plain; charset=utf-8'}});
const status=v=>['valid','expiring','expired'].includes(String(v).toLowerCase())?String(v).toLowerCase():'unknown';
const statusText=v=>({valid:'Valid',expiring:'Expiring',expired:'Expired',unknown:'Unknown'}[status(v)]);
const date=v=>{if(!v)return 'Not recorded';const d=new Date(String(v).slice(0,10)+'T00:00:00Z');return Number.isFinite(d.getTime())?d.toLocaleDateString('en-GB',{day:'2-digit',month:'short',year:'numeric',timeZone:'UTC'}):'Not recorded';};
const scheme=a=>{const n=[a.awarding_body,a.module_no,a.module,a.accreditation_name].filter(Boolean).join(' ');const known=[['nrswa',/\b(?:NRSWA|street\s*works|new roads and street works)\b/i],['smart',/\bSmart\s*Awards\b/i],['npors',/\bNPORS\b/i],['eusr',/\bEUSR\b/i],['ipaf',/\bIPAF\b/i],['openreach',/\bOpenreach\b/i]];const match=known.filter(([,re])=>re.test(n));return match.length===1?match[0][0]:null;};
function name(a){const code=String(a.module_no||'').trim(),module=String(a.module||a.accreditation_name||'').trim();if(!module)return code||'Accreditation';if(code&&code.toLowerCase().includes(module.toLowerCase()))return code;if(/^\s*[a-z]+\s*\d+[a-z]?\s*$/i.test(module)&&code.length>module.length)return code;return code&&/^[A-Za-z0-9 -]{1,16}$/.test(code)&&!module.toLowerCase().startsWith(code.toLowerCase())?code+' - '+module:module;}
function reportUrl(token,expired,download=false){const u=new URL('/verification-register.pdf',origin);u.searchParams.set('t',token);if(expired)u.searchParams.set('include_expired','1');if(download)u.searchParams.set('download','1');return u.href;}
function certificate(token,a){if(a.has_certificate!==true||a.id==null||!/^\d+$/.test(String(a.id)))return null;const u=new URL('/functions/v1/verification-asset',site);u.searchParams.set('token',token);u.searchParams.set('type','certificate');u.searchParams.set('accreditation_id',String(a.id));return u.href;}
export default async function handler(req){
 if(req.method!=='GET')return unavailable(405);
 const url=new URL(req.url),token=url.searchParams.get('t')||'',includeExpired=url.searchParams.get('include_expired')==='1';
 if(!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(token))return unavailable();
 try{
 const response=await fetch(site+'/rest/v1/rpc/get_public_learner_verification',{method:'POST',headers:{'Content-Type':'application/json','apikey':anon,'Authorization':'Bearer '+anon},body:JSON.stringify({p_token:token,p_include_expired:true}),cache:'no-store',signal:AbortSignal.timeout(8000)});
 if(!response.ok)return unavailable(response.status>=500?503:404);
 const data=await response.json();if(!data?.learner)return unavailable();
 const p=data.learner,all=Array.isArray(data.accreditations)?data.accreditations:[],expired=all.filter(a=>status(a.status)==='expired').length;
 const visible=all.filter(a=>status(a.status)==='valid'||status(a.status)==='expiring'||(includeExpired&&status(a.status)==='expired'));
 const company=String(p.account_status||'').trim();
 const report={name:p.full_name||[p.forename,p.surname].filter(Boolean).join(' ')||'Workforce member',employer:p.organisation||'Employer not recorded',employee:p.employee_number||'',companyStatus:company?company[0].toUpperCase()+company.slice(1):'Not recorded',checked:new Date().toLocaleString('en-GB',{timeZone:'Europe/London'}),qrUrl:reportUrl(token,false),filterLabel:includeExpired?'Show current accreditations only':'Include expired ('+expired+')',filterUrl:reportUrl(token,!includeExpired),downloadUrl:reportUrl(token,includeExpired,true),rows:visible.map(a=>({title:name(a),body:a.awarding_body||'Not recorded',issued:date(a.issue_date),expires:date(a.expiry_date),status:statusText(a.status),url:certificate(token,a),logo:scheme(a)}))};
 const used=new Set(['brand',...report.rows.map(r=>r.logo)]);const selected=Object.fromEntries(Object.entries(images).filter(([k])=>used.has(k)));
 const bytes=register.makePdf(report,selected);
 const filename='RRTA_accreditation_register.pdf';
 return new Response(bytes,{headers:{...baseHeaders,'Content-Type':'application/pdf','Content-Disposition':(url.searchParams.get('download')==='1'?'attachment':'inline')+'; filename="'+filename+'"'}});
 }catch(_){return unavailable(503);}
}
export const config={path:['/verify.html','/verification-register.pdf'],preferStatic:false};
