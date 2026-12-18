// Synthetic SCORM 1.2 packages for pilot playback tests. No supplier content,
// no real learner data. The SCO exercises the full SCORM 1.2 run-time:
// API discovery, initialise, learner/entry reads, bookmark, suspend data,
// status, score, commit, exit=suspend, finish and resume. It also probes its own
// isolation (storage, cookies, parent DOM, privileged fetches) so a real browser
// test can assert the sandbox holds.
export const MOCK_SUPPLIER_ORIGIN = 'https://player.mock-supplier.co.uk';

const manifest = (title, href, extra = '') => `<?xml version="1.0" encoding="UTF-8"?>
<manifest identifier="SYNTH_SCO" version="1.0" xmlns="http://www.imsproject.org/xsd/imscp_rootv1p1p2" xmlns:adlcp="http://www.adlnet.org/xsd/adlcp_rootv1p2">
  <metadata><schema>ADL SCORM</schema><schemaversion>1.2</schemaversion></metadata>
  <organizations default="ORG"><organization identifier="ORG"><title>${title}</title>
    <item identifier="I1" identifierref="R1" parameters="?module=1&amp;lang=en-GB"><title>${title}</title>
      <adlcp:masteryscore>80</adlcp:masteryscore><adlcp:datafromlms>synthetic-launch-data</adlcp:datafromlms>${extra}
    </item></organization></organizations>
  <resources><resource identifier="R1" type="webcontent" adlcp:scormtype="sco" href="${href}"><file href="${href.split('?')[0]}"/></resource></resources>
</manifest>`;

const scoScript = `
/*! FileSaver.js | (c) Eli Grey | http://eligrey.com | MIT License */
// Docs: https://github.com/synthetic/scorm-driver (comment only, never fetched)
function findAPI(win){var n=0;while(win&&!win.API&&win.parent&&win.parent!==win&&n<10){win=win.parent;n++}return win?win.API:null}
var api=findAPI(window);
var out={};
window.__isolation=(function(){var r={};
  r.origin=String(window.origin);
  try{localStorage.getItem('x');r.localStorage='accessible'}catch(e){r.localStorage='blocked'}
  try{void document.cookie;r.cookie='accessible'}catch(e){r.cookie='blocked'}
  try{void window.parent.document.body;r.parentDom='accessible'}catch(e){r.parentDom='blocked'}
  try{void window.top.location.href;r.topLocation='accessible'}catch(e){r.topLocation='blocked'}
  try{void window.parent.RRTAScormBridge.CHANNEL;r.parentScript='accessible'}catch(e){r.parentScript='blocked'}
  return r})();
window.__probeFetch=function(path){return fetch(path).then(function(r){return 'loaded:'+r.status},function(e){return 'blocked'})};
window.SCO={
  start:function(){out.init=api.LMSInitialize('');out.name=api.LMSGetValue('cmi.core.student_name');out.id=api.LMSGetValue('cmi.core.student_id');out.entry=api.LMSGetValue('cmi.core.entry');out.location=api.LMSGetValue('cmi.core.lesson_location');out.suspend=api.LMSGetValue('cmi.suspend_data');out.status=api.LMSGetValue('cmi.core.lesson_status');out.launchData=api.LMSGetValue('cmi.launch_data');out.mastery=api.LMSGetValue('cmi.student_data.mastery_score');out.query=location.search;
    if(out.status==='not attempted')api.LMSSetValue('cmi.core.lesson_status','incomplete');return out},
  progress:function(page){api.LMSSetValue('cmi.core.lesson_location','page-'+page);api.LMSSetValue('cmi.suspend_data','{"page":'+page+',"answers":[1,0,1]}');api.LMSSetValue('cmi.objectives.0.id','obj-dust-1');api.LMSSetValue('cmi.objectives.0.status','passed');api.LMSSetValue('cmi.interactions.0.id','q1');api.LMSSetValue('cmi.interactions.0.type','choice');api.LMSSetValue('cmi.interactions.0.result','correct');return api.LMSCommit('')},
  suspend:function(){api.LMSSetValue('cmi.core.session_time','0000:02:15.00');api.LMSSetValue('cmi.core.exit','suspend');return api.LMSFinish('')},
  complete:function(score){api.LMSSetValue('cmi.core.score.min','0');api.LMSSetValue('cmi.core.score.max','100');api.LMSSetValue('cmi.core.score.raw',String(score));api.LMSSetValue('cmi.core.lesson_status','completed');api.LMSSetValue('cmi.core.session_time','0000:05:00.00');api.LMSSetValue('cmi.core.exit','');return api.LMSFinish('')},
  tryIllegal:function(){return [api.LMSSetValue('cmi.core.student_id','EVIL'),api.LMSGetLastError(),api.LMSSetValue('cmi.core.lesson_status','super'),api.LMSGetLastError(),api.LMSGetValue('cmi.core.exit'),api.LMSGetLastError()]}
};`;

