import test from 'node:test';
import assert from 'node:assert/strict';
import tracker from '../pilot-certificate-tracker.js';
const cert={number:'12345',issued:'2026-12-18',renewal:'2027-12-17'};
const source={courses:[{id:'a',title:'Dust awareness',original_title:'Silica and Dust Awareness',mapping:{state:'draft_mapped'}},{id:'b',title:'First Aid'}],operatives:[{id:'01',name:'Demo Operative 01'}],assignments:[{package:'a',operative:'01',learner_id:'PILOT-1',passed:true,certificate:cert},{package:'b',operative:'01',learner_id:'PILOT-2',passed:true},{package:'a',learner_id:'PILOT-3',status:'failed'},{package:'a',learner_id:'PILOT-4',status:'incomplete'}],previous:[{package:'b',learner_id:'PILOT-5',certificate:cert,passed:false}]};
test('default tracker and legacy course assignment links',()=>{
 assert.equal(tracker.view(new URLSearchParams()),'tracker');
 assert.equal(tracker.view(new URLSearchParams('view=assign')),'assign');
 assert.equal(tracker.view(new URLSearchParams('course=a')),'assign');
 assert.equal(tracker.view(new URLSearchParams('view=tracker&course=a')),'tracker');
});
test('merge assignment and previous records with distinct states',()=>{
 const rows=tracker.records(source);
 assert.equal(rows.length,5);
 assert.deepEqual(rows.map(r=>r.trackingStatus),['stored','awaiting','failed','pending','review']);
 assert.deepEqual(rows.map(r=>r.mappingStatus),['draft_mapped','not_applicable','not_applicable','not_applicable','not_prepared']);
 assert.equal(rows[0].learner,'Demo Operative 01');
 assert.equal(rows[4].learner,'PILOT-5');
 assert.equal(rows[0].courseTitle,'Silica and Dust Awareness');
});
test('track by query, course, mapping and status together',()=>{
 const rows=tracker.records(source);
 assert.equal(tracker.filter(rows,{query:'  dust ',status:'stored',course:'a',mapping:'draft_mapped'}).length,1);
 assert.equal(tracker.filter(rows,{query:'12345'}).length,2);
 assert.equal(tracker.filter(rows,{query:'demo operative',status:'awaiting'}).length,1);
 assert.equal(tracker.filter(rows,{query:'unmatched'}).length,0);
});
test('display UK dates without interpreting missing values',()=>{
 assert.equal(tracker.date(cert.issued),'18/12/2026');
 assert.equal(tracker.date(cert.renewal),'17/12/2027');
 assert.equal(tracker.date(null),'—');
});
