import test from 'node:test';
import assert from 'node:assert/strict';
import { harness, USER, OTHER, PKG, PKG2, APP } from './helpers/pilot-harness.mjs';
import { readCertificate, parseCertificateText, sampleDownloadConfig } from '../netlify/lib/scorm/pilot-evidence.mjs';

const COURSE='Silica and Dust Awareness';
const SAMPLE='ProTrainings hereby certifies that SYNTHETIC LEARNER PILOT has successfully completed Silica and Dust Awareness Training Date Issued: 18 Dec 2026 Renewal Date: 17 Dec 2027 Certificate Number: 123456789012345';
// Minimal plain text QA fixture, not a supplier certificate or issued credential.
function pdf(s){
  const stream='BT /F1 10 Tf 20 700 Td ('+s.replace(/[()\\]/g,'\\$&')+') Tj ET';
  const objects=['<< /Type /Catalog /Pages 2 0 R >>','<< /Type /Pages /Kids [3 0 R] /Count 1 >>','<< /Type /Page /Parent 2 0 R /MediaBox [0 0 1600 800] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>','<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>','<< /Length '+Buffer.byteLength(stream)+' >>\nstream\n'+stream+'\nendstream'];
  let data='%PDF-1.4\n';const offsets=[0];objects.forEach((o,i)=>{offsets.push(Buffer.byteLength(data));data+=(i+1)+' 0 obj\n'+o+'\nendobj\n'});const xref=Buffer.byteLength(data);data+='xref\n0 6\n0000000000 65535 f \n'+offsets.slice(1).map(n=>String(n).padStart(10,'0')+' 00000 n \n').join('')+'trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n'+xref+'\n%%EOF';return Buffer.from(data);
}
test('read sample fields and reject employee names, wrong course, impossible dates and missing number',async()=>{
  const result=await readCertificate(pdf(SAMPLE),COURSE);
  assert.equal(result.issued,'2026-12-18');assert.equal(result.renewal,'2027-12-17');assert.equal(result.certificate_number,'123456789012345');
  for(const s of [SAMPLE.replace('SYNTHETIC LEARNER PILOT','EMPLOYEE TEST'),SAMPLE.replace('Silica and Dust Awareness','Wrong Course'),SAMPLE.replace('18 Dec','31 Feb'),SAMPLE.replace('2027','2025'),SAMPLE.replace('123456789012345','')])assert.throws(()=>parseCertificateText(s,COURSE));
  await assert.rejects(readCertificate(Buffer.from('not a PDF'),COURSE));
});
async function setup(options){
  const h=harness(options);const supplier=await h.repo.createSupplier({name:'ProTrainings',status:'sample_pilot'});
  const sha='a'.repeat(64);await h.store.setJSON(USER+'/'+PKG,{status:'validated',sha256:sha,report:{title:COURSE}});
  await h.repo.upsertPackage({package_id:PKG,owner_id:USER,sha256:sha,supplier_id:supplier.id});
  const a=await h.repo.createAttempt({owner_id:USER,package_id:PKG,attempt_no:1,synthetic_learner_id:'PILOT-ABCD1234',synthetic_learner_name:'Pilot, Synthetic Learner'});
  const route='/api/scorm/pilot/evidence';const query='?package='+PKG+'&attempt='+a.id;
  const request=(method,path=route+query,body,headers={})=>h.handle(new Request(APP+path,{method,headers:{authorization:'Bearer t1',...(body?{'content-type':'application/pdf','x-rrta-pilot-only':'confirmed'}:{}),...headers},body}));
  return {h,a,route,query,request,supplier};
}
test('admin attaches once, retrieves original PDF, reconciles only saved result, never writes Supabase',async()=>{
  const {h,a,route,query,request}=await setup();const file=pdf(SAMPLE);
  let r=await request('GET');assert.equal((await r.json()).evidence,null);
  r=await request('POST',undefined,file);assert.equal(r.status,200);let d=await r.json();assert.equal(d.matrix_preview.match_status,'awaiting_saved_result');assert.equal(d.matrix_preview.official,false);assert.equal(d.evidence.authenticity_verified,false);
  assert.equal((await request('POST',undefined,file)).status,200);
  assert.equal((await request('POST',undefined,pdf(SAMPLE.replace('123456789012345','123456789012346')))).status,409);
  r=await request('GET',route+'/file'+query);assert.equal(r.status,200);assert.deepEqual(Buffer.from(await r.arrayBuffer()),file);assert.match(r.headers.get('content-disposition'),/^attachment/);
  await h.repo.updateAttempt(a.id,{lesson_status:'passed',score_raw:'91',commit_count:1});
  d=await (await request('GET')).json();assert.equal(d.matrix_preview.match_status,'saved_result_present');assert.equal(d.matrix_preview.saved_score,'91');assert.equal(d.matrix_preview.identity_verified,false);
  assert.equal(h.sb.calls.length,0);assert.equal(h.repo._tables.attempts.length,1);
});
test('reject cross-origin, unauthenticated, other owner, wrong package, unconfirmed, non-test PDFs and suspended supplier',async()=>{
  const {h,request,route,query,supplier}=await setup();const file=pdf(SAMPLE);
  for(const [headers,expected] of [[{authorization:'Bearer t2'},404],[{authorization:''},401],[{origin:'https://example.com'},403],[{'x-rrta-pilot-only':'no'},400],[{'content-type':'text/html'},415]])assert.equal((await request('POST',undefined,file,headers)).status,expected);
  assert.equal((await request('GET',route+query.replace(PKG,PKG2))).status,404);
  assert.equal((await request('POST',undefined,pdf(SAMPLE.replace('SYNTHETIC LEARNER PILOT','EMPLOYEE TEST')))).status,422);
  await h.repo.updateSupplier(supplier.id,{status:'suspended'});assert.equal((await request('POST',undefined,file)).status,409);
  assert.equal(h.evidenceStore.m.size,0);
});

