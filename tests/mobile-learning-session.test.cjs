
const assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
const path=require('node:path');
const root=path.resolve(__dirname,'..');
const bridge=fs.readFileSync(path.join(root,'rrta-mobile-learning.js'),'utf8');
function setup(search,origin='https://rrtalearningplatform.netlify.app'){
 const messages=[],calls=[],handlers={};
 const db={from:()=>{},auth:{getUser:async token=>({data:{user:{id: token==='valid'?'actual':'wrong'}}})}};
 const window={ReactNativeWebView:{postMessage:s=>messages.push(JSON.parse(s))}};
 const context={window,location:{search,origin,pathname:'/online-learning.html'},URLSearchParams,URL,crypto:require('node:crypto').webcrypto,setTimeout,clearTimeout,Error,document:{documentElement:{classList:{add(){}}},addEventListener:(k,v)=>handlers[k]=v},supabase:{createClient:(...args)=>{calls.push(args);return db;}}};
 vm.runInNewContext(bridge,context);
 return {bridge:window.RRTAMobileLearning,messages,calls,handlers};
}
(async()=>{
 let s=setup('');assert.equal(s.bridge.enabled,false);s.bridge.createClient('url','key');assert.equal(s.calls.length,1);assert.equal(s.messages.length,0);
 s=setup('?rrta_mobile=1');const client=s.bridge.createClient('url','key');
 assert.equal(s.calls[0][2].auth.persistSession,false);
 assert.equal(s.calls[0][2].auth.autoRefreshToken,false);
 const promise=client.auth.getUser(),second=s.calls[1][2].accessToken();assert.equal(s.messages.length,1);
 s.bridge.receive('wrong','invalid');s.bridge.receive(s.messages[0].id,'valid');
 assert.equal((await promise).data.user.id,'actual');assert.equal(await second,'valid');
 const next=s.calls[1][2].accessToken();assert.equal(s.messages.length,2);s.bridge.receive(s.messages[1].id,null);await assert.rejects(next,/unavailable/);
 s=setup('?rrta_mobile=1','https://untrusted.example');const denied=s.bridge.createClient('url','key');await assert.rejects(denied.auth.getUser(),/Open learning/);assert.equal(s.messages.length,0);
 for(const f of [path.join(root,'customer-service-online.html'),path.join(root,'online-learning.html')]){
 const html=fs.readFileSync(f,'utf8');for(const m of html.matchAll(/<script(?: [^>]*)?>([\s\S]*?)<\/script>/gi)){if(m[1].trim())new vm.Script(m[1]);}
 assert.ok(html.includes('RRTAMobileLearning.createClient'));assert.ok(html.includes('RRTAMobileLearning.ready()'));
 }
 console.log('PASS: desktop fallback, native identity, concurrent requests, stale response, missing token, wrong origin, both inline scripts');
})().catch(e=>{console.error(e);process.exitCode=1;});
