/* Shared evidence orientation, stored as an offset from the original document. */
(() => {
'use strict';
const valid=(page,rotation)=>Number.isSafeInteger(page)&&page>=1&&page<=10000&&[0,90,180,270].includes(rotation);
async function read(client,path){
 try{const [rows,role]=await Promise.all([client.from('rrta_document_rotations').select('page,rotation').eq('document_path',path),client.rpc('is_trainer')]);
 return {rotations:rows.error?{}:Object.fromEntries((rows.data||[]).filter(r=>valid(r.page,r.rotation)).map(r=>[r.page,r.rotation])),canSave:!rows.error&&!role.error&&role.data===true};
 }catch{return {rotations:{},canSave:false};}
}
async function save(client,path,page,rotation){
 if(!valid(page,rotation))throw Error('Invalid orientation');
 const {data,error}=await client.from('rrta_document_rotations').upsert({document_path:path,page,rotation},{onConflict:'document_path,page'}).select('rotation').single();
 if(error||data?.rotation!==rotation)throw Error('Orientation could not be saved');
}
window.openAccreditationViewer=async(client,path,title='Accreditation evidence')=>{
 const dialog=document.createElement('dialog');dialog.style.cssText='width:min(1000px,94vw);height:min(850px,90vh);max-width:94vw;max-height:90vh;border:1px solid #c8d0db;border-radius:16px;padding:0;background:#edf1f4;color:#192534;overflow:hidden';
 const layout=document.createElement('div');layout.style.cssText='display:flex;flex-direction:column;height:100%;';
 const toolbar=document.createElement('div');toolbar.style.cssText='display:flex;flex-wrap:wrap;align-items:center;justify-content:center;gap:8px;padding:12px;background:white;border-bottom:1px solid #d0d8e0';
 const heading=document.createElement('strong');heading.textContent=title;heading.style.cssText='flex:1;min-width:150px';toolbar.append(heading);
 const btn=(label,handler)=>{const b=document.createElement('button');b.type='button';b.textContent=label;b.style.cssText='padding:9px 13px;border:1px solid #bdc7d2;border-radius:8px;background:white;color:#192534;font-weight:600;cursor:pointer';b.onclick=handler;toolbar.append(b);return b;};
 let page=1,count=1,zoom=1,saved={},draft={},canSave=false,busy=true,saving=false,closed=false,pdf,image,objectUrl,abort=new AbortController();
 const angle=()=>draft[page]??saved[page]??0;
 const prev=btn('‹',()=>{if(!busy&&!saving&&page>1){page--;render();}}),indicator=document.createElement('span');toolbar.append(indicator);
 const next=btn('›',()=>{if(!busy&&!saving&&page<count){page++;render();}});
 const minus=btn('−',()=>{if(!busy){zoom=Math.max(.6,zoom-.25);render();}}),plus=btn('+',()=>{if(!busy){zoom=Math.min(3,zoom+.25);render();}});
 const rotate=btn('↻ Rotate',()=>{if(!busy&&!saving){draft[page]=(angle()+90)%360;status.textContent='';render();}});
 const fit=btn('Fit',()=>{if(!busy){zoom=1;render();}});
 const saveButton=btn('Save rotation',async()=>{if(!canSave||busy||saving||canvas.hidden||angle()===(saved[page]??0))return;const n=page,a=angle();saving=true;controls();try{await save(client,path,n,a);saved[n]=a;status.textContent='Orientation saved';}catch{status.textContent='Not saved. Try again.';}finally{saving=false;controls();}});
 saveButton.style.background='#af1930';saveButton.style.color='white';
 btn('Close',()=>dialog.close()); const status=document.createElement('div');status.setAttribute('role','status');status.style.cssText='text-align:center;padding:6px;background:white';status.textContent='Loading evidence…';
 const paper=document.createElement('div');paper.style.cssText='flex:1;overflow:auto;padding:16px;text-align:center';const canvas=document.createElement('canvas');canvas.style.cssText='display:block;margin:auto;background:white;box-shadow:0 4px 18px #0002';canvas.hidden=true;paper.append(canvas);layout.append(toolbar,status,paper);dialog.append(layout);document.body.append(dialog);dialog.showModal();
 const controls=()=>{indicator.textContent=page+' / '+count;prev.disabled=busy||saving||page<=1;next.disabled=busy||saving||page>=count;[minus,plus,fit].forEach(b=>b.disabled=busy);rotate.disabled=busy||saving;saveButton.hidden=!canSave;saveButton.disabled=busy||saving||canvas.hidden||angle()===(saved[page]??0);saveButton.textContent=saving?'Saving…':'Save rotation';};
 async function render(){if(closed||(!pdf&&!image))return;busy=true;controls();try{
  const ctx=canvas.getContext('2d'),w=Math.max(100,paper.clientWidth-32),h=Math.max(100,paper.clientHeight-32);
  if(pdf){const p=await pdf.getPage(page),rotation=((p.rotate||0)+angle())%360,base=p.getViewport({scale:1,rotation}),scale=Math.min(3,w/base.width,h/base.height)*zoom,view=p.getViewport({scale,rotation});if(view.width*view.height>12000000)throw Error('Page too large');canvas.width=Math.ceil(view.width);canvas.height=Math.ceil(view.height);await p.render({canvasContext:ctx,viewport:view}).promise;}
  else{const side=angle()%180!==0,nw=image.naturalWidth,nh=image.naturalHeight,scale=Math.min(w/(side?nh:nw),h/(side?nw:nh))*zoom;canvas.width=Math.max(1,Math.ceil((side?nh:nw)*scale));canvas.height=Math.max(1,Math.ceil((side?nw:nh)*scale));if(canvas.width*canvas.height>12000000)throw Error('Page too large');ctx.translate(canvas.width/2,canvas.height/2);ctx.rotate(angle()*Math.PI/180);ctx.drawImage(image,-nw*scale/2,-nh*scale/2,nw*scale,nh*scale);}
  canvas.hidden=false;
 }catch{canvas.hidden=true;status.textContent='Page could not be previewed.';}finally{busy=false;controls();}}
 dialog.addEventListener('close',()=>{closed=true;abort.abort();pdf?.destroy();if(objectUrl)URL.revokeObjectURL(objectUrl);dialog.remove();},{once:true});
 controls();
 try{
  const [orientation,signed]=await Promise.all([read(client,path),client.storage.from('learner-documents').createSignedUrl(path,300)]);
  if(closed)return;saved=orientation.rotations;canSave=orientation.canSave;if(signed.error||!signed.data?.signedUrl)throw Error('File unavailable');
  const response=await fetch(signed.data.signedUrl,{signal:abort.signal});if(!response.ok||Number(response.headers.get('content-length'))>12*1024*1024)throw Error('File unavailable');
  const bytes=new Uint8Array(await response.arrayBuffer());if(closed)return;if(bytes.length>12*1024*1024)throw Error('File too large');
  const head=String.fromCharCode(...bytes.slice(0,12));
  if(head.startsWith('%PDF-')){const lib=await import('https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.mjs');if(closed)return;lib.GlobalWorkerOptions.workerSrc='https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.worker.mjs';const loading=lib.getDocument({data:bytes,isEvalSupported:false,enableXfa:false,useWasm:false,stopAtErrors:true});pdf=await loading.promise;if(closed){pdf.destroy();return;}count=pdf.numPages;}
  else{const mime=bytes[0]===255&&bytes[1]===216?'image/jpeg':bytes[0]===137&&head.slice(1,4)==='PNG'?'image/png':head.startsWith('RIFF')&&head.slice(8,12)==='WEBP'?'image/webp':null;if(!mime)throw Error('Unsupported file');objectUrl=URL.createObjectURL(new Blob([bytes],{type:mime}));image=new Image();image.src=objectUrl;await image.decode();}
  if(closed)return;status.textContent='';await render();
 }catch{if(!closed){busy=false;canSave=false;controls();status.textContent='Preview unavailable. Download the original from the accreditation record.';}}
};
})();
