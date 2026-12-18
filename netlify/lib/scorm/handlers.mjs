// HTTP routing for the Academy SCORM pilot and governance functions.
// Dependencies are injected so the exact same routing is exercised by the
// automated (including real-browser) tests.
import { createPilotSession, commitPilot, pilotOverview, resetPilot, serveContent, recordCspReport, resolveSandboxOrigin, CONTENT_PREFIX, REPORT_PREFIX } from './pilot.mjs';
import { assignedHandler } from './assigned-learning.mjs';
import { isAssignedAttempt } from './demo-identity.mjs';
import { hashToken } from './pilot.mjs';
import { makeDemoAssignment, demoLearningMatrix } from './demo-learning.mjs';
import { pilotEvidence } from './pilot-evidence.mjs';
import { tryNormaliseOrigin } from './origins.mjs';
import * as gov from './governance.mjs';
import { HttpError } from './service.mjs';
import { json, readJson, requireSameOrigin, errorResponse } from './http.mjs';

/** deps: { repo, store, contentStore, authenticate(req) => {sb,user}, sandboxOriginEnv } */
export function pilotHandler(deps) {
  return async (req) => {
    const url = new URL(req.url);
    const route = url.pathname;
    const { repo, store, contentStore } = deps;
    try {
      if (deps.previewSandbox) {
        const { appOrigin, sandboxOrigin } = deps.previewSandbox;
        const contentOnly = route.startsWith(CONTENT_PREFIX) || route.startsWith(REPORT_PREFIX);
        if ((contentOnly && url.origin !== sandboxOrigin) || (!contentOnly && url.origin !== appOrigin)) return json(404, { error: 'Not found.' });
      }
      if (route.startsWith(CONTENT_PREFIX)) {
        if (req.method !== 'GET' && req.method !== 'HEAD') return new Response('Method not allowed', { status: 405 });
        const rest = route.slice(CONTENT_PREFIX.length);
        const slash = rest.indexOf('/');
        const token = slash < 0 ? rest : rest.slice(0, slash);
        const path = slash < 0 ? '' : rest.slice(slash + 1);
        // In separate-origin mode content is only ever served on the sandbox host.
        const configured = tryNormaliseOrigin(deps.sandboxOriginEnv || '');
        const r = await serveContent({ repo, contentStore, token, path, requestOrigin: url.origin, sandboxOrigin: configured });
        return new Response(req.method === 'HEAD' ? null : r.body, { status: r.status, headers: r.headers });
      }
      if (route.startsWith(REPORT_PREFIX)) {
        if (req.method !== 'POST') return new Response(null, { status: 405 });
        const text = (await req.text()).slice(0, 8192);
        let body = null; try { body = JSON.parse(text); } catch {}
        const rep = body?.['csp-report'] || (Array.isArray(body) ? body[0]?.body : null) || {};
        await recordCspReport({ repo, token: route.slice(REPORT_PREFIX.length), report: { blocked: rep['blocked-uri'] || rep.blockedURL || '', directive: rep['effective-directive'] || rep.effectiveDirective || rep['violated-directive'] || '' } }).catch(() => {});
        return new Response(null, { status: 204 });
      }
      if(route==='/api/scorm/pilot/assigned'||route.startsWith('/api/scorm/pilot/assigned/')){
        if(!deps.previewSandbox||!deps.authenticateLearner)throw new HttpError(403,'preview_only','Assigned SCORM is preview-only.');
        return await assignedHandler(req,deps,await deps.authenticateLearner(req));
      }
      const { sb, user } = await deps.authenticate(req);
      if(route==='/api/scorm/pilot/demo'){
        if(!deps.previewSandbox)throw new HttpError(403,'preview_only','Demo assignments are available only in the isolated preview.');
        if(req.method==='GET')return json(200,await demoLearningMatrix({sb,repo,store,evidenceStore:deps.evidenceStore,user}));
        if(req.method==='POST'){requireSameOrigin(req);return json(200,await makeDemoAssignment({repo,store,user,body:await readJson(req,4096)}))}
        return json(405,{error:'Method not allowed.'});
      }
      if (route === '/api/scorm/pilot/evidence' || route === '/api/scorm/pilot/evidence/file') {
        return await pilotEvidence({req, repo, store, evidenceStore: deps.evidenceStore, user});
      }
      if (route === '/api/scorm/pilot/attempts') {
        if (req.method !== 'GET') return json(405, { error: 'GET required.' });
        return json(200, await pilotOverview({ repo, user, pkg: (url.searchParams.get('package') || '').toLowerCase(), token: url.searchParams.get('token') }));
      }
      if (req.method !== 'POST') return json(405, { error: 'POST required.' });
      requireSameOrigin(req);
      const body = await readJson(req);
      if (route === '/api/scorm/pilot/session') {
        if(body.demo_attempt!=null&&!deps.previewSandbox)throw new HttpError(403,'preview_only','Demo assignments are preview-only.');
        const sandboxOrigin = resolveSandboxOrigin(deps.sandboxOriginEnv, url.origin);
        const session = await createPilotSession({ sb, store, contentStore, repo, user, pkg: String(body?.package || '').toLowerCase(), appOrigin: url.origin, sandboxOrigin, demoAttemptId:body.demo_attempt??null });
        return json(200, { ...session, require_preview_guard: !!deps.previewSandbox });
      }
      if (route === '/api/scorm/pilot/commit') {const s=await repo.getSessionByTokenHash(hashToken(body?.token));if(s&&isAssignedAttempt(await repo.getAttempt(s.attempt_id)))throw new HttpError(403,'assignment_required','Use the assigned course player.');return json(200, await commitPilot({ repo, user, body }));}
      if (route === '/api/scorm/pilot/reset') return json(200, await resetPilot({ repo, user, pkg: String(body?.package || '').toLowerCase() }));
      return json(404, { error: 'Not found.' });
    } catch (err) {
      return errorResponse(err, '[scorm-pilot]');
    }
  };
}

