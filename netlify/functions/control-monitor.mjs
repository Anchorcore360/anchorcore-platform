import {getStore} from '@netlify/blobs';
import {runMonitor} from '../lib/control/monitor.mjs';
// Only Netlify's scheduler invokes this function in production.
export default async ()=>{
  await runMonitor({store:getStore({name:'rrta-control-monitor',consistency:'strong'})});
  return new Response(null,{status:204});
};
export const config={schedule:'*/15 * * * *'};