test('demo assignment matrix: real saved pilot pass and attached PDF appear only under the assigned synthetic operative',async()=>{
 const {buildZip}=await import('./helpers/zip-writer.mjs');
 const {syntheticScoFiles}=await import('./fixtures/scorm12-synthetic-sco.mjs');
 const {seedValidated}=await import('./helpers/pilot-harness.mjs');
 const pair={appOrigin:APP,sandboxOrigin:'https://sandbox.rrta-test.co.uk'};
 const h=harness({previewSandbox:pair});
 const zip=buildZip(syntheticScoFiles());h.zips[USER+'/'+PKG+'.zip']=zip;
 await seedValidated(h.store,USER,PKG,zip);
 const status=await h.store.get(USER+'/'+PKG,{type:'json'});
 // The supplier evidence fixture uses the original course title.
 status.report.title=COURSE;await h.store.setJSON(USER+'/'+PKG,status);
 const supplier=await h.repo.createSupplier({name:'ProTrainings',status:'sample_pilot'});
 await h.repo.upsertPackage({package_id:PKG,owner_id:USER,sha256:status.sha256,supplier_id:supplier.id,display_name:COURSE});
 const route='/api/scorm/pilot/demo';
 const matrix=async()=>{const r=await h.call('GET',route);assert.equal(r.status,200,JSON.stringify(r.data));return r.data};
 assert.equal((await matrix()).assignments.length,0);
 const assign=async operative=>h.call('POST',route,{package:PKG,operative});
 assert.equal((await assign('employee-real')).status,400);
 const a=(await assign('01')).data.assignment,b=(await assign('02')).data.assignment;
 assert.match(a.synthetic_learner_id,/^PILOT-D01[A-F0-9]{20}$/);assert.notEqual(a.id,b.id);
 assert.equal((await assign('01')).data.assignment.id,a.id);
 assert.equal((await matrix()).assignments.length,2);
 assert.equal((await h.call('POST',route,{package:PKG,operative:'03'},{token:'t2'})).status,409);
 assert.equal((await h.call('POST',route,{package:PKG,operative:'03'},{headers:{origin:'https://outside.test'}})).status,403);
 const ordinary=await h.call('POST','/api/scorm/pilot/session',{package:PKG});assert.notEqual(ordinary.data.attempt.id,a.id);
 const launch=await h.call('POST','/api/scorm/pilot/session',{package:PKG,demo_attempt:a.id});assert.equal(launch.status,200,JSON.stringify(launch.data));assert.equal(launch.data.attempt.id,a.id);
 assert.equal((await h.call('POST','/api/scorm/pilot/reset',{package:PKG})).status,200);
 assert.equal((await h.repo.getAttempt(a.id)).closed,false,'ordinary reset does not close demo assignment');
 const pass=await h.call('POST','/api/scorm/pilot/commit',{token:launch.data.token,message:{type:'commit',seq:1,values:[['cmi.core.lesson_status','passed'],['cmi.core.score.raw','91']]}});
 assert.equal(pass.status,200);let m=await matrix();assert.equal(m.assignments.find(x=>x.operative==='01').passed,true);assert.equal(m.assignments.find(x=>x.operative==='02').passed,false);
 const evidence='/api/scorm/pilot/evidence?package='+PKG+'&attempt='+a.id;
 const stored=await h.handle(new Request(APP+evidence,{method:'POST',headers:{authorization:'Bearer t1','content-type':'application/pdf','x-rrta-pilot-only':'confirmed'},body:pdf(SAMPLE)}));
 assert.equal(stored.status,200,await stored.clone().text());m=await matrix();
 assert.equal(m.official,false);assert.equal(m.assignments.find(x=>x.operative==='01').certificate.number,'123456789012345');assert.equal(m.assignments.find(x=>x.operative==='02').certificate,null);
 assert.equal(m.courses[0].mapping.state,'not_prepared');
 assert.equal(m.assignments.find(x=>x.operative==='01').filing_state,'not_prepared');
 const mappingRoute='/api/scorm/manage/package/integration-draft';
 let mapped=await h.call('POST',mappingRoute,{package:PKG,title:COURSE,online_course_id:null,accreditation_catalog_id:null});
 assert.equal(mapped.status,200);
 m=await matrix();assert.equal(m.courses[0].mapping.state,'new_entries_required');assert.equal(m.courses[0].mapping.online.title,COURSE);assert.equal(m.assignments.find(x=>x.operative==='01').filing_state,'new_entries_required');
 const onlineId='aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';
 h.sb.integrationTarget=async(kind,id)=>kind==='online'&&id===onlineId?{id,title:COURSE}:kind==='accreditation'&&id==='42'?{id,description:COURSE}:null;
 mapped=await h.call('POST',mappingRoute,{package:PKG,title:COURSE,online_course_id:onlineId,accreditation_catalog_id:'42'});
 assert.equal(mapped.status,200);
 m=await matrix();assert.equal(m.courses[0].mapping.state,'draft_mapped');assert.equal(m.courses[0].mapping.online.id,onlineId);assert.equal(m.assignments.find(x=>x.operative==='01').filing_state,'draft_mapped_unverified');assert.equal(m.official,false);
 h.sb.integrationTarget=async()=>null;
 m=await matrix();assert.equal(m.courses[0].mapping.state,'review_required');assert.equal(m.assignments.find(x=>x.operative==='01').filing_state,'review_required');
 const secondEvidence='/api/scorm/pilot/evidence?package='+PKG+'&attempt='+b.id;
 const duplicate=await h.handle(new Request(APP+secondEvidence,{method:'POST',headers:{authorization:'Bearer t1','content-type':'application/pdf','x-rrta-pilot-only':'confirmed'},body:pdf(SAMPLE)}));
 assert.equal(duplicate.status,409);assert.equal((await duplicate.json()).error_code,'certificate_already_filed');
 assert.equal((await matrix()).assignments.find(x=>x.operative==='02').certificate,null);
 const other=await h.call('GET',route,null,{token:'t2'});assert.equal(other.data.assignments.length,0);
 assert.equal((await harness().call('GET',route)).status,403);
 assert.ok(h.sb.calls.every(c=>['list','download'].includes(c[0])),'no live Supabase writes');
});



