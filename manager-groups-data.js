/* Shared manager groups engine; generated from native modules. */
(function(root){const modules={'./Phase4QualificationMaster':function(module,exports,require){
(function(){'use strict';
const base=[{"category":"00 NOPS","code":"NOPS","title":"NOPS card / registration","stableIndex":86},{"category":"01 Smart Awards","code":"SA001","title":"Overhead safety","stableIndex":0},{"category":"01 Smart Awards","code":"SA001A","title":"Overhead safety awareness (non-climbers)","stableIndex":1},{"category":"01 Smart Awards","code":"SA002","title":"Underground safety","stableIndex":2},{"category":"01 Smart Awards","code":"SA006","title":"Safe working in civils","stableIndex":3},{"category":"01 Smart Awards","code":"","title":"Confined Space Medium Risk","aliases":["SA010","Work in Medium Risk Confined Spaces","Confined Space MR (Medium Risk)","Medium Risk Confined Spaces","Confined Spaces Medium Risk"],"stableIndex":5},{"category":"01 Smart Awards","code":"SA020","title":"Working Safely in Single and Multi-Occupancy Dwellings Including Buildings","stableIndex":6,"legacy":true},{"category":"01 Smart Awards","code":"SA020A","title":"Site Safety Awareness in Single and Multi-Occupancy Dwellings Including Buildings","stableIndex":7},{"category":"01 Smart Awards","code":"SA021","title":"Pole Erection Unit Vehicle Safety Inspection and Banksperson Operations","stableIndex":8},{"category":"01 Smart Awards","code":"SA029","title":"SDU installation","stableIndex":9},{"category":"01 Smart Awards","code":"SA031","title":"MDU installation","stableIndex":10},{"category":"01 Smart Awards","code":"SA051C","title":"TETRA","stableIndex":11},{"category":"01 Smart Awards","code":"SA030","title":"Fire Stopping Installation","stableIndex":87},{"category":"02 NRSWA","code":"LA","title":"Location and avoidance of underground apparatus","stableIndex":36},{"category":"02 NRSWA","code":"O1","title":"Signing, lighting and guarding","stableIndex":37},{"category":"02 NRSWA","code":"O2","title":"Excavation in the highway","stableIndex":38},{"category":"02 NRSWA","code":"O3","title":"Reinstatement and compaction of backfill materials","stableIndex":39},{"category":"02 NRSWA","code":"O4","title":"Reinstatement of sub-base & base in non-bituminous materials","stableIndex":40},{"category":"02 NRSWA","code":"O5","title":"Reinstatement in cold-lay bituminous materials","stableIndex":41},{"category":"02 NRSWA","code":"O6","title":"Reinstatement in hot-lay bituminous materials","stableIndex":42},{"category":"02 NRSWA","code":"O7","title":"Reinstatement of concrete slabs","stableIndex":43},{"category":"02 NRSWA","code":"O8","title":"Reinstatement of modular surfaces and concrete footways","stableIndex":44},{"category":"02 NRSWA","code":"S1","title":"Monitoring signing, lighting and guarding","stableIndex":45},{"category":"02 NRSWA","code":"S2","title":"Monitoring excavation in the highway","stableIndex":46},{"category":"02 NRSWA","code":"S3","title":"Monitoring reinstatement and compaction of backfill materials","stableIndex":47},{"category":"02 NRSWA","code":"S4","title":"Monitoring reinstatement of sub-base & base in non-bituminous materials","stableIndex":48},{"category":"02 NRSWA","code":"S5","title":"Monitoring reinstatement in bituminous materials","stableIndex":49},{"category":"02 NRSWA","code":"S6","title":"Monitoring reinstatement of concrete slabs","stableIndex":50},{"category":"02 NRSWA","code":"S7","title":"Monitoring reinstatement of modular surfaces and concrete footways","stableIndex":51},{"category":"03 PIA","code":"S005","title":"Pole Survey","stableIndex":31},{"category":"03 PIA","code":"S006","title":"Duct Survey","stableIndex":32},{"category":"03 PIA","code":"S007","title":"Underground Sub-Duct and Cable Installation","stableIndex":33},{"category":"03 PIA","code":"S008","title":"Overhead Cable Installation","stableIndex":34},{"category":"03 PIA","code":"S009","title":"Pole Stepping on Congested Poles","stableIndex":35},{"category":"04 IPAF","code":"IPAF 1B","title":"Static Boom","stableIndex":59},{"category":"05 Openreach","code":"K006","title":"Heavy Cabling and SDMB5 in Duct","stableIndex":12},{"category":"05 Openreach","code":"K008","title":"Hand Rodding in the Underground Network","stableIndex":13},{"category":"05 Openreach","code":"M023","title":"Network Quality Accreditation: PON Build","stableIndex":14},{"category":"05 Openreach","code":"N023","title":"FTTP Underground & Overhead PON Build","stableIndex":15},{"category":"05 Openreach","code":"N026","title":"FTTP Underground PON Build","stableIndex":16},{"category":"05 Openreach","code":"N027","title":"OFN Cabling in the Overhead Network","stableIndex":17},{"category":"05 Openreach","code":"N028","title":"Light Fibre Cabling UG","stableIndex":18},{"category":"05 Openreach","code":"N029","title":"FTTP MDU Plan & Build","stableIndex":19},{"category":"05 Openreach","code":"N034","title":"Ribbon Fibre","stableIndex":20},{"category":"05 Openreach","code":"N039","title":"Fibre Light Loss Testing: Build Stage","stableIndex":21},{"category":"05 Openreach","code":"O002","title":"Pole Stack Working, Handling & Loading","stableIndex":22},{"category":"05 Openreach","code":"O003","title":"Pole Dressing","stableIndex":23},{"category":"05 Openreach","code":"O004","title":"Mechanised Pole Erection","stableIndex":24},{"category":"05 Openreach","code":"O005","title":"Mechanised Pole Recovery","stableIndex":25},{"category":"05 Openreach","code":"O006","title":"Pole Staying Including Anchor","stableIndex":26},{"category":"05 Openreach","code":"Q013","title":"BB1M – box build","stableIndex":27},{"category":"05 Openreach","code":"Q019","title":"CD1 – core drill","stableIndex":28},{"category":"05 Openreach","code":"Q020","title":"DB1 – duct blockages","stableIndex":29},{"category":"05 Openreach","code":"Q021","title":"DL1 – duct lay","stableIndex":30},{"category":"06 Civils / plant","code":"EUSR 1","title":"EUSR excavation category 1","stableIndex":53},{"category":"06 Civils / plant","code":"EUSR 2","title":"EUSR excavation category 2","stableIndex":54},{"category":"06 Civils / plant","code":"EUSR 3","title":"EUSR excavation category 3","stableIndex":55},{"category":"06 Civils / plant","code":"EUSR 4","title":"EUSR excavation category 4","stableIndex":56},{"category":"06 Civils / plant","code":"EUSR 5","title":"EUSR excavation category 5","stableIndex":57},{"category":"06 Civils / plant","code":"","title":"Forklift – counterbalance","stableIndex":58},{"category":"06 Civils / plant","code":"","title":"NPORS 360 excavator – over 10 tonnes","stableIndex":60},{"category":"06 Civils / plant","code":"","title":"NPORS 360 excavator – up to 10 tonnes","stableIndex":61},{"category":"06 Civils / plant","code":"","title":"NPORS clamshell / grab attachment","stableIndex":62},{"category":"06 Civils / plant","code":"","title":"NPORS forward tipping dumper","stableIndex":63},{"category":"06 Civils / plant","code":"","title":"NPORS lorry loader","stableIndex":64},{"category":"06 Civils / plant","code":"","title":"NPORS roller","stableIndex":65},{"category":"06 Civils / plant","code":"PASMA","title":"Mobile access tower","stableIndex":66},{"category":"06 Civils / plant","code":"","title":"Telehandler","stableIndex":67},{"category":"07 Safety / other","code":"","title":"Asbestos awareness","stableIndex":4,"aliases":["SA007"]},{"category":"07 Safety / other","code":"","title":"Abrasive wheels","stableIndex":68,"aliases":["SA004","Abrasive Wheel","Abrasive Wheels Awareness"]},{"category":"07 Safety / other","code":"","title":"COSHH","stableIndex":69},{"category":"07 Safety / other","code":"CSCS","title":"CSCS card","stableIndex":70},{"category":"07 Safety / other","code":"","title":"Confined Space Awareness","stableIndex":71,"aliases":["Confined Spaces Level 1","Confined Space Level 1","Confined Spaces Awareness"]},{"category":"07 Safety / other","code":"DBS","title":"DBS check","stableIndex":72},{"category":"07 Safety / other","code":"","title":"DSE","stableIndex":73},{"category":"07 Safety / other","code":"EFAW","title":"Emergency First Aid at Work","stableIndex":74},{"category":"07 Safety / other","code":"EUSR SHEA","title":"EUSR SHEA (scheme to confirm)","stableIndex":75},{"category":"07 Safety / other","code":"","title":"Electrical safety – telecoms","stableIndex":76},{"category":"07 Safety / other","code":"FAW","title":"First Aid at Work","stableIndex":77},{"category":"07 Safety / other","code":"","title":"Face fit test","stableIndex":78},{"category":"07 Safety / other","code":"","title":"Fire stopping","stableIndex":79},{"category":"07 Safety / other","code":"","title":"Manual handling","stableIndex":80,"aliases":["SA005","Manual Handling - Certified"]},{"category":"07 Safety / other","code":"","title":"Pole top rescue","stableIndex":81},{"category":"07 Safety / other","code":"","title":"Radiofrequency awareness","stableIndex":82},{"category":"07 Safety / other","code":"","title":"Rooftop safety","stableIndex":83},{"category":"08 Transport / cards","code":"CPC","title":"Driver CPC","stableIndex":84},{"category":"08 Transport / cards","code":"DL","title":"Driving licence","stableIndex":85}];
const norm=v=>String(v||'').toUpperCase().replace(/[^A-Z0-9]+/g,' ').trim();
const equal=(a,b)=>!!norm(a)&&norm(a)===norm(b);
const has=(t,x)=>!!norm(x)&&(' '+norm(t)+' ').includes(' '+norm(x)+' ');
const nrswa=e=>e.category==='02 NRSWA';
const display=e=>e.code==='NOPS'?'NOPS card':e.category==='03 PIA'?'PIA '+Number(e.code.slice(1))+' — '+e.title:e.code?e.code+' — '+e.title:e.title;
function entries(raw=[]){return [...base.filter(e=>e.code!=='DL'),...raw.filter(x=>x.source==='RRTA master qualification'&&x.active!==false&&!/^(?:driving licen[cs]e|driver'?s licen[cs]e|DL)$/i.test(x.description)&&!base.some(e=>matches(e,x.description,x.module_code))).map(x=>({category:'09 Approved additions',code:equal(x.module_code,x.description)?'':x.module_code,title:x.description,stableIndex:'db-'+x.id,dbId:x.id}))]}
function matches(e,name,code=''){
 const n=norm(name),c=norm(code),k=norm(e.code),title=norm(e.title);
 if(!n&&!c)return false;
 if(e.aliases?.includes('SA007')&&/POLE CLIMB/.test(n))return false;
 if(e.aliases?.includes('SA010')&&/ABRASIVE WHEEL|AWARENESS|LEVEL 1/.test(n))return false;
 if(e.stableIndex===71&&/MEDIUM RISK|\bSA010\b/.test(n))return false;
 if(e.code==='FAW'&&(/EMERGENCY FIRST AID/.test(n)||c==='EFAW'))return false;
 if(e.code==='EFAW'&&c==='FAW')return false;
 if(n===title||k&&n===norm(e.code+' '+e.title))return true;
 if(k&&(c===k||n===k||n.startsWith(k+' ')))return true;
 if(nrswa(e)&&(c==='NRSWA '+k||n==='NRSWA '+k||n.startsWith('NRSWA '+k+' ')))return true;
 if(/^Q0\d{2}$/.test(k)){const short='Q'+Number(k.slice(1));if(c===short||n===short||n.startsWith(short+' '))return true}
 return (e.aliases||[]).some(a=>equal(n,a)||equal(c,a)||(/^SA\d+$/.test(a)&&n.startsWith(a+' ')));
}
function safeDb(e,raw){if(e.dbId)return raw.find(c=>c.id===e.dbId);const candidates=raw.filter(c=>matches(e,c.description,c.module_code));
 // Prefer exact canonical code; avoid mismatched legacy descriptions and unrelated accreditation schemes.
 const exact=candidates.filter(c=>e.code&&(equal(c.module_code,e.code)||nrswa(e)&&equal(c.module_code,'NRSWA '+e.code)));
 if(exact.length===1)return exact[0];
 const generic=candidates.filter(c=>equal(c.module_code,e.title)||equal(c.module_code,c.description)&&equal(c.description,e.title)||(e.aliases||[]).some(a=>!/^SA\d+$/.test(a)&&equal(c.module_code,a)));
 return generic.length===1?generic[0]:null;
}
function options(raw=[]){return entries(raw).map(e=>{const d=safeDb(e,raw);return {id:d?String(d.id):'matrix:'+e.stableIndex,catalogId:d?.id??null,module_code:e.code||e.title,description:e.title,label:display(e),entry:e}})}
function detect(text,opts){const t=norm(text);const coded=opts.filter(o=>{const e=o.entry;return [e.code,...(e.aliases||[]).filter(a=>/^SA\d+$/.test(a))].some(c=>c&&norm(c).length>=3&&has(t,c))&&!(e.aliases?.includes('SA007')&&has(t,'Pole Climbing'))&&!(e.aliases?.includes('SA010')&&(has(t,'Abrasive Wheels')||has(t,'Awareness')||has(t,'Level 1')))});
 if(coded.length)return coded;
 return opts.filter(o=>{const e=o.entry;if(e.code==='FAW'&&has(t,'Emergency First Aid at Work'))return false;return norm(e.title).length>=8&&has(t,e.title)||(e.aliases||[]).some(a=>norm(a).length>=8&&has(t,a))});
}
function evidenceName(o,text){const e=o.entry;const specific=(e.aliases||[]).find(a=>/^SA\d+$/.test(a)&&has(text,a));return specific?specific+' — '+e.title:o.module_code}
module.exports={entries,display,matches,safeDb,options,detect,evidenceName};
})();
},'./Phase4Compliance':function(module,exports,require){
/* Ported from RRTA desktop workforce-compliance.js; keep in sync. */
const qualificationMaster = require('./Phase4QualificationMaster');
/* Shared compliance engine: workforce category never changes required training. */
module.exports=function({roles=[],profileRoles=[],items=[],requirements=[],accreditations=[]}={}){
const norm=v=>String(v||'').toUpperCase().replace(/[^A-Z0-9]+/g,' ').trim();
const code=v=>{const s=norm(v),m=s.match(/\b(SA\d+[A-Z]?|S\d{3}|Q\d{2,3}|K\d{3}|O\d|LA|EFAW)\b/);return m?m[1]:''};
const equivalentGroups=[
 {id:2,title:'Abrasive Wheels',code:'SA004',names:['Abrasive wheels','Abrasive wheels awareness','Abrasive wheels awareness certified','SA004 Abrasive wheels']},
 {id:4,title:'Asbestos Awareness',code:'SA007',names:['Asbestos awareness','Asbestos awareness certified','SA007 Asbestos awareness']},
 {id:48,title:'Manual Handling',code:'SA005',names:['Manual handling','Manual handling certified','SA005 Manual handling']},
 {id:47,title:'COSHH',names:['COSHH','COSHH awareness','COSHH awareness for employees certified']},
 {id:54,title:'Confined Space Awareness',names:['Confined space','Confined Space Awareness','Confined spaces level 1','Confined space level 1','Confined space training working in confined spaces','Confined space training working in confined spaces level 1']},
 {id:7,title:'EFAW',code:'EFAW',names:['EFAW','EFAW L3','Emergency First Aid at Work','EFAW LMS','EFAW Practical','First Aid Level 2']}
];
const groupFor=i=>equivalentGroups.find(g=>String(i.id)===String(g.id)||g.names.some(n=>norm(n)===norm(i.name))||i.approvedEntry?.aliases?.includes(g.code)&&g.code);
const displayQualification=i=>groupFor(i)?.title||(/^SA010\b/i.test(i.name||'')?'Confined Space MR (Medium Risk)':i.name||'Qualification');
const isOnlineFirstAid=a=>norm(a.accreditation_name)==='EFAW LMS'||/\bFIRST AID LEVEL 2\b/.test(norm(a.certificate_url));
const groupMatch=(g,a)=>{const n=norm(a.accreditation_name);if(g.id===7)return (g.names.some(v=>norm(v)===n)||n.startsWith('EFAW '))&&!/\bLEVEL 1\b/.test(norm(a.certificate_url));if(g.id===54&&/\b(?:SA010|MEDIUM RISK)\b/.test(n))return false;if(g.id===4&&/POLE CLIMB/.test(n))return false;return g.names.some(v=>norm(v)===n)||(g.code&&(n===g.code||n.startsWith(g.code+' ')))};
const preferred=(g,a)=>g.id===7?!isOnlineFirstAid(a)&&/^EFAW\b|^EMERGENCY FIRST AID AT WORK\b/.test(norm(a.accreditation_name)):!!g.code&&norm(a.accreditation_name).startsWith(g.code+' ')||!!g.code&&norm(a.accreditation_name)===g.code;
const sameAcc=(item,acc)=>{const g=groupFor(item);if(g)return groupMatch(g,acc);if(/^(FAW|FIRST AID AT WORK)( |$)/.test(norm(item.name))&&/\bFIRST AID LEVEL [12]\b/.test(norm(acc.certificate_url)))return false;if(item.approvedEntry){if(item.catalogId&&acc.accreditation_catalog_id&&String(item.catalogId)===String(acc.accreditation_catalog_id))return true;return qualificationMaster?qualificationMaster.matches(item.approvedEntry,acc.accreditation_name):approvedMatch(item.approvedEntry,acc.accreditation_name)}if(item.catalogId&&acc.accreditation_catalog_id)return String(item.catalogId)===String(acc.accreditation_catalog_id);const a=item.moduleCode?norm(item.moduleCode):code(item.name),b=code(acc.accreditation_name);if(item.moduleCode&&(norm(acc.accreditation_name)===norm(item.moduleCode)||norm(acc.accreditation_name)===norm(item.name)))return true;if(a&&b)return a===b;const x=norm(item.name),y=norm(acc.accreditation_name);return Boolean(x&&y&&x===y)};
function accreditationRecords(person,item){return accreditations.filter(x=>(x.learner_id===person.id||(person.person_id&&x.person_id===person.person_id))&&sameAcc(item,x)).sort((a,b)=>String(b.issue_date||'').localeCompare(String(a.issue_date||''))||String(b.created_at||'').localeCompare(String(a.created_at||''))||String(b.id).localeCompare(String(a.id)))}
// FAW is a higher-level route to EFAW, never the reverse. Require dated, current evidence.
function isFullFirstAid(a){const n=norm(a.accreditation_name),file=norm(a.certificate_url);return (/^FAW(?: |$)/.test(n)||/^FIRST AID AT WORK(?: |$)/.test(n)||/^LEVEL 3 (?:AWARD IN )?FIRST AID AT WORK(?: |$)/.test(n))&&!/\b(?:EFAW|EMERGENCY FIRST AID|FIRST AID LEVEL [12]|ONLINE ONLY)\b/.test(n+' '+file)&&!a.archived_at&&!a.superseded_by}
function currentFullFirstAid(person){const today=new Date().toISOString().slice(0,10);return accreditations.filter(a=>(a.learner_id===person.id||(person.person_id&&a.person_id===person.person_id))&&isFullFirstAid(a)&&a.issue_date&&a.issue_date<=today&&a.expiry_date&&a.expiry_date>=today).sort((a,b)=>String(b.expiry_date).localeCompare(String(a.expiry_date)))[0]}
function currentAccreditation(person,item){const today=new Date().toISOString().slice(0,10),rows=accreditationRecords(person,item).filter(a=>!a.superseded_by&&(!a.issue_date||a.issue_date<=today));const valid=rows.filter(a=>a.expiry_date&&a.expiry_date>=today);const g=groupFor(item);if(g){const roleIds=profileRoles.filter(x=>x.profile_id===person.id).map(x=>x.job_role_id);const strict=requirements.some(q=>roleIds.includes(q.job_role_id)&&String(q.compliance_item_id)===String(g.id)&&q.status==='required'&&q.evidence_route==='operational_only');const eligible=strict?rows.filter(a=>preferred(g,a)):rows;const current=eligible.filter(a=>a.expiry_date&&a.expiry_date>=today);if(g.id===7){const faw=currentFullFirstAid(person);const practical=current.filter(a=>preferred(g,a)).sort((a,b)=>String(b.expiry_date).localeCompare(String(a.expiry_date)))[0];const other=current.slice().sort((a,b)=>String(b.expiry_date).localeCompare(String(a.expiry_date)))[0];const efaw=practical||other;if(faw&&(!efaw||faw.expiry_date>=efaw.expiry_date))return faw;}return current.find(a=>preferred(g,a))||current[0]||eligible.find(a=>a.expiry_date)}return valid.filter(a=>a.primary_selected_at).sort((a,b)=>String(b.primary_selected_at).localeCompare(String(a.primary_selected_at)))[0]||valid[0]||rows[0]}
function statusFor(person,item){const roleIds=profileRoles.filter(x=>x.profile_id===person.id).map(x=>x.job_role_id),reqs=requirements.filter(x=>roleIds.includes(x.job_role_id)&&x.compliance_item_id===item.id),required=reqs.some(x=>x.status==='required'),conditional=!required&&reqs.some(x=>x.status==='conditional'),held=currentAccreditation(person,!groupFor(item)&&item.approvedEntry?.aliases?.some(a=>/^SA\d+$/.test(a))&&required&&items.find(i=>i.id===item.id&&/^SA\d+/.test(norm(i.name)))?items.find(i=>i.id===item.id):item);if(!held)return required?{key:'missing',label:'',required}:conditional?{key:'conditional',label:'',required:false}:{key:'not-required',label:'',required:false};if(!held.expiry_date)return item.moduleCode==='NOPS'?{key:'not-required',label:'',required,held}:{key:'valid',label:'Valid',required,held};const today=new Date();today.setHours(0,0,0,0);const end=new Date(held.expiry_date+'T00:00:00'),days=Math.ceil((end-today)/86400000);if(days<0)return{key:'expired',label:'Expired',required,held};const coveredBy=groupFor(item)?.id===7&&isFullFirstAid(held)?'FAW':null;if(days<=90)return{key:'expiring',label:'Expiring',required,held,coveredBy};return{key:'valid',label:'Valid',required,held,coveredBy}}
function safetyCode(i){return String(i.moduleCode||i.name||'').trim().toUpperCase().match(/^SA00[26](?![A-Z0-9])/)?.[0]||''}
function requirementStates(p,roleIds=personRoles(p).map(r=>r.id)){
 const required=items.filter(i=>requirements.some(r=>roleIds.includes(r.job_role_id)&&r.compliance_item_id===i.id&&r.status==='required'));
 const codes=new Set(required.map(safetyCode));const hasCivils=roles.some(r=>roleIds.includes(r.id)&&String(r.division).toLowerCase()==='civils'&&requirements.some(q=>q.job_role_id===r.id&&q.status==='required'&&required.some(i=>i.id===q.compliance_item_id&&['SA002','SA006'].includes(safetyCode(i)))));
 const safety=required.filter(i=>safetyCode(i));const result=required.filter(i=>!safetyCode(i)).map(i=>({...statusFor(p,i),required:true,item:{...i,name:displayQualification(i)}}));
 if(safety.length){const six=codes.has('SA006')||hasCivils;const options=items.filter(i=>safetyCode(i)==='SA006'||(!six&&safetyCode(i)==='SA002')).map(i=>statusFor(p,i));const rank={valid:4,expiring:3,expired:2,missing:1,'not-required':0,conditional:0};options.sort((a,b)=>(rank[b.key]||0)-(rank[a.key]||0));const best=options[0];result.push(best&&best.held?{...best,required:true,item:required.find(i=>safetyCode(i)===(six?'SA006':'SA002'))||safety[0]}:{key:'missing',label:'',required:true,item:required.find(i=>safetyCode(i)===(six?'SA006':'SA002'))||safety[0]})}
 return result;
}
function fullRequiredStates(p){return requirementStates(p)}
// Approved Rapid Response catalogue: 87 Keep rows from Rapid_Response_Qualification_Catalogue(1).xlsx.
// Excluded and review-only entries remain in the source database for evidence and audit.
const approvedCatalogue=[{"category":"00 NOPS","code":"NOPS","title":"NOPS card / registration","stableIndex":86},{"category":"01 Smart Awards","code":"SA001","title":"Overhead safety","stableIndex":0},{"category":"01 Smart Awards","code":"SA001A","title":"Overhead safety awareness (non-climbers)","stableIndex":1},{"category":"01 Smart Awards","code":"SA002","title":"Underground safety","stableIndex":2},{"category":"01 Smart Awards","code":"SA006","title":"Safe working in civils","stableIndex":3},{"category":"01 Smart Awards","code":"SA007","title":"Asbestos awareness","stableIndex":4},{"category":"01 Smart Awards","code":"SA010","title":"Work in Medium Risk Confined Spaces","stableIndex":5},{"category":"01 Smart Awards","code":"SA020","title":"Working Safely in Single and Multi-Occupancy Dwellings Including Buildings","stableIndex":6,"legacy":true},{"category":"01 Smart Awards","code":"SA020A","title":"Site Safety Awareness in Single and Multi-Occupancy Dwellings Including Buildings","stableIndex":7},{"category":"01 Smart Awards","code":"SA021","title":"Pole Erection Unit Vehicle Safety Inspection and Banksperson Operations","stableIndex":8},{"category":"01 Smart Awards","code":"SA029","title":"SDU installation","stableIndex":9},{"category":"01 Smart Awards","code":"SA030","title":"Fire Stopping Installation","stableIndex":87},{"category":"01 Smart Awards","code":"SA031","title":"MDU installation","stableIndex":10},{"category":"01 Smart Awards","code":"SA051C","title":"TETRA","stableIndex":11},{"category":"02 NRSWA","code":"LA","title":"Location and avoidance of underground apparatus","stableIndex":36},{"category":"02 NRSWA","code":"O1","title":"Signing, lighting and guarding","stableIndex":37},{"category":"02 NRSWA","code":"O2","title":"Excavation in the highway","stableIndex":38},{"category":"02 NRSWA","code":"O3","title":"Reinstatement and compaction of backfill materials","stableIndex":39},{"category":"02 NRSWA","code":"O4","title":"Reinstatement of sub-base & base in non-bituminous materials","stableIndex":40},{"category":"02 NRSWA","code":"O5","title":"Reinstatement in cold-lay bituminous materials","stableIndex":41},{"category":"02 NRSWA","code":"O6","title":"Reinstatement in hot-lay bituminous materials","stableIndex":42},{"category":"02 NRSWA","code":"O7","title":"Reinstatement of concrete slabs","stableIndex":43},{"category":"02 NRSWA","code":"O8","title":"Reinstatement of modular surfaces and concrete footways","stableIndex":44},{"category":"02 NRSWA","code":"S1","title":"Monitoring signing, lighting and guarding","stableIndex":45},{"category":"02 NRSWA","code":"S2","title":"Monitoring excavation in the highway","stableIndex":46},{"category":"02 NRSWA","code":"S3","title":"Monitoring reinstatement and compaction of backfill materials","stableIndex":47},{"category":"02 NRSWA","code":"S4","title":"Monitoring reinstatement of sub-base & base in non-bituminous materials","stableIndex":48},{"category":"02 NRSWA","code":"S5","title":"Monitoring reinstatement in bituminous materials","stableIndex":49},{"category":"02 NRSWA","code":"S6","title":"Monitoring reinstatement of concrete slabs","stableIndex":50},{"category":"02 NRSWA","code":"S7","title":"Monitoring reinstatement of modular surfaces and concrete footways","stableIndex":51},{"category":"03 PIA","code":"S005","title":"Pole Survey","stableIndex":31},{"category":"03 PIA","code":"S006","title":"Duct Survey","stableIndex":32},{"category":"03 PIA","code":"S007","title":"Underground Sub-Duct and Cable Installation","stableIndex":33},{"category":"03 PIA","code":"S008","title":"Overhead Cable Installation","stableIndex":34},{"category":"03 PIA","code":"S009","title":"Pole Stepping on Congested Poles","stableIndex":35},{"category":"04 IPAF","code":"IPAF 1B","title":"Static Boom","stableIndex":59},{"category":"05 Openreach","code":"K006","title":"Heavy Cabling and SDMB5 in Duct","stableIndex":12},{"category":"05 Openreach","code":"K008","title":"Hand Rodding in the Underground Network","stableIndex":13},{"category":"05 Openreach","code":"M023","title":"Network Quality Accreditation: PON Build","stableIndex":14},{"category":"05 Openreach","code":"N023","title":"FTTP Underground & Overhead PON Build","stableIndex":15},{"category":"05 Openreach","code":"N026","title":"FTTP Underground PON Build","stableIndex":16},{"category":"05 Openreach","code":"N027","title":"OFN Cabling in the Overhead Network","stableIndex":17},{"category":"05 Openreach","code":"N028","title":"Light Fibre Cabling UG","stableIndex":18},{"category":"05 Openreach","code":"N029","title":"FTTP MDU Plan & Build","stableIndex":19},{"category":"05 Openreach","code":"N034","title":"Ribbon Fibre","stableIndex":20},{"category":"05 Openreach","code":"N039","title":"Fibre Light Loss Testing: Build Stage","stableIndex":21},{"category":"05 Openreach","code":"O002","title":"Pole Stack Working, Handling & Loading","stableIndex":22},{"category":"05 Openreach","code":"O003","title":"Pole Dressing","stableIndex":23},{"category":"05 Openreach","code":"O004","title":"Mechanised Pole Erection","stableIndex":24},{"category":"05 Openreach","code":"O005","title":"Mechanised Pole Recovery","stableIndex":25},{"category":"05 Openreach","code":"O006","title":"Pole Staying Including Anchor","stableIndex":26},{"category":"05 Openreach","code":"Q013","title":"BB1M – box build","stableIndex":27},{"category":"05 Openreach","code":"Q019","title":"CD1 – core drill","stableIndex":28},{"category":"05 Openreach","code":"Q020","title":"DB1 – duct blockages","stableIndex":29},{"category":"05 Openreach","code":"Q021","title":"DL1 – duct lay","stableIndex":30},{"category":"06 Civils / plant","code":"EUSR 1","title":"EUSR excavation category 1","stableIndex":53},{"category":"06 Civils / plant","code":"EUSR 2","title":"EUSR excavation category 2","stableIndex":54},{"category":"06 Civils / plant","code":"EUSR 3","title":"EUSR excavation category 3","stableIndex":55},{"category":"06 Civils / plant","code":"EUSR 4","title":"EUSR excavation category 4","stableIndex":56},{"category":"06 Civils / plant","code":"EUSR 5","title":"EUSR excavation category 5","stableIndex":57},{"category":"06 Civils / plant","code":"","title":"Forklift – counterbalance","stableIndex":58},{"category":"06 Civils / plant","code":"","title":"NPORS 360 excavator – over 10 tonnes","stableIndex":60},{"category":"06 Civils / plant","code":"","title":"NPORS 360 excavator – up to 10 tonnes","stableIndex":61},{"category":"06 Civils / plant","code":"","title":"NPORS clamshell / grab attachment","stableIndex":62},{"category":"06 Civils / plant","code":"","title":"NPORS forward tipping dumper","stableIndex":63},{"category":"06 Civils / plant","code":"","title":"NPORS lorry loader","stableIndex":64},{"category":"06 Civils / plant","code":"","title":"NPORS roller","stableIndex":65},{"category":"06 Civils / plant","code":"PASMA","title":"Mobile access tower","stableIndex":66},{"category":"06 Civils / plant","code":"","title":"Telehandler","stableIndex":67},{"category":"07 Safety / other","code":"","title":"Abrasive wheels","stableIndex":68},{"category":"07 Safety / other","code":"","title":"COSHH","stableIndex":69},{"category":"07 Safety / other","code":"CSCS","title":"CSCS card","stableIndex":70},{"category":"07 Safety / other","code":"","title":"Confined space","stableIndex":71},{"category":"07 Safety / other","code":"DBS","title":"DBS check","stableIndex":72},{"category":"07 Safety / other","code":"","title":"DSE","stableIndex":73},{"category":"07 Safety / other","code":"EFAW","title":"Emergency First Aid at Work","stableIndex":74},{"category":"07 Safety / other","code":"EUSR SHEA","title":"EUSR SHEA (scheme to confirm)","stableIndex":75},{"category":"07 Safety / other","code":"","title":"Electrical safety – telecoms","stableIndex":76},{"category":"07 Safety / other","code":"FAW","title":"First Aid at Work","stableIndex":77},{"category":"07 Safety / other","code":"","title":"Face fit test","stableIndex":78},{"category":"07 Safety / other","code":"","title":"Fire stopping","stableIndex":79},{"category":"07 Safety / other","code":"","title":"Manual handling","stableIndex":80},{"category":"07 Safety / other","code":"","title":"Pole top rescue","stableIndex":81},{"category":"07 Safety / other","code":"","title":"Radiofrequency awareness","stableIndex":82},{"category":"07 Safety / other","code":"","title":"Rooftop safety","stableIndex":83},{"category":"08 Transport / cards","code":"CPC","title":"Driver CPC","stableIndex":84},{"category":"08 Transport / cards","code":"DL","title":"Driving licence","stableIndex":85}];
const approvedCode=v=>{const n=norm(v);return /^Q0\d{2}$/.test(n)?'Q'+Number(n.slice(1)):n};
const leadingApprovedCode=(name,c)=>{const n=norm(name),k=norm(c);if(!k)return false;if(n===k||n.startsWith(k+' '))return true;const q=approvedCode(k);return /^Q\d+$/.test(q)&&(n===q||n.startsWith(q+' '))};
function approvedMatch(entry,name,moduleCode=''){const n=norm(name);return Boolean((entry.code&&(approvedCode(moduleCode)===approvedCode(entry.code)||leadingApprovedCode(name,entry.code)))||n===norm(entry.title)||n===norm([entry.code,entry.title].filter(Boolean).join(' ')))}

function personRoles(p){return profileRoles.filter(x=>x.profile_id===p.id).map(x=>roles.find(r=>r.id===x.job_role_id)).filter(Boolean).sort((a,b)=>a.name.localeCompare(b.name))}

function summary(p,roleIds){const states=requirementStates(p,roleIds),covered=states.filter(s=>['valid','expiring'].includes(s.key)).length;return {states,required:states.length,covered,missing:states.length-covered,percent:states.length?Math.round(covered/states.length*100):null}}
return {summary,requirementStates,personRoles,statusFor,currentAccreditation,accreditationRecords,displayQualification};
};
},'./Phase4DashboardData':function(module,exports,require){
// Phase 4: read-only, session-scoped dashboards. No service credentials or writes.
const compliance = require('./Phase4Compliance');
const ids=values=>[...new Set(values.filter(Boolean))];
const lower=x=>String(x||'').toLowerCase();
async function pages(make,order=['id']){
  const rows=[];
  for(let offset=0;offset<50000;offset+=500){
    let query=make();for(const key of order)query=query.order(key);
    const {data,error}=await query.range(offset,offset+499);
    if(error)throw error;
    rows.push(...(data||[]));
    if(!data||data.length<500)return rows;
  }
  throw new Error('Dashboard data exceeds the safe page limit');
}
async function byIds(db,table,fields,key,values,filter=q=>q,order=['id']){
  const out=[],keys=ids(values);
  for(let i=0;i<keys.length;i+=75){
    out.push(...await pages(()=>filter(db.from(table).select(fields).in(key,keys.slice(i,i+75))),order));
  }
  return out;
}
async function assertSession(db,uid){
  const {data,error}=await db.auth.getUser();
  if(error||!uid||data?.user?.id!==uid)throw new Error('Session unavailable');
}
function counts(states){
  const out={total:states.length,valid:0,expiring:0,expired:0,required:0,covered:0,percent:null};
  for(const s of states){if(s.key==='valid'||s.key==='expiring'||s.key==='expired')out[s.key]++;else out.required++;}
  out.covered=out.valid+out.expiring;out.percent=out.total?Math.round(100*out.covered/out.total):null;
  return out;
}
function reportStatus(row,filter){
  const c=row.counts;
  if(filter==='action')return c.required+c.expired>0;
  if(filter==='required')return c.required>0;
  if(filter==='expired')return c.expired>0;
  if(filter==='expiring')return c.expiring>0;
  if(filter==='covered')return c.total>0&&c.covered===c.total;
  if(filter==='unknown')return c.total===0;
  if(filter==='learning')return row.learning!==null&&row.learning>0;
  return true;
}
function teamMetrics(rows){
  return {...counts(rows.flatMap(r=>r.states)),people:rows.length,learning:rows.some(r=>r.learning===null&&r.learningEnabled)?null:rows.reduce((n,r)=>n+(r.learning||0),0),learningKnown:rows.filter(r=>r.learningEnabled&&r.learning!==null).length};
}
function slim(states){return states.map(s=>({key:s.key,itemId:s.item?.id,category:s.item?.category,name:s.item?.name||'Qualification',heldId:s.held?.id==null?null:String(s.held.id),heldName:s.held?.accreditation_name||null,expiry:s.held?.expiry_date||null,coveredBy:s.coveredBy||null}));}
// The database enforces the caller's own/team/all scope. No profile ID is accepted from the app.
function snapshotToRows(snapshot,scope,groupCoverage=false){
  if(!snapshot||!Array.isArray(snapshot.people)||!Array.isArray(snapshot.profileRoles)||!Array.isArray(snapshot.roles)||!Array.isArray(snapshot.items)||!Array.isArray(snapshot.requirements)||!Array.isArray(snapshot.accreditations)||!Array.isArray(snapshot.learning))throw new Error('Invalid workforce snapshot');
  const {people,profileRoles,roles,items,requirements,accreditations,learning}=snapshot;
  const engine=compliance({roles,profileRoles,items,requirements,accreditations});
  const primaryIds=groupCoverage?[...new Set(profileRoles.filter(r=>r.is_primary===true).map(r=>r.job_role_id))]:[];
  return people.map(p=>{
    const person={id:p.profile_id||p.person_id,person_id:p.person_id};
    const assigned=engine.personRoles(person),primary=profileRoles.find(r=>r.profile_id===person.id&&r.is_primary);
    const states=p.operational_enabled===false?[]:slim(engine.requirementStates(person));
    const learningCount=learning.find(l=>l.profile_id===p.profile_id)?.outstanding;
    const qualificationRecords=accreditations.filter(a=>(person.person_id&&a.person_id===person.person_id)||(p.profile_id&&a.learner_id===p.profile_id)).map(a=>({id:a.id,name:a.accreditation_name,expiry:a.expiry_date,issue:a.issue_date}));
    return {id:p.person_id||'profile:'+p.profile_id,profileId:p.profile_id,
      profile:scope==='team'&&p.is_team===true&&p.has_active_profile&&p.profile_id?{id:p.profile_id,full_name:p.name,job_title:p.job_title,employee_number:p.employee_number}:null,
      name:p.name||'Workforce member',employeeNumber:p.employee_number||'',company:p.company||'Company not available',type:p.workforce_type||'Other workforce',profileOnly:!p.person_id,
      isTeam:p.is_team===true,learningEnabled:p.learning_enabled===true,learning:p.learning_enabled===true&&Number.isFinite(learningCount)?learningCount:null,
      qualificationRecords,states,counts:counts(states),...(groupCoverage?{groupStates:slim(primaryIds.flatMap(id=>engine.requirementStates(person,[id])))}:{}),role:assigned.find(r=>r.id===primary?.job_role_id)?.name||assigned[0]?.name||p.job_title||'Not assigned',
      roles:assigned.map(r=>({id:r.id,name:r.name,division:r.division,primary:r.id===primary?.job_role_id,states:p.operational_enabled===false?[]:slim(engine.requirementStates(person,[r.id]))}))};
  }).sort((a,b)=>a.name.localeCompare(b.name));
}
async function snapshot(db,uid,scope,groupCoverage=false){
  await assertSession(db,uid);
  const {data,error}=await db.rpc('rrta_mobile_workforce_snapshot',{p_scope:scope});
  if(error)throw error;
  await assertSession(db,uid);
  const rows=snapshotToRows(data,scope,groupCoverage);
  if(scope==='own'&&rows.some(r=>r.profileId!==uid))throw new Error('Invalid own scope');
  if(scope==='team'&&rows.some(r=>!r.isTeam||r.profileId===uid))throw new Error('Invalid team scope');
  return rows;
}
async function loadOwnCompliance(db,uid){
  const rows=await snapshot(db,uid,'own');
  if(rows.length!==1)throw new Error('Workforce profile unavailable');
  const row=rows[0];
  // Branding is optional metadata; do not suppress existing compliance if unavailable.
  let metadata=[];
  try{metadata=await byIds(db,'job_roles','id,contract_brands','id',row.roles.map(r=>r.id));}catch(e){metadata=[];}
  await assertSession(db,uid);
  const brands=new Map(metadata.map(r=>[String(r.id),r.contract_brands]));
  return {...row,roles:row.roles.map(r=>({...r,contractBrands:brands.get(String(r.id))||[]}))};
}
async function loadTeamDashboard(db,uid,groupCoverage=false){return snapshot(db,uid,'team',groupCoverage);}
async function loadTeamGroupWorkspace(db,uid){
  await assertSession(db,uid);
  const [result,ref]=await Promise.all([
    db.rpc('rrta_mobile_workforce_snapshot',{p_scope:'team'}),
    Promise.resolve(db.rpc('rrta_manager_group_role_reference')).catch(()=>({error:true}))
  ]);
  if(result.error)throw result.error;
  await assertSession(db,uid);
  const rows=snapshotToRows(result.data,'team',true);
  if(rows.some(r=>!r.isTeam||r.profileId===uid))throw new Error('Invalid team scope');
  const reference=!ref.error&&Array.isArray(ref.data?.roles)&&Array.isArray(ref.data?.items)&&Array.isArray(ref.data?.requirements)?ref.data:null;
  const allowed=new Set(rows.map(r=>r.id));
  const workingGroups=require('./WorkingGroupsData');
  return {rows,roles:reference?.roles||[],roleReferenceAvailable:!!reference,evaluateRole:(id,members)=>workingGroups.coverageForRole((members||[]).filter(r=>allowed.has(r.id)),id,reference,result.data.accreditations)};
}
async function loadWorkforceDirectory(db,uid){return snapshot(db,uid,'all');}
async function loadUpcomingBooking(db,uid){
  await assertSession(db,uid);
  const attendees=await pages(()=>db.from('booking_attendees').select('id,booking_id,attendance_status,outcome').eq('profile_id',uid));
  const active=attendees.filter(a=>!['cancelled','canceled','no_show'].includes(lower(a.attendance_status))&&!['achieved','passed','completed','competent'].includes(lower(a.outcome)));
  const date=new Date(),today=[date.getFullYear(),String(date.getMonth()+1).padStart(2,'0'),String(date.getDate()).padStart(2,'0')].join('-');
  const rows=await byIds(db,'bookings','id,course_title,start_date,location,status','id',active.map(a=>a.booking_id),q=>q.gte('start_date',today));
  await assertSession(db,uid);
  return rows.filter(b=>!['cancelled','canceled','completed'].includes(lower(b.status))).sort((a,b)=>a.start_date.localeCompare(b.start_date))[0]||null;
}
module.exports={counts,reportStatus,teamMetrics,loadOwnCompliance,loadTeamDashboard,loadTeamGroupWorkspace,loadWorkforceDirectory,snapshotToRows,loadUpcomingBooking};

},'./WorkingGroupsData':function(module,exports,require){
// Private working groups are presentation-only; membership never grants access.
const compliance=require('./Phase4Compliance');
const key=s=>String(s.itemId??'')+'|'+String(s.name||'').trim().toLowerCase();
const primary=r=>{const p=(r.roles||[]).filter(x=>x.primary===true);return p.length===1?p[0]:null;};
function members(rows,group){const ids=new Set(group?.member_ids||[]);return (rows||[]).filter(r=>r.isTeam===true&&ids.has(String(r.id)));}
function coverage(rows){
 const required=new Map(),holders=new Map();let unknown=0;
 for(const row of rows){const p=primary(row);if(!p||!p.states?.length)unknown++;for(const s of p?.states||[])required.set(key(s),s);
 for(const s of row.groupStates||p?.states||[]){if(!['valid','expiring'].includes(s.key))continue;const k=key(s),h=holders.get(k)||new Map();const old=h.get(row.id);if(!old||old.status==='expiring'&&s.key==='valid')h.set(row.id,{name:row.name,status:s.key,expiry:s.expiry});holders.set(k,h);}}
 const items=[...required.entries()].map(([k,s])=>{const list=[...(holders.get(k)||new Map()).values()];return {name:s.name,holders:list,status:list.some(h=>h.status==='valid')?'valid':list.length?'expiring':'required'};}).sort((a,b)=>a.name.localeCompare(b.name));
 const covered=items.filter(i=>i.status!=='required').length,total=items.length;
 return {items,covered,total,unknown,percent:total?Math.round(100*covered/total):null};
}
// Evaluate an operational role as a group-only planning scenario. No official role
// links are changed. Use the same qualification matcher with the selected role's
// own evidence requirements and the already authorised team accreditation records.
function coverageForRole(rows,roleId,reference,accreditations){
 const role=reference?.roles?.find(r=>String(r.id)===String(roleId));
 if(!role)return {roleName:'Selected role unavailable',unavailable:true,items:[],covered:0,total:0,unknown:0,percent:null};
 const source=(rows||[]).filter(r=>r.isTeam===true);
 const personFor=r=>({id:r.profileId||r.id,person_id:r.profileOnly?null:r.id});
 const people=source.map(personFor),dummy={id:'group-role-reference-only'};
 const links=[...people,dummy].map(p=>({profile_id:p.id,job_role_id:role.id,is_primary:true}));
 const engine=compliance({roles:reference.roles,profileRoles:links,items:reference.items,requirements:reference.requirements,accreditations});
 const states=p=>engine.requirementStates(p,[role.id]).map(s=>({key:s.key,itemId:s.item?.id,name:s.item?.name||'Qualification',expiry:s.held?.expiry_date||null}));
 const required=states(dummy),scenario=source.map((r,i)=>({...r,roles:[{primary:true,states:required}],groupStates:states(people[i])}));
 // An empty group still shows the selected role's requirements, all without holders.
 const result=coverage(scenario.length?scenario:[{id:dummy.id,name:'',roles:[{primary:true,states:required}],groupStates:[]}]);
 return {...result,unknown:0,roleName:role.name};
}
async function listGroups(db,uid){const rows=[];for(let offset=0;;offset+=500){const {data,error}=await db.from('manager_working_groups').select('id,name,member_ids,group_role_id,updated_at').eq('owner_id',uid).order('name').order('id').range(offset,offset+499);if(error)throw error;rows.push(...(data||[]));if(!data||data.length<500)return rows;}}
async function saveGroup(db,uid,group,rows){const name=String(group.name||'').trim();if(!name||name.length>120)throw Error('Enter a group name (1–120 characters).');const selected=new Set(group.member_ids||[]);const member_ids=(rows||[]).filter(r=>r.isTeam===true&&selected.has(String(r.id))).map(r=>String(r.id));const payload={name,group_role_id:group.group_role_id??null,member_ids:[...new Set(member_ids)],updated_at:new Date().toISOString()};const q=group.id?db.from('manager_working_groups').update(payload).eq('owner_id',uid).eq('id',group.id):db.from('manager_working_groups').insert({...payload,owner_id:uid});const {data,error}=await q.select('id,name,member_ids,group_role_id,updated_at').single();if(error)throw error;return data;}
async function deleteGroup(db,uid,id){const {error}=await db.from('manager_working_groups').delete().eq('owner_id',uid).eq('id',id);if(error)throw error;}
module.exports={members,coverage,coverageForRole,listGroups,saveGroup,deleteGroup};

}};const cache={};function require(name){if(!cache[name]){const module={exports:{}};cache[name]=module;modules[name](module,module.exports,require);}return cache[name].exports;}root.RRTAWorkingGroups={...require('./WorkingGroupsData'),loadTeamDashboard:require('./Phase4DashboardData').loadTeamDashboard,loadTeamGroupWorkspace:require('./Phase4DashboardData').loadTeamGroupWorkspace};})(globalThis);
