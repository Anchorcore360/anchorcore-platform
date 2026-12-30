// Shared SCORM 1.2 learner runtime, staged only. No admin pilot tables or official
// course records are written here. Production adapters must implement atomic CAS.
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { validateSnapshot, finaliseAttempt, addTimespan } from './runtime12.mjs';
import { tryNormaliseOrigin } from './origins.mjs';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SHA = /^[a-f0-9]{64}$/;
const TOKEN = /^[A-Za-z0-9_-]{43}$/;
const ttl = 3 * 60 * 60 * 1000;
const hash = value => createHash('sha256').update(value).digest('hex');
const randomToken = () => randomBytes(32).toString('base64url');
export class LearnerError extends Error {
  constructor(status, code) { super(code); this.status = status; this.code = code; }
}
const deny = (status, code) => { throw new LearnerError(status, code); };

export async function authorizeAssignment({ auth, assignmentId }) {
  if (!UUID.test(assignmentId || '')) deny(400, 'invalid_assignment');
  const user = await auth.getUser();
  if (!UUID.test(user?.id || '')) deny(401, 'sign_in_required');
  const [profile, portal] = await Promise.all([auth.getProfile(user.id), auth.getPortalAccess(user.id)]);
  if (!profile || profile.account_status !== 'active' || profile.login_enabled === false ||
      profile.must_change_password === true ||
      String(profile.organisational_access_role || '').toLowerCase() === 'external' ||
      String(profile.portal_access_role || '').toLowerCase() === 'external' ||
      !(portal?.learner_portal === true || profile.permission_level === 'super_user' || String(profile.role || '').toLowerCase() === 'learner')) {
    deny(403, 'learner_access_required');
  }
  // Check ownership even when database RLS already scopes these rows.
  const assignment = await auth.getAssignment(assignmentId, user.id);
  if (!assignment || assignment.id !== assignmentId || assignment.learner_id !== user.id) deny(404, 'assignment_not_found');
  const course = assignment.online_courses;
  if (!UUID.test(course?.id || '') || assignment.course_id !== course.id || course.is_active !== true ||
      (course.is_test === true && !/^rrta-scorm-pilot-[0-9a-f-]{36}$/.test(course.slug||'')) || course.scorm_version !== '1.2') deny(409, 'course_unavailable');
  return { userId: user.id, assignmentId, courseId: course.id, ...(course.is_test===true?{testCourse:true}:{}) };
}

export function requirePublication(p, courseId, testUserId = null) {
  const privateTest=!!p?.test_learner_id, workspaceTrial=p?.workspace_trial===true;
  if(workspaceTrial&&(privateTest||!UUID.test(testUserId||'')))deny(423,'publication_not_approved');
  if (!p || p.course_id !== courseId || !UUID.test(p.id || '') || !UUID.test(p.package_id || '') ||
      !SHA.test(p.sha256 || '') || p.enabled !== true || p.archived === true ||
      p.licence_confirmed !== true || (privateTest || workspaceTrial ? (!UUID.test(testUserId||'')||(!workspaceTrial&&p.test_learner_id!==testUserId)||p.supplier_suspended===true||p.supplier_approved!==true||p.data_sharing_reviewed!==true||!Array.isArray(p.allowed_origins)||p.allowed_origins.some(o=>tryNormaliseOrigin(o)!==o)) : (testUserId!==null||p.data_sharing_reviewed!==true||p.desktop_playback_verified!==true||p.android_playback_verified!==true||p.reporting_verified!==true||p.supplier_approved!==true))) deny(423, 'publication_not_approved');
  // Mastery score is defined by the immutable published version, not the client.
  if (p.mastery_score != null && p.mastery_score !== '' &&
      (typeof p.mastery_score !== 'number' || !Number.isFinite(p.mastery_score) || p.mastery_score < 0 || p.mastery_score > 100)) {
    deny(423, 'publication_invalid');
  }
  if (p.max_attempts != null && (!Number.isSafeInteger(p.max_attempts) || p.max_attempts < 1 || p.max_attempts > 100)) deny(423, 'publication_invalid');
  return p;
}

const pinMatches = (record, subject, p) =>
  record.userId === subject.userId && record.assignmentId === subject.assignmentId &&
  record.courseId === subject.courseId && record.publicationId === p.id && record.sha256 === p.sha256;
