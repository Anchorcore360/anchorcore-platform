import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const sql=read('db/control-centre-staged.sql'), js=read('control-centre/control.js'), html=read('control-centre/index.html'),css=read('control-centre/control.css');
test('all privileged database methods use membership and MFA gate',()=>{
  for(const action of ['read_section','set_login','save_policy','log_access']){
    const body=sql.split('create function rrta_control_private.'+action+'(')[1].split('$$;')[0];
    assert.match(body,/perform rrta_control_private\.require_admin\(\)/);
  }
  assert.match(sql,/a\.user_id=auth\.uid\(\) and a\.enabled/);
  assert.match(sql,/s\.id::text=auth\.jwt\(\)->>'session_id'/);
  assert.match(sql,/coalesce\(auth\.jwt\(\)->>'aal',''\) <> 'aal2'/);
  assert.match(sql,/email_confirmed_at is not null/);
  assert.doesNotMatch(sql,/raw_user_meta_data|insert into rrta_control_private\.admins/i);
});
test('no anonymous grants or direct private table access',()=>{
  assert.match(sql,/revoke all on all tables in schema rrta_control_private from public, anon, authenticated/);
  assert.equal((sql.match(/enable row level security/g)||[]).length,4);
  assert.equal((sql.match(/create function public\..*security invoker/g)||[]).length,5);
  assert.doesNotMatch(sql,/grant[^;]*to anon/i);
});
test('workforce control protects admins and only toggles standard roles',()=>{
  assert.match(sql,/p_user=auth\.uid\(\)/);
  assert.match(sql,/where user_id=p_user/);
  assert.match(sql,/p\.role='learner' and p\.permission_level='standard'/);
  assert.match(sql,/set login_enabled=p_enabled/);
  assert.doesNotMatch(sql,/update auth\.users|set role=/i);
});
test('report excludes test courses and uses distinct started learners',()=>{
  assert.match(sql,/where c\.is_test is false/);
  assert.match(sql,/Europe\/London/);
  assert.match(sql,/count\(distinct learner_id\)/);
});
test('browser defaults to locked, uses non-persistent admin session and safe DOM output',()=>{
  assert.match(html,/id="workspace"[^>]*hidden/);
  assert.match(js,/persistSession:false/);
  assert.match(js,/rrta_control_entitled/);
  assert.match(js,/data\.currentLevel==='aal2'/);
  assert.match(js,/textContent/);
  assert.doesNotMatch(js,/innerHTML|service_role/);
  assert.match(css,/@media\(max-width:800px\)/);
});
test('no live policy publication, no implicit access provisioning',()=>{
  assert.match(js,/These are not published to the workforce/);
  assert.match(sql,/where id=p_id and version=p_version/);
  assert.doesNotMatch(sql,/anchorcore360@/i);
});

test('activity is based on recorded milestones, latest sign-ins and bounded dates',()=>{
  assert.match(sql,/p_to-p_from > 366/);
  assert.match(sql,/u.last_sign_in_at >= period_start/);
  assert.match(sql,/Learning started/);
  assert.match(sql,/Learning completed/);
  assert.match(sql,/limit 1000/);
  assert.doesNotMatch(sql,/l\.details|a\.suspend_data/);
  assert.match(js,/not every login/);
});
test('provider totals deduplicate learners across courses and exports identify reporting dates',()=>{
  assert.match(sql,/from records group by provider/);
  assert.match(sql,/count\(distinct learner_id\) filter\(where completed\)/);
  assert.match(js,/Period start \(UK\)/);
  assert.match(js,/Export provider totals/);
});
test('policy saves preserve revision body and do not overwrite history',()=>{
  assert.match(sql,/primary key\(policy_id,version\)/);
  assert.match(sql,/insert into rrta_control_private\.policy_revisions/);
  assert.match(js,/Version history/);
});
test('expiry, enhanced protected accounts, and session audit deduplication are checked',()=>{
  assert.match(sql,/s.not_after is null or s.not_after > now\(\)/);
  assert.match(sql,/pa.academy_admin or pa.manage_users or pa.compliance_all/);
  assert.match(sql,/create unique index control_signin_once/);
  assert.match(sql,/on conflict do nothing/);
});

