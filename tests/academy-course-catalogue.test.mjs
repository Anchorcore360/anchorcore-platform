import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const cat=require('../academy-course-catalogue.js');
const pkg={package:'1',display_name:'Silica and Dust Awareness',validation_status:'validated',fingerprint:'same',supplier:{name:'ProTrainings'},pilot:{attempts:1,latest:{lesson_status:'passed'}},duplicates:[{package:'2',mine:true,archived:false}]};
test('catalogue uses actual online and staged data, and keeps staging separate',()=>{
 const items=cat.build([{id:'l1',title:'Customer Service',provider:'RRTA',is_test:true},{id:'l2',title:'First Aid',duration_minutes:45}], [pkg,{...pkg,package:'2',pilot:{attempts:0},duplicates:[{package:'1',mine:true}]},{...pkg,package:'3',archived:true},{package:'4',display_name:'Unknown upload',validation_status:'unknown'}]);
 assert.equal(items.length,4);
 const p=items.find(x=>x.id==='1');assert.equal(p.copies,2);assert.equal(p.status,'Private pilot');assert.equal(p.provider,'ProTrainings');assert.equal(p.category,'Health & Safety');assert.equal(p.kind,'staged');assert.equal(p.minutes,null);
 assert.equal(items.find(x=>x.id==='l1').status,'Demo');
 assert.equal(items.find(x=>x.id==='l2').minutes,45);
 assert.equal(items.find(x=>x.id==='4').status,'Needs validation');
 assert.equal(items.find(x=>x.id==='4').provider,'Not specified');
});
test('same title alone, other owner duplicates, and different fingerprints do not collapse courses',()=>{
 const a=cat.build([], [pkg,{...pkg,package:'2',fingerprint:'different',duplicates:[]},{...pkg,package:'3',duplicates:[],fingerprint:'same'}]);assert.equal(a.length,3);
 const b=cat.build([], [{...pkg,duplicates:[{package:'2',mine:false}]},{...pkg,package:'2',duplicates:[]}]);assert.equal(b.length,2);
});
test('search, category, provider, status and section filters compose',()=>{
 const items=cat.build([{id:'a',title:'Silica awareness',provider:'RRTA'}],[pkg]);
 assert.equal(cat.filter(items,{query:'SILICA',provider:'ProTrainings',category:'Health & Safety',status:'Private pilot',kind:'staged'}).length,1);
 assert.equal(cat.filter(items,{query:'SILICA',provider:'RRTA Academy',kind:'staged'}).length,0);
 assert.equal(cat.filter(items,{kind:'online'}).length,1);
});

test('customer conduct is professional development, not duct work',()=>{assert.equal(cat.category('Customer Service & Professional Conduct'),'Professional Development');assert.equal(cat.category('Duct Installation'),'Telecoms & Technical');assert.equal(cat.build([],[{package:'x',display_name:'Uploaded SCORM package'}])[0].art,'unclassified')});