const attemptNumber = record => record.attemptNumber || 1;
const canRetry = (record, publication) => record.closed === true && ['failed','incomplete'].includes(record.reportedStatus) && attemptNumber(record) < (publication.max_attempts ?? 1);
const summary = (record, publication) => ({
  attempt_id: record.attemptId,
  attempt_number: attemptNumber(record),
  can_retry: canRetry(record, publication),
  reported_status: record.reportedStatus,
  reported_score: record.reportedScore,
  bookmark: record.bookmark,
  suspended: record.exitMode === 'suspend',
  closed: record.closed,
  total_time: record.totalTime,
  verified: false,
  certificate_eligible: false
});

// CAS contract: load(assignmentId) => null or server record with integer revision.
// compareAndSwap(assignmentId, expectedRevision, next) => boolean; null revision means
// insert only if absent; update must compare revision atomically. The adapter must
// protect these records from direct learner writes and preserve audit history.
export function learnerRuntime({ store, publications, verification, privateTestOnly = false, now = () => Date.now() }) {
  async function context(auth, assignmentId) {
    const subject = await authorizeAssignment({ auth, assignmentId });
    const candidate=await publications.getActive(subject.courseId);
    if(candidate?.workspace_trial===true)subject.testCourse=true; // bounded trial storage, never verified certificate eligibility
    if(privateTestOnly&&!subject.testCourse)deny(423,'publication_not_approved');
    const publication = requirePublication(candidate, subject.courseId, subject.testCourse?subject.userId:null);
    return { subject, publication };
  }
  async function launch({ auth, assignmentId, mode = 'resume', previousAttemptId }) {
    if (!['resume','retry'].includes(mode) || (mode === 'retry' && !UUID.test(previousAttemptId || ''))) deny(400, 'invalid_launch_mode');
    const { subject, publication: p } = await context(auth, assignmentId);
    for (let tries = 0; tries < 3; tries++) {
      const existing = await store.load(assignmentId);
      if (existing && !pinMatches(existing, subject, p)) deny(409, 'attempt_version_mismatch');
      const retry = mode === 'retry';
      if (retry && (!existing || existing.attemptId !== previousAttemptId || !canRetry(existing,p))) deny(409,'retry_not_available');
      if (!retry && existing?.closed) deny(409, 'attempt_already_finished');
      const token = randomToken(), contentToken = randomToken(), nonce = randomToken();
      const base = existing && !retry ? { ...existing } : {
        ...subject, publicationId: p.id, sha256: p.sha256, attemptId: randomUUID(),
        externalLearnerId: existing?.externalLearnerId || 'RRTA-' + randomBytes(16).toString('hex'),
        attemptNumber: retry ? attemptNumber(existing) + 1 : 1,
        startedAt: new Date(now()).toISOString(),
        finishedAt: null,
        values: [], reportedStatus: 'not attempted', reportedScore: '', bookmark: '',
        exitMode: '', totalTime: '0000:00:00.00', closed: false, sessionCount: 0
      };
      // A device switch or expired session can leave the latest acknowledged
      // session time in the snapshot without LMSFinish. Carry it forward once.
      if (existing && !retry && !existing.session?.ended) {
        const acknowledged = existing.values.find(([key]) => key === 'cmi.core.session_time')?.[1] || '';
        base.totalTime = addTimespan(existing.totalTime, acknowledged);
        base.values = existing.values.filter(([key]) => key !== 'cmi.core.session_time' && key !== 'cmi.core.exit');
      }
      const initial = {
        student_id: base.externalLearnerId, student_name: 'RRTA Learner',
        credit: 'credit', lesson_mode: 'normal',
        entry: existing && !retry ? 'resume' : 'ab-initio', total_time: base.totalTime,
        mastery_score: p.mastery_score == null ? '' : String(p.mastery_score),
        values: base.values.filter(([key]) => key !== 'cmi.core.session_time' && key !== 'cmi.core.exit')
      };
      const persisted = {
        ...base, revision: (existing?.revision || 0) + 1, sessionCount: base.sessionCount + 1,
        session: { tokenHash: hash(token), contentHash: hash(contentToken), nonce, initial, expiresAt: now() + ttl, lastSeq: 0, lastDigest: null, initialized: false, ended: false }
      };
      if (await store.compareAndSwap(assignmentId, existing?.revision ?? null, persisted)) {
        return {
          session_token: token, content_token: contentToken, nonce, expires_at: persisted.session.expiresAt,
          publication_id: p.id, content_sha256: p.sha256,
          attempt: summary(persisted,p), initial
        };
      }
    }
    deny(409, 'concurrent_launch');
  }

  async function commit({ auth, assignmentId, token, message }) {
    if (!TOKEN.test(token || '') || !message || typeof message !== 'object' ||
        !['initialize','commit','finish'].includes(message.type) ||
        !Number.isSafeInteger(message.seq) || message.seq < 1 || message.seq > 1000000) deny(400, 'invalid_message');
    if (Object.keys(message).some(k => !['type','seq','values','reason'].includes(k))) deny(400, 'invalid_message');
    if (message.reason !== undefined && (message.type !== 'commit' || !['pagehide','hidden'].includes(message.reason))) deny(400, 'invalid_message');
    if (message.type === 'initialize' && message.values !== undefined) deny(400, 'invalid_message');
    if (message.type !== 'initialize' && (!Array.isArray(message.values) || message.values.length > 4000)) deny(422, 'invalid_cmi');
    const serialized = JSON.stringify(message);
    if (Buffer.byteLength(serialized) > 512 * 1024) deny(413, 'message_too_large');
    const digest = hash(serialized);
    const { subject, publication: p } = await context(auth, assignmentId);
    for (let tries = 0; tries < 3; tries++) {
      const old = await store.load(assignmentId);
      if (!old || !pinMatches(old, subject, p) || old.session?.tokenHash !== hash(token)) deny(404, 'session_not_found');
      const s = old.session;
      if (s.expiresAt <= now()) deny(410, 'session_expired');
      // A lost response can be retried with the identical last message, even after finish.
      if (message.seq === s.lastSeq && digest === s.lastDigest) return { ok: true, duplicate: true, attempt: summary(old,p) };
      if (s.ended || old.closed || message.seq !== s.lastSeq + 1) deny(409, 'session_sequence_conflict');
      if (message.type === 'initialize' ? s.initialized : !s.initialized) deny(409, 'runtime_not_ready');

      const next = { ...old, revision: old.revision + 1, session: { ...s, lastSeq: message.seq, lastDigest: digest, initialized: true } };
      if (message.type !== 'initialize') {
        const checked = validateSnapshot(message.values);
        if (!checked.ok) deny(422, 'invalid_cmi');
        const get = checked.get;
        next.values = checked.values; next.reportedStatus = get('cmi.core.lesson_status');
        next.reportedScore = get('cmi.core.score.raw'); next.bookmark = get('cmi.core.lesson_location');
        next.exitMode = get('cmi.core.exit');
        if (message.type === 'finish') {
          // Do not upgrade a suspend event to completed/passed.
          if (next.exitMode !== 'suspend') {
            const final = finaliseAttempt({ get, totalTime: old.totalTime, masteryScore: p.mastery_score ?? '', credit: 'credit' });
            next.reportedStatus = final.lesson_status; next.totalTime = final.total_time; next.closed = true; next.finishedAt = new Date(now()).toISOString();
          } else {
            const final = finaliseAttempt({ get, totalTime: old.totalTime, masteryScore: '', credit: 'no-credit' });
            next.totalTime = final.total_time;
          }
          next.session.ended = true;
          // Session time and exit belong to this session; do not replay them on a new one.
          next.values = next.values.filter(([key]) => key !== 'cmi.core.session_time' && key !== 'cmi.core.exit');
        }
      }
      if (await store.compareAndSwap(assignmentId, old.revision, next)) return { ok: true, attempt: summary(next,p) };
    }
    deny(409, 'concurrent_commit');
  }
  async function status({auth,assignmentId}) {
    const {subject,publication:p}=await context(auth,assignmentId);
    const old=await store.load(assignmentId);
    if(old&&!pinMatches(old,subject,p))deny(409,'attempt_version_mismatch');
    const attempt=old?summary(old,p):null;
    if(old?.closed&&verification&&!subject.testCourse){
      const result=await verification.getAssignmentVerification(assignmentId);
      if(result){
        if(result.attempt_id!==old.attemptId||result.assignment_id!==subject.assignmentId||
           result.learner_id!==subject.userId||result.online_course_id!==subject.courseId||
           !['pending','failed','issued'].includes(result.certificate_job))deny(503,'invalid_verification_response');
        Object.assign(attempt,{verified:true,certificate_eligible:true,certificate_status:result.certificate_job,
          verified_score:result.verified_score,verified_completed_at:result.verified_completed_at});
      }
    }
    return {available:true,attempt};
  }
  return { launch, commit, status };
}


