// The scoped Netlify credential cannot be used to access the Supabase Data API.
export const isGatewayToken=value=>typeof value==='string'&&/^rrta_scorm_[a-f0-9]{64}$/.test(value);
export function gatewayFetch(root,token,resource,method,params,body,prefer,fetchImpl=fetch){
 return fetchImpl(new URL('/functions/v1/rrta-scorm-storage',root),{method:'POST',headers:{'x-rrta-storage-token':token,'Content-Type':'application/json',Accept:'application/json'},redirect:'error',cache:'no-store',signal:AbortSignal.timeout(15000),body:JSON.stringify({resource,method,params:params||{},body:body??null,prefer:prefer??null})});
}
