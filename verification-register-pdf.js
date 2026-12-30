/* RRTA printable accreditation register. No third-party JavaScript or external asset requests. */
(function(root){
 'use strict';
 const W=595,H=842,M=30,RIGHT=565;
 const color={ink:'0.12 0.15 0.19',muted:'0.36 0.40 0.45',red:'0.66 0.08 0.19',valid:'0.05 0.43 0.23',expiring:'0.55 0.29 0.02',expired:'0.65 0.08 0.16'};
 const clean=v=>String(v??'').replace(/[\u2018\u2019]/g,"'").replace(/[\u201c\u201d]/g,'"').replace(/[\u2013\u2014]/g,'-').replace(/\s+/g,' ').trim();
 // Standard PDF Helvetica with WinAnsi encoding; escape literals and all non-ASCII bytes.
 function literal(v){return '('+Array.from(clean(v)).map(c=>{let n=c.charCodeAt(0);if(n>255){c=c.normalize('NFKD').replace(/[\u0300-\u036f]/g,'').replace(/[^\x20-\x7e]/g,'')||'?';n=c.charCodeAt(0);}if(n>126)return '\\'+n.toString(8).padStart(3,'0');return c.replace(/[\\()]/g,'\\$&');}).join('')+')';}
 function lines(v,width){const words=clean(v).split(' '),out=[];let line='';for(const word of words){if(word.length>width){if(line){out.push(line);line='';}for(let i=0;i<word.length;i+=width){const part=word.slice(i,i+width);if(part.length===width)out.push(part);else line=part;}continue;}if(line&&(line.length+1+word.length>width)){out.push(line);line=word;}else line+=(line?' ':'')+word;}if(line)out.push(line);return out.length?out:['-'];}
 function jpegImage(data,maxWidth=190,maxHeight=75){
   if(!data||typeof Image==='undefined')return Promise.resolve(null);
   return new Promise(resolve=>{const img=new Image();const timer=setTimeout(()=>resolve(null),3000);img.onload=()=>{clearTimeout(timer);try{const scale=Math.min(1,maxWidth/img.naturalWidth,maxHeight/img.naturalHeight),canvas=document.createElement('canvas');canvas.width=Math.max(1,Math.round(img.naturalWidth*scale));canvas.height=Math.max(1,Math.round(img.naturalHeight*scale));const ctx=canvas.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(img,0,0,canvas.width,canvas.height);const b64=canvas.toDataURL('image/jpeg',.88).split(',')[1];const binary=atob(b64);let hex='';for(let i=0;i<binary.length;i++)hex+=binary.charCodeAt(i).toString(16).padStart(2,'0');resolve({width:canvas.width,height:canvas.height,hex});}catch(_){resolve(null);}};img.onerror=()=>{clearTimeout(timer);resolve(null);};img.src=data;});
 }
 function makePdf(report,images={}){
   const objs=[null];const reserve=()=>{objs.push('');return objs.length-1;};const set=(id,value)=>{objs[id]=value;};const add=value=>{const id=reserve();set(id,value);return id;};
   const catalog=reserve(),pageTree=reserve(),font=add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>'),bold=add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');
   const imageRefs={};Object.entries(images).forEach(([k,img],i)=>{if(!img||!img.hex)return;const encoded=img.hex+'>';imageRefs[k]={...img,name:'Im'+i,id:add('<< /Type /XObject /Subtype /Image /Width '+img.width+' /Height '+img.height+' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter [/ASCIIHexDecode /DCTDecode] /Length '+encoded.length+' >>\nstream\n'+encoded+'\nendstream')};});
   const pages=[];let page,top;const number=n=>Number(n.toFixed(2));
   function text(x,y,value,size=9,weight=false,ink=color.ink){page.commands.push('BT /'+(weight?'F2':'F1')+' '+size+' Tf '+ink+' rg 1 0 0 1 '+number(x)+' '+number(H-y)+' Tm '+literal(value)+' Tj ET');}
   function rectangle(x,y,w,h,fill){page.commands.push(fill+' rg '+number(x)+' '+number(H-y-h)+' '+number(w)+' '+number(h)+' re f');}
   function rule(y){page.commands.push('0.84 0.86 0.88 RG 0.5 w '+M+' '+number(H-y)+' m '+RIGHT+' '+number(H-y)+' l S');}
   function link(x,y,w,h,url){if(typeof url!=='string'||!/^https:\/\//.test(url))return;const id=add('<< /Type /Annot /Subtype /Link /Rect ['+[x,H-y-h,x+w,H-y].map(number).join(' ')+'] /Border [0 0 0] /A << /S /URI /URI '+literal(url)+' >> >>');page.links.push(id);}
   function image(k,x,y,w,h){const img=imageRefs[k];if(!img)return false;const scale=Math.min(w/img.width,h/img.height),a=img.width*scale,b=img.height*scale;page.commands.push('q '+number(a)+' 0 0 '+number(b)+' '+number(x+(w-a)/2)+' '+number(H-y-(h+b)/2)+' cm /'+img.name+' Do Q');return true;}
   function newPage(){
     page={commands:[],links:[]};pages.push(page);rectangle(0,0,W,7,color.red);
     if(!image('brand',M,19,115,38)){text(M,34,'RAPID RESPONSE',13,true,color.red);text(M,46,'TRAINING ACADEMY',8,true,color.muted);}
     text(178,31,'ACCREDITATION REGISTER',15,true);text(178,45,'Rapid Response | Workforce verification',9,false,color.muted);rule(60);
     const nameLines=lines(report.name,62),employerLines=lines(report.employer,83);
     let lineY=77;for(const value of nameLines){text(M,lineY,value,12,true);lineY+=14;}
     for(const value of employerLines){text(M,lineY,value,9,false,color.muted);lineY+=11;}
     if(report.employee||report.companyStatus){text(M,lineY,[report.employee?'Employee: '+report.employee:'',report.companyStatus?'Company status: '+report.companyStatus:''].filter(Boolean).join(' | '),8,false,color.muted);lineY+=11;}
     text(M,lineY,'Checked: '+report.checked+' | '+report.rows.length+' accreditation records',8,false,color.muted);lineY+=14;
     text(M,lineY,report.filterLabel||'Open current online verification record',9,true,color.red);link(M,lineY-11,220,15,report.filterUrl||report.qrUrl);if(report.downloadUrl){text(455,lineY,'Download PDF',9,true,color.red);link(451,lineY-11,95,15,report.downloadUrl);}lineY+=12;
     rectangle(M,lineY,RIGHT-M,22,'0.94 0.94 0.95');
     text(M+6,lineY+14,'QUALIFICATION / AWARDING BODY',8,true,color.ink);
     text(285,lineY+14,'ISSUED',8,true,color.ink);text(352,lineY+14,'EXPIRES',8,true,color.ink);text(419,lineY+14,'STATUS',8,true,color.ink);text(490,lineY+14,'EVIDENCE',8,true,color.ink);
     top=lineY+22;
   }
   newPage();let stripe=0;
   for(const row of report.rows){
     const title=lines(row.title,35),body=lines(row.body,40),height=Math.max(36,title.length*11+body.length*9+11);
     if(top+height>790)newPage();
     if(stripe++%2===1)rectangle(M,top,RIGHT-M,height,'0.96 0.97 0.98');
     const logo=image(row.logo,M+4,top+5,31,26),x=logo?M+39:M+6;let y=top+11;
     for(const line of title){text(x,y,line,9,true);y+=11;}
     for(const line of body){text(x,y,line,7.5,false,color.muted);y+=9;}
     text(285,top+15,row.issued,8);text(352,top+15,row.expires,8);
     const statusInk=color[String(row.status||'').toLowerCase()]||color.muted;text(419,top+15,row.status,8,true,statusInk);
     if(row.url){text(490,top+15,'View',9,true,color.red);link(485,top+2,78,30,row.url);}else{text(490,top+15,'Unavailable',8,false,color.muted);}
     top+=height;rule(top);
   }
   if(!report.rows.length)text(M+6,top+20,'No accreditation records found.',9,false,color.muted);
   const pageIds=[];
   pages.forEach((p,i)=>{page=p;rule(803);text(M,817,'Snapshot at time shown. Reopen the QR link to check current status.',7.5,false,color.muted);text(M,829,'Confidential - QR links permit certificate access while the record remains active.',7.5,false,color.muted);text(515,829,(i+1)+' / '+pages.length,7.5,false,color.muted);
     const stream=p.commands.join('\n');const content=add('<< /Length '+stream.length+' >>\nstream\n'+stream+'\nendstream');
     const xobjects=Object.values(imageRefs).map(img=>'/'+img.name+' '+img.id+' 0 R').join(' ');
     pageIds.push(add('<< /Type /Page /Parent '+pageTree+' 0 R /MediaBox [0 0 '+W+' '+H+'] /Resources << /Font << /F1 '+font+' 0 R /F2 '+bold+' 0 R >> /XObject << '+xobjects+' >> >> /Contents '+content+' 0 R /Annots ['+p.links.map(id=>id+' 0 R').join(' ')+'] >>'));
   });
   set(catalog,'<< /Type /Catalog /Pages '+pageTree+' 0 R >>');set(pageTree,'<< /Type /Pages /Count '+pageIds.length+' /Kids ['+pageIds.map(id=>id+' 0 R').join(' ')+'] >>');
   let pdf='%PDF-1.4\n',offsets=[0];for(let i=1;i<objs.length;i++){offsets.push(pdf.length);pdf+=i+' 0 obj\n'+objs[i]+'\nendobj\n';}
   const xref=pdf.length;pdf+='xref\n0 '+objs.length+'\n0000000000 65535 f \n';for(let i=1;i<offsets.length;i++)pdf+=String(offsets[i]).padStart(10,'0')+' 00000 n \n';pdf+='trailer\n<< /Size '+objs.length+' /Root '+catalog+' 0 R >>\nstartxref\n'+xref+'\n%%EOF\n';
   return new TextEncoder().encode(pdf);
 }
 async function download(report,brand,logos){
   const keys=[...new Set(report.rows.map(r=>r.logo).filter(Boolean))];const pairs=await Promise.all([['brand',brand],...keys.map(k=>[k,logos[k]])].map(async([key,src])=>[key,await jpegImage(src,key==='brand'?230:65,key==='brand'?105:65)]));
   const bytes=makePdf(report,Object.fromEntries(pairs));const url=URL.createObjectURL(new Blob([bytes],{type:'application/pdf'}));const a=document.createElement('a');a.href=url;a.download=(String(report.name).replace(/[^a-z0-9]+/gi,'_')||'RRTA')+'_accreditation_register.pdf';document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);
 }
 const api={makePdf,download};if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.RRTARegisterPdf=api;
})(typeof window!=='undefined'?window:this);
