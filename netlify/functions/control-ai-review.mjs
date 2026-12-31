import {getStore} from '@netlify/blobs';
import {makeReviewHandler} from '../lib/control/ai-review.mjs';
export default makeReviewHandler({
  getKey:()=>Netlify.env.get('RRTA_OPENAI_API_KEY'),
  getStore:()=>getStore({name:'rrta-control-ai-reviews',consistency:'strong'}),
  getMonitorStore:()=>getStore({name:'rrta-control-monitor',consistency:'strong'})
});
export const config={path:'/api/control-ai-review',rateLimit:{windowLimit:10,windowSize:60,aggregateBy:['ip','domain']}};
