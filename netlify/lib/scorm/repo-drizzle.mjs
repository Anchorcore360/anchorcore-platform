// Netlify Database (Postgres via Drizzle) implementation of the SCORM
// governance/pilot repository. Interface mirrors repo-memory.mjs.
import { and, eq, desc } from 'drizzle-orm';
import { db } from '../../../db/index.ts';
import { scormSuppliers, scormSupplierOrigins, scormPackageRecords, scormPilotSessions, scormPilotAttempts, scormAuditLog } from '../../../db/schema.ts';

const snake = s => s.replace(/[A-Z]/g, c => '_' + c.toLowerCase());
const camel = s => s.replace(/_([a-z0-9])/g, (_, c) => c.toUpperCase());
const out = row => { if (!row) return null; const o = {}; for (const [k, v] of Object.entries(row)) o[snake(k)] = v; return o; };
const inp = rec => { const o = {}; for (const [k, v] of Object.entries(rec)) if (v !== undefined) o[camel(k)] = v; return o; };
const first = rows => out(rows[0] || null);

export function drizzleRepo() {
  return {
    async audit(actor_id, action, subject_type, subject_id, detail = {}) { await db.insert(scormAuditLog).values({ actorId: actor_id, action, subjectType: subject_type, subjectId: String(subject_id), detail }); },
    async listAudit(subject_type, subject_id) { return (await db.select().from(scormAuditLog).where(and(eq(scormAuditLog.subjectType, subject_type), eq(scormAuditLog.subjectId, String(subject_id)))).orderBy(desc(scormAuditLog.id)).limit(50)).map(out); },
    async listSuppliers() { return (await db.select().from(scormSuppliers).orderBy(scormSuppliers.name)).map(out); },
    async getSupplier(id) { return first(await db.select().from(scormSuppliers).where(eq(scormSuppliers.id, id))); },
    async createSupplier(rec) { return first(await db.insert(scormSuppliers).values(inp(rec)).returning()); },
    async updateSupplier(id, patch) { return first(await db.update(scormSuppliers).set({ ...inp(patch), updatedAt: new Date() }).where(eq(scormSuppliers.id, id)).returning()); },
    async listOrigins(supplier_id) { const q = db.select().from(scormSupplierOrigins); return (await (supplier_id ? q.where(eq(scormSupplierOrigins.supplierId, supplier_id)) : q)).map(out); },
    async getOrigin(id) { return first(await db.select().from(scormSupplierOrigins).where(eq(scormSupplierOrigins.id, id))); },
    async addOrigin(rec) {
      return first(await db.insert(scormSupplierOrigins).values(inp(rec)).onConflictDoUpdate({
        target: [scormSupplierOrigins.supplierId, scormSupplierOrigins.origin],
        set: { status: rec.status || 'approved', justification: rec.justification, addedBy: rec.added_by, addedAt: new Date(), revokedBy: null, revokedAt: null }
      }).returning());
    },
    async revokeOrigin(id, by) { return first(await db.update(scormSupplierOrigins).set({ status: 'revoked', revokedBy: by, revokedAt: new Date() }).where(eq(scormSupplierOrigins.id, id)).returning()); },
    async getPackage(id) { return first(await db.select().from(scormPackageRecords).where(eq(scormPackageRecords.packageId, id))); },
    async upsertPackage(rec) {
      const { package_id, ...rest } = rec;
      // Updating a known package must not attempt an INSERT missing the required owner_id.
      // PostgreSQL checks NOT NULL before resolving an ON CONFLICT update.
      if (rest.owner_id === undefined) {
        const updated = first(await db.update(scormPackageRecords).set({ ...inp(rest), updatedAt: new Date() }).where(eq(scormPackageRecords.packageId, package_id)).returning());
        if (!updated) throw new Error('Cannot update a missing staged package.');
        return updated;
      }
      return first(await db.insert(scormPackageRecords).values(inp(rec)).onConflictDoUpdate({ target: scormPackageRecords.packageId, set: { ...inp(rest), updatedAt: new Date() } }).returning());
    },
    async packagesBySha(sha) { return (await db.select().from(scormPackageRecords).where(eq(scormPackageRecords.sha256, sha))).map(out); },
    async createSession(rec) { return first(await db.insert(scormPilotSessions).values(inp(rec)).returning()); },
    async getSessionByTokenHash(h) { return first(await db.select().from(scormPilotSessions).where(eq(scormPilotSessions.tokenHash, h))); },
    async updateSession(id, patch) { return first(await db.update(scormPilotSessions).set(inp(patch)).where(eq(scormPilotSessions.id, id)).returning()); },
    async listAttempts(owner_id, package_id) { return (await db.select().from(scormPilotAttempts).where(and(eq(scormPilotAttempts.ownerId, owner_id), eq(scormPilotAttempts.packageId, package_id))).orderBy(desc(scormPilotAttempts.attemptNo)).limit(50)).map(out); },
    async getAttempt(id) { return first(await db.select().from(scormPilotAttempts).where(eq(scormPilotAttempts.id, id))); },
    async createAttempt(rec) { return first(await db.insert(scormPilotAttempts).values(inp(rec)).returning()); },
    async updateAttempt(id, patch) { return first(await db.update(scormPilotAttempts).set({ ...inp(patch), updatedAt: new Date() }).where(eq(scormPilotAttempts.id, id)).returning()); },
    async closeOpenAttempts(owner_id, package_id) { await db.update(scormPilotAttempts).set({ closed: true, updatedAt: new Date() }).where(and(eq(scormPilotAttempts.ownerId, owner_id), eq(scormPilotAttempts.packageId, package_id), eq(scormPilotAttempts.closed, false))); }
  };
}
