import { writeFileSync } from 'node:fs';
import { productionPair } from '../netlify/lib/scorm/production-sandbox.mjs';
const pair = productionPair(process.env);
if (!pair) throw new Error('Production SCORM configuration requires a production Git build.');
writeFileSync('netlify/lib/scorm/production-sandbox.generated.mjs', 'export const productionSandbox = ' + JSON.stringify(pair) + ';\n');
console.log('SCORM synthetic pilot isolation: ' + pair.appOrigin + ' -> ' + pair.sandboxOrigin);
