import {test} from 'node:test';
import assert from 'node:assert/strict';
import {makeOperationsHandler} from '../netlify/lib/control/operations.mjs';
const url='https://rrtalearningplatform.netlify.app/api/control-operations', auth='Bearer '+ 'a'.repeat(30);
test('anonymous and ordinary users cannot access monitoring store',async()=>{
 let reads=0;
 const h=makeOperationsHandler({getStore:()=>{reads++;},fetcher:async()=>Response.json(false)});
 assert.equal((await h(new Request(url))).status,401);
 assert.equal((await h(new Request(url,{headers:{Authorization:auth}}))).status,403);
 assert.equal(reads,0);
});
test('verified requests get only aggregate counts and no-cache history',async()=>{
 const h=makeOperationsHandler({getStore:()=>({get:async()=>null}),fetcher:async(u)=>u.endsWith('read_ready')?Response.json(true):Response.json({accounts:18,database:'OK',email:'private@example.com',signed_in_30d:1})});
 const r=await h(new Request(url,{headers:{Authorization:auth}}));assert.equal(r.status,200);assert.equal(r.headers.get('Cache-Control'),'no-store');
 const d=await r.json();assert.equal(d.monitor.status,'Pending');assert.equal(d.usage.accounts,18);assert.equal(d.usage.signed_in_30d,1);assert.equal(d.health.database,'OK');assert.doesNotMatch(JSON.stringify(d),/private@example/);
});
