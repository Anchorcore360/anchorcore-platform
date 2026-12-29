(()=>{'use strict';
const MESSAGE_LIMIT=2000;
function normalizeMessage(value){const s=String(value||'').trim();if(!s||s.length>MESSAGE_LIMIT)throw Error('Enter a message of 1–2000 characters.');return s;}
function data(result){if(result.error)throw result.error;return result.data;}
async function unreadMessages(client,uid,academy=false){let q=client.from('academy_messages').select('id',{count:'exact',head:true}).eq('sender_role',academy?'worker':'academy').is('read_at',null);q=academy?q.neq('owner_id',uid):q.eq('owner_id',uid);const r=await q;if(r.error)throw r.error;return r.count||0;}
async function listThreads(client,uid,limit=100){return data(await client.from('academy_message_threads').select('*').neq('owner_id',uid).order('created_at',{ascending:false}).limit(limit))||[];}
async function listMessages(client,owner,limit=60){return (data(await client.from('academy_messages').select('id,body,owner_id,owner_name,sender_name,sender_role,created_at,read_at').eq('owner_id',owner).order('created_at',{ascending:false}).order('id',{ascending:false}).limit(limit))||[]).reverse();}
async function sendMessage(client,owner,body){data(await client.from('academy_messages').insert({owner_id:owner,body:normalizeMessage(body)}));}
async function readMessages(client,owner,items,academy){const ids=items.filter(x=>x.owner_id===owner&&!x.read_at&&x.sender_role===(academy?'worker':'academy')).map(x=>x.id);if(ids.length)data(await client.from('academy_messages').update({read_at:new Date().toISOString()}).eq('owner_id',owner).in('id',ids).is('read_at',null));}
function messageDate(v){return new Date(v).toLocaleString('en-GB',{timeZone:'Europe/London',day:'numeric',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit'});}

window.RRTAMessages={normalizeMessage,unreadMessages,listThreads,listMessages,sendMessage,readMessages,messageDate};})();