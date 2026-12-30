import test from 'node:test';
import assert from 'node:assert/strict';
import {importVerifiedCertificate} from '../netlify/lib/scorm/certificate-import.mjs';
const attempt='10000000-0000-4000-8000-000000000001',supplier='20000000-0000-4000-8000-000000000001';
const job={attempt_id:attempt,supplier_id:supplier,provider_record_id:'test-provider-record',verified_completed_at:'2026-01-01T00:00:00.000Z',certificate_job:'pending'};
const document={supplier_id:supplier,provider_record_id:job.provider_record_id,certificate_number:'TEST-123',issue_date:'2026-01-01',expiry_date:'2027-01-01',bytes:Buffer.from('%PDF-1.4\nSynthetic envelope for a unit test only\n%%EOF')};
function setup({doc=document,storageOk=true,initial=job}={}){
 let row=initial,fetches=0,uploads=0,issues=0;
 const repository={getCertificateJob:async()=>row,finalizeCertificate:async data=>{issues++;return row={...row,...data,certificate_job:'issued',certificate_id:'123'};}};
 const supplierAdapter={fetchOfficialCertificate:async ref=>{fetches++;assert.equal(ref.providerRecordId,job.provider_record_id);return doc;}};
 const storage={putPrivateVerifiedPdf:async input=>{uploads++;assert.match(input.key,/^scorm\/[^/]+\/[a-f0-9]{64}\.pdf$/);return {key:input.key,sha256:input.sha256,private:true,scan_passed:storageOk};}};
 return {run:()=>importVerifiedCertificate({attemptId:attempt,repository,supplier:supplierAdapter,storage,now:()=>Date.parse('2026-01-02T00:00:00Z')}),counts:()=>[fetches,uploads,issues]};
}
test('supplier-issued PDF is content addressed, scanned and issued once',async()=>{
 const s=setup();const result=await s.run();assert.equal(result.certificate_job,'issued');assert.equal(result.certificate_number,'TEST-123');assert.deepEqual(await s.run(),result);assert.deepEqual(s.counts(),[1,1,1]);
});
test('rejects unrelated or missing supplier certificate, dates and invalid file without upload',async()=>{
 for(const doc of [null,{...document,provider_record_id:'other'},{...document,supplier_id:attempt},{...document,issue_date:'2025-01-01'},{...document,issue_date:'2026-02-30'},{...document,bytes:Buffer.from('Not a PDF')}]){
  const s=setup({doc});await assert.rejects(s.run());assert.deepEqual(s.counts(),[1,0,0]);
 }
});
test('failed private storage or scan never issues a certificate',async()=>{
 const s=setup({storageOk:false});await assert.rejects(s.run(),e=>e.code==='certificate_storage_not_verified');assert.deepEqual(s.counts(),[1,1,0]);
});
test('no verified job means no supplier request or certificate issuance',async()=>{
 const s=setup({initial:null});await assert.rejects(s.run());assert.deepEqual(s.counts(),[0,0,0]);
});

test('mapped qualifications require the identical scanned PDF in the private workforce bucket before issuing',async()=>{
 const learner='30000000-0000-4000-8000-000000000001';
 const mapped={...job,learner_id:learner,accreditation_catalog_id:'344',accreditation_name:'COSHH Awareness'};
 for(const mode of ['missing','wrong-bucket','scan-failed','success']){
  let issued=0;
  const storage={putPrivateVerifiedPdf:async input=>({...input,private:true,scan_passed:true})};
  if(mode!=='missing')storage.putPrivateVerifiedAccreditationPdf=async input=>{
   assert.match(input.key,new RegExp('^'+learner+'/online-learning/'+attempt+'/[a-f0-9]{64}\\.pdf$'));
   assert.deepEqual(input.bytes,document.bytes);
   return {key:input.key,sha256:input.sha256,bucket:mode==='wrong-bucket'?'public':'learner-documents',private:true,scan_passed:mode!=='scan-failed'};
  };
  const run=()=>importVerifiedCertificate({attemptId:attempt,repository:{getCertificateJob:async()=>mapped,finalizeCertificate:async()=>{issued++;return {certificate_job:'issued'};}},supplier:{fetchOfficialCertificate:async()=>document},storage,now:()=>Date.parse('2026-01-02T00:00:00Z')});
  if(mode==='success'){assert.equal((await run()).certificate_job,'issued');assert.equal(issued,1);}
  else {await assert.rejects(run());assert.equal(issued,0);}
 }
});
test('mapped certificate without expiry fails before storing',async()=>{
 const s=setup({initial:{...job,learner_id:'30000000-0000-4000-8000-000000000001',accreditation_catalog_id:'344',accreditation_name:'COSHH Awareness'},doc:{...document,expiry_date:null}});
 await assert.rejects(s.run(),e=>e.code==='accreditation_mapping_invalid');assert.deepEqual(s.counts(),[1,0,0]);
});

test('Academy validity can supply a missing renewal date without altering the original certificate metadata',async()=>{
 const mapped={...job,learner_id:'30000000-0000-4000-8000-000000000001',accreditation_catalog_id:'344',accreditation_name:'COSHH Awareness',compliance_validity_months:36};
 let issued=0;
 const storage={putPrivateVerifiedPdf:async x=>({...x,private:true,scan_passed:true}),putPrivateVerifiedAccreditationPdf:async x=>({...x,bucket:'learner-documents',private:true,scan_passed:true})};
 const run=months=>importVerifiedCertificate({attemptId:attempt,repository:{getCertificateJob:async()=>({...mapped,compliance_validity_months:months}),finalizeCertificate:async data=>{issued++;assert.equal(data.expiry_date,null);return {certificate_job:'issued'};}},supplier:{fetchOfficialCertificate:async()=>({...document,expiry_date:null})},storage,now:()=>Date.parse('2026-01-02T00:00:00Z')});
 for(const months of [0,1.5,1201,'36'])await assert.rejects(run(months));
 assert.equal(issued,0);assert.equal((await run(36)).certificate_job,'issued');assert.equal(issued,1);
});
