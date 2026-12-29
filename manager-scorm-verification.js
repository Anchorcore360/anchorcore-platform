// Optional verified learning panel. Existing compliance requirements remain unchanged.
(function(){
 const panel=document.getElementById('verifiedScormPanel'),list=document.getElementById('verifiedScormList'),more=document.getElementById('verifiedScormMore');
 if(!panel||!list||!more)return;
 const memberId=new URLSearchParams(location.search).get('id');
 if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(memberId||''))return;
 let offset=0,loading=false,shown=0;
 async function load(){
  if(loading||offset===null)return;loading=true;more.disabled=true;
  try{
   const {data:{session}}=await db.auth.getSession();
   if(!session?.access_token)return;
   const r=await fetch('/api/scorm/learner/manager-report',{method:'POST',headers:{Authorization:'Bearer '+session.access_token,'Content-Type':'application/json'},cache:'no-store',redirect:'error',body:JSON.stringify({member_id:memberId,offset})});
   // Feature is currently disabled in the live system. Do not imply zero courses.
   if(!r.ok){if(!panel.hidden)throw Error();return;}
   const result=await r.json();
   if(result.member_id!==memberId||!Array.isArray(result.courses))throw Error();
   panel.hidden=false;
   for(const course of result.courses){
    const row=document.createElement('div');row.className='empty';row.style.textAlign='left';
    const title=document.createElement('strong');title.textContent=course.title;
    const detail=document.createElement('div');
    detail.textContent=course.verified?'Verified completion'+(course.score!=null?' · '+course.score+'%':'')+(course.certificate_status==='issued'?' · Certificate recorded':' · Certificate pending'):'No verified completion';
    row.append(title,detail);list.append(row);shown++;
   }
   offset=result.next_offset;
   more.hidden=offset===null;
   if(!shown&&offset===null)list.textContent='No active SCORM assignments found.';
  }catch(_){if(!panel.hidden){more.hidden=false;more.textContent='Retry loading';}}
  finally{loading=false;more.disabled=false;}
 }
 more.onclick=load;
 load();
})();
