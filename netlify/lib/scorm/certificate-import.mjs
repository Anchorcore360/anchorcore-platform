// Import a supplier-issued PDF only from an authenticated server adapter.
// Never construct an awarding-body certificate from SCORM browser messages.
import {createHash} from 'node:crypto';
import {LearnerError} from './learner-runtime.mjs';
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const safeRef=x=>typeof x==='string'&&x.length>0&&x.length<=250&&!/[\x00-\x1f\x7f]/.test(x);
const isoDate=x=>typeof x==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(x)&&Number.isFinite(Date.parse(x+'T00:00:00Z'))&&new Date(x+'T00:00:00Z').toISOString().slice(0,10)===x;
const fail=(status,code)=>{throw new LearnerError(status,code);};
const digest=b=>createHash('sha256').update(b).digest('hex');
export async function importVerifiedCertificate({attemptId,repository,supplier,storage,now=()=>Date.now()}){
 if(!UUID.test(attemptId||''))fail(400,'invalid_attempt');
 const job=await repository.getCertificateJob(attemptId);
 if(!job||job.attempt_id!==attemptId||!UUID.test(job.supplier_id||'')||!safeRef(job.provider_record_id))fail(404,'certificate_job_not_found');
 if(job.certificate_job==='issued')return job;
 if(job.certificate_job!=='pending'&&job.certificate_job!=='failed')fail(409,'certificate_job_unavailable');
 // The supplier adapter must independently retrieve the actual PDF/metadata
 // under the approved provider contract; no learner or operator file upload here.
 const doc=await supplier.fetchOfficialCertificate({attemptId,supplierId:job.supplier_id,providerRecordId:job.provider_record_id});
 if(!doc||doc.supplier_id!==job.supplier_id||doc.provider_record_id!==job.provider_record_id||!safeRef(doc.certificate_number)||
    !isoDate(doc.issue_date)||Date.parse(doc.issue_date+'T00:00:00Z')>now()||
    doc.issue_date<job.verified_completed_at.slice(0,10)||
    (doc.expiry_date!=null&&(!isoDate(doc.expiry_date)||doc.expiry_date<doc.issue_date)))fail(409,'supplier_certificate_mismatch');
 // Size and envelope sanity checks, not a PDF malware scan. Quarantine/scan
 // downloaded PDFs before serving them and retain only approved supplier bytes.
 if(!(doc.bytes instanceof Uint8Array)||doc.bytes.length<20||doc.bytes.length>10*1024*1024)fail(422,'invalid_certificate_pdf');
 const mapped=job.accreditation_catalog_id!=null;
 const months=job.compliance_validity_months;
 if(mapped&&(!/^[1-9][0-9]{0,18}$/.test(job.accreditation_catalog_id)||!UUID.test(job.learner_id||'')||!safeRef(job.accreditation_name)||
   (months!=null&&(!Number.isInteger(months)||months<1||months>1200))||(!doc.expiry_date&&months==null)))fail(409,'accreditation_mapping_invalid');
 // Keep the issuer's expiry unchanged in the original certificate record.
 // The issuance transaction applies the Academy's approved, capped workforce expiry.
 const bytes=Buffer.from(doc.bytes);
 if(!bytes.subarray(0,5).equals(Buffer.from('%PDF-'))||!bytes.subarray(-1024).toString('latin1').includes('%%EOF'))fail(422,'invalid_certificate_pdf');
 const sha=digest(bytes),key='scorm/'+attemptId+'/'+sha+'.pdf';
 // A content-addressed key allows interrupted requests to safely retry. Never
 // overwrite a different object. Storage reports authenticated, scanned bytes.
 const stored=await storage.putPrivateVerifiedPdf({key,bytes,sha256:sha});
 if(stored?.key!==key||stored?.sha256!==sha||stored?.private!==true||stored?.scan_passed!==true)fail(503,'certificate_storage_not_verified');
 if(mapped){
  // Exact same scanned bytes, under the existing private learner-documents
  // ownership prefix. Never link an arbitrary URL or learner-uploaded PDF.
  const accreditationKey=job.learner_id+'/online-learning/'+attemptId+'/'+sha+'.pdf';
  if(typeof storage.putPrivateVerifiedAccreditationPdf!=='function')fail(503,'accreditation_storage_unavailable');
  const copy=await storage.putPrivateVerifiedAccreditationPdf({key:accreditationKey,bytes,sha256:sha});
  if(copy?.key!==accreditationKey||copy?.sha256!==sha||copy?.bucket!=='learner-documents'||copy?.private!==true||copy?.scan_passed!==true)fail(503,'accreditation_storage_not_verified');
 }
 return repository.finalizeCertificate({attempt_id:attemptId,certificate_number:doc.certificate_number,
  issue_date:doc.issue_date,expiry_date:doc.expiry_date??null,object_key:key,pdf_sha256:sha});
}
