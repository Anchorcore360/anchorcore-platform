import {getStore} from '@netlify/blobs';
import {makeOperationsHandler} from '../lib/control/operations.mjs';
export default makeOperationsHandler({getStore:()=>getStore({name:'rrta-control-monitor',consistency:'strong'})});
export const config={path:'/api/control-operations',rateLimit:{windowLimit:10,windowSize:60,aggregateBy:['ip','domain']}};
