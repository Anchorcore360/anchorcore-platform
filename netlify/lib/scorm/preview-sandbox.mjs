// A preview-only, content-only origin. Netlify's deploy permalink is on a
// different registrable domain (netlify.app is a public suffix) from its PR alias.
export function previewPair(env) {
  if (env.CONTEXT !== 'deploy-preview' || (env.HEAD !== 'fix/scorm-sample-only-pilot-20261218' && env.BRANCH !== 'fix/scorm-sample-only-pilot-20261218')) return null;
  const site = env.SITE_NAME;
  const review = env.REVIEW_ID;
  const deploy = env.DEPLOY_ID;
  if (site !== 'rrtalearningplatform' || !/^\d+$/.test(review || '') || !/^[a-f0-9]{24}$/.test(deploy || '')) throw new Error('Unrecognised SCORM preview deploy metadata.');
  const appOrigin = 'https://deploy-preview-' + review + '--' + site + '.netlify.app';
  const sandboxOrigin = 'https://' + deploy + '--' + site + '.netlify.app';
  if (env.DEPLOY_PRIME_URL !== appOrigin || env.DEPLOY_URL !== sandboxOrigin) throw new Error('Expected the Git preview alias and unique deploy permalink. Refusing to enable SCORM test origin.');
  return { appOrigin, sandboxOrigin };
}
const marker = 'rrta-content-only-v1';
function guardedHeaders(pair) {
  return {
    'Cache-Control': 'no-store',
    'Content-Type': 'text/plain; charset=utf-8',
    'Content-Security-Policy': "sandbox; default-src 'none'; frame-ancestors 'none'",
    'Referrer-Policy': 'no-referrer',
    'X-Content-Type-Options': 'nosniff',
    'X-RRTA-Sandbox-Guard': marker,
    'Access-Control-Allow-Origin': pair.appOrigin,
    'Access-Control-Expose-Headers': 'X-RRTA-Sandbox-Guard, Content-Security-Policy'
  };
}
export function isSandboxContentRequest(req) {
  const path = new URL(req.url).pathname;
  if (/^\/api\/scorm\/pilot\/content\/[A-Za-z0-9_-]{43}\/.+/.test(path)) return req.method === 'GET' || req.method === 'HEAD';
  if (/^\/api\/scorm\/pilot\/csp-report\/[A-Za-z0-9_-]{43}$/.test(path)) return req.method === 'POST';
  return false;
}
export async function guardPreviewSandbox(req, context, pair) {
  if (!pair || new URL(req.url).origin !== pair.sandboxOrigin) return;
  if (!isSandboxContentRequest(req)) return new Response(req.method === 'HEAD' ? null : 'This origin serves isolated SCORM pilot content only.', { status:404, headers:guardedHeaders(pair) });
  // Do not send Academy authentication or browser cookies to the content function.
  const clean = new Headers(req.headers);
  clean.delete('cookie');
  clean.delete('authorization');
  const res = await context.next(new Request(req, { headers:clean }));
  if (res.status >= 300 && res.status < 400) return new Response(null, { status:502, headers:guardedHeaders(pair) });
  const heads = new Headers(res.headers);
  heads.delete('set-cookie');
  heads.set('X-RRTA-Sandbox-Guard', marker);
  heads.set('Access-Control-Allow-Origin', pair.appOrigin);
  heads.set('Access-Control-Expose-Headers', 'X-RRTA-Sandbox-Guard, Content-Security-Policy');
  return new Response(req.method === 'HEAD' ? null : res.body, { status:res.status, headers:heads });
}
