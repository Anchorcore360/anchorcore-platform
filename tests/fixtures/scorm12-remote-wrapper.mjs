// Synthetic SCORM 1.2 "remote-content wrapper" fixture. It mirrors the shape of
// supplier wrapper packages (manifest at root, local launch page that frames
// remotely hosted content, SCORM 1.2 API discovery script, XSD files) with
// 21 ZIP entries. It contains no supplier content and no real hosts or keys.
export const REMOTE_HOST = 'player.remote-training.example.com';

const manifest = `<?xml version="1.0" encoding="UTF-8"?>
<!-- Synthetic test manifest -->
<manifest identifier="SYNTH_WRAPPER_1" version="1.0"
  xmlns="http://www.imsproject.org/xsd/imscp_rootv1p1p2"
  xmlns:adlcp="http://www.adlnet.org/xsd/adlcp_rootv1p2"
  xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"
  xsi:schemaLocation="http://www.imsproject.org/xsd/imscp_rootv1p1p2 imscp_rootv1p1p2.xsd http://www.adlnet.org/xsd/adlcp_rootv1p2 adlcp_rootv1p2.xsd">
  <metadata><schema>ADL SCORM</schema><schemaversion>1.2</schemaversion></metadata>
  <organizations default="ORG1">
    <organization identifier="ORG1">
      <title>Synthetic Dust Awareness &amp; Safety (Test Wrapper)</title>
      <item identifier="ITEM1" identifierref="RES1" isvisible="true" parameters="?course=synthetic-101&amp;lang=en">
        <title>Synthetic Dust Awareness</title>
        <adlcp:masteryscore>80</adlcp:masteryscore>
      </item>
    </organization>
  </organizations>
  <resources>
    <resource identifier="RES1" type="webcontent" adlcp:scormtype="sco" href="scormcontent/index.html?wrapper=1">
      <file href="scormcontent/index.html"/>
      <file href="scormcontent/scormdriver.js"/>
      <dependency identifierref="COMMON"/>
    </resource>
    <resource identifier="COMMON" type="webcontent" adlcp:scormtype="asset">
      <file href="scormcontent/style.css"/>
    </resource>
  </resources>
</manifest>`;

const index = `<!doctype html><html><head><meta charset="utf-8"><title>Loading course</title>
<link rel="stylesheet" href="style.css"><script src="scormdriver.js"></script></head>
<body onload="SynthWrapper.start()"><div id="loading">Loading course…</div>
<iframe id="content" title="Course" src="about:blank"></iframe>
<script>
var REMOTE = "https://${REMOTE_HOST}/launch";
SynthWrapper.start = function(){
  var api = findAPI(window);
  if (api) { api.LMSInitialize(""); }
  var learner = api ? api.LMSGetValue("cmi.core.student_name") : "";
  document.getElementById("content").src = REMOTE + "?course=synthetic-101";
};
</script></body></html>`;

const driver = `var SynthWrapper = {};
function findAPI(win){ var n=0; while(win && !win.API && win.parent && win.parent!==win && n<10){ win=win.parent; n++; } return win ? win.API : null; }
function setStatus(api, s){ api.LMSSetValue("cmi.core.lesson_status", s); api.LMSCommit(""); }
function finish(api){ api.LMSFinish(""); }`;

export function wrapperFiles() {
  const files = [
    { name: 'imsmanifest.xml', data: manifest },
    { name: 'adlcp_rootv1p2.xsd', data: '<?xml version="1.0"?><xsd:schema xmlns:xsd="http://www.w3.org/2001/XMLSchema"/>' + ' '.repeat(400) },
    { name: 'imscp_rootv1p1p2.xsd', data: '<?xml version="1.0"?><xsd:schema xmlns:xsd="http://www.w3.org/2001/XMLSchema"/>' + ' '.repeat(400) },
    { name: 'imsmd_rootv1p2p1.xsd', data: '<?xml version="1.0"?><xsd:schema xmlns:xsd="http://www.w3.org/2001/XMLSchema"/>' + ' '.repeat(400) },
    { name: 'ims_xml.xsd', data: '<?xml version="1.0"?><xsd:schema xmlns:xsd="http://www.w3.org/2001/XMLSchema"/>' },
    { name: 'scormcontent/', data: '' },
    { name: 'scormcontent/index.html', data: index },
    { name: 'scormcontent/scormdriver.js', data: driver },
    { name: 'scormcontent/style.css', data: 'body{margin:0;font-family:sans-serif}iframe{border:0;width:100%;height:100vh}' }
  ];
  for (let i = 1; i <= 12; i++) {
    // Binary-ish assets (pseudo-random bytes so they do not compress to nothing).
    const data = Buffer.alloc(2048 + i * 97);
    let x = i * 2654435761 >>> 0;
    for (let j = 0; j < data.length; j++) { x = (x * 1103515245 + 12345) >>> 0; data[j] = x >>> 24; }
    files.push({ name: `scormcontent/assets/img${String(i).padStart(2, '0')}.png`, data, method: i % 2 ? 8 : 0 });
  }
  return files; // 21 entries
}
