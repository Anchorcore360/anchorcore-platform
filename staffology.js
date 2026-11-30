(() => {
'use strict';
const $=id=>document.getElementById(id);
const db=window.supabase?.createClient('https://qgbpotjqggeodxqcwkgj.supabase.co','sb_publishable_J1yPM1Hi7INCX2m7rp3PdA_JdQ46FRS');
const clean=v=>String(v??'').trim().replace(/\s+/g,' ');
const key=v=>clean(v).toLowerCase();
const required=['my line manager','surname','forenames','job type','department'];
let rows=[],version=0,sortKey='',sortDir=1;
const fields={departmentFilter:'department',managerFilter:'manager',jobFilter:'job'};
function populateFilters(){for(const [id,field] of Object.entries(fields)){const el=$(id);if(!el)continue;const old=el.value;while(el.options.length>1)el.remove(1);for(const value of [...new Set(rows.map(r=>r[field]))].sort((a,b)=>a.localeCompare(b))){const opt=document.createElement('option');opt.value=value||'__blank__';opt.textContent=value||'(Blank)';el.append(opt);}el.value=[...el.options].some(o=>o.value===old)?old:'';}}
function render(){
 const count=(label,n)=>{const el=document.createElement('div');el.className='card';const b=document.createElement('b');b.textContent=n;el.append(b,document.createTextNode(label));return el};
 $('cards').replaceChildren(count('Report employees',rows.length),count('Missing personal email',rows.filter(r=>!r.email).length),count('Missing HR reference',rows.filter(r=>!r.ref).length),count('Missing manager',rows.filter(r=>!r.manager).length),count('Duplicate names',rows.filter(r=>r.duplicate).length));
 const q=key($('search').value),f=$('filter').value;
 const fragment=document.createDocumentFragment();
 let shown=0;const ordered=sortKey?[...rows].sort((a,b)=>sortDir*String(a[sortKey]||'').localeCompare(String(b[sortKey]||''),undefined,{numeric:true,sensitivity:'base'})):rows;
 for(const r of ordered){
  if(Object.entries(fields).some(([id,field])=>{const v=$(id)?.value;return v&&v!==(r[field]||'__blank__');}))continue;
  if(q&&!key([r.name,r.job,r.department,r.manager].join(' ')).includes(q))continue;
  if(f==='missing'&&!r.missing.length||f==='duplicate'&&!r.duplicate)continue;
  shown++;const tr=document.createElement('tr');
  for(const value of [r.name,r.job,r.department,r.manager,r.email?'Email supplied — verify':'Missing personal email', [...r.missing,r.duplicate?'Duplicate name':''].filter(Boolean).join('; ')||'Ready for review']){
   const td=document.createElement('td');td.textContent=value||'—';td.title=value||'';tr.append(td);
  }
  fragment.append(tr);
 }
 if(!shown){const tr=document.createElement('tr'),td=document.createElement('td');td.colSpan=6;td.textContent=rows.length?'No matching records. Clear filters to see all employees.':'Upload a Staffology report to begin.';tr.append(td);fragment.append(tr);}
 $('rows').replaceChildren(fragment);if($('visibleCount'))$('visibleCount').textContent=shown+' of '+rows.length+' employees';
}
async function init(){
 try{
  if(!db||!window.XLSX)throw Error('Required upload tools could not load.');
  const {data:{user},error}=await db.auth.getUser();
  if(error||!user)throw Error('Please sign in to the Academy portal.');
  const access=await db.rpc('can_manage_academy',{uid:user.id});
  if(access.error||access.data!==true)throw Error('Academy access required.');
  $('workspace').hidden=false;$('message').textContent='Select a Staffology workbook to preview.';
 }catch(e){$('message').textContent=e.message;}
}
$('search').oninput=render;$('filter').onchange=render;
for(const id of Object.keys(fields))if($(id))$(id).onchange=render;
if($('resetFilters'))$('resetFilters').onclick=()=>{$('search').value='';$('filter').value='';for(const id of Object.keys(fields))if($(id))$(id).value='';sortKey='';sortDir=1;document.querySelectorAll('[data-sort]').forEach(b=>{b.textContent=b.textContent.replace(/[↕↑↓]$/,'↕');b.closest('th').removeAttribute('aria-sort');});render();};
document.querySelectorAll('[data-sort]').forEach(b=>b.onclick=()=>{const field=b.dataset.sort;sortDir=sortKey===field?-sortDir:1;sortKey=field;document.querySelectorAll('[data-sort]').forEach(x=>{x.textContent=x.textContent.replace(/[↕↑↓]$/,x===b?(sortDir===1?'↑':'↓'):'↕');if(x===b)x.closest('th').setAttribute('aria-sort',sortDir===1?'ascending':'descending');else x.closest('th').removeAttribute('aria-sort');});render();});
$('sheet').onchange=async e=>{
 const current=++version;rows=[];render();
 try{
  const f=e.target.files[0];if(!f)return;
  if(f.size>10*1024*1024)throw Error('Maximum workbook size is 10 MB.');
  const bytes=await f.arrayBuffer();if(current!==version)return;
  const wb=XLSX.read(bytes,{type:'array'});
  let found=null;
  for(const name of wb.SheetNames){
   const grid=XLSX.utils.sheet_to_json(wb.Sheets[name],{header:1,defval:'',blankrows:false,raw:false});
   const index=grid.findIndex(row=>required.every(h=>row.map(key).includes(h)));
   if(index>=0){if(found)throw Error('Multiple matching worksheets found. Upload one employee report.');found={grid,index};}
  }
  if(!found)throw Error('Staffology headings were not found. Expected My Line Manager, Surname, Forenames, Job Type and Department.');
  const headers=found.grid[found.index].map(key);
  if(required.some(h=>headers.filter(x=>x===h).length!==1))throw Error('Duplicate required column headings.');
  const get=(row,...names)=>{for(const n of names){const i=headers.indexOf(n);if(i>=0&&clean(row[i]))return clean(row[i]);}return '';};
  rows=found.grid.slice(found.index+1).filter(row=>row.some(v=>clean(v))).map(row=>{
   const first=get(row,'forenames'),last=get(row,'surname'),job=get(row,'job type'),department=get(row,'department'),manager=get(row,'my line manager'),email=get(row,'personal email','personal email address'),ref=get(row,'employee reference','employee reference number','employee number','employee id');
   const missing=[];if(!first||!last)missing.push('Name incomplete');if(!job)missing.push('HR title missing');if(!department)missing.push('Department missing');if(!manager)missing.push('Manager missing');if(!ref)missing.push('HR reference missing');if(!email)missing.push('Personal email missing');else if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))missing.push('Invalid email');
   return {name:clean(first+' '+last),job,department,manager,email,ref,missing};
  });
  if(!rows.length)throw Error('No employee rows found.');
  const counts=new Map();for(const r of rows)counts.set(key(r.name),(counts.get(key(r.name))||0)+1);
  for(const r of rows)r.duplicate=counts.get(key(r.name))>1;
  $('message').textContent=rows.length+' rows loaded for local preview. No data has been saved.';
 }catch(e){rows=[];$('message').textContent=e.message;}finally{populateFilters();render();}
};
init();
})();