import {randomUUID} from 'node:crypto';
const DB='https://qgbpotjqggeodxqcwkgj.supabase.co',PUBLIC='sb_publishable_J1yPM1Hi7INCX2m7rp3PdA_JdQ46FRS';
const suppliers=new Set(['supabase','netlify','github','expo','apple','microsoft365','chatgpt','openai','resend','protrainings','staffology','other']);
const max=3*1024*1024, idPattern=/^\d{13}-[a-f0-9-]{36}$/;
const json=(body,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','X-Robots-Tag':'noindex,nofollow','Referrer-Policy':'no-referrer'}});
export function makeInvoiceHandler({fetcher=fetch,getStore,now=()=>new Date()}){
  return async req=>{
    const url=new URL(req.url),auth=req.headers.get('authorization'),origin=req.headers.get('origin');
    if(url.hostname!=='rrtalearningplatform.netlify.app'||(origin&&origin!==url.origin))return json({error:'Production access only.'},403);
    if(!['GET','POST'].includes(req.method))return json({error:'Method not allowed.'},405);
    if(!auth||!/^Bearer [A-Za-z0-9._-]{20,8192}$/.test(auth))return json({error:'Administrator authentication required.'},401);
    try{
      // Full administrator assurance, not the mobile read-only development exemption.
      const check=await fetcher(DB+'/rest/v1/rpc/rrta_control_system_health',{method:'POST',headers:{apikey:PUBLIC,Authorization:auth,'Content-Type':'application/json'},body:'{}',redirect:'error',signal:AbortSignal.timeout(7000)});
      if(check.status===401||check.status===403)return json({error:'Verified administrator access required for invoices.'},403);
      if(!check.ok|| (await check.json())?.database!=='Responding')return json({error:'Administrator verification unavailable.'},503);
    }catch{return json({error:'Administrator verification unavailable.'},503);}
    try{
      const store=getStore();
      if(req.method==='GET'){
        const id=url.searchParams.get('id');
        if(id!==null){
          if(!idPattern.test(id))return json({error:'Invalid invoice reference.'},400);
          const item=await store.getWithMetadata('invoice/'+id,{type:'arrayBuffer'});
          if(!item)return json({error:'Invoice not found.'},404);
          return json({file:Buffer.from(item.data).toString('base64'),name:item.metadata.name});
        }
        const {blobs}=await store.list({prefix:'invoice/'});
        const keys=blobs.filter(x=>idPattern.test(x.key.slice(8))).sort((a,b)=>b.key.localeCompare(a.key)).slice(0,100);
        const records=await Promise.all(keys.map(async x=>{const m=await store.getMetadata(x.key);return m?{id:x.key.slice(8),...m.metadata}:null;}));
        return json({records:records.filter(Boolean),total:blobs.length});
      }
      if(Number(req.headers.get('content-length')||0)>max*4/3+4096)return json({error:'File too large. Maximum 3 MB.'},413);
      // Bound body before parsing, including clients without Content-Length.
      const reader=req.body?.getReader();if(!reader)return json({error:'Missing invoice.'},400);
      const chunks=[];let length=0;
      while(true){const {done,value}=await reader.read();if(done)break;length+=value.byteLength;if(length>max*4/3+4096){await reader.cancel();return json({error:'File too large. Maximum 3 MB.'},413);}chunks.push(Buffer.from(value));}
      let input;try{input=JSON.parse(Buffer.concat(chunks).toString('utf8'));}catch{return json({error:'Invalid invoice.'},400);}
      const {name,supplier,date,file}=input||{};
      if(!suppliers.has(supplier)||typeof date!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(date)||!Number.isFinite(Date.parse(date))||new Date(date).toISOString().slice(0,10)!==date||typeof name!=='string'||name.length>140||!/^[_a-zA-Z0-9][a-zA-Z0-9 ._()-]*\.pdf$/i.test(name)||typeof file!=='string'||!(/^[A-Za-z0-9+/]+={0,2}$/).test(file))return json({error:'Choose a supplier, valid invoice date and PDF with a simple filename.'},400);
      const bytes=Buffer.from(file,'base64');
      if(bytes.length>max||bytes.length<8||bytes.subarray(0,5).toString()!=='%PDF-')return json({error:'Upload a valid PDF, maximum 3 MB.'},400);
      const instant=now(),id=String(instant.getTime())+'-'+randomUUID();
      const meta={name,supplier,date,uploadedAt:instant.toISOString(),size:bytes.length};
      const saved=await store.set('invoice/'+id,new Blob([bytes]),{metadata:meta,onlyIfNew:true});
      if(!saved.modified)return json({error:'Could not save invoice.'},503);
      return json({id,...meta},201);
    }catch{return json({error:'Invoice storage unavailable. Please try again.'},503);}
  };
}