const TEST_URL='https://www.protrainings.uk/certifications/123456/wallmount.pdf?download=true&scorm_student_id=456789&course_id=123';
const previewSandbox={appOrigin:APP,sandboxOrigin:'https://sandbox.rrta-test.co.uk'};
test('sample download configuration rejects arbitrary URLs, credentials, redirects and unexpected query fields',()=>{
 const config={package:PKG,url:TEST_URL};
 assert.equal(sampleDownloadConfig(config).url,TEST_URL);
 for(const url of [TEST_URL.replace('www.protrainings.uk','protrainings.uk.example.com'),TEST_URL.replace('https:','http:'),TEST_URL.replace('www.','user@www.'),TEST_URL+'#test',TEST_URL+'&next=https://example.com',TEST_URL.replace('wallmount.pdf','other.pdf'),TEST_URL+'&course_id=987'])assert.equal(sampleDownloadConfig({...config,url}),null);
 assert.equal(sampleDownloadConfig({...config,package:'invalid'}),null);
});
test('preview retrieves only the configured PDF after saved pass and approved origin, then files exactly once',async()=>{
 let calls=0;
 const file=pdf(SAMPLE),config={package:PKG,url:TEST_URL};
 const {h,a,request,supplier}=await setup({previewSandbox,sampleDownload:config,sampleFetch:async(url,opts)=>{
   calls++;assert.equal(url,TEST_URL);assert.equal(opts.redirect,'error');assert.equal(opts.credentials,'omit');assert.deepEqual(opts.headers,{Accept:'application/pdf'});
   return new Response(file,{headers:{'content-type':'application/pdf'}});
 }});
 const headers={'x-rrta-pilot-only':'confirmed','x-rrta-retrieve-sample':'confirmed'};
 const retrieve=()=>request('POST',undefined,undefined,headers);
 assert.equal((await retrieve()).status,403);
 await h.repo.updateAttempt(a.id,{lesson_status:'passed',commit_count:1,score_raw:'91'});
 assert.equal((await retrieve()).status,403);
 const origin=await h.repo.addOrigin({supplier_id:supplier.id,origin:'https://www.protrainings.uk',status:'sample_approved',justification:'Test-only approved origin',added_by:USER});
 assert.equal((await (await request('GET')).json()).sample_download_available,true);
 assert.equal((await request('POST',undefined,Buffer.from('arbitrary URL'),headers)).status,400);
 assert.equal(calls,0);
 const result=await retrieve();assert.equal(result.status,200,await result.clone().text());
 const d=await result.json();assert.equal(d.evidence.source,'configured_supplier_sample_download');assert.equal(d.matrix_preview.official,false);assert.equal(d.evidence.authenticity_verified,false);assert.equal(d.sample_download_available,false);
 assert.equal((await retrieve()).status,200);assert.equal(calls,1);
 await h.repo.revokeOrigin(origin.id,USER);
 assert.equal((await retrieve()).status,403);assert.equal(calls,1);
 assert.equal(h.sb.calls.length,0);
});
test('sample retrieval remains disabled outside isolated preview; failed downloads do not file evidence',async()=>{
 const config={package:PKG,url:TEST_URL};
 for(const [preview,expected] of [[null,403],[previewSandbox,502]]){
   let calls=0;const {h,a,request,supplier}=await setup({previewSandbox:preview,sampleDownload:config,sampleFetch:async()=>{calls++;return new Response('not a PDF',{headers:{'content-type':'text/html'}})}});
   await h.repo.updateAttempt(a.id,{lesson_status:'passed',commit_count:1});await h.repo.addOrigin({supplier_id:supplier.id,origin:'https://www.protrainings.uk',status:'sample_approved',justification:'Test-only approved origin',added_by:USER});
   const r=await request('POST',undefined,undefined,{'x-rrta-pilot-only':'confirmed','x-rrta-retrieve-sample':'confirmed'});
   assert.equal(r.status,expected,await r.clone().text());assert.equal(calls,preview?1:0);assert.equal(h.evidenceStore.m.size,0);
 }
});

