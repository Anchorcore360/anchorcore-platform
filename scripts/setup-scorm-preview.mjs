import { mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { previewPair } from '../netlify/lib/scorm/preview-sandbox.mjs';
const pair = previewPair(process.env);
const generated = 'netlify/lib/scorm/preview-sandbox.generated.mjs';
const edgePath = 'netlify/edge-functions/scorm-preview-content-guard.js';
writeFileSync(generated, 'export const previewSandbox = ' + JSON.stringify(pair) + ';\n');
if (!pair) {
  rmSync(edgePath,{force:true});
} else {
  mkdirSync('netlify/edge-functions',{recursive:true});
  const hostPattern = '^' + new URL(pair.sandboxOrigin).hostname.replaceAll('.', '\\.') + '$';
  const config = {path:'/*',onError:'fail',header:{host:hostPattern}};
  writeFileSync(edgePath, "import { guardPreviewSandbox } from '../lib/scorm/preview-sandbox.mjs';\nimport { previewSandbox } from '../lib/scorm/preview-sandbox.generated.mjs';\nexport default (req,context) => guardPreviewSandbox(req,context,previewSandbox);\nexport const config = "+JSON.stringify(config)+";\n");
  console.log('SCORM preview isolation: '+pair.appOrigin+' -> '+pair.sandboxOrigin);
}
