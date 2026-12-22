// Browser regression for a legacy-style exact-target-origin supplier handshake.
// No supplier content or real credentials are sent. Requests are virtualised.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { harness, seedValidated, USER, PKG, APP } from '../helpers/pilot-harness.mjs';
import { buildZip } from '../helpers/zip-writer.mjs';
import { syntheticRemoteWrapperFiles, MOCK_SUPPLIER_ORIGIN } from '../fixtures/scorm12-synthetic-sco.mjs';
import { guardPreviewSandbox } from '../../netlify/lib/scorm/preview-sandbox.mjs';
const ROOT=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..');
const SANDBOX='https://sandbox.rrta-content.co.uk';
const pair={appOrigin:APP,sandboxOrigin:SANDBOX};
let chromium;
try{ chromium=createRequire(process.env.PLAYWRIGHT_DIR?path.join(process.env.PLAYWRIGHT_DIR,'x.js'):import.meta.url)('playwright').chromium; }catch{}
test('browser: separate content origin passes an exact-target postMessage supplier handshake and protects Academy data', {skip:!chromium, timeout:60000}, async()=>{
  const h=harness({previewSandbox:pair});
  const files=syntheticRemoteWrapperFiles();
  const launch=files.find(f=>f.name==='scorm/index.htm');
  launch.data=launch.data.replace('</body>', '<script>window.addEventListener("message",function(e){if(e.origin!=='+JSON.stringify(MOCK_SUPPLIER_ORIGIN)+'||e.source!==document.getElementById("remote").contentWindow||e.data!=="provider-ready")return;window.SCO.start();window.SCO.progress(2);window.SCO.complete(95);document.body.setAttribute("data-provider-handshake","ok");});</script></body>');
  const zip=buildZip(files);h.zips[USER+'/'+PKG+'.zip']=zip;await seedValidated(h.store,USER,PKG,zip);
  const sup=(await h.call('POST','/api/scorm/manage/supplier/create',{name:'Mock supplier'})).data;
  assert.equal((await h.call('POST','/api/scorm/manage/supplier/status',{supplier_id:sup.id,status:'sample_pilot',confirm:'APPROVE SAMPLE',confirm_sample_only:true,sample_evidence:'Synthetic test course supplied for LMS testing.'})).status,200);
  assert.equal((await h.call('POST','/api/scorm/manage/supplier/add-origin',{supplier_id:sup.id,origin:MOCK_SUPPLIER_ORIGIN,confirm_sample_exact:true,justification:'Known mock supplier origin in sample.'})).status,200);
  assert.equal((await h.call('POST','/api/scorm/manage/package/link-supplier',{package:PKG,supplier_id:sup.id})).status,200);
  const browser=await chromium.launch(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox']}:{});
  try{
    const context=await browser.newContext();
    await context.addInitScript(origin=>{if(location.origin===origin)localStorage.setItem('academy_session','not-a-real-secret')},APP);
    let guardEnabled=true;
    await context.route('**/*',async route=>{
      const req=route.request(),u=new URL(req.url());
      if(u.hostname==='cdn.jsdelivr.net')return route.fulfill({status:200,contentType:'text/javascript',body:'window.supabase={createClient:()=>({auth:{getSession:async()=>({data:{session:{access_token:"t1"}}}),getUser:async()=>({data:{user:{id:"'+USER+'"}}})},rpc:async()=>({data:true})})}'});
      if(u.origin===MOCK_SUPPLIER_ORIGIN)return route.fulfill({status:200,contentType:'text/html',body:'<!doctype html><script>setTimeout(()=>parent.postMessage("provider-ready",'+JSON.stringify(SANDBOX)+'),200)</script><p>Supplier mock</p>'});
      const request=new Request(req.url(),{method:req.method(),headers:req.headers(),body:['GET','HEAD'].includes(req.method())?undefined:req.postDataBuffer()});
      const next=()=>h.handle(request);
      let res;
      if(u.origin===SANDBOX)res=guardEnabled?await guardPreviewSandbox(request,{next},pair):await next();
      else if(u.origin===APP&&u.pathname.startsWith('/api/'))res=await next();
      if(res)return route.fulfill({status:res.status,headers:Object.fromEntries(res.headers),body:Buffer.from(await res.arrayBuffer())});
      if(u.origin!==APP)return route.abort();
      const file=path.join(ROOT,u.pathname.replace(/^\//,''));
      if(!file.startsWith(ROOT)||!fs.existsSync(file))return route.fulfill({status:404,body:'not found'});
      return route.fulfill({status:200,contentType:file.endsWith('.js')?'text/javascript':'text/html',body:fs.readFileSync(file)});
    });
    const page=await context.newPage();
    await page.goto(APP+'/scorm-pilot.html?package='+PKG);
    await page.waitForFunction(()=>document.querySelector('#bridge')?.textContent==='finished (LMSFinish)',{},{timeout:10000});
    assert.equal(await page.locator('body').getAttribute('data-isolation-check'),'ok');
    assert.equal(await page.locator('#player').getAttribute('sandbox'),'allow-scripts allow-forms allow-same-origin');
    const wrapper=page.frames().find(f=>f.url().startsWith(SANDBOX+'/api/scorm/pilot/content/'));
    assert.equal(await wrapper.locator('body').getAttribute('data-provider-handshake'),'ok');
    assert.equal(await wrapper.evaluate(()=>localStorage.getItem('academy_session')),null);
    assert.equal(await wrapper.evaluate(()=>{try{void parent.localStorage;return false}catch{return true}}),true);
    assert.equal(await page.locator('#score').textContent(),'95');
    const denied=await context.newPage();const resp=await denied.goto(SANDBOX+'/portal.html');assert.equal(resp.status(),404);
    guardEnabled=false;
    const blocked=await context.newPage();await blocked.goto(APP+'/scorm-pilot.html?package='+PKG);
    await blocked.waitForFunction(()=>document.querySelector('#status')?.textContent.includes('does not block Academy access')||document.querySelector('#status')?.textContent.includes('Failed to fetch'),{},{timeout:10000});
    assert.equal(blocked.frames().filter(f=>f.url().startsWith(SANDBOX+'/api/scorm/pilot/content/')).length,0);
  }finally{await browser.close()}
});
