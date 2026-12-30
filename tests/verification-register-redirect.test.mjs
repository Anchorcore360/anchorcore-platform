import test from 'node:test';
import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';
import handler,{config} from '../netlify/functions/verification-register.mjs';
const token='12345678-1234-1234-1234-123456789abc';
const base='https://rrtalearningplatform.netlify.app';
const sample={learner:{full_name:'Example Operative',organisation:'Rapid Response Telecoms Ltd',employee_number:'123',account_status:'active'},accreditations:[
{id:1,module_no:'SA001',module:'Overhead Safety',awarding_body:'Smart Awards',issue_date:'2024-01-01',expiry_date:'2027-01-01',status:'valid',has_certificate:true},
{id:2,module:'Expired Asbestos Awareness',awarding_body:'Smart Awards',issue_date:'2023-01-01',expiry_date:'2026-01-01',status:'expired',has_certificate:true},
{id:3,module:'Street Works',awarding_body:'NRSWA',status:'expiring',has_certificate:false},
{id:4,module:'Unconfirmed',status:'unknown',has_certificate:true}]};
test('existing QR route opens a real inline PDF and includes only current records',async t=>{
 const calls=[];t.mock.method(globalThis,'fetch',async(u,o)=>{calls.push(JSON.parse(o.body));return Response.json(sample);});
 assert(config.path.includes('/verify.html'));
 const r=await handler(new Request(base+'/verify.html?t='+token));
 assert.equal(r.status,200);assert.equal(r.headers.get('content-type'),'application/pdf');assert.match(r.headers.get('content-disposition'),/^inline/);assert.match(r.headers.get('cache-control'),/no-store/);
 const bytes=Buffer.from(await r.arrayBuffer()),pdf=bytes.toString('ascii');assert(pdf.startsWith('%PDF-1.4'));assert.match(pdf,/Overhead Safety/);assert.match(pdf,/Street Works/);assert(!pdf.includes('Expired Asbestos Awareness'));assert(!pdf.includes('Unconfirmed'));assert.match(pdf,/Include expired \\\(1\\\)/);assert.match(pdf,/include_expired=1/);assert.match(pdf,/accreditation_id=1/);assert(!pdf.includes('accreditation_id=2'));assert.equal((pdf.match(/\/Subtype \/Image/g)||[]).length,3);assert.deepEqual(calls,[{p_token:token,p_include_expired:true}]);
 if(process.env.RRTA_TEST_PDF)writeFileSync(process.env.RRTA_TEST_PDF,bytes);
});
test('include expired link opens a complete PDF and download option attaches it',async t=>{
 t.mock.method(globalThis,'fetch',async()=>Response.json(sample));
 const r=await handler(new Request(base+'/verification-register.pdf?t='+token+'&include_expired=1&download=1'));assert.equal(r.status,200);assert.match(r.headers.get('content-disposition'),/^attachment/);
 const pdf=Buffer.from(await r.arrayBuffer()).toString('ascii');assert.match(pdf,/Expired Asbestos Awareness/);assert.match(pdf,/accreditation_id=2/);assert.match(pdf,/Show current accreditations only/);assert(!pdf.includes('Unconfirmed'));
});
test('missing, malformed, denied and disabled tokens do not leak PDFs',async t=>{
 const f=t.mock.method(globalThis,'fetch',async()=>Response.json({learner:null}));for(const q of ['', '?t=bad'])assert.equal((await handler(new Request(base+'/verify.html'+q))).status,404);assert.equal(f.mock.callCount(),0);assert.equal((await handler(new Request(base+'/verify.html?t='+token))).status,404);assert.equal(f.mock.callCount(),1);
});

test('all five supplied scheme logos are embedded in the inline register',async t=>{
 const schemes=['NRSWA','Openreach','IPAF','EUSR','NPORS','Smart Awards'];
 const data={learner:sample.learner,accreditations:schemes.map((awarding_body,i)=>({id:i+1,module:'Example qualification '+i,awarding_body,status:'valid',has_certificate:true}))};
 t.mock.method(globalThis,'fetch',async()=>Response.json(data));
 const r=await handler(new Request(base+'/verify.html?t='+token));assert.equal(r.status,200);
 const pdf=Buffer.from(await r.arrayBuffer()).toString('ascii');assert.equal((pdf.match(/\/Subtype \/Image/g)||[]).length,7);
});
