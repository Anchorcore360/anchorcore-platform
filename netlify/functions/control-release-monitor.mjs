import {getStore} from '@netlify/blobs';
import {checkReleases} from '../lib/control/release-monitor.mjs';
import {deliverCriticalAlert} from '../lib/control/alert-delivery.mjs';
export default async (_req,context)=>{
  const store=getStore({name:'rrta-control-monitor',consistency:'strong'}),getEnv=name=>Netlify.env.get(name);
  const [release,alert]=await Promise.all([checkReleases({getEnv,context}),deliverCriticalAlert({store,getEnv}).catch(()=>({checkedAt:new Date().toISOString(),status:'Unavailable',lastAttempt:null}))]);
  await Promise.all([store.setJSON('release/latest',release),store.setJSON('email/status',alert)]);
  return new Response(null,{status:204});
};
export const config={schedule:'5 * * * *'};
