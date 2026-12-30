// Learner content is served only on a dedicated, content-only origin.
// No user identity, auth token, or write capability is passed to package scripts.
import { createHash, randomBytes } from 'node:crypto';
import { LearnerError, requirePublication } from './learner-runtime.mjs';
import { buildCsp, contentHeaders, injectScript, safeContentPath } from './pilot.mjs';
import { normaliseOrigin } from './origins.mjs';
import { buildShim, buildReporter } from './runtime12.mjs';
export const LEARNER_CONTENT_PREFIX='/api/scorm/learner/content/';
const TOKEN=/^[A-Za-z0-9_-]{43}$/;
const SHA=/^[a-f0-9]{64}$/;
const HTML=/\.(?:html?|xhtml)$/i;
const hash=t=>createHash('sha256').update(t).digest('hex');
const fail=(status,code)=>{throw new LearnerError(status,code);};
export function learnerContent({store,publications,contentStore,appOrigin,sandboxOrigin,privateTestOnly=false,now=()=>Date.now()}){
  const app=normaliseOrigin(appOrigin),sandbox=normaliseOrigin(sandboxOrigin);
  if(new URL(app).hostname===new URL(sandbox).hostname)fail(500,'isolated_content_origin_required');
  async function context(token){
    if(!TOKEN.test(token||''))fail(404,'content_unavailable');
    const record=await store.loadByContentHash(hash(token));
    if(!record||(privateTestOnly&&!record.testCourse)||record.closed||record.session?.ended||record.session?.expiresAt<=now()||!SHA.test(record.sha256||'')||record.session?.contentHash!==hash(token))fail(404,'content_unavailable');
    const p=requirePublication(await publications.getActive(record.courseId),record.courseId,record.testCourse?record.userId:null);
    if(p.id!==record.publicationId||p.sha256!==record.sha256)fail(404,'content_unavailable');
    const index=await contentStore.get(p.sha256+'/__index.json',{type:'json'});
    if(!index?.complete||index.sha256!==p.sha256||!Array.isArray(index.files)||!HTML.test(index.launch_path||'')||!index.files.includes(index.launch_path))fail(423,'snapshot_unavailable');
    const allowed=[...new Set((p.allowed_origins||[]).map(normaliseOrigin))].filter(o=>new URL(o).hostname!==new URL(app).hostname&&new URL(o).hostname!==new URL(sandbox).hostname).sort();
    const csp=name=>buildCsp({contentOrigin:sandbox,token,appOrigin:app,allowed,separateOrigin:true,launchDocument:name===index.launch_path,contentPrefix:LEARNER_CONTENT_PREFIX,reportPrefix:null});
    return {record,index,csp};
  }
  return {
    async describe(launch){
      const {record,index,csp}=await context(launch.content_token);
      if(record.session.nonce!==launch.nonce||record.publicationId!==launch.publication_id)fail(409,'session_not_found');
      // Strip raw content capability, initial snapshot and any internal state from response.
      const path=index.launch_path.split('/').map(encodeURIComponent).join('/');
      const query=typeof index.launch_query==='string'&&index.launch_query.length<=4096?index.launch_query:'';
      const url=new URL(sandbox+LEARNER_CONTENT_PREFIX+launch.content_token+'/'+path+(query?'?'+query:''));
      return {session_token:launch.session_token,shell_token:randomBytes(32).toString('base64url'),nonce:launch.nonce,expires_at:launch.expires_at,attempt:launch.attempt,
        launch_url:url.href,content_origin:sandbox,expected_message_origin:sandbox,
        expected_launch_csp:csp(index.launch_path),iframe_sandbox:'allow-scripts allow-forms allow-same-origin'};
    },
    async serve({token,path,requestOrigin}){
      if(requestOrigin!==sandbox)fail(404,'content_unavailable');
      const name=safeContentPath(path);if(!name)fail(404,'content_unavailable');
      const {record,index,csp}=await context(token);
      if(!index.files.includes(name))fail(404,'content_unavailable');
      const data=await contentStore.get(record.sha256+'/f/'+name,{type:'arrayBuffer'});
      if(!data)fail(404,'content_unavailable');
      let body=new Uint8Array(data);
      if(HTML.test(name)){
        const launch=name===index.launch_path;
        const initial={...record.session.initial,launch_data:index.runtime?.launch_data||'',max_time_allowed:index.runtime?.max_time_allowed||'',time_limit_action:index.runtime?.time_limit_action||''};
        const shim=launch?buildShim({nonce:record.session.nonce,initial,opaque:false}):buildReporter({opaque:false});
        body=new TextEncoder().encode(injectScript(new TextDecoder().decode(body),shim));
      }
      return {status:200,headers:contentHeaders(name,csp(name)),body};
    }
  };
}

