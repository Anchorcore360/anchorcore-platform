// Academy-only isolated SCORM 1.2 pilot playback.
//   POST /api/scorm/pilot/session          { package }            start/resume a pilot session (admin)
//   POST /api/scorm/pilot/commit           { token, message }     relay a validated commit/finish (admin)
//   GET  /api/scorm/pilot/attempts?package=&token=                 pilot attempts + runtime CSP reports (admin)
//   POST /api/scorm/pilot/reset            { package }            close open pilot attempts (admin)
//   GET  /api/scorm/pilot/content/<token>/<path>                  sandboxed package content (capability URL)
//   POST /api/scorm/pilot/csp-report/<token>                      CSP violation reports from the sandbox
// Pilot data uses a synthetic learner and is stored only in the pilot tables
// (Netlify Database); package content snapshots live in Netlify Blobs.
import { getStore } from '@netlify/blobs';
import { drizzleRepo } from '../lib/scorm/repo-drizzle.mjs';
import { pilotHandler } from '../lib/scorm/handlers.mjs';
import { academyAdmin } from '../lib/scorm/http.mjs';
import { productionSandbox } from '../lib/scorm/production-sandbox.generated.mjs';

export default (req) => pilotHandler({
  repo: drizzleRepo(),
  store: getStore({ name: 'scorm-validation-status', consistency: 'strong' }),
  contentStore: getStore({ name: 'scorm-pilot-content', consistency: 'strong' }),
  authenticate: academyAdmin,
  sandboxOriginEnv: productionSandbox?.sandboxOrigin || process.env.SCORM_SANDBOX_ORIGIN || '',
  contentSandbox: productionSandbox
})(req);

export const config = { path: ['/api/scorm/pilot/session', '/api/scorm/pilot/commit', '/api/scorm/pilot/attempts', '/api/scorm/pilot/reset', '/api/scorm/pilot/content/*', '/api/scorm/pilot/csp-report/*'] };
