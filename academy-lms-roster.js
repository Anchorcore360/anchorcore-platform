(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.RRTALmsRoster=api})(typeof globalThis!=='undefined'?globalThis:this,function(){
 'use strict';
 const rrtName=/^rapid response telecoms( ltd)?$/i;
 function build(people,profiles,relationships,companies){
  const pmap=new Map(profiles.map(p=>[p.id,p])),cmap=new Map(companies.map(c=>[c.id,c])),rel=new Map();
  for(const r of relationships){if(r.active===false)continue;if(!rel.has(r.person_id))rel.set(r.person_id,[]);rel.get(r.person_id).push(r)}
  const roster=[],seen=new Set();
  for(const p of people){
   if(p.status!=='active'||p.learning_matrix_enabled!==true||String(p.person_type||'').toLowerCase()==='external')continue;
   const pf=pmap.get(p.profile_id),rs=rel.get(p.id)||[],cs=[p.default_company_id,pf?.company_id,...rs.map(r=>r.company_id)].map(id=>cmap.get(id)).filter(Boolean);
   const sub=rs.some(r=>r.relationship_type==='rrt_subcontractor')||cs.some(c=>c.is_rrt_subcontractor)||[pf?.organisational_access_role,pf?.portal_access_role].some(v=>/^rrt_subcontractor_/.test(v||''));
   const rrt=rs.some(r=>r.relationship_type==='rrt_direct_staff')||cs.some(c=>c.is_internal_rrt||rrtName.test(c.company_name||''))||rrtName.test(pf?.organisation||'');
   if(!sub&&!rrt)continue;
   const id=pf?.id||'person:'+p.id;if(seen.has(id))continue;seen.add(id);
   const login=!!pf&&pf.account_status==='active'&&!pf.archived_at;
   roster.push({id,person_id:p.id,full_name:p.full_name||pf?.full_name||'',email:pf?.email||'',job_title:p.job_title||'',manager_1_id:pf?.manager_1_id||null,workforce:sub?'Subcontractor':'RRT Employee',company:cs.find(c=>sub?c.is_rrt_subcontractor:c.is_internal_rrt)?.company_name||cs[0]?.company_name||pf?.organisation||'',login});
  }
  return roster.sort((a,b)=>a.full_name.localeCompare(b.full_name));
 }
 function filter(roster,{query='',workforce=''}={}){
  const q=String(query).trim().toLowerCase();return roster.filter(p=>(!workforce||p.workforce===workforce)&&(!q||[p.full_name,p.email,p.job_title,p.company].some(v=>String(v??'').toLowerCase().includes(q))));
 }
 function eligibleIds(roster,ids){const allowed=new Set(roster.filter(p=>p.login).map(p=>p.id));return [...new Set(ids)].filter(id=>allowed.has(id))}
 async function read(db){
  const [people,profiles,relationships,companies]=await Promise.all([
   db.from('people').select('id,profile_id,full_name,job_title,status,person_type,learning_matrix_enabled,default_company_id').eq('status','active').eq('learning_matrix_enabled',true),
   db.from('profiles').select('id,full_name,email,account_status,manager_1_id,company_id,organisation,organisational_access_role,portal_access_role,archived_at').is('archived_at',null),
   db.from('person_relationships').select('person_id,relationship_type,company_id').eq('active',true),
   db.from('external_customers').select('id,company_name,is_rrt_subcontractor,is_internal_rrt')]);
  if([people,profiles,relationships,companies].some(r=>r.error))throw Error('Unable to load LMS learner eligibility.');
  return {profiles:profiles.data||[],roster:build(people.data||[],profiles.data||[],relationships.data||[],companies.data||[])};
 }
 return {build,filter,eligibleIds,read};
});
