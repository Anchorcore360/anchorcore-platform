import { guardContentSandbox } from '../lib/scorm/production-sandbox.mjs';
import { productionSandbox } from '../lib/scorm/production-sandbox.generated.mjs';
export default (req, context) => guardContentSandbox(req, context, productionSandbox);
export const config = { path: '/*', onError: 'fail' };
