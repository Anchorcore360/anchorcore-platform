// Shared learner authentication for the desktop API and native app requests.
// All reads run with the caller's own token under existing Supabase RLS.
// This adapter never reads/uses privileged service keys or client-supplied user IDs.
import { LearnerError } from './learner-runtime.mjs';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const BEARER = /^Bearer ([A-Za-z0-9._-]{20,4096})$/;
const validId = id => { if (!UUID.test(id || '')) throw new LearnerError(400,'invalid_id'); return id; };
export function createLearnerAuth({ request, supabaseUrl, publishableKey, fetchImpl = fetch }) {
  const token = BEARER.exec(request.headers.get('authorization') || '')?.[1];
  if (!token) throw new LearnerError(401,'sign_in_required');
  const base = new URL(supabaseUrl);
  if (base.protocol !== 'https:' || base.username || base.password || base.pathname !== '/' || base.search || base.hash) throw new LearnerError(500,'invalid_auth_configuration');
  if (typeof publishableKey !== 'string' || !publishableKey.startsWith('sb_publishable_')) throw new LearnerError(500,'invalid_auth_configuration');
  const headers = { apikey:publishableKey, Authorization:'Bearer '+token, Accept:'application/json' };
  async function read(path, params) {
    const url = new URL(path,base);
    for (const [key,value] of Object.entries(params || {})) url.searchParams.set(key,value);
    let response;
    try { response=await fetchImpl(url,{headers,redirect:'error',cache:'no-store',signal:AbortSignal.timeout(10000)}); }
    catch (_) { throw new LearnerError(503,'auth_service_unavailable'); }
    if (response.status===401) throw new LearnerError(401,'sign_in_required');
    if (response.status===403) throw new LearnerError(403,'learner_access_required');
    if (!response.ok) throw new LearnerError(503,'auth_service_unavailable');
    try { return await response.json(); } catch (_) { throw new LearnerError(503,'auth_service_unavailable'); }
  }
  async function row(table,columns,filters) {
    const data=await read('/rest/v1/'+table,{select:columns,...filters,limit:'2'});
    if (!Array.isArray(data) || data.length>1) throw new LearnerError(503,'invalid_auth_response');
    return data[0] || null;
  }
  return {
    async getUser() {
      const user=await read('/auth/v1/user');
      return UUID.test(user?.id || '') && user.is_anonymous!==true ? {id:user.id} : null;
    },
    getProfile(id) {
      return row('profiles','role,permission_level,account_status,login_enabled,must_change_password,organisational_access_role,portal_access_role',{id:'eq.'+validId(id)});
    },
    getPortalAccess(id) { return row('portal_access','learner_portal,workforce_manager,academy_admin',{user_id:'eq.'+validId(id)}); },
    getManagedMember(managerId,memberId) {
      const manager=validId(managerId),id=validId(memberId);
      return row('profiles','id,manager_1_id,manager_2_id,manager_3_id',{
        id:'eq.'+id,or:'(manager_1_id.eq.'+manager+',manager_2_id.eq.'+manager+',manager_3_id.eq.'+manager+')'
      });
    },
    async getMemberAssignments(memberId,offset=0) {
      if(!Number.isSafeInteger(offset)||offset<0||offset>10000)throw new LearnerError(400,'invalid_offset');
      const data=await read('/rest/v1/online_course_assignments',{select:'id,learner_id,course_id,online_courses(id,title,is_active,is_test,scorm_version)',
        learner_id:'eq.'+validId(memberId),order:'id.asc',limit:'51',offset:String(offset)});
      if(!Array.isArray(data)||data.length>51)throw new LearnerError(503,'invalid_auth_response');
      return data;
    },
    getAssignment(assignmentId,learnerId) {
      return row('online_course_assignments','id,learner_id,course_id,online_courses(id,slug,is_active,is_test,scorm_version)',{
        id:'eq.'+validId(assignmentId),learner_id:'eq.'+validId(learnerId)
      });
    }
  };
}


