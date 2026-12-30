/* Presentation only. A staged package is never converted to a live course here. */
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.RRTACatalogue=api;})(typeof globalThis!=='undefined'?globalThis:this,function(){
  'use strict';
  const categories=['Health & Safety','Telecoms & Technical','First Aid','Compliance','Professional Development','Inductions','Management & Leadership','Other'];
  const clean=v=>String(v??'').trim();
  function category(title,provided){
    const exact=categories.find(x=>x.toLowerCase()===clean(provided).toLowerCase());if(exact)return exact;
    const t=clean(title).toLowerCase();
    if(/\baed\b|first aid|\bfirst-aid\b|\bappointed persons? (?:in the )?workplace\b|\bfaw\b|\bcpr\b|defibrillat|life support/.test(t))return categories[2];
    if(/induction|onboarding/.test(t))return categories[5];
    if(/gdpr|data protection|anti-harassment|sexual harassment|equality|cyber/.test(t))return categories[3];
    if(/environmental awareness|personal protective equipment|slips[,]? trips and falls|noise awareness|hand-arm vibration|ladder awareness|powerline safety|risk assessment/.test(t))return categories[0];
    if(/appraisal skills|coaching|conflict management/.test(t))return categories[6];
    if(/complaint handling|managing stress|mental health/.test(t))return categories[4];
    if(/manager|management|leadership|supervis|appraisal/.test(t)&&!/manual handling|traffic management|dust management/.test(t))return categories[6];
    if(/silica|dust|asbestos|abrasive|manual handling|safe moving and handling|driving at work|safety|hazard|risk assessment|fire|\bppe\b|confined space|working at height|coshh/.test(t))return categories[0];
    if(/telecom|fibre|fiber|street works|nrswa|openreach|smart awards|\bpia\b|\bsa\d{3}\b|civils|traffic management|\bpoles?\b|\bducts?\b/.test(t))return categories[1];
    if(/gdpr|data protection|compliance|equality|sexual harassment|safeguard|bribery|cyber|modern slavery/.test(t))return categories[3];
    if(/customer service|conduct|communication|professional|wellbeing|mental health|teamwork/.test(t))return categories[4];
    return categories[7];
  }
  function provider(value){const p=clean(value);if(/^pro[\s-]*trainings(?:\.uk)?$/i.test(p))return 'ProTrainings';if(/^rrta(?: academy)?$|^rapid response(?: training academy)?$/i.test(p))return 'RRTA Academy';return p||'Not specified';}
  function art(title,cat){if(/mental health/i.test(title))return 'mental-health';if(/environmental awareness/i.test(title))return 'environment';if(/managing stress/i.test(title))return 'stress';if(/appraisal skills/i.test(title))return 'appraisal';if(/coaching/i.test(title))return 'coaching';if(/conflict management/i.test(title))return 'conflict';if(/complaint handling/i.test(title))return 'complaints';if(/abrasive wheels/i.test(title))return 'abrasive';if(/working at height/i.test(title))return 'height';if(/risk assessment/i.test(title))return 'risk-assessment';if(/personal protective equipment/i.test(title))return 'ppe';if(/slips[,]? trips and falls/i.test(title))return 'slips';if(/noise awareness/i.test(title))return 'noise';if(/hand-arm vibration/i.test(title))return 'vibration';if(/ladder awareness/i.test(title))return 'ladder';if(/powerline safety/i.test(title))return 'powerline';if(/anti-harassment and bullying/i.test(title))return 'harassment';if(/fire safety principles|fire warden/i.test(title))return 'fire';if(/asbestos/i.test(title))return 'asbestos';if(/basic health/i.test(title))return 'health-safety';if(/coshh/i.test(title))return 'coshh';if(/cyber security/i.test(title))return 'cyber';if(/data protection|gdpr/i.test(title))return 'gdpr';if(/driving at work/i.test(title))return 'driving';if(/dse\/vdu/i.test(title))return 'dse';if(/equality and diversity/i.test(title))return 'equality';if(/fire safety awareness/i.test(title))return 'fire';if(/confined spaces/i.test(title))return 'confined';if(/safe moving and handling|manual handling/i.test(title))return 'manual';if(/sexual harassment/i.test(title))return 'harassment';if(/electrical safety/i.test(title))return 'electrical';if(/\baed\b|defibrillat/i.test(title))return 'aed';if(cat===categories[7])return 'unclassified';if(/silica|dust/i.test(title))return 'dust';if(cat===categories[2])return 'firstaid';if(cat===categories[0]||cat===categories[1])return 'technical';return 'professional';}
  function normalCourse(c){
    const title=clean(c.title)||'Untitled course',cat=category(title,c.category);
    const minutes=Number(c.duration_minutes);
    return {id:clean(c.id),kind:'online',title,category:cat,provider:provider(c.provider),status:c.awaiting_scorm?'Awaiting SCORM':c.is_test?'Demo':c.is_active?'Active':'Disabled',description:clean(c.description),minutes:Number.isFinite(minutes)&&minutes>0?minutes:null,art:art(title,cat),raw:c};
  }
  function normalPackage(p,copies){
    const title=clean(p.display_name)||clean(p.original_title)||'Untitled SCORM upload',cat=category(title);
    const validated=p.validation_status==='validated';
    return {id:clean(p.package),kind:'staged',title,category:cat,provider:provider(p.supplier?.name||(p.package===preferredCustomerServicePackage&&title.toLowerCase()===customerServiceTitle?'RRTA Academy':'')),status:validated?'Private pilot':'Needs validation',description:validated?'Validated SCORM package, available for isolated administrator testing.':'Uploaded package awaiting successful validation.',minutes:null,art:art(title,cat),copies,raw:p};
  }
  function build(courses,packages){
    const active=(packages||[]).filter(p=>!p.archived&&p.validation_status==='validated');
    const live=(courses||[]).map(normalCourse);
    // Suppress only confirmed same-owner identical ZIPs, never group by similar course titles.
    const byId=new Map(active.map(p=>[p.package,p])),seen=new Set(),staged=[];
    const ranked=[...active].sort((a,b)=>Number(b.package===preferredCustomerServicePackage)-Number(a.package===preferredCustomerServicePackage)||Number(b.validation_status==='validated')-Number(a.validation_status==='validated')||Number(b.pilot?.attempts||0)-Number(a.pilot?.attempts||0)||clean(b.uploaded_at).localeCompare(clean(a.uploaded_at))||clean(a.package).localeCompare(clean(b.package)));
    for(const p of ranked){
      if(seen.has(p.package))continue;
      const group=new Set([p.package]);
      for(const d of p.duplicates||[])if(d.mine&&!d.archived&&byId.has(d.package)&&p.fingerprint&&byId.get(d.package).fingerprint===p.fingerprint)group.add(d.package);
      for(const id of group)seen.add(id);
      staged.push(normalPackage(p,group.size));
    }
    return [...live,...staged].sort((a,b)=>a.title.localeCompare(b.title)||a.kind.localeCompare(b.kind));
  }
  // User-selected Customer Service SCORM revision. This only changes the admin
  // course library display; it never changes online_courses or assignment data.
  const preferredCustomerServicePackage='06e40947-433d-4d87-bce1-d16bb0db2be7';
  const customerServiceTitle='customer service & professional conduct';
  const isCustomerService=c=>clean(c.title).toLowerCase()===customerServiceTitle;
  function catalogueVersions(items,{showOlder=false}={}){
    const preferred=items.some(c=>c.kind==='staged'&&c.id===preferredCustomerServicePackage&&c.status==='Private pilot'&&isCustomerService(c));
    const older=preferred?items.filter(c=>c.kind==='online'&&c.status==='Active'&&isCustomerService(c)):[];
    const olderIds=new Set(older.map(c=>c.id));
    return {items:items.filter(c=>showOlder||c.kind!=='online'||!olderIds.has(c.id)),olderIds};
  }
  // Catalogue display preferences are separate from assignment eligibility.
  const fibreDemoTitle='rrta scorm demo: working safely around fibre installations';
  const visibilityKey=c=>c.kind+':'+c.id;
  function defaultVisible(c){return !(c.kind==='online'&&c.raw?.is_test===true&&clean(c.title).toLowerCase()===fibreDemoTitle)}
  function visibility(c,overrides={}){const key=visibilityKey(c);return Object.hasOwn(overrides,key)&&typeof overrides[key]==='boolean'?overrides[key]:defaultVisible(c)}
  function assignable(c){return !!(c&&c.id&&c.is_active===true&&c.awaiting_scorm!==true&&c.is_test!==true&&clean(c.launch_url));}
  function selectedAssignment(courses,requested){return (courses||[]).find(c=>assignable(c)&&String(c.id)===String(requested||''))?.id||'';}
  function filter(items,opts={}){
    const q=clean(opts.query).toLowerCase();
    return items.filter(c=>(!opts.category||c.category===opts.category)&&(!opts.provider||c.provider===opts.provider)&&(!opts.status||c.status===opts.status)&&(!opts.kind||c.kind===opts.kind)&&(!q||[c.title,c.provider,c.category,c.description].join(' ').toLowerCase().includes(q)));
  }
  return {categories,build,filter,category,art,provider,catalogueVersions,visibility,visibilityKey,assignable,selectedAssignment};
});
