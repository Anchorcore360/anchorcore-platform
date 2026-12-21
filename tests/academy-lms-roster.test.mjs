import test from 'node:test';
import assert from 'node:assert/strict';
import roster from '../academy-lms-roster.js';
const base={status:'active',learning_matrix_enabled:true,default_company_id:'rrt',person_type:'internal'};
const persons=[
 {...base,id:'p1',profile_id:'one',full_name:'A Learner',job_title:'Fibre Operative'},
 {...base,id:'p2',profile_id:'two',full_name:'B Learner',learning_matrix_enabled:false},
 {...base,id:'p3',profile_id:'three',full_name:'C Learner',status:'inactive'},
 {...base,id:'p4',profile_id:'four',full_name:'D Learner',learning_matrix_enabled:null},
 {...base,id:'p5',full_name:'E No Login'},
 {...base,id:'p6',profile_id:'six',full_name:'F Inactive Login'},
 {...base,id:'p7',profile_id:'seven',full_name:'G External',person_type:'external'},
 {...base,id:'p8',profile_id:'eight',full_name:'H Unknown',default_company_id:'other'},
 {...base,id:'p9',profile_id:'nine',full_name:'I Subcontractor',default_company_id:'sub'},
];
const profiles=['one','two','three','four','six','seven','eight','nine'].map(id=>({id,account_status:id==='six'?'inactive':'active'}));
const companies=[{id:'rrt',company_name:'Rapid Response Telecoms',is_internal_rrt:true},{id:'sub',company_name:'Sub Ltd',is_rrt_subcontractor:true},{id:'other',company_name:'Other'}];
const list=roster.build(persons,profiles,[],companies);
test('only active explicitly ticked RRT workforce appears; unavailable accounts remain visible',()=>{
 assert.deepEqual(list.map(p=>[p.full_name,p.login]),[['A Learner',true],['E No Login',false],['F Inactive Login',false],['I Subcontractor',true]]);
});
test('assignment eligibility excludes no login, unticked, inactive, external and unclassified people',()=>{
 assert.deepEqual(roster.eligibleIds(list,['one','two','three','four','person:p5','six','seven','eight','nine','one']),['one','nine']);
});
test('filter by role, name and workforce',()=>{
 assert.deepEqual(roster.filter(list,{query:'fibre'}).map(p=>p.id),['one']);
 assert.deepEqual(roster.filter(list,{workforce:'Subcontractor'}).map(p=>p.id),['nine']);
});
