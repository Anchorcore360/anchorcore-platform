const a=require('node:assert/strict');
const {planImage,personSuggestions,createQueue,editDistance}=require('../rrta-certificate-preparation.js');
function image(w,h,fn){const b=new Uint8ClampedArray(w*h*4);for(let y=0;y<h;y++)for(let x=0;x<w;x++){const rgb=fn(x,y),i=(y*w+x)*4;b.set([...rgb,255],i)}return b}
let p=planImage(image(200,150,(x,y)=>x>=35&&x<=164&&y>=30&&y<=119?[40,65,90]:[240,240,240]),200,150);a.ok(p.crop.width<200&&p.crop.height<150,'crop clear card');
p=planImage(image(200,150,(x,y)=>x>=30&&x<=170&&y>=30&&y<=120&&y%12<2?[20,20,20]:[255,255,255]),200,150);a.equal(p.crop.width,200,'text only never trim');
p=planImage(image(200,150,(x,y)=>((x>=10&&x<=75)||(x>=110&&x<=185))&&y>=30&&y<=119?[35,35,35]:[240,240,240]),200,150);a.equal(p.crop.width,200,'separate cards are not silently cropped');
p=planImage(image(200,150,(x,y)=>x%2?[125,125,125]:[205,205,205]),200,150);a.ok(p.contrast,'faded contrast detected');a.equal(p.crop.width,200);
p=planImage(image(200,150,(x,y)=>x%2?[5,5,5]:[250,250,250]),200,150);a.equal(p.contrast,null,'strong contrast unchanged');
const ps=[{id:'1',full_name:'Alex Example'},{id:'2',full_name:'Alec Example'},{id:'3',full_name:'Jordan Other'}];
a.deepEqual(personSuggestions('Course: Safety\nLearner name: Alex Exampel',ps),[],'transposition too uncertain');a.deepEqual(personSuggestions('Learner name: Alex Exampl',ps),['1'],'near surname offered only');a.deepEqual(personSuggestions('Course notes Alex Exampl',ps),[],'unlabelled text ignored');a.equal(editDistance('alex','alec'),1);
(async()=>{const q=createQueue({digest:async f=>f.hash,maxDerived:5});let x=await q.add({name:'a.jpg',hash:'a',size:4});const original=x.entry.file;const copy={name:'a.jpg',size:5};q.setRotation('a',copy,90,'rotation');a.equal(q.derivedTotal,5);a.equal(q.items[0].file,original);a.throws(()=>q.setRotation('a',{name:'a.jpg',size:6},180),/memory limit/);a.equal(q.items[0].readingFile,copy);q.setRotation('a',original,0);a.equal(q.derivedTotal,0);q.complete('a');a.equal((await q.add({name:'b.jpg',hash:'a',size:4})).duplicate,true);console.log('Image preparation, fuzzy match and memory/duplicate checks passed')})().catch(e=>{console.error(e);process.exit(1)})
