// Synthetic evidence only: never writes to the employee matrix, files or assignments.
import { createHash } from 'node:crypto';
import { HttpError } from './service.mjs';
import { integrationDraft } from './governance.mjs';
import { json, requireSameOrigin } from './http.mjs';
import { demoSlot, demoLearnerId } from './demo-identity.mjs';
import { allowedOriginsFor } from './origins.mjs';

const MAX = 2 * 1024 * 1024;
const fail = (message) => new HttpError(422, 'invalid_pilot_certificate', message);
const courseKey = s => String(s || '').trim().replace(/\s+Training$/i, '').replace(/\s+/g, ' ').toLowerCase();
const months = 'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ');
function date(s) {
  const m = /^(\d{1,2}) ([A-Za-z]{3}) (\d{4})$/.exec(s || '');
  if (!m) throw fail('Certificate date missing or invalid.');
  const month = months.indexOf(m[2]) + 1;
  const iso = m[3] + '-' + String(month).padStart(2,'0') + '-' + m[1].padStart(2,'0');
  const d = new Date(iso);
  if (!month || !Number.isFinite(+d) || d.toISOString().slice(0,10) !== iso) throw fail('Certificate date invalid.');
  return iso;
}
export function parseCertificateText(text, expectedCourse) {
  const t = text.replace(/\s+/g,' ').trim();
  const m = /ProTrainings hereby certifies that (.*?) has successfully completed (.*?) Training\b/i.exec(t);
  if (!m || m[1].toUpperCase() !== 'SYNTHETIC LEARNER PILOT') throw fail('Only the ProTrainings synthetic learner wallmount certificate is accepted.');
  if (courseKey(m[2]) !== courseKey(expectedCourse)) throw fail('Certificate course does not match the original validated package.');
  const dates = /Date Issued:\s*(\d{1,2} [A-Za-z]{3} \d{4})\s*Renewal Date:\s*(\d{1,2} [A-Za-z]{3} \d{4})/i.exec(t);
  const number = /Certificate Number:\s*(\d{6,24})(?!\d)/i.exec(t)?.[1];
  if (!dates || !number) throw fail('Certificate number, issue date or renewal date could not be read.');
  const issued = date(dates[1]), renewal = date(dates[2]);
  if (renewal < issued) throw fail('Renewal date precedes issue date.');
  return { supplier: 'ProTrainings', learner_name: m[1], course: expectedCourse, certificate_number: number, issued, renewal };
}
export async function readCertificate(bytes, course) {
  if (bytes.byteLength > MAX || Buffer.from(bytes.subarray(0,5)).toString() !== '%PDF-') throw fail('Choose a PDF no larger than 2 MB.');
  let task, stage='reader geometry runtime';
  try {
    // Make the Node fake worker an explicit module dependency. PDF.js usually
    // resolves it dynamically relative to pdf.mjs, which can omit it from a
    // serverless bundle. No browser worker, CDN or external script is used.
    // PDF.js initialises DOMMatrix/Path2D even for text-only extraction.
    // Netlify's Node runtime has no browser DOM and optional dependencies
    // may not be traced; load the native geometry implementation explicitly.
    const canvas = await import('@napi-rs/canvas');
    for(const key of ['DOMMatrix','Path2D','ImageData']){
      if(typeof globalThis[key]==='undefined'){
        if(typeof canvas[key]!=='function')throw Error('Geometry runtime unavailable');
        globalThis[key]=canvas[key];
      }
    }
    stage='reader module';
    const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs');
    stage='reader worker';
    const { WorkerMessageHandler } = await import('pdfjs-dist/legacy/build/pdf.worker.mjs');
    if(!WorkerMessageHandler)throw Error('Worker unavailable');
    globalThis.pdfjsWorker={WorkerMessageHandler};
    stage='opening PDF';
    task = getDocument({data: new Uint8Array(bytes), password: '', isEvalSupported:false, useSystemFonts:false, disableFontFace:true, stopAtErrors:true, enableXfa:false});
    const doc = await task.promise;
    if (doc.numPages !== 1) throw fail('Choose the single-page wallmount certificate.');
    stage='extracting text';
    const page = await doc.getPage(1);
    const result = await page.getTextContent();
    return parseCertificateText(result.items.map(x => x.str || '').join(' '), course);
  } catch (e) {
    if (e instanceof HttpError) throw e;
    // Emit only a fixed stage and recognised category, never supplier URLs,
    // PDF text, filenames, stack traces or learner information.
    const name = ['PasswordException','InvalidPDFException','FormatError','MissingPDFException','UnknownErrorException','ReferenceError','TypeError','Error'].includes(e?.name)?e.name:'UnknownError';
    const kind=e?.code==='ERR_MODULE_NOT_FOUND'?'module missing':name;
    console.warn('[scorm-pdf] reader failure:',stage,kind);
    throw fail('PDF was received but could not be read ('+stage+': '+kind+'). Use the original supplier wallmount PDF or retry after a reader update.');
  } finally { if (task) await task.destroy().catch(()=>{}); }
}
async function bytesFrom(req) {
  if (req.headers.get('content-type')?.split(';')[0] !== 'application/pdf') throw new HttpError(415,'pdf_required','Choose a PDF file.');
  if (+req.headers.get('content-length') > MAX) throw new HttpError(413,'too_large','PDF exceeds 2 MB.');
  const reader = req.body?.getReader();
  if (!reader) throw fail('No PDF received.');
  const chunks=[]; let n=0;
  try {
    while (true) {
      const {done,value}=await reader.read(); if(done)break;
      n+=value.length;
      if(n>MAX){await reader.cancel();throw new HttpError(413,'too_large','PDF exceeds 2 MB.');}
      chunks.push(value);
    }
  } finally {reader.releaseLock();}
  return Buffer.concat(chunks,n);
}
// Only a single administrator-configured synthetic sample is eligible.
// No request may specify a download URL or supplier identifiers.
export function sampleDownloadConfig(value) {
  try {
    const cfg=typeof value==='string'?JSON.parse(value):value;
    if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(cfg?.package||''))return null;
    const u=new URL(cfg.url);
    if(u.origin!=='https://www.protrainings.uk'||u.username||u.password||u.hash||!/^\/certifications\/[0-9]{1,24}\/wallmount\.pdf$/.test(u.pathname))return null;
    const keys=[...u.searchParams.keys()].sort();
    if(keys.join(',')!=='course_id,download,scorm_student_id'||u.searchParams.get('download')!=='true'||!/^\d{1,24}$/.test(u.searchParams.get('course_id'))||!/^\d{1,24}$/.test(u.searchParams.get('scorm_student_id')))return null;
    return {package:cfg.package,url:u.href};
  }catch{return null}
}
async function downloadSample(config,fetcher) {
  let response;
  try {
    response=await fetcher(config.url,{method:'GET',redirect:'error',cache:'no-store',credentials:'omit',referrerPolicy:'no-referrer',headers:{Accept:'application/pdf'},signal:AbortSignal.timeout(12000)});
    if(!response.ok||response.redirected)throw Error('Supplier request failed');
    return await bytesFrom(response);
  }catch(e){
    if(response?.body&&!response.body.locked)await response.body.cancel().catch(()=>{});
    throw new HttpError(502,'sample_download_failed','The configured sample PDF could not be retrieved. Download it manually and use the file upload fallback.');
  }
}
// A supplier certificate number is reserved to a single test attempt per administrator.
// A failed or interrupted upload can retry against its original reservation.
// This is a duplicate guard, not supplier authentication or live certificate issuance.
async function reserveCertificate(evidenceStore, user, pkg, id, fingerprint, cert, sha256) {
  const numberHash = createHash('sha256').update(cert.certificate_number).digest('hex');
  const key = user.id + '/certificate-index/' + numberHash;
  const claim = { package: pkg, attempt: String(id), package_sha256: fingerprint, sha256, official: false };
  const same = prior => prior?.package === claim.package && prior?.attempt === claim.attempt &&
    prior?.package_sha256 === fingerprint && prior?.sha256 === sha256;
  const prior = await evidenceStore.get(key, {type:'json'});
  if (prior) {
    if (!same(prior)) throw new HttpError(409,'certificate_already_filed','This supplier certificate number is already linked to another test attempt or file.');
    return;
  }
  const result = await evidenceStore.setJSON(key, claim, {onlyIfNew:true});
  if (result?.modified === false && !same(await evidenceStore.get(key,{type:'json'}))) {
    throw new HttpError(409,'certificate_already_filed','This supplier certificate number is already linked to another test attempt or file.');
  }
}
export async function pilotEvidence({req, repo, store, evidenceStore, user, previewSandbox, sampleDownload, fetcher=fetch}) {
  const url=new URL(req.url), pkg=url.searchParams.get('package'), id=url.searchParams.get('attempt');
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(pkg||'') || !/^[1-9]\d{0,9}$/.test(id||'') || +id>2147483647) throw new HttpError(400,'invalid_reference','Choose a valid pilot attempt.');
  const [record, attempt, status]=await Promise.all([repo.getPackage(pkg),repo.getAttempt(+id),store.get(user.id+'/'+pkg,{type:'json'})]);
  if (!record || record.owner_id!==user.id || !attempt || attempt.owner_id!==user.id || attempt.package_id!==pkg || attempt.is_pilot!==true || !/^PILOT-[A-F0-9]+$/.test(attempt.synthetic_learner_id||'') || status?.status!=='validated' || !record.sha256 || status.sha256!==record.sha256) throw new HttpError(404,'pilot_not_found','Validated synthetic pilot attempt not found.');
  const slot=demoSlot(attempt.synthetic_learner_id);
  if(slot && attempt.synthetic_learner_id!==demoLearnerId(user.id,pkg,record.sha256,slot)) throw new HttpError(409,'stale_demo_assignment','This synthetic assignment is not for the current validated ZIP. Start a new test assignment.');
  const supplier=record.supplier_id && await repo.getSupplier(record.supplier_id);
  if (!supplier || !['sample_pilot','approved'].includes(supplier.status) || supplier.name?.toLowerCase()!=='protrainings') throw new HttpError(409,'supplier_required','Link the approved ProTrainings sample supplier first.');
  const config=previewSandbox?sampleDownloadConfig(sampleDownload):null;
  const savedPass=attempt.lesson_status==='passed'&&Number(attempt.commit_count)>0;
  const downloadAvailable=!!(config?.package===pkg&&!record.archived&&savedPass&&allowedOriginsFor({supplier,origins:await repo.listOrigins(supplier.id)}).includes('https://www.protrainings.uk'));
  const key=user.id+'/'+pkg+'/'+id+'/'+record.sha256;
  const existing=await evidenceStore.get(key+'/record',{type:'json'});
  const preview = evidence => ({evidence, sample_download_available:downloadAvailable&&!evidence, matrix_preview: evidence ? {official:false, learner_id:attempt.synthetic_learner_id, course:evidence.course, target:integrationDraft(record)?.accreditation_title||null, issued:evidence.issued, renewal:evidence.renewal, certificate_number:evidence.certificate_number, saved_status:attempt.lesson_status, saved_score:attempt.score_raw||null, saved_commits:attempt.commit_count||0, match_status:['passed','completed'].includes(attempt.lesson_status)&&attempt.commit_count>0?'saved_result_present':'awaiting_saved_result', identity_verified:false} : null});
  if(req.method==='GET'){
    if(url.pathname.endsWith('/file')){
      if(!existing)throw new HttpError(404,'no_evidence','No certificate saved.');
      const data=await evidenceStore.get(key+'/'+existing.sha256+'.pdf',{type:'arrayBuffer'});
      if(!data)throw new HttpError(404,'no_evidence','Certificate file unavailable.');
      return new Response(data,{headers:{'Content-Type':'application/pdf','Content-Disposition':'attachment; filename="pilot-certificate.pdf"','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Content-Security-Policy':"sandbox; default-src 'none'"}});
    }
    return json(200,preview(existing));
  }
  if(req.method!=='POST' || url.pathname.endsWith('/file'))return json(405,{error:'Method not allowed.'});
  requireSameOrigin(req);
  if(req.headers.get('x-rrta-pilot-only')!=='confirmed')throw new HttpError(400,'pilot_confirmation','Confirm this is synthetic test evidence only.');
  if(record.archived)throw new HttpError(409,'archived','Restore the staged package before adding evidence.');
  const retrieve=req.headers.get('x-rrta-retrieve-sample')==='confirmed';
  if(retrieve){
    if(!downloadAvailable)throw new HttpError(403,'sample_download_unavailable','The configured test download is available only for a saved passed sample attempt in the isolated preview.');
    if(req.body)throw new HttpError(400,'sample_download_body','The configured test download does not accept a URL or request body.');
    if(existing)return json(200,preview(existing));
  }
  const bytes=retrieve?await downloadSample(config,fetcher):await bytesFrom(req), sha256=createHash('sha256').update(bytes).digest('hex');
  if(existing){
    if(existing.sha256!==sha256)throw new HttpError(409,'evidence_exists','This attempt already has a different PDF attached.');
    await reserveCertificate(evidenceStore,user,pkg,id,record.sha256,existing,sha256);
    return json(200,preview(existing));
  }
  const cert=await readCertificate(bytes,status.report?.title);
  // Older pilot uploads predate the number index. Check previous attempts on
  // this exact package and fingerprint before reserving a new number.
  for(const prior of await repo.listAttempts(user.id,pkg)){
    if(String(prior.id)===String(id))continue;
    const saved=await evidenceStore.get(user.id+'/'+pkg+'/'+prior.id+'/'+record.sha256+'/record',{type:'json'});
    if(saved?.certificate_number===cert.certificate_number)throw new HttpError(409,'certificate_already_filed','This supplier certificate number is already linked to another test attempt.');
  }
  await reserveCertificate(evidenceStore,user,pkg,id,record.sha256,cert,sha256);
  const evidence={...cert, sha256, package_sha256:record.sha256, saved_at:new Date().toISOString(), official:false, source:retrieve?'configured_supplier_sample_download':'manually_supplied_pdf', authenticity_verified:false};
  await evidenceStore.set(key+'/'+sha256+'.pdf',bytes);
  // Conditional creation prevents overwriting another upload for the same attempt.
  const write=await evidenceStore.setJSON(key+'/record',evidence,{onlyIfNew:true});
  if(write?.modified===false)throw new HttpError(409,'evidence_exists','An attachment was saved concurrently; refresh the pilot.');
  await repo.audit(user.id,'pilot_certificate_attached','package',pkg,{attempt_id:+id,sha256});
  return json(200,preview(evidence));
}