const scoHtml = (body = '') => `<!doctype html><html><head><meta charset="utf-8"><title>Synthetic SCO</title>
<link rel="stylesheet" href="style.css"></head><body>
<h1>Synthetic Dust Awareness (test SCO)</h1><p>More info at <a href="https://www.protrainings.uk/">ProTrainings</a> (link only).</p>
${body}
<img src="img/pixel.png" alt="">
<script src="driver.js"></script>
</body></html>`;

const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6360000002000154a24f5d0000000049454e44ae426082', 'hex');

/** Local SCO: everything inside the ZIP. */
export function syntheticScoFiles() {
  return [
    { name: 'imsmanifest.xml', data: manifest('Synthetic Pilot SCO', 'sco/index.html') },
    { name: 'sco/index.html', data: scoHtml('<iframe id="help" title="help" src="help.html" style="width:200px;height:60px"></iframe>') },
    { name: 'sco/help.html', data: '<!doctype html><html><head><title>help</title></head><body>Local help page</body></html>' },
    { name: 'sco/driver.js', data: scoScript },
    { name: 'sco/style.css', data: '/* theme based on https://github.com/synthetic/theme (MIT) */ body{font-family:sans-serif}' },
    { name: 'sco/img/pixel.png', data: PNG }
  ];
}

/** Remote wrapper: local launch page frames a cross-origin "supplier" player. */
export function syntheticRemoteWrapperFiles() {
  const body = `<iframe id="remote" title="Supplier player" style="width:100%;height:300px"></iframe>
<script>var PLAYER_URL = "${MOCK_SUPPLIER_ORIGIN}/player.html";
document.getElementById("remote").src = PLAYER_URL + "?learner=" + encodeURIComponent(window.API ? "pilot" : "none");</script>`;
  return [
    { name: 'imsmanifest.xml', data: manifest('Synthetic Remote Wrapper', 'scorm/index.htm') },
    { name: 'scorm/index.htm', data: scoHtml(body).replace(/<img[^>]*>/, '').replace('style.css', 'wrapper.css') },
    { name: 'scorm/driver.js', data: scoScript },
    { name: 'scorm/wrapper.css', data: 'body{margin:0}' },
    { name: 'scorm/config.json', data: JSON.stringify({ analytics: 'https://stats.mock-analytics.co.uk/collect' }) }
  ];
}

/** The mock supplier player page (served on MOCK_SUPPLIER_ORIGIN in browser tests). */
export const mockSupplierPlayer = `<!doctype html><html><head><title>Mock supplier player</title></head><body>
<p id="m">Mock supplier player loaded</p>
<script>
window.__supplier={origin:location.origin,query:location.search};
try{void window.parent.API;window.__supplier.parentApi='accessible'}catch(e){window.__supplier.parentApi='blocked'}
try{void window.top.document;window.__supplier.topDom='accessible'}catch(e){window.__supplier.topDom='blocked'}
// Adversarial: try to impersonate the SCORM content towards the RRTA player page.
try{window.top.postMessage({type:'rrta-scorm-hello',channel:'rrta-scorm-pilot-v1',nonce:'guessed-nonce-guessed-nonce'},'*')}catch(e){}
</script></body></html>`;
