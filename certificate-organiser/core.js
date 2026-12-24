import { parseCitation, mendSplitWords } from "./citation.js";
import { parseSwqrUnits, registrationNumbers, nameFragment, isSwqr } from "./swqr.js";
export function safe(s){const v=String(s??"").replace(/[<>:"/\\|?*\x00-\x1f]/g,"_").trim().replace(/[. ]+$/,"").slice(0,160)||"Unknown";return /^(?:con|prn|aux|nul|com\d|lpt\d)(?:\.|$)/i.test(v)?"_"+v:v}
export function dateUK(s){let value=String(s??"").trim();const written=value.match(/^(\d{1,2})(?:st|nd|rd|th)?\s+([A-Za-z]+)\s+(\d{4})$/i);if(written){const months=["jan","feb","mar","apr","may","jun","jul","aug","sep","oct","nov","dec"];const month=months.indexOf(written[2].slice(0,3).toLowerCase())+1;if(!month)return "";value=written[1]+"."+month+"."+written[3]}const m=value.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/);if(!m)return "";const [,d,mo,y]=m;const dt=new Date(Date.UTC(+y,+mo-1,+d));return dt.getUTCFullYear()===+y&&dt.getUTCMonth()===+mo-1&&dt.getUTCDate()===+d?[d.padStart(2,"0"),mo.padStart(2,"0"),y].join("."):""}
export function recognise(text){const t=String(text).replace(/\r/g,""); let name=(t.match(/(?:learner|candidate|delegate|participant|employee|full)\s*name\s*[:\-]?\s*([^\n]{3,80})/i)||t.match(/(?:awarded to|presented to|certifies that)\s*[:\-]?\s*\n?\s*([^\n]{3,80})/i)||[])[1]?.trim()||"";const recipient=t.match(/(?:this\s+is\s+to\s+certify\s+that|hereby\s+certif(?:y|ies)\s+that|certif(?:y|ies)\s+that)\s*[:\-]?\s*([\p{L}][\p{L}\p{M}'’.\- \t]{2,79}?)(?=\s+(?:has\s+(?:successfully\s+)?(?:achieved|completed|passed|attended|demonstrated)|of\b|is\s+awarded))/iu)?.[1]?.trim();if(recipient&&recipient.split(/\s+/).length>=2)name=recipient;const codes=[...new Set((t.match(/\bSA\s*\d{3}[A-Z]?\b/gi)||[]).map(x=>x.replace(/\s/g,"").toUpperCase()))];const pia=[...new Set((t.match(/\b(?:PIA|S)\s*S?[5-9]\b/gi)||[]).map(x=>x.toUpperCase().replace(/^PIA\s*/,"").replace(/^S?/,"S")))];let course=codes.join(" + ");if(!course&&/\bPIA\b/i.test(t))course=pia.length?"PIA "+pia.join(" + "):"PIA";if(!course){const patterns=[/NRSWA|New Roads? and Street Works|SWQR/i,/SHEA\s+(?:Telecoms|Power)/i,/EUSR/i,/Emergency First Aid at Work/i,/First Aid at Work/i,/IPAF/i,/NPORS/i,/DBS|Disclosure and Barring Service/i,/Manual Handling/i,/Asbestos Awareness/i,/Abrasive Wheels/i,/Openreach/i];course=patterns.map(p=>t.match(p)?.[0]).find(Boolean)||""}if(/\b(?:NRSWA|SWQR|New Roads? and Street Works)\b/i.test(t)){const units=[...new Set([...t.matchAll(/(?:^|\n|\bUnit\s+Code\s+Title\s+)\s*(LA|[OS][1-7]|O[1-6]|S[1-7])(?=\s|$)/gim)].map(m=>m[1].toUpperCase()))];course="NRSWA"+(units.length?" "+units.join(" + "):"")}const expiry=dateUK((t.match(/(?:expiry date|expiration date|date of expiry|expiry|expires|valid until|valid to)\s*[:\-]?\s*(\d{1,2}[./-]\d{1,2}[./-]\d{4}|\d{1,2}(?:st|nd|rd|th)?\s+[A-Za-z]{3,9}\s+\d{4})/i)||[])[1]);const id=(t.match(/(?:certificate|registration)\s*(?:number|no\.?|ID)\s*[:#-]?\s*([A-Z0-9][A-Z0-9/-]{3,40})/i)||[])[1]||"";const issue=dateUK((t.match(/(?:date of issue|issue date|issued on|date issued|date awarded|awarded on|issued)\s*[:\-]?\s*(\d{1,2}[./-]\d{1,2}[./-]\d{4}|\d{1,2}(?:st|nd|rd|th)?\s+[A-Za-z]{3,9}\s+\d{4})/i)||[])[1]);const body=/\bihasco\b/i.test(t)?"iHasco":/\bsmart\s*awards\b/i.test(t)?"Smart Awards":/\bEUSR\b/i.test(t)?"EUSR":"";if(body==="iHasco"){const candidate=t.match(/(?:hereby\s+certif(?:y|ies)\s+that|certif(?:y|ies)\s+that)\s+([\p{L}][\p{L}\p{M}'’.\- ]{2,79}?)(?=\s+(?:of\b|has\s+successfully|has\s+completed))/iu)?.[1]?.trim();if(candidate&&candidate.split(/\s+/).length>=2)name=candidate;const title=t.match(/has\s+successfully\s+completed\s+(?:the\s+)?([^\n]{3,100})/i)?.[1]?.trim();const level=t.match(/\bFirst\s+Aid\s+Level\s+\d+\b/i)?.[0];if(level)course=level;else if(title&&!/^(?:course|training|following)$/i.test(title)&&!/\b(?:this certificate|course confirms)\b/i.test(title))course=title;} const assessor=(t.match(/(?:assessor|instructor|trainer)\s*(?:name)?[ \t]*:[ \t]*([^\n]{3,80})/i)||[])[1]?.trim()||"";const pass=dateUK((t.match(/(?:pass date|date passed|assessment date|completion date|date of completion|completed on|date completed)\s*[:\-]?\s*(\d{1,2}[./-]\d{1,2}[./-]\d{4}|\d{1,2}(?:st|nd|rd|th)?\s+[A-Za-z]{3,9}\s+\d{4})/i)||[])[1]);return {name,course,expiry,id,issue,body,assessor,pass}}
export function filename(r){return [r.name||"Unknown learner",r.course||"Unknown accreditation",r.expiry||"Expiry unconfirmed"].map(safe).join(" - ")+"."+r.ext}
export function unique(path,used){let result=path,i=2;const dot=path.lastIndexOf(".");while(used.has(result.toLowerCase()))result=path.slice(0,dot)+" ("+i+++ ")"+path.slice(dot);used.add(result.toLowerCase());return result}
export function csvCell(v){let s=String(v??"");if(/^[\s]*[=+\-@]/.test(s)||/^[\t\r]/.test(s))s="'"+s;return '"'+s.replace(/"/g,'""')+'"'}

export function shiftYears(value,years){const v=dateUK(value);if(!v||!Number.isInteger(years))return "";const [d,m,y]=v.split(".").map(Number);const target=y+years;if(target<1000||target>9999)return "";const day=Math.min(d,new Date(Date.UTC(target,m,0)).getUTCDate());return [String(day).padStart(2,"0"),String(m).padStart(2,"0"),target].join(".")}

// ---------------------------------------------------------------------------
// Confidence-aware extraction. Builds on recognise() and never invents values:
// anything not printed is left blank and flagged, anything doubtful is flagged.
// ---------------------------------------------------------------------------

export const REQUIRED = ["name", "accreditations", "expiry"];
export const FIELDS = ["name", "body", "id", "issue", "expiry", "assessor", "pass", "location", "userid"];
const LOW_CONFIDENCE = 65;
const DATE = /(\d{1,2}[./-]\d{1,2}[./-]\d{4}|\d{1,2}(?:st|nd|rd|th)?\s+[A-Za-z]{3,9}\s+\d{4})/;

// Specific qualification titles that can be recognised reliably. Order matters: longer first.
const KNOWN = [
  [/Emergency\s+First\s+Aid\s+at\s+Work/i, "Emergency First Aid at Work"],
  [/First\s+Aid\s+at\s+Work/i, "First Aid at Work"],
  [/\bFirst\s+Aid\s+Level\s+(\d)\b/i, m => "First Aid Level " + m[1]],
  [/Paediatric\s+First\s+Aid/i, "Paediatric First Aid"],
  [/Manual\s+Handling/i, "Manual Handling"],
  [/Asbestos\s+Awareness/i, "Asbestos Awareness"],
  [/Abrasive\s+Wheels/i, "Abrasive Wheels"],
  [/Working\s+at\s+Heights?/i, "Working at Height"],
  [/Confined\s+Spaces?/i, "Confined Spaces"],
  [/Fire\s+(?:Safety|Marshal|Warden)(?:\s+Awareness)?/i, m => m[0].replace(/\s+/g, " ")],
  [/\bCAT\s*(?:&|and)\s*Genny\b/i, "CAT and Genny"],
  [/SHEA\s+(?:Telecoms|Power)/i, m => m[0].replace(/\s+/g, " ")],
  [/\bSSSTS\b/, "SSSTS"],
  [/\bSMSTS\b/, "SMSTS"],
  [/\bCSCS\b/, "CSCS"],
  [/\bDBS\b|Disclosure\s+and\s+Barring\s+Service/i, "DBS"],
];
// Organisation-level words that may stand in for a title only when nothing more specific exists.
const GENERIC = [/\bIPAF\b/i, /\bNPORS\b/i, /\bEUSR\b/i, /Openreach/i];
const BODIES = [
  [/\bihasco\b/i, "iHasco"], [/\bsmart\s*awards\b/i, "Smart Awards"], [/\bEUSR\b/i, "EUSR"],
  [/City\s*(?:&|and)\s*Guilds/i, "City & Guilds"], [/\bCITB\b/i, "CITB"], [/\bIPAF\b/i, "IPAF"],
  [/\bNPORS\b/i, "NPORS"], [/\bHighfield\b/i, "Highfield"], [/\bQualsafe\b/i, "Qualsafe"],
  [/St\.?\s*John\s+Ambulance/i, "St John Ambulance"], [/British\s+Red\s+Cross/i, "British Red Cross"],
  [/\bProQual\b/i, "ProQual"], [/\bNOCN\b/i, "NOCN"], [/\bLantra\b/i, "Lantra"], [/\bOpenreach\b/i, "Openreach"],
];

export function splitCourse(course) {
  const parts = String(course || "").split(/\s+\+\s+/).map(s => s.trim()).filter(Boolean);
  const prefix = /^(NRSWA|PIA)\s/i.exec(parts[0] || "")?.[1];
  return parts.map((p, i) => (i && prefix && !p.toUpperCase().startsWith(prefix.toUpperCase() + " ") ? prefix + " " + p : p));
}

export const normTitle = s => String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/** All accreditations on a document, each with `uncertain` when only inferred from wording. */
export function findAccreditations(text, recognised = recognise(text)) {
  const t = String(text || "");
  const out = [];
  const add = (title, uncertain = false) => {
    title = String(title || "").replace(/\s+/g, " ").trim();
    if (!title) return;
    const k = normTitle(title);
    if (out.some(a => normTitle(a.title) === k || (normTitle(a.title).includes(k) && k.length > 3))) return;
    // A longer title supersedes a shorter one it contains (e.g. "Emergency First Aid at Work").
    for (let i = out.length - 1; i >= 0; i--) if (k.includes(normTitle(out[i].title))) out.splice(i, 1);
    out.push({ title, uncertain });
  };
  if (/\b(?:NRSWA|SWQR|New Roads? and Street Works|Street Works Qualifications?)\b/i.test(t)) {
    const rows = streetUnits(t);
    if (rows.length) return rows;
  }
  if (/\bIPAF\b|International Powered Access Federation/i.test(t)) {
    for (const [re, label] of [[/\b3a\b|mobile vertical/i,"IPAF 3a"],[/\b3b\b|mobile boom/i,"IPAF 3b"],[/\b1b\b|static boom/i,"IPAF 1b"]]) if(re.test(t)) add(label);
    if(out.length) return out;
  }
  if (/\bOpenreach\b/i.test(t)) {
    const piaCode=t.match(/\bS0*([5-9])\s*[-–:]?\s*PIA\b/i);
    if(piaCode) add("PIA S"+piaCode[1]);
    if (/\bK8\b|hand rodding in the UG network/i.test(t)) add("Openreach K8");
    if (/\bCD1\b|core drilling 1\b/i.test(t)) add("Openreach CD1");
    if(out.length) return out;
  }
  if (/\bsmart\s*awards\b/i.test(t) && /certificate\s+of\s+unit\s+credit/i.test(t) && /\boverhead safety\b/i.test(t)) {
    add("Overhead Safety (unit credit)", true); return out;
  }
  if (/\bsmart\s*awards\b/i.test(t) && /certificate of unit credit/i.test(t) && /safe working in civils/i.test(t) && !/\bSA006\b/i.test(t)) {
    add("Safe Working in Civils (unit credit)", true); return out;
  }
  if (/\bihasco\b/i.test(t) && /\bFirst\s+Aid\s+Level\s+\d+\b/i.test(t)) {
    add(t.match(/\bFirst\s+Aid\s+Level\s+\d+\b/i)[0], true); return out;
  }
  const course = recognised.course || "";
  const coded = /^(?:SA\d|NRSWA|PIA)/i.test(course);
  if (coded) splitCourse(course).forEach(c => add(c));
  const mended = mendSplitWords(t);
  for (const [re, label] of KNOWN) {
    const m = mended.match(re);
    if (m) add(typeof label === "function" ? label(m) : label);
  }
  if (!out.length && course) {
    // iHasco printed title or a generic organisation word: keep, but ask for a check unless it is a known title.
    const isGeneric = GENERIC.some(re => re.test(course) && course.length < 12);
    add(course, isGeneric || recognised.body === "iHasco" && !KNOWN.some(([re]) => re.test(course)));
  }
  if (!out.length) {
    const m = mended.match(/(?:successfully\s+(?:completed|achieved|passed)|has\s+been\s+awarded|is\s+awarded)\s+(?:the\s+)?([^\n]{4,90})/i);
    const title = m?.[1]?.trim().replace(/[.,;:]+$/, "");
    if (title && !/^(?:following|course|training|requirements)\b/i.test(title)) add(title, true);
  }
  return out;
}


// Provider-specific evidence rules. Never derive operative units from conditional headers.
export function streetUnits(text) {
  return parseSwqrUnits(text).rows.map(r => ({ title: r.title, expiry: dateUK(r.expiry), uncertain: r.uncertain }));
}
function providerFields(t, r) {
  const date = labels => dateUK(t.match(new RegExp("(?:"+labels+")\\s*[:\\-]?\\s*"+DATE.source,"i"))?.[1]);
  if (!r.issue) r.issue = date("presented on|date assessed|date completed|awarded|certification date");
  if (!r.pass) r.pass = date("date assessed");
  if (!r.name || nameProblem(r.name)) {
    const candidates = [
      /\bIPAF\b/i.test(t) ? t.match(/certificate\s+of\s+qualification\s*\n\s*([^\n]+)/i)?.[1] : "",
      t.match(/(?:this\s+is\s+to\s+certify\s+that|hereby\s+certif(?:y|ies)\s+that|is\s+awarded\s+to|course\s+participant)\s*[:\-]?\s*([^\n]+)/i)?.[1],
      isSwqr(t) ? t.match(/([^\n]+)\n\s*date of birth\b/i)?.[1] : "",
      isSwqr(t) ? t.match(/(?:^|\n)\s*(?:card\s*holder\s*)?name\s*[:\-]?\s*([^\n]{3,60})/i)?.[1] : "",
      /\bihasco\b/i.test(t) ? t.match(/(?:^|\n)\s*([\p{L}\p{M}'’.\- ]{3,70})\s*\n\s*(?:of\s*\n|of\s+[^\n]+|has successfully completed)/iu)?.[1] : ""
    ];
    for (const candidate of candidates) {
      if (!candidate) continue;
      if (isSwqr(t) && nameFragment(candidate)) { r.fragment ||= candidate.trim(); continue; }
      if (!nameProblem(candidate.trim())) { r.name = candidate.trim(); break; }
    }
  }
  if (isSwqr(t)) {
    r.body="SWQR";
    const regs=registrationNumbers(t);
    r.id=regs[0]||r.id;
    // Random OCR fragments on a card (e.g. "Ss Ee") are never kept as a learner name.
    if (r.name && nameFragment(r.name)) { r.fragment=r.name; r.name=""; }
  }
  else if (/\bIPAF\b|International Powered Access Federation/i.test(t)) r.body="IPAF";
  else if (/\bOpenreach\b/i.test(t)) r.body="Openreach";
  return r;
}

const alnum = s => String(s || "").toLowerCase().replace(/[^a-z0-9]/g, "");
/** Lowest OCR confidence among the words that make up `value`, or null when not measurable. */
export function wordConfidence(value, words) {
  if (!words?.length || !value) return null;
  const parts = String(value).split(/\s+/).map(alnum).filter(p => p.length >= 2);
  const whole = alnum(value);
  const confs = [];
  for (const w of words) {
    const k = alnum(w.text);
    if (k.length < 2) continue;
    if (parts.includes(k) || (k.length >= 6 && whole === k)) confs.push(w.conf);
  }
  return confs.length ? Math.min(...confs) : null;
}

const NAME_NOISE = /\b(?:certificate|certify|course|training|award(?:ed)?|level|unit|company|limited|ltd|has|successfully|date|expiry|issued?|the|and|for|with|this|that|qualification)\b/i;
export function nameProblem(name) {
  const n = String(name || "").trim();
  if (!n) return "missing";
  if (/\d/.test(n)) return "Contains numbers — check the name";
  if (!/^[\p{L}\p{M}'’.\- ]+$/u.test(n)) return "Unusual characters — check the name";
  const words = n.split(/\s+/);
  if (words.length < 2) return "Only one word found — check the full name";
  if (words.length > 5) return "Unusually long — check the name";
  if (NAME_NOISE.test(n)) return "Looks like other certificate wording";
  return "";
}

const year = d => +String(d).split(".")[2];
const ord = d => { const [a, b, c] = String(d).split(".").map(Number); return c * 10000 + b * 100 + a; };

/**
 * Openreach accreditation certificates: the learner is printed between the
 * certificate heading and "The above delegate", not next to a Name label.
 * Read the printed module and labelled dates; never derive an expiry or use
 * the accrediting person's NOPS ID as the certificate/learner identifier.
 */
export function parseOpenreachAccreditation(text, layout = null) {
  const raw=String(text||"");
  const ordered=Array.isArray(layout)?layout.map(l=>l.text||"").join("\n"):"";
  const source=[ordered,raw].filter(Boolean);
  const heading=/\b(?:accreditation\s+certificate|certificate\s+of\s+accreditation)\b/i;
  const provider=/\bopenreach\b/i;
  const templateLabels=/date\s+of\s+accreditation/i.test(raw+" "+ordered)&&/accreditation\s+expiry\s+date/i.test(raw+" "+ordered)&&/certification\s*id/i.test(raw+" "+ordered);
  if(!heading.test(raw+" "+ordered)||!provider.test(raw+" "+ordered)&&!templateLabels)return null;
  // Other Openreach layouts use a different heading/learner arrangement.
  if(!/the\s+above\s+delegate\b/i.test(raw+" "+ordered)&&!templateLabels&&!(/date\s+of\s+accreditation/i.test(raw+" "+ordered)&&/accreditation\s+expiry\s+date/i.test(raw+" "+ordered)))return null;
  const out={name:"",title:"",issue:"",expiry:"",id:"",assessor:"",reasons:{},flags:{}};
  const clean=s=>String(s||"").replace(/[ \t\u00a0]+/g," ").trim();
  const readableName=s=>{const n=clean(s);return !nameProblem(n)&&!/(?:openreach|operative|delegate|assessor|accredited|status|maintenance|excavation|nops)/i.test(n)?n:"";};
  // Prefer the visually ordered text when a PDF content stream is out of order.
  for(const t of source) {
    const match=t.match(/\b(?:accreditation\s+certificate|certificate\s+of\s+accreditation)\s*[:–-]?\s*([\p{L}\p{M}'’.\- \t\r\n]{3,90}?)\s*(?=the\s+above\s+delegate\b)/iu);
    const name=readableName(match?.[1]?.replace(/\s+/g," "));
    if(name){out.name=name;break;}
  }
  const titles=[];
  for(const t of source){
    // Restrict code recognition to the qualification section, before the dates.
    // This excludes ID numbers, assessor NOPS references and later footer text.
    const h=t.search(heading);if(h<0)continue;
    const beforeDates=t.slice(h).split(/date\s+of\s+accreditation|accreditation\s+expiry\s+date|certification\s*id|the\s+person\s+that\s+accredited/i)[0];
    const section=beforeDates.split(/following\s+accreditation\s*[:.–-]?/i).at(-1);
    const re=/\b(Q\s*\d{2,3}|S\s*0{0,2}[5-9]|K\s*\d{1,2}|CD\s*\d{1,2})\b(?:[ \t]*[-–:]?[ \t]*([^\n\r]{0,100}))?/gi;
    for(const m of section.matchAll(re)){
      const code=m[1].replace(/\s+/g,"").toUpperCase();
      // A code by itself is enough to identify the module; use only text next
      // to that code rather than generating a qualification description.
      const description=clean(m[2]).replace(/^[–:\-\s]+|[.\s]+$/g,"");
      const title=description&&/\p{L}/u.test(description)&&!/(?:date|certificate|delegate|assessor|NOPS|Openreach)/i.test(description)?code+" "+description:code;
      titles.push({code,title});
    }
  }
  const codes=[...new Set(titles.map(x=>x.code))];
  if(codes.length===1)out.title=titles.filter(x=>x.code===codes[0]).sort((a,b)=>b.title.length-a.title.length)[0].title;
  else if(codes.length>1)out.flags.accreditations="Several Openreach module codes read — check the certificate";
  const datePattern="(\\d{1,2}\\s*[./-]\\s*\\d{1,2}\\s*[./-]\\s*\\d{4}|\\d{1,2}(?:st|nd|rd|th)?\\s+[A-Za-z]{3,9}\\s+\\d{4})";
  function collectDate(labels,field) {
    const matches=source.flatMap(t=>[...t.matchAll(new RegExp("\\b(?:"+labels+")\\s*[:–-]?\\s*"+datePattern,"gi"))].map(m=>dateUK(m[1].replace(/\s*([./-])\s*/g,"$1"))).filter(Boolean));
    const distinct=[...new Set(matches)];
    if(distinct.length===1)out[field]=distinct[0];else if(distinct.length>1)out.flags[field]="Different printed "+field+" dates read — check";
  }
  collectDate("date\\s+of\\s+accreditation|accreditation\\s+date|date\\s+of\\s+issue|issue\\s+date","issue");
  collectDate("accreditation\\s+expiry\\s+date|expiry\\s+date|date\\s+of\\s+expiry|expiry","expiry");
  const ids=source.flatMap(t=>[...t.matchAll(/\bcertification\s*id\s*[:–-]?\s*([A-Z]{2,16}[ \t]*\d{2,14}|[A-Z0-9][A-Z0-9/-]{3,40})\b/gi)].map(m=>m[1].replace(/\s+/g,"").toUpperCase()).filter(x=>/\d/.test(x)));
  const distinctIds=[...new Set(ids)];
  if(distinctIds.length===1)out.id=distinctIds[0];else if(distinctIds.length>1)out.flags.id="Different certification IDs read — check";
  for(const t of source){
    const m=t.match(/the\s+person\s+that\s+accredited\s+this\s+delegate\s+was\s+([\p{L}\p{M}'’.\- \t]{3,80}?)(?=\s*[,;\n]|\s*NOPS\s*ID)/iu);
    const name=readableName(m?.[1]);if(name){out.assessor=name;break;}
  }
  if(!out.name)out.reasons.name="Learner should appear between the accreditation certificate heading and the delegate statement";
  if(!out.title)out.reasons.accreditations="Openreach module code not read — verify the printed code";
  if(!out.issue)out.reasons.issue="Date of Accreditation not read — verify the printed date";
  if(!out.expiry)out.reasons.expiry="Accreditation Expiry Date not read — verify the printed date";
  if(!out.id)out.reasons.id="Certification ID not read — verify the printed ID";
  return out;
}

/**
 * Extract record values plus per-field flags. `words` are OCR words with confidences
 * (omit for PDF text layers, which are read exactly).
 */
export function extract(text, { words = null, layout = null } = {}) {
  const r = providerFields(String(text || ""), recognise(text));
  let accreditations = findAccreditations(text, r);
  const t = String(text || "");
  let body = r.body || BODIES.find(([re]) => re.test(t))?.[1] || "";
  const values = { name: r.name, body, id: r.id, issue: r.issue, expiry: r.expiry, assessor: r.assessor, pass: r.pass, location: "", userid: "" };
  const flags = {};
  const meta = { template: "", reasons: {}, learnerBox: null, employer: "" };
  const openreach = parseOpenreachAccreditation(t, layout);
  if(openreach){
    meta.template="Openreach accreditation certificate";
    meta.reasons={...openreach.reasons};body=values.body="Openreach";
    for(const k of ["name","issue","expiry","id","assessor"])values[k]=openreach[k];
    accreditations=openreach.title?[{title:openreach.title,uncertain:false}]:[];
    Object.assign(flags,openreach.flags);
    if(!values.issue&&!flags.issue)flags.issue="Date of Accreditation not read — check";
    if(!values.id&&!flags.id)flags.id="Certification ID not read — check";
  }
  const cit = openreach?null:parseCitation(t, layout);
  if (cit) {
    // Citation certificate of completion: anchored reading replaces the generic guesses.
    meta.template = "Citation certificate of completion" + (cit.brand ? "" : " (layout only, provider name not found in text)");
    meta.reasons = { ...cit.reasons }; delete meta.reasons.issuePaired; delete meta.reasons.expiryPaired;
    meta.learnerBox = cit.learnerBox; meta.employer = cit.employer;
    values.name = cit.name;
    // Provider: strong Citation evidence only; never from the employer line, learner line or CPD logos.
    let rest = t;
    for (const e of [cit.employer, cit.name]) if (e) rest = rest.split(e).join(" ");
    body = values.body = cit.brand ? "Citation" : BODIES.find(([re]) => re.test(rest))?.[1] || "";
    if (!values.body) meta.reasons.body = "No provider name printed as text (a logo may be an image)";
    if (cit.title) {
      const known = KNOWN.some(([re]) => re.test(cit.title)) || /\b(?:awareness|safety|handling|training|certified|first aid)\b/i.test(cit.title);
      accreditations = [{ title: cit.title, uncertain: !known && !cit.brand }];
    }
    for (const k of ["issue", "expiry"]) {
      const d = dateUK(cit[k]);
      if (d) { values[k] = d; if (cit.reasons[k + "Paired"]) flags[k] = "Label and date printed apart — check"; }
    }
  }
  if (isSwqr(t) || /\bNRSWA\b|street\s+works/i.test(t)) {
    const sw = parseSwqrUnits(t), regs = isSwqr(t) ? registrationNumbers(t) : [];
    meta.kind = "SWQR / street works units" + (sw.role ? " (" + (sw.role === "S" ? "supervisor" : "operative") + " card)" : "");
    meta.swqr = { role: sw.role, rejected: sw.rejected, registrations: regs, notes: sw.rows.filter(x => x.note).map(x => x.title + ": " + x.note) };
    if (r.fragment) meta.reasons.name = "Ignored “" + r.fragment + "” — looks like a fragment of OCR text, not a full name";
    if (regs.length > 1) flags.id = "Different registration numbers printed (" + regs.join(", ") + ") — check front and back match";
    if (sw.rejected.length) flags.accreditations = [sw.rejected.join("; ") + " — not kept", ...meta.swqr.notes].join("; ") + " — check the card";
    if (!sw.rows.length && isSwqr(t)) {
      // Front of a card: no units printed. Never fall back to generic wording such as "NRSWA".
      accreditations = [];
      meta.reasons.accreditations = "No units printed on this side — merge it with the back of the card";
    }
    if (!values.name && sw.rows.length && !r.fragment && !meta.reasons.name) meta.reasons.name = "No learner name on this side — it is usually on the front of the card";
  }
  const unitDates = accreditations.map(a => a.expiry).filter(Boolean);
  if (unitDates.length === accreditations.length && unitDates.length) values.expiry = unitDates.slice().sort((a,b)=>ord(a)-ord(b))[0];
  const low = v => { const c = wordConfidence(v, words); return c !== null && c < LOW_CONFIDENCE; };

  const np = nameProblem(values.name);
  if (np) flags.name = cit?.nameNote === "ambiguous" && !values.name ? "Several possible names — enter the learner" : np;
  else if (cit?.nameNote) flags.name = cit.nameNote;
  else if (low(values.name)) flags.name = "Low reading confidence — check spelling";

  if (!accreditations.length && !flags.accreditations) flags.accreditations = "missing";
  else if (flags.accreditations) {}
  else if (meta.swqr?.notes.length) flags.accreditations = meta.swqr.notes.join("; ");
  else if (accreditations.some(a => a.uncertain)) flags.accreditations = "Title inferred from wording — check";
  else if (accreditations.some(a => low(a.title))) flags.accreditations = "Low reading confidence — check";

  const expiries = [...new Set([...t.matchAll(new RegExp("(?:expiry date|expiration date|date of expiry|expiry|expires|valid until|valid to)\\s*[:\\-]?\\s*" + DATE.source, "gi"))].map(m => dateUK(m[1])).filter(Boolean))];
  if (!values.expiry && !flags.expiry) flags.expiry = "missing";
  else if (expiries.length > 1 && !(unitDates.length && unitDates.length === accreditations.length)) flags.expiry = "Several expiry dates printed: " + expiries.join(", ");
  for (const k of ["issue", "expiry", "pass"]) {
    const v = values[k];
    if (!v || flags[k]) continue;
    if (year(v) < 1970 || year(v) > 2100) flags[k] = "Unusual year — check";
    else if (low(v)) flags[k] = "Low reading confidence — check";
  }
  if (values.issue && values.expiry && ord(values.issue) > ord(values.expiry)) {
    flags.issue = flags.expiry = "Issue date is after expiry date — check";
  }
  if (values.id && low(values.id)) flags.id = "Low reading confidence — check";

  const suggestions = [];
  if (!values.expiry && values.issue && body === "Smart Awards" && accreditations.some(a => /^SA\d/i.test(a.title))) {
    suggestions.push({ field: "expiry", value: shiftYears(values.issue, 3), label: "Smart Awards issue + 3 years" });
  }
  if (!values.expiry && (values.pass || values.issue) && body === "IPAF") {
    const [d,m,y] = (values.pass || values.issue).split(".").map(Number);
    if (m >= 1 && m <= 12 && y >= 1970 && y <= 2095) {
      const end = new Date(Date.UTC(y+5,m,0)).getUTCDate();
      suggestions.push({field:"expiry",value:[String(end).padStart(2,"0"),String(m).padStart(2,"0"),y+5].join("."),label:"IPAF five years, month end (verify)"});
    }
  }
  return { values, accreditations: accreditations.map(a => ({ title: a.title, expiry: a.expiry || "", module: "" })), flags, suggestions, meta };
}

/**
 * Combine two independent readings of the same document. Agreement raises confidence;
 * disagreement keeps the more certain value and flags it.
 */
export function combine(a, b) {
  const anchored = x=>x.meta?.template?.startsWith("Openreach");
  if(anchored(b)&&!anchored(a))return combine(b,a);
  if(anchored(a)&&!anchored(b)){
    // Sparse OCR without the template heading is not sufficient evidence for
    // a recipient, module or certification ID. Keep only labelled date recovery.
    b={...b,values:{...b.values,name:"",body:"",id:"",assessor:"",issue:"",expiry:""},accreditations:[]};
  }
  const values = { ...a.values }, flags = { ...a.flags };
  const lowFlag = f => !f || /confidence/i.test(f);
  for (const k of FIELDS) {
    const va = a.values[k], vb = b.values[k];
    if (!vb) continue;
    if (!va && anchored(a) && /Different printed|Different certification/.test(a.flags[k]||"")) continue;
    if (!va) { values[k] = vb; if (b.flags[k]) flags[k] = b.flags[k]; else delete flags[k]; continue; }
    if (alnum(va) === alnum(vb)) { if (lowFlag(a.flags[k]) || lowFlag(b.flags[k])) delete flags[k]; continue; }
    if (a.flags[k] && !b.flags[k]) { values[k] = vb; flags[k] = "Readings disagree (also read “" + va + "”) — check"; }
    else flags[k] = "Readings disagree (also read “" + vb + "”) — check";
  }
  let accreditations = a.accreditations;
  if (anchored(a)&&anchored(b)&&a.accreditations.length&&b.accreditations.length&&a.accreditations.map(x=>normTitle(x.title).split(" ")[0]).join("|")!==b.accreditations.map(x=>normTitle(x.title).split(" ")[0]).join("|")){
    flags.accreditations="Different Openreach module codes read — check";
  } else if (anchored(a)&&/Several Openreach/.test(a.flags.accreditations||"")) {
    // Do not let a second reading clear a conflict from the original evidence.
  } else if (!accreditations.length && b.accreditations.length) {
    accreditations = b.accreditations;
    if (b.flags.accreditations) flags.accreditations = b.flags.accreditations; else delete flags.accreditations;
  } else if (accreditations.length && b.accreditations.length && lowFlag(a.flags.accreditations) &&
    a.accreditations.map(x => normTitle(x.title)).join("|") === b.accreditations.map(x => normTitle(x.title)).join("|")) {
    delete flags.accreditations;
  }
  if (values.expiry) { if (flags.expiry === "missing") delete flags.expiry; }
  if (values.name && flags.name === "missing") delete flags.name;
  const meta = a.meta?.template || !b.meta ? a.meta : b.meta;
  return { values, accreditations, flags, suggestions: a.suggestions.length ? a.suggestions : b.suggestions, meta };
}

/** Does this extraction still have required gaps or doubts worth a second reading? */
export const needsSecondPass = x => REQUIRED.some(k => x.flags[k]) || Object.keys(x.flags).length > 0;

/**
 * Reconcile a learner name from the PDF text layer with one read by local OCR.
 * Returns { name, flag, note }. Never invents: the result is one of the two printed readings or blank.
 */
export function reconcileName(textName, ocrName, ocrConf = null) {
  const t = String(textName || "").trim(), o = String(ocrName || "").trim();
  const conf = Number.isFinite(ocrConf) ? ocrConf : null;
  if (!o) return { name: t, flag: "", note: "OCR did not confirm the name" };
  if (conf !== null && conf < 50) return { name: t, flag: "", note: "OCR read “" + o + "” with low confidence (" + Math.round(conf) + "%); not used" };
  if (!t || nameProblem(t) === "missing") return { name: o, flag: conf !== null && conf < LOW_CONFIDENCE ? "Low reading confidence (local OCR) — check spelling" : "Read with local OCR — check spelling", note: "Name read with local OCR" };
  if (alnum(t) === alnum(o)) {
    if (t.replace(/\s+/g, "") === o.replace(/\s+/g, "") && t !== o && nameProblem(o) === "") return { name: o, flag: "Spacing taken from OCR — check", note: "Text layer spacing corrected by OCR" };
    return { name: t, flag: "", note: "OCR agrees with the text layer" };
  }
  return { name: t, flag: "Readings disagree (also read “" + o + "”) — check", note: "Text layer and OCR disagree" };
}

