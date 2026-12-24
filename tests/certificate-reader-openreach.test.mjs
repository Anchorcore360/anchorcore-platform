import test from 'node:test';
import assert from 'node:assert/strict';
import { extract, parseOpenreachAccreditation } from '../certificate-organiser/core.js';
const standard=(code='Q028',desc='MAINTENANCE EXCAVATION')=>`openreach
Accreditation Certificate
Example Learner
The above delegate has successfully achieved Operative status
in the following accreditation.
${code} ${desc}
Date of Accreditation: 02/10/2025
Accreditation Expiry Date: 01/10/2028
Certification ID: SAMPLE 1146
The person that accredited this delegate was Morgan Sample,
NOPS ID: 79584
`;
test('Openreach accreditation format reads recipient, printed module, labelled dates and certification ID',()=>{
 const x=extract(standard());assert.equal(x.values.name,'Example Learner');assert.deepEqual(x.accreditations.map(r=>r.title),['Q028 MAINTENANCE EXCAVATION']);assert.equal(x.values.issue,'02.10.2025');assert.equal(x.values.expiry,'01.10.2028');assert.equal(x.values.id,'SAMPLE1146');assert.equal(x.values.assessor,'Morgan Sample');assert.equal(x.values.body,'Openreach');assert.equal(x.flags.name,undefined);assert.equal(x.flags.accreditations,undefined);assert.equal(x.flags.issue,undefined);
});
test('different Openreach Q codes are read from the document not hardcoded',()=>{for(const code of ['Q020','Q021','Q025'])assert.match(extract(standard(code,'TEST MODULE')).accreditations[0].title,new RegExp('^'+code+' '));});
test('flat PDF text and spaces inside labels/dates are supported',()=>{const x=extract(standard().replace(/\n/g,' ').replace('02/10/2025','02 / 10 / 2025'));assert.equal(x.values.name,'Example Learner');assert.equal(x.values.issue,'02.10.2025');assert.equal(x.values.expiry,'01.10.2028');assert.match(x.accreditations[0].title,/^Q028\b/);});
test('layout ordering recovers values if the PDF text layer is out of order',()=>{const readable=standard();const x=extract('openreach Accreditation Certificate Date of Accreditation: 02/10/2025 Accreditation Expiry Date: 01/10/2028 Certification ID: SAMPLE 1146',{layout:readable.split('\n').map(text=>({text}))});assert.equal(x.values.name,'Example Learner');assert.equal(x.accreditations[0].title,'Q028 MAINTENANCE EXCAVATION');});
test('missing recipient or accreditation never becomes the assessor or operative status',()=>{const x=extract(standard().replace('Example Learner','').replace('Q028 MAINTENANCE EXCAVATION',''));assert.equal(x.values.name,'');assert.deepEqual(x.accreditations,[]);assert.equal(x.values.id,'SAMPLE1146');assert.ok(x.flags.name);assert.ok(x.flags.accreditations);});
test('missing or conflicting printed dates are not guessed',()=>{const missing=extract(standard().replace('Date of Accreditation: 02/10/2025',''));assert.equal(missing.values.issue,'');assert.ok(missing.flags.issue);const conflicting=extract(standard()+'\nDate of Accreditation: 03/10/2025');assert.equal(conflicting.values.issue,'');assert.match(conflicting.flags.issue,/Different printed/);});
test('different printed module codes require attention',()=>{const x=extract(standard().replace('Q028 MAINTENANCE EXCAVATION','Q028 MAINTENANCE EXCAVATION\nQ021 TEST MODULE'));assert.equal(x.accreditations.length,0);assert.match(x.flags.accreditations,/Several/);});
test('assessor NOPS number is not a certification ID',()=>{const x=extract(standard().replace('Certification ID: SAMPLE 1146',''));assert.equal(x.values.id,'');assert.ok(x.flags.id);});
test('unrelated certificates remain on existing reader',()=>{const x=extract('Smart Awards\nLearner Name: Example Learner\nSA001\nDate of issue: 01/01/2025\nExpiry Date: 01/01/2028');assert.equal(x.values.name,'Example Learner');assert.equal(x.values.issue,'01.01.2025');assert.equal(x.accreditations[0].title,'SA001');assert.equal(parseOpenreachAccreditation('Openreach NOPS ID: 123456'),null);});
test('other Openreach certificate layouts stay on the pre-existing extraction rules',()=>{const text='Openreach\nCertificate of Accreditation\nLearner Name: Example Learner\nOpenreach K8\nDate of issue: 20/10/2024\nExpiry Date: 20/10/2027';assert.equal(parseOpenreachAccreditation(text),null);const x=extract(text);assert.equal(x.values.name,'Example Learner');assert.equal(x.accreditations[0].title,'Openreach K8');});
