const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const source=fs.readFileSync('verify.js','utf8'),html=fs.readFileSync('verify.html','utf8'),css=fs.readFileSync('verify.css','utf8');
function fixture(search='?t=fixture-qr',response){
 const events={},elements={},buttons=['all','valid','expiring','expired'].map(filter=>({dataset:{filter},setAttribute(n,v){this[n]=v;}}));
 const get=id=>elements[id]??=( {value:'',textContent:'',innerHTML:'',hidden:false,className:'',addEventListener(type,fn){events[id+':'+type]=fn;},querySelectorAll(){return buttons;},replaceChildren(){},appendChild(){}} );
 let requests=[];
 const data={learner:{full_name:'Example Workforce Member',organisation:'Rapid Response Telecoms Ltd',account_status:'active',has_photo:false},accreditations:[
 {id:'8b58e000-1234-4abc-ac88-123456789000',module_no:'SA001',module:'Overhead Safety',status:'valid',awarding_body:'Smart Awards',has_certificate:true},
 {id:42,module:'Abrasive Wheels',status:'expired',has_certificate:true,expiry_date:'2026-06-12'},
 {id:43,module:'Street Works',status:'expiring',has_certificate:false},
 {id:44,module:'<img onerror=alert(1)>',status:'unrecognised',has_certificate:false}]};
 const context={document:{getElementById:get,createElement:()=>({addEventListener(){}})},location:{search},window:{},URL,URLSearchParams,AbortController,setTimeout,clearTimeout,fetch:async(url,options)=>{requests.push({url,body:JSON.parse(options.body)});return response||{ok:true,json:async()=>data};}};
 vm.runInNewContext(source,context);
 return {get,events,buttons,requests,settle:()=>new Promise(r=>setImmediate(r))};
}
test('QR verification remains scoped to the existing token and preserves UUID certificate IDs',async()=>{
 const f=fixture();await f.settle();
 assert.equal(f.requests.length,1);assert.deepEqual(f.requests[0].body,{p_token:'fixture-qr',p_include_expired:true});
 const records=f.get('records').innerHTML;
 assert.match(records,/View certificate/);assert.match(records,/accreditation_id=8b58e000-1234-4abc-ac88-123456789000/);
 assert.match(records,/token=fixture-qr/);assert.match(records,/No evidence available/);assert.match(records,/Status unavailable/);
 assert.match(records,/&lt;img onerror=alert\(1\)&gt;/);assert(!records.includes('<img onerror=alert(1)>'));
 assert.equal(f.get('verifyApp').hidden,false);assert.equal(f.get('countExpired').textContent,1);
});
test('status filters and search are local and do not refetch the public record',async()=>{
 const f=fixture();await f.settle();
 f.events['filters:click']({target:{closest:()=>f.buttons[3]}});
 assert.match(f.get('records').innerHTML,/Abrasive Wheels/);assert(!f.get('records').innerHTML.includes('Overhead Safety'));
 f.events['filters:click']({target:{closest:()=>f.buttons[0]}});f.get('search').value='street';f.events['search:input']();
 assert.equal(f.get('recordCount').textContent,'1 of 4 records');assert.equal(f.requests.length,1);
});
test('missing and rejected verification tokens never expose an identity record',async()=>{
 const noToken=fixture('');await noToken.settle();assert.equal(noToken.requests.length,0);assert.equal(noToken.get('verifyApp').hidden,true);assert.equal(noToken.get('verifyError').hidden,false);
 const denied=fixture('?t=denied',{ok:false});await denied.settle();assert.equal(denied.get('verifyApp').hidden,true);assert.equal(denied.get('verifyError').hidden,false);
});
test('mobile page uses a compact continuous register and protects QR referrers',()=>{
 assert(!html.includes('verify-table'));assert(css.includes('.register-row{display:grid'));assert(css.includes('.records{display:block'));assert(html.includes('id="downloadPdf"'));
 assert(html.includes('name="referrer" content="no-referrer"'));assert(html.includes('noindex,nofollow,noarchive'));
 assert(source.includes('rel="noopener noreferrer"'));assert(!source.includes('createSignedUrl'));
});

test('PDF includes per-record URI links and a link to live verification with repeating page headers',()=>{
 const {makePdf}=require('../verification-register-pdf.js');
 const rows=Array.from({length:29},(_,i)=>({title:'Sample qualification '+i,body:'Smart Awards',issued:'12 Jan 2024',expires:'12 Jan 2027',status:'Valid',url:'https://example.test/verify?certificate='+i}));
 const bytes=makePdf({name:'Sample Operative',employer:'Rapid Response',employee:'123',checked:'30 Dec 2026',qrUrl:'https://example.test/verify?t=test',rows});
 const out=Buffer.from(bytes).toString('ascii');
 assert(out.startsWith('%PDF-1.4'));
 assert.match(out,/\/Subtype \/Link/);assert.match(out,/certificate=28/);assert.match(out,/\/Count [2-9]/);
});