const PACKAGE_ACTIONS = { rename: gov.renamePackage, archive: gov.archivePackage, 'link-supplier': gov.linkSupplier, rescan: gov.rescanPackage, 'publish-check': gov.setPublishCheck, 'integration-draft': gov.saveIntegrationDraft, publish: gov.requestPublish, delete: gov.requestDelete };
const SUPPLIER_ACTIONS = { create: gov.createSupplier, update: gov.updateSupplier, status: gov.setSupplierStatus, 'add-origin': gov.addSupplierOrigin, 'revoke-origin': gov.revokeSupplierOrigin };

/** deps: { repo, store, authenticate(req) => {sb,user} } */
export function manageHandler(deps) {
  return async (req) => {
    try {
      const route = new URL(req.url).pathname.replace(/\/+$/, '');
      const { sb, user } = await deps.authenticate(req);
      const { repo, store } = deps;
      if (req.method === 'GET') {
        if (route === '/api/scorm/manage/packages') return json(200, { packages: await gov.listManagedPackages({ sb, store, repo, user }), publishing_enabled: gov.PUBLISHING_ENABLED });
        if (route === '/api/scorm/manage/suppliers') return json(200, { suppliers: await gov.listSuppliers({ repo }) });
        return json(404, { error: 'Not found.' });
      }
      if (req.method !== 'POST') return json(405, { error: 'POST required.' });
      requireSameOrigin(req);
      const body = await readJson(req, 16 * 1024);
      const [, kind, action] = /^\/api\/scorm\/manage\/(package|supplier)\/([a-z-]+)$/.exec(route) || [];
      const fn = kind === 'package' ? PACKAGE_ACTIONS[action] : kind === 'supplier' ? SUPPLIER_ACTIONS[action] : null;
      if (!fn) return json(404, { error: 'Not found.' });
      return json(200, await fn({ sb, store, repo, user, body }));
    } catch (err) {
      return errorResponse(err, '[scorm-manage]');
    }
  };
}

