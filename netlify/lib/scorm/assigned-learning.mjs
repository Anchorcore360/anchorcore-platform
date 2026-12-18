// Preview assignments refer to existing Supabase profiles. The SCORM runtime
// remains isolated and synthetic; no operational compliance is written.
import { createHash } from 'node:crypto';
import { HttpError } from './service.mjs';
import { ensureSnapshot, createPilotSession, commitPilot, hashToken, attemptSummary, SYNTHETIC_NAME } from './pilot.mjs';
import { allowedOriginsFor } from './origins.mjs';
import { json, readJson, requireSameOrigin } from './http.mjs';
import { readCertificate, bytesFrom } from './pilot-evidence.mjs';
const UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const fail=(s,c,m)=>{throw new HttpError(s,c,m)};
import { assignedIdentity } from './demo-identity.mjs';
const passed=a=>!!a&&['passed','completed'].includes(a.lesson_status)&&a.commit_count>0;
async function validatePackage({repo,store},a){
 const [p,status]=await Promise.all([repo.getPackage(a.package_id),store.get(a.owner_id+'/'+a.package_id,{type:'json'})]);
 if(!p||p.owner_id!==a.owner_id||p.archived||p.sha256!==a.package_sha256||status?.sha256!==a.package_sha256||status.status!=='validated')fail(409,'package_unavailable','Package is archived, changed or not validated.');
 const supplier=p.supplier_id&&await repo.getSupplier(p.supplier_id);
 if(p.supplier_id&&!['sample_pilot','approved'].includes(supplier?.status))fail(409,'supplier_unavailable','The supplier is not approved for test playback.');
 const origins=supplier?allowedOriginsFor({supplier,origins:await repo.listOrigins(supplier.id)}):[];
 if(supplier?.name?.toLowerCase()==='protrainings'&&!origins.includes('https://www.protrainings.uk'))fail(409,'supplier_origin_required','Approve the exact ProTrainings origin for test playback first.');
 return {p,status,supplier,origins};
}
async function findAttempt(repo,a){return (await repo.listAttempts(a.learner_id,a.package_id)).find(x=>x.synthetic_learner_id===assignedIdentity(a))||null}
async function record(deps,a){
 const x=await findAttempt(deps.repo,a), key='assigned/'+a.id;
 const supplierPdf=await deps.evidenceStore.get(key+'/supplier.json',{type:'json'});
 const receipt=await deps.evidenceStore.get(key+'/completion.json',{type:'json'});
 return {...a,attempt:attemptSummary(x),completed:passed(x),certificate:receipt||null,supplier_certificate:supplierPdf||null};
}
function pdfLines(lines){
 const p=s=>String(s).normalize('NFKD').replace(/[^\x20-\x7e]/g,'?').replace(/[\\()]/g,'\\$&');
 const stream='BT /F1 18 Tf 48 790 Td ('+p(lines[0])+') Tj /F1 11 Tf '+lines.slice(1).map(l=>'0 -28 Td ('+p(l)+') Tj').join(' ')+' ET';
 const objects=['<< /Type /Catalog /Pages 2 0 R >>','<< /Type /Pages /Kids [3 0 R] /Count 1 >>','<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>','<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>','<< /Length '+Buffer.byteLength(stream)+' >>\nstream\n'+stream+'\nendstream'];
 let out='%PDF-1.4\n',offset=[0];objects.forEach((o,i)=>{offset.push(Buffer.byteLength(out));out+=(i+1)+' 0 obj\n'+o+'\nendobj\n'});const start=Buffer.byteLength(out);out+='xref\n0 6\n0000000000 65535 f \n'+offset.slice(1).map(n=>String(n).padStart(10,'0')+' 00000 n \n').join('')+'trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n'+start+'\n%%EOF\n';return Buffer.from(out);
}
async function saveCompletion(deps,sb,a,x){
 const key='assigned/'+a.id,existing=await deps.evidenceStore.get(key+'/completion.json',{type:'json'});if(existing)return existing;
 const profile=await sb.activeProfile(a.learner_id);if(!profile)fail(409,'inactive','Learner profile unavailable.');
 const issued=new Date(x.updated_at).toISOString().slice(0,10);
 const pdf=pdfLines(['RRTA - TEST COMPLETION RECORD','Not an official qualification or supplier certificate','Learner: '+(profile.full_name||'Assigned RRTA account'),'Course: '+a.course_title,'Recorded: '+issued,'SCORM status: '+x.lesson_status+'   Score: '+(x.score_raw||'Not supplied'),'Assignment: '+a.id,'Supplier result has not been independently verified.']);
 const sha256=createHash('sha256').update(pdf).digest('hex'),meta={type:'rrta_test_completion',issued,sha256,official:false};
 await deps.evidenceStore.set(key+'/'+sha256+'.pdf',pdf);await deps.evidenceStore.setJSON(key+'/completion.json',meta,{onlyIfNew:true});
 return await deps.evidenceStore.get(key+'/completion.json',{type:'json'});
}
const attachment=(bytes,name)=>new Response(bytes,{headers:{'Content-Type':'application/pdf','Content-Disposition':'attachment; filename="'+name+'"','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Content-Security-Policy':"sandbox; default-src 'none'"}});
export async function assignedHandler(req,deps,{sb,user}){
 const u=new URL(req.url),action=u.pathname.split('/').pop(),admin=await sb.canManageAcademy();
 if(!await sb.activeProfile(user.id))fail(403,'inactive','An active RRTA login is required.');
 if(req.method==='GET'&&action==='assigned'){
  const rows=await sb.previewAssignments(admin&&u.searchParams.get('admin')==='1'?null:user.id);
  return json(200,{assignments:await Promise.all(rows.map(a=>record(deps,a))),admin,official:false});
 }
 if(req.method==='POST'&&action==='assigned'){
  requireSameOrigin(req);if(!admin)fail(403,'forbidden','Academy administrator access required.');
  const b=await readJson(req,4096);if(!UUID.test(b.package)||!UUID.test(b.learner))fail(400,'invalid_assignment','Choose a package and existing login.');
  const p=await deps.repo.getPackage(b.package);if(!p||p.owner_id!==user.id)fail(404,'not_found','Package not found in your staging folder.');
  const learner=await sb.activeProfile(b.learner);if(!learner)fail(409,'inactive','Choose a learner with an active login.');
  const a={owner_id:user.id,learner_id:learner.id,package_id:p.package_id,package_sha256:p.sha256,course_title:p.display_name||'SCORM package'};
  const {status}=await validatePackage(deps,a);
  await ensureSnapshot({sb,contentStore:deps.contentStore,userId:user.id,pkg:p.package_id,expectedSha:status.sha256});
  const row=await sb.insertPreviewAssignment(a);
  return json(200,{assignment:await record(deps,row),official:false});
 }
 const id=u.searchParams.get('assignment');if(!UUID.test(id||''))fail(400,'invalid_assignment','Choose an assignment.');
 const a=(await sb.previewAssignments(null,id))[0];if(!a||(!admin&&a.learner_id!==user.id))fail(404,'assignment_not_found','Assignment not found.');
 const own=a.learner_id===user.id;
 if(action==='details'&&req.method==='GET')return json(200,{assignment:await record(deps,a),attempts:[(await record(deps,a)).attempt].filter(Boolean),official:false});
 if(action==='session'&&req.method==='POST'){
  requireSameOrigin(req);if(!own)fail(403,'forbidden','Only the assigned learner can launch this course.');
  const {p}=await validatePackage(deps,a);
  const s=await createPilotSession({sb,store:deps.store,contentStore:deps.contentStore,repo:deps.repo,user,pkg:p.package_id,appOrigin:u.origin,sandboxOrigin:deps.previewSandbox.sandboxOrigin,assigned:a});
  return json(200,{...s,require_preview_guard:true});
 }
 if(action==='commit'&&req.method==='POST'){
  requireSameOrigin(req);if(!own)fail(403,'forbidden','Only the assigned learner can submit results.');
  await validatePackage(deps,a);
  const body=await readJson(req),session=await deps.repo.getSessionByTokenHash(hashToken(body.token)),attempt=session&&await deps.repo.getAttempt(session.attempt_id);
  if(!session||session.owner_id!==user.id||session.package_id!==a.package_id||session.sha256!==a.package_sha256||attempt?.synthetic_learner_id!==assignedIdentity(a))fail(403,'wrong_session','Session not bound to this assignment.');
  if(passed(attempt)&&body.message?.type==='commit'&&body.message?.values?.some(([k,v])=>k==='cmi.core.lesson_status'&&!['passed','completed'].includes(v)))fail(409,'completed','A completed test result cannot be downgraded.');
  const result=await commitPilot({repo:deps.repo,user,body});
  if(passed(result.attempt))await saveCompletion(deps,sb,a,result.attempt);
  return json(200,result);
 }
 const x=await findAttempt(deps.repo,a);
 if(!passed(x))fail(409,'not_completed','Complete the assigned course first.');
 const key='assigned/'+a.id;
 if(action==='completion'&&req.method==='GET'){
  const meta=await saveCompletion(deps,sb,a,x),bytes=await deps.evidenceStore.get(key+'/'+meta.sha256+'.pdf',{type:'arrayBuffer'});
  if(!bytes)fail(404,'no_evidence','Test completion file unavailable.');
  return attachment(bytes,'rrta-test-completion.pdf');
 }
 if(action==='supplier'&&req.method==='POST'){
  requireSameOrigin(req);const {supplier,status}=await validatePackage(deps,a);if(supplier?.name?.toLowerCase()!=='protrainings')fail(409,'supplier_required','Original PDF import is currently for ProTrainings only.');
  const bytes=await bytesFrom(req),cert=await readCertificate(bytes,status.report.title),sha256=createHash('sha256').update(bytes).digest('hex');
  const old=await deps.evidenceStore.get(key+'/supplier.json',{type:'json'});if(old&&old.sha256!==sha256)fail(409,'evidence_exists','A different PDF is already attached.');
  if(!old){await deps.evidenceStore.set(key+'/'+sha256+'.pdf',bytes);const w=await deps.evidenceStore.setJSON(key+'/supplier.json',{...cert,sha256,official:false,authenticity_verified:false},{onlyIfNew:true});if(w?.modified===false)fail(409,'evidence_exists','A PDF was attached concurrently. Refresh.');}
  return json(200,{assignment:await record(deps,a)});
 }
 if(action==='supplier'&&req.method==='GET'){
  const meta=await deps.evidenceStore.get(key+'/supplier.json',{type:'json'});if(!meta)fail(404,'no_evidence','No supplier PDF attached.');
  const bytes=await deps.evidenceStore.get(key+'/'+meta.sha256+'.pdf',{type:'arrayBuffer'});if(!bytes)fail(404,'no_evidence','PDF unavailable.');
  return attachment(bytes,'supplier-test-certificate.pdf');
 }
 return json(404,{error:'Not found.'});
}
