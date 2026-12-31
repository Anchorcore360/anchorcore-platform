import {getStore} from '@netlify/blobs';
import {makeInvoiceHandler} from '../lib/control/invoices.mjs';
export default makeInvoiceHandler({getStore:()=>getStore({name:'rrta-control-invoices',region:'eu-central-1',consistency:'strong'})});
export const config={path:'/api/control-invoices',rateLimit:{windowLimit:20,windowSize:60,aggregateBy:['ip','domain']}};
