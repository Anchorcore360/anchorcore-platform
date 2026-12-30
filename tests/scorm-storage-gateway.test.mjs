import test from 'node:test';
import assert from 'node:assert/strict';
import { gateway, tokenDigest } from '../supabase/functions/rrta-scorm-storage/gateway.mjs';
import { learnerPersistence } from '../netlify/lib/scorm/learner-persistence.mjs';
import { internalCourseStorage } from '../netlify/lib/scorm/internal-course.mjs';
const token='rrta_scorm_'+'a'.repeat(64),id='a1111111-1111-4111-8111-111111111111';
const root='https://database.example';
function req(body,t=token){return new Request(root+'/functions/v1/rrta-scorm-storage',{method:'POST',headers:{'x-rrta-storage-token':t,'content-type':'application/json'},body:JSON.stringify(body)});}
test('gateway credential is scoped to exact SCORM operations; rejects invalid and general access',async()=>{
 const calls=[];const run=gateway({expectedHash:await tokenDigest(token),supabaseUrl:root,serviceKey:'sb_secret_test',fetchImpl:async(url,o)=>{calls.push({url:String(url),o});return new Response('[]',{status:200});}});
 const good={resource:'rrta_scorm_publications',method:'GET',params:{select:'*',course_id:'eq.'+id,enabled:'eq.true',limit:'2'},body:null,prefer:null};
 assert.equal((await run(req(good,'rrta_scorm_'+'b'.repeat(64)))).status,401);
 assert.equal((await run(req({...good,resource:'profiles'}))).status,403);
 assert.equal((await run(req({...good,params:{...good.params,limit:'1000'}}))).status,403);
 assert.equal((await run(req(good))).status,200);assert.equal(calls.length,1);assert.equal(calls[0].o.headers.apikey,'sb_secret_test');assert.equal(calls[0].o.headers['x-rrta-storage-token'],undefined);
});
test('Netlify persistence uses scoped gateway request without forwarding database admin key',async()=>{
 const calls=[];const run=gateway({expectedHash:await tokenDigest(token),supabaseUrl:root,serviceKey:'sb_secret_test',fetchImpl:async(url,o)=>{calls.push(String(url));return new Response('[]',{status:200});}});
 const fetchImpl=(url,opts)=>run(new Request(url,opts));
 const state=learnerPersistence({supabaseUrl:root,secretKey:token,lookupGovernance:async()=>null,fetchImpl});
 assert.equal(await state.store.load(id),null);
 assert.equal(await state.publications.getActive(id),null);
 const internal=internalCourseStorage({supabaseUrl:root,secretKey:token,fetchImpl});
 assert.deepEqual(await internal.usage(),[]);
 assert.equal(calls.length,3);
 assert.ok(calls[2].endsWith('/rest/v1/rpc/rrta_scorm_internal_usage'));
});
