// Academy-only SCORM governance API.
//   GET  /api/scorm/manage/packages                 staged packages with names, archive state, duplicates, supplier, scan, publishing gate
//   POST /api/scorm/manage/package/<action>         rename | archive | link-supplier | rescan | publish-check | publish | delete
//   GET  /api/scorm/manage/suppliers                suppliers with exact-origin allowlists
//   POST /api/scorm/manage/supplier/<action>        create | update | status | add-origin | revoke-origin
// Every write is audited. Nothing here publishes, assigns or writes official
// learning records; publishing and deletion requests are refused in this release.
import { getStore } from '@netlify/blobs';
import { drizzleRepo } from '../lib/scorm/repo-drizzle.mjs';
import { manageHandler } from '../lib/scorm/handlers.mjs';
import { academyAdmin } from '../lib/scorm/http.mjs';

export default (req) => manageHandler({
  repo: drizzleRepo(),
  store: getStore({ name: 'scorm-validation-status', consistency: 'strong' }),
  authenticate: academyAdmin
})(req);

export const config = { path: ['/api/scorm/manage/packages', '/api/scorm/manage/suppliers', '/api/scorm/manage/package/*', '/api/scorm/manage/supplier/*'] };
