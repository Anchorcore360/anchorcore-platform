import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const cat=require('../academy-course-catalogue.js');
const pkg={package:'1',display_name:'Silica and Dust Awareness',validation_status:'validated',fingerprint:'same',supplier:{name:'ProTrainings'},pilot:{attempts:1,latest:{lesson_status:'passed'}},duplicates:[{package:'2',mine:true,archived:false}]};
test('catalogue uses actual online and staged data, and keeps staging separate',()=>{
 const items=cat.build([{id:'l1',title:'Customer Service',provider:'RRTA',is_test:true},{id:'l2',title:'First Aid',duration_minutes:45}], [pkg,{...pkg,package:'2',pilot:{attempts:0},duplicates:[{package:'1',mine:true}]},{...pkg,package:'3',archived:true},{package:'4',display_name:'Unknown upload',validation_status:'unknown'}]);
 assert.equal(items.length,3);
 const p=items.find(x=>x.id==='1');assert.equal(p.copies,2);assert.equal(p.status,'Private pilot');assert.equal(p.provider,'ProTrainings');assert.equal(p.category,'Health & Safety');assert.equal(p.kind,'staged');assert.equal(p.minutes,null);
 assert.equal(items.find(x=>x.id==='l1').status,'Demo');
 assert.equal(items.find(x=>x.id==='l2').minutes,45);
 assert.equal(items.find(x=>x.id==='4'),undefined);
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

test('customer conduct is professional development, not duct work',()=>{assert.equal(cat.category('Customer Service & Professional Conduct'),'Professional Development');assert.equal(cat.category('Duct Installation'),'Telecoms & Technical');assert.equal(cat.build([],[{package:'x',display_name:'Uploaded SCORM package'}]).length,0)});

test('only validated non-archived uploads appear, with no assignment route for staged packages',()=>{const items=cat.build([],[pkg,{package:'x',validation_status:'failed'},{package:'y',validation_status:'unknown'},{package:'z',validation_status:'validated',archived:true}]);assert.equal(items.length,1);assert.equal(cat.assignable(items[0].raw),false)});
test('assignment selection only accepts an active non-demo launchable course from the current catalogue',()=>{const courses=[{id:'real',is_active:true,is_test:false,launch_url:'course-player.html'},{id:'demo',is_active:true,is_test:true,launch_url:'course-player.html'},{id:'inactive',is_active:false,launch_url:'course-player.html'},{id:'missing',is_active:true}];assert.equal(cat.selectedAssignment(courses,'real'),'real');for(const id of ['demo','inactive','missing','staged',''])assert.equal(cat.selectedAssignment(courses,id),'');assert.equal(cat.assignable(courses[0]),true)});

test('Appointed Persons workplace first aid uses the first aid photograph',()=>{const course=cat.build([],[{...pkg,display_name:'Appointed Persons in the Workplace Level 2 (VTQ)™'}])[0];assert.equal(course.category,'First Aid');assert.equal(course.art,'firstaid');assert.equal(cat.category('FAW Appointed Person'),'First Aid');assert.equal(cat.category('Appointment management'),'Management & Leadership')});

test('AED Cabinet Installation is first aid with a dedicated AED cover',()=>{const course=cat.build([],[{...pkg,display_name:'AED Cabinet Installation (VTQ)™'}])[0];assert.equal(course.category,'First Aid');assert.equal(course.art,'aed');assert.equal(cat.art('Defibrillator installation','First Aid'),'aed');assert.equal(cat.art('Uploaded SCORM package','Other'),'unclassified')});

test('only explicitly selected Customer Service SCORM revision replaces the older visible card; assignments unchanged',()=>{
 const title='Customer Service & Professional Conduct',native={id:'old',title,provider:'RRTA',is_active:true,is_test:false,launch_url:'course-player.html'};
 const revised={...pkg,package:'06e40947-433d-4d87-bce1-d16bb0db2be7',display_name:title,original_title:title,duplicates:[]};
 const items=cat.build([native],[revised]);assert.equal(items.length,2);
 const version=cat.catalogueVersions(items);assert.equal(version.items.length,1);assert.equal(version.items[0].id,revised.package);assert.ok(version.olderIds.has(native.id));
 assert.equal(cat.catalogueVersions(items,{showOlder:true}).items.length,2);
 assert.equal(cat.selectedAssignment([native],native.id),native.id);
 assert.equal(cat.catalogueVersions(cat.build([native],[{...revised,archived:true}])).items[0].id,native.id);
 assert.equal(cat.catalogueVersions(cat.build([native],[{...revised,package:'other'}])).items.length,2);
 assert.equal(cat.catalogueVersions(cat.build([native],[{...revised,display_name:'Different title'}])).items.length,2);
});

test('fibre demo is hidden by default, restore is reversible, and other courses remain visible',()=>{
 const demo={id:'fibre',title:'RRTA SCORM Demo: Working Safely Around Fibre Installations',is_test:true,is_active:true,launch_url:'demo.html'};
 const native={id:'native',title:'Other course',is_test:false,is_active:true,launch_url:'course.html'};
 const [d,n]=[demo,native].map(c=>cat.build([c],[])[0]);
 assert.equal(cat.visibility(d),false);assert.equal(cat.visibility(d,{[cat.visibilityKey(d)]:true}),true);
 assert.equal(cat.visibility(n),true);assert.equal(cat.visibility(n,{[cat.visibilityKey(n)]:false}),false);
 assert.equal(cat.assignable(native),true);assert.equal(cat.assignable(demo),false);
 assert.equal(cat.visibility(cat.build([{...demo,is_test:false}],[])[0]),true,'never blindly hides an active course by title');
});

test('selected internal Customer Service package uses RRTA branding without assigning other suppliers',()=>{
 const p={...pkg,package:'06e40947-433d-4d87-bce1-d16bb0db2be7',display_name:'Customer Service & Professional Conduct',supplier:null,duplicates:[]};
 assert.equal(cat.build([],[p])[0].provider,'RRTA Academy');
 assert.equal(cat.build([],[{...p,package:'other'}])[0].provider,'Not specified');
 assert.equal(cat.build([],[{...p,supplier:{name:'Pro-Trainings'}}])[0].provider,'ProTrainings');
});
