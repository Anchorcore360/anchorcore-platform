import test from 'node:test';
import assert from 'node:assert/strict';
import { harness, USER, OTHER, PKG, PKG2, APP } from './helpers/pilot-harness.mjs';
import { readCertificate, parseCertificateText } from '../netlify/lib/scorm/pilot-evidence.mjs';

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
async function setup(){
  const h=harness();const supplier=await h.repo.createSupplier({name:'ProTrainings',status:'sample_pilot'});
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
