(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.RRTAPilotTracker=api})(typeof globalThis!=='undefined'?globalThis:this,function(){
 'use strict';
 function status(row){
   if(row.certificate)return row.passed?'stored':'review';
   if(row.passed)return 'awaiting';
   if(row.status==='failed')return 'failed';
   return 'pending';
 }
 function mapping(row,course){
   if(!row.certificate)return 'not_applicable';
   return course?.mapping?.state||'not_prepared';
 }
 function records(data){
   const courses=new Map((data.courses||[]).map(c=>[c.id,c]));
   const people=new Map((data.operatives||[]).map(p=>[p.id,p.name]));
   return [...(data.assignments||[]),...(data.previous||[])].map(row=>{
     const course=courses.get(row.package);
     return {...row,courseTitle:course?.original_title||course?.title||row.course,learner:people.get(row.operative)||row.learner_id,courseInfo:course,trackingStatus:status(row),mappingStatus:mapping(row,course)};
   });
 }
 function filter(rows,{query='',course='',status:state='',mapping:map=''}={}){
   const term=String(query).trim().toLowerCase();
   return rows.filter(r=>(!course||r.package===course)&&(!state||r.trackingStatus===state)&&(!map||r.mappingStatus===map)&&(!term||[r.learner,r.learner_id,r.courseTitle,r.certificate?.number].some(v=>String(v??'').toLowerCase().includes(term))));
 }
 function date(value){const m=/^(\d{4})-(\d{2})-(\d{2})$/.exec(value||'');return m?m[3]+'/'+m[2]+'/'+m[1]:'—'}
 function view(params){return params.get('view')==='assign'||(!params.has('view')&&params.has('course'))?'assign':'tracker'}
 function filterCourses(courses,query=''){const q=String(query).trim().toLowerCase();return (courses||[]).filter(c=>!q||[c.title,c.supplier].some(v=>String(v??'').toLowerCase().includes(q)))}
 function courseLearners(data,courseId){const assigned=new Map((data.assignments||[]).filter(a=>a.package===courseId).map(a=>[a.operative,a]));return (data.operatives||[]).map(p=>({...p,assignment:assigned.get(p.id)||null}))}
 return {status,mapping,records,filter,date,view,filterCourses,courseLearners};
});
