import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const window={};
vm.runInNewContext(readFileSync(new URL('../workforce-compliance.js',import.meta.url),'utf8'),{window});
test('external and online Manual Handling certificates remain separate but cover one role requirement',()=>{
 const person={id:'p'},item={id:48,name:'Manual Handling - Certified'};
 const external={id:10,learner_id:'p',accreditation_name:'Manual Handling',certificate_url:'p/external.pdf',issue_date:'2024-01-01',expiry_date:'2090-01-01'};
 const online={id:11,learner_id:'p',accreditation_name:'Manual Handling',certificate_url:'p/online-learning/a/b.pdf',issue_date:'2025-01-01',expiry_date:'2091-01-01'};
 const options={roles:[{id:1,name:'Engineer'}],profileRoles:[{profile_id:'p',job_role_id:1}],items:[item],requirements:[{job_role_id:1,compliance_item_id:48,status:'required'}]};
 for(const pair of [[external,online],[{...external,expiry_date:'2025-01-01'},online],[external,{...online,expiry_date:'2025-01-01'}]]){
 const engine=window.RRTACompliance({...options,accreditations:pair});
 assert.equal(engine.accreditationRecords(person,item).length,2);
 const s=engine.summary(person,[1]);assert.equal(s.required,1);assert.equal(s.covered,1);assert.equal(s.percent,100);
 }
});
