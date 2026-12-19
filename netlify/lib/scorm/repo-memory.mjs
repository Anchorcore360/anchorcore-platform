// In-memory implementation of the SCORM governance/pilot repository.
// Used by the automated tests; mirrors repo-drizzle.mjs exactly.
import { randomUUID } from 'node:crypto';

export function memoryRepo() {
  const t = { suppliers: [], origins: [], packages: new Map(), sessions: [], attempts: [], audit: [] };
  let originId = 0, attemptId = 0, auditId = 0;
  const now = () => new Date();
  const clone = v => v == null ? v : structuredClone(v);
  return {
    _tables: t,
    async audit(actor_id, action, subject_type, subject_id, detail = {}) { t.audit.push({ id: ++auditId, actor_id, action, subject_type, subject_id: String(subject_id), detail: clone(detail), created_at: now() }); },
    async listAudit(subject_type, subject_id) { return clone(t.audit.filter(a => a.subject_type === subject_type && a.subject_id === String(subject_id))).reverse(); },
    async listSuppliers() { return clone(t.suppliers); },
    async getSupplier(id) { return clone(t.suppliers.find(s => s.id === id) || null); },
    async createSupplier(rec) { const s = { id: randomUUID(), status: 'pending', data_sharing_reviewed: false, licensing_confirmed: false, notes: '', created_at: now(), updated_at: now(), updated_by: null, approved_by: null, approved_at: null, ...rec }; t.suppliers.push(s); return clone(s); },
    async updateSupplier(id, patch) { const s = t.suppliers.find(x => x.id === id); if (!s) return null; Object.assign(s, patch, { updated_at: now() }); return clone(s); },
    async listOrigins(supplier_id) { return clone(t.origins.filter(o => !supplier_id || o.supplier_id === supplier_id)); },
    async getOrigin(id) { return clone(t.origins.find(o => o.id === id) || null); },
    async addOrigin(rec) {
      const existing = t.origins.find(o => o.supplier_id === rec.supplier_id && o.origin === rec.origin);
      if (existing) { Object.assign(existing, { status: rec.status || 'approved', justification: rec.justification, added_by: rec.added_by, added_at: now(), revoked_by: null, revoked_at: null }); return clone(existing); }
      const o = { id: ++originId, status: 'approved', revoked_by: null, revoked_at: null, added_at: now(), ...rec }; t.origins.push(o); return clone(o);
    },
    async revokeOrigin(id, by) { const o = t.origins.find(x => x.id === id); if (!o) return null; Object.assign(o, { status: 'revoked', revoked_by: by, revoked_at: now() }); return clone(o); },
    async getPackage(id) { return clone(t.packages.get(id) || null); },
    async upsertPackage(rec) {
      const cur = t.packages.get(rec.package_id);
      const next = cur ? { ...cur, ...rec, updated_at: now() } : { display_name: '', sha256: null, archived: false, archived_by: null, archived_at: null, supplier_id: null, dependency_scan: null, runtime_info: null, publish_checks: {}, created_at: now(), updated_at: now(), ...rec };
      t.packages.set(rec.package_id, next); return clone(next);
    },
    async packagesBySha(sha) { return clone([...t.packages.values()].filter(p => p.sha256 && p.sha256 === sha)); },
    async createSession(rec) { const s = { id: randomUUID(), csp_reports: [], created_at: now(), ended_at: null, ...rec }; t.sessions.push(s); return clone(s); },
    async getSessionByTokenHash(h) { return clone(t.sessions.find(s => s.token_hash === h) || null); },
    async updateSession(id, patch) { const s = t.sessions.find(x => x.id === id); if (s) Object.assign(s, patch); return clone(s); },
    async listAttempts(owner_id, package_id) { return clone(t.attempts.filter(a => a.owner_id === owner_id && a.package_id === package_id).sort((a, b) => b.attempt_no - a.attempt_no)); },
    async getAttempt(id) { return clone(t.attempts.find(a => a.id === id) || null); },
    async createAttempt(rec) {
      if (t.attempts.some(a => a.owner_id === rec.owner_id && a.package_id === rec.package_id && a.attempt_no === rec.attempt_no)) throw Object.assign(new Error('duplicate attempt'), { code: '23505' });
      const a = { id: ++attemptId, is_pilot: true, cmi_values: [], interactions: [], lesson_status: 'not attempted', score_raw: '', lesson_location: '', exit_mode: '', total_time: '0000:00:00.00', session_count: 0, commit_count: 0, closed: false, started_at: now(), updated_at: now(), finished_at: null, ...rec };
      t.attempts.push(a); return clone(a);
    },
    async updateAttempt(id, patch) { const a = t.attempts.find(x => x.id === id); if (a) Object.assign(a, patch, { updated_at: now() }); return clone(a); },
    async closeOpenAttempts(owner_id, package_id) { for (const a of t.attempts) if (a.owner_id === owner_id && a.package_id === package_id && !a.closed) Object.assign(a, { closed: true, updated_at: now() }); }
  };
}
