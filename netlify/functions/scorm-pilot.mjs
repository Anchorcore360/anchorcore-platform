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
import { academyAdmin, signedIn } from '../lib/scorm/http.mjs';
import { previewSandbox } from '../lib/scorm/preview-sandbox.generated.mjs';

export default (req) => pilotHandler({
  repo: drizzleRepo(),
  store: getStore({ name: 'scorm-validation-status', consistency: 'strong' }),
  contentStore: getStore({ name: 'scorm-pilot-content', consistency: 'strong' }),
  evidenceStore: getStore({ name: 'scorm-pilot-evidence', consistency: 'strong' }),
  authenticate: academyAdmin,
  authenticateLearner: signedIn,
  sandboxOriginEnv: previewSandbox?.sandboxOrigin || process.env.SCORM_SANDBOX_ORIGIN || '',
  previewSandbox
})(req);

export const config = { path: ['/api/scorm/pilot/assigned','/api/scorm/pilot/assigned/*','/api/scorm/pilot/demo','/api/scorm/pilot/session', '/api/scorm/pilot/commit', '/api/scorm/pilot/attempts', '/api/scorm/pilot/reset', '/api/scorm/pilot/evidence', '/api/scorm/pilot/evidence/file', '/api/scorm/pilot/content/*', '/api/scorm/pilot/csp-report/*'] };