test('invitation setup uses an existing session, checks membership and strips tokens from URL',()=>{
  assert.match(js,/\['invite','recovery'\]\.includes\(callbackType\)/);
  assert.match(js,/history\.replaceState/);
  assert.match(js,/client\.auth\.setSession\(setupTokens\)/);
  assert.match(js,/client\.auth\.updateUser\(\{password\}\)/);
  assert.match(js,/if\(!setupAuthorized\|\|signInBusy\)return/);
  assert.match(html,/minlength="14"/);
  assert.doesNotMatch(js,/signUp\(/);
});

test('control-only identity uses a private reservation and cannot become a workforce profile',()=>{
  const isolation=read('db/control-centre-admin-isolation.sql');
  assert.match(isolation,/reserved_accounts enable row level security/);
  assert.match(isolation,/revoke all on rrta_control_private\.reserved_accounts from public,anon,authenticated/);
  assert.match(isolation,/join rrta_control_private\.reserved_accounts r on r\.bound_user_id=a\.user_id/);
  assert.match(isolation,/lower\(btrim\(u\.email\)\)=r\.email/);
  assert.match(isolation,/not exists\(select 1 from public\.profiles p where p\.id=u\.id\)/);
  assert.match(isolation,/before insert or update of id on public\.profiles/);
  assert.doesNotMatch(isolation,/anchorcore360@/i);
});

test('password recovery uses fixed HTTPS redirect and does not create or permit accounts',()=>{
  assert.match(html,/id="recoverPassword" type="button"/);
  assert.match(js,/resetPasswordForEmail\(emailField\.value\.trim\(\),\{redirectTo:'https:\/\/rrtalearningplatform\.netlify\.app\/control-centre\/'\}\)/);
  assert.match(js,/If this email is eligible/);
  assert.doesNotMatch(js,/signUp\(/);
});

test('account readiness is read-only, protected by the existing MFA gate and minimal fields',()=>{
  const review=read('db/control-centre-account-review.sql');
  assert.match(review,/perform rrta_control_private\.require_admin\(\)/);
  assert.match(review,/read_section\('users',null,null\)/);
  assert.match(review,/reserved_accounts/);
  assert.match(review,/security invoker/);
  assert.doesNotMatch(review,/encrypted_password|refresh_token|update public\.profiles|update auth\.users/i);
  assert.match(js,/rrta_control_account_review/);
  assert.match(js,/Password change pending/);
  assert.match(js,/People without linked sign-in/);
  assert.match(js,/issuing temporary passwords from the control centre is not enabled yet/);
});
test('recovery displays rate-limit guidance instead of silently claiming delivery',()=>{
  assert.match(js,/over_email_send_rate_limit/);
  assert.match(js,/Email requests are temporarily limited/);
});
test('operations are locked behind the existing administrator and MFA checks',()=>{
  const ops=read('db/control-centre-system-operations.sql');
  assert.equal((ops.match(/perform rrta_control_private\.require_admin\(\)/g)||[]).length,3);
  assert.match(ops,/work_items enable row level security/);
  assert.match(ops,/revoke all on rrta_control_private\.work_items from public,anon,authenticated/);
  assert.equal((ops.match(/security invoker/g)||[]).length,3);
  assert.doesNotMatch(ops,/update public\.profiles|update auth\.users|encrypted_password|refresh_token/);
});
test('roadmap writes use optimistic concurrency and metadata-only audit',()=>{
  const ops=read('db/control-centre-system-operations.sql');
  assert.match(ops,/where id=p_id and version=p_version/);
  assert.match(ops,/Development item created/);
  assert.match(ops,/events\(actor_id,action,target_id\)/);
  assert.match(js,/p_version:item\?\.version\?\?0/);
  assert.match(js,/Do not enter workforce personal information/);
});
test('system health does not imply external monitoring or backup verification',()=>{
  assert.match(js,/point-in-time database check/);
  assert.match(js,/Live deployment status is not polled here/);
  assert.match(js,/No automatic deployments/);
  assert.match(js,/There is no automatic AI monitoring or repair/);
  assert.match(html,/data-section="health"/);
  assert.match(js,/rrta_control_system_health/);
});


test('Control Centre reuses the Academy logo and accessible compact navigation',()=>{
  assert.match(html,/src="\.\.\/assets\/rrta-academy-sidebar\.webp"/);
  assert.doesNotMatch(html,/class="mark">R</);
  assert.match(css,/\.control-sidebar\.expanded\{width:min\(258px/);
  assert.match(css,/--rail-width:68px/);
  assert.match(css,/background-image:url\('\.\.\/assets\/rrta-academy-sidebar\.webp'\)/);
  for(const page of ['overview','users','usage','learning','policies','security','health','ai','development']){
    assert.match(html,new RegExp('data-section="'+page+'" aria-label="[^"]+"'));
  }
  assert.match(html,/id="navToggle"[^>]*aria-controls="nav" aria-expanded="false"/);
  assert.match(js,/pointerenter/);
  assert.match(js,/e\.key==='Escape'/);
  assert.match(js,/filter='';setNavExpanded\(false\);render\(\)/);
});
