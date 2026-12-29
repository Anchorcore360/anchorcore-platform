(()=>{'use strict';
const SCHEMES=Object.freeze([['smart','Smart Awards'],['npors','NPORS'],['eusr','EUSR'],['ipaf','IPAF'],['openreach','Openreach']]);
const BUCKET='qualification-scheme-logos';
const MAX_BYTES=2097152;
function logoMime(bytes){const b=new Uint8Array(bytes);if(b.length>MAX_BYTES||b.length<12)throw Error('Choose a PNG, JPEG or WebP image up to 2 MB.');if([137,80,78,71,13,10,26,10].every((v,i)=>b[i]===v))return 'image/png';if(b[0]===255&&b[1]===216&&b[2]===255)return 'image/jpeg';if(String.fromCharCode(...b.slice(0,4))==='RIFF'&&String.fromCharCode(...b.slice(8,12))==='WEBP')return 'image/webp';throw Error('Choose a PNG, JPEG or WebP image.');}
async function loadSchemeLogos(client){const bucket=client.storage.from(BUCKET),{data,error}=await bucket.list('',{limit:20});if(error)throw error;const keys=SCHEMES.map(([k])=>k).filter(k=>(data||[]).some(x=>x.name===k));if(!keys.length)return {};const signed=await bucket.createSignedUrls(keys,600);if(signed.error)throw signed.error;return Object.fromEntries((signed.data||[]).filter(x=>x.signedUrl&&keys.includes(x.path)).map(x=>[x.path,x.signedUrl]));}
async function uploadSchemeLogo(client,key,bytes){if(!SCHEMES.some(([k])=>k===key))throw Error('Unknown scheme');const contentType=logoMime(bytes);const {error}=await client.storage.from(BUCKET).upload(key,bytes,{upsert:true,contentType,cacheControl:'0'});if(error)throw error;}
async function resetSchemeLogo(client,key){if(!SCHEMES.some(([k])=>k===key))throw Error('Unknown scheme');const {error}=await client.storage.from(BUCKET).remove([key]);if(error)throw error;}
// Scheme identification only; never implies RRTA issues or endorses the qualification.
const identities={
 smart:{label:'Smart Awards',short:'SA',color:'#9b263c',bg:'#fbe9ed',icon:'award'},
 street:{label:'NRSWA / street works',short:'NRSWA',color:'#735308',bg:'#fff1cf',icon:'road'},
 npors:{label:'NPORS',short:'NPORS',color:'#18567e',bg:'#e6f1fa',icon:'hardhat'},
 eusr:{label:'EUSR',short:'EUSR',color:'#493e8c',bg:'#ece8fa',icon:'bolt'},
 ipaf:{label:'IPAF',short:'IPAF',color:'#1e5a4d',bg:'#e1f3ed',icon:'lift'},
 openreach:{label:'Openreach',short:'OR',color:'#345886',bg:'#e7eef8',icon:'network'}
};
function awardIdentity(item){
 const name=String(item?.accreditation_name||''),body=String(item?.awarding_body||'');
 const all=body+' '+name;
 if(/\b(?:NRSWA|SWQR|street works)\b/i.test(all))return identities.street;
 if(/\bNPORS\b/i.test(all))return identities.npors;
 if(/\bEUSR\b/i.test(all))return identities.eusr;
 if(/\bIPAF\b/i.test(all))return identities.ipaf;
 if(/\bOpenreach\b/i.test(all))return identities.openreach;
 if(/\bSmart\s*Awards\b/i.test(all)||(!body.trim()&&/^\s*SA\s*\d{3}[A-Z]?\b/i.test(name)))return identities.smart;
 return null;
}

// Do not attach third-party artwork to ambiguous records. Street works always uses the neutral road icon.
function awardLogoKey(item){
 const name=String(item?.accreditation_name||''),body=String(item?.awarding_body||'');
 const all=body+' '+name;
 if(/\b(?:NRSWA|SWQR|street works)\b/i.test(all))return null;
 const known=[['smart',/\bSmart\s*Awards\b/i],['npors',/\bNPORS\b/i],['eusr',/\bEUSR\b/i],['ipaf',/\bIPAF\b/i],['openreach',/\bOpenreach\b/i]];
 const matches=known.filter(([,re])=>re.test(all)).map(([k])=>k);
 if(matches.length>1)return null;
 if(matches.length===1)return matches[0];
 if(!body.trim()&&/^\s*SA\s*\d{3}[A-Z]?\b/i.test(name))return 'smart';
 return null;
}

window.RRTASchemeLogos={SCHEMES,MAX_BYTES,load:loadSchemeLogos,key:awardLogoKey,upload:uploadSchemeLogo,reset:resetSchemeLogo,defaults:window.RRTA_DEFAULT_AWARD_LOGOS||{}};
})();