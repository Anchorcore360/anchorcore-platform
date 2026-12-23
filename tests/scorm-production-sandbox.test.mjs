import test from 'node:test';
import assert from 'node:assert/strict';
import { productionPair, guardContentSandbox } from '../netlify/lib/scorm/production-sandbox.mjs';
import { pilotHandler } from '../netlify/lib/scorm/handlers.mjs';
const env={ CONTEXT:'production', SITE_NAME:'rrtalearningplatform', DEPLOY_ID:'a'.repeat(24), DEPLOY_URL:'https://'+'a'.repeat(24)+'--rrtalearningplatform.netlify.app' };
const pair=productionPair(env);
test('production isolation only activates on a verified unique deploy origin',()=>{
 assert.equal(pair.appOrigin,'https://rrtalearningplatform.netlify.app');
 assert.equal(pair.sandboxOrigin,env.DEPLOY_URL);
 assert.equal(productionPair({...env,CONTEXT:'deploy-preview'}),null);
 assert.throws(()=>productionPair({...env,DEPLOY_URL:pair.appOrigin}));
 assert.throws(()=>productionPair({...env,SITE_NAME:'other'}));
});
test('content host denies login, static files, admin APIs and invalid content methods',async()=>{
 let called=0;const ctx={next:async()=>{called++;throw Error('unexpected')}};
 for(const [path,method] of [['/','GET'],['/portal.html','HEAD'],['/academy-online-learning.html','GET'],['/api/scorm/manage/suppliers','GET'],['/api/scorm/pilot/session','POST'],['/.netlify/functions/scorm-pilot','GET'],['/api/scorm/pilot/content/bad/index.htm','GET'],['/api/scorm/pilot/content/'+'T'.repeat(43)+'/index.htm','POST']]){
  const res=await guardContentSandbox(new Request(pair.sandboxOrigin+path,{method}),ctx,pair);
  assert.equal(res.status,404,path);assert.equal(res.headers.get('x-rrta-sandbox-guard'),'rrta-content-only-v1');assert.equal(res.headers.get('access-control-allow-origin'),pair.appOrigin);
 }
 assert.equal(called,0);assert.equal(await guardContentSandbox(new Request(pair.appOrigin+'/portal.html'),ctx,pair),undefined);
});
test('content guard strips credentials and response cookies, refuses redirects',async()=>{
 const url=pair.sandboxOrigin+'/api/scorm/pilot/content/'+'T'.repeat(43)+'/index.htm';
 const req=new Request(url,{headers:{Cookie:'session=secret',Authorization:'Bearer test'}});
 const res=await guardContentSandbox(req,{next:async r=>{assert.equal(r.headers.get('cookie'),null);assert.equal(r.headers.get('authorization'),null);return new Response('synthetic content',{headers:{'Set-Cookie':'session=secret','Content-Security-Policy':'sandbox allow-scripts allow-same-origin'}})}},pair);
 assert.equal(res.headers.get('set-cookie'),null);assert.equal(res.headers.get('content-security-policy'),'sandbox allow-scripts allow-same-origin');assert.equal(res.headers.get('access-control-allow-origin'),pair.appOrigin);
 assert.equal((await guardContentSandbox(req,{next:async()=>Response.redirect(pair.appOrigin)},pair)).status,502);
});
test('pilot API refuses sandbox admin and main-origin content before authenticating',async()=>{
 let called=0;const handler=pilotHandler({contentSandbox:pair,authenticate:async()=>{called++;throw Error('unexpected')}});
 assert.equal((await handler(new Request(pair.sandboxOrigin+'/api/scorm/pilot/session',{method:'POST'}))).status,404);
 assert.equal((await handler(new Request(pair.appOrigin+'/api/scorm/pilot/content/'+'T'.repeat(43)+'/index.htm'))).status,404);
 assert.equal(called,0);
});
