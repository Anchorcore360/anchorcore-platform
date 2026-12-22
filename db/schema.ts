// RRTA Academy SCORM governance and pilot playback tables.
// These tables are deliberately separate from the Supabase learning records:
// nothing here is an official result, certificate, assignment or matrix entry.
import { pgTable, serial, text, timestamp, boolean, jsonb, integer, uuid, uniqueIndex, index } from "drizzle-orm/pg-core";

export const scormSuppliers = pgTable("scorm_suppliers", {
  id: uuid().primaryKey().defaultRandom(),
  name: text().notNull(),
  status: text().notNull().default("pending"), // pending | approved | sample_pilot | suspended
  dataSharingReviewed: boolean("data_sharing_reviewed").notNull().default(false),
  licensingConfirmed: boolean("licensing_confirmed").notNull().default(false),
  notes: text().notNull().default(""),
  createdBy: text("created_by").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedBy: text("updated_by"),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  approvedBy: text("approved_by"),
  approvedAt: timestamp("approved_at", { withTimezone: true }),
});

export const scormSupplierOrigins = pgTable("scorm_supplier_origins", {
  id: serial().primaryKey(),
  supplierId: uuid("supplier_id").notNull().references(() => scormSuppliers.id),
  origin: text().notNull(), // exact https origin
  status: text().notNull().default("approved"), // approved | sample_approved | revoked
  justification: text().notNull().default(""),
  addedBy: text("added_by").notNull(),
  addedAt: timestamp("added_at", { withTimezone: true }).notNull().defaultNow(),
  revokedBy: text("revoked_by"),
  revokedAt: timestamp("revoked_at", { withTimezone: true }),
}, (t) => [uniqueIndex("scorm_supplier_origins_supplier_origin").on(t.supplierId, t.origin)]);

export const scormPackageRecords = pgTable("scorm_package_records", {
  packageId: uuid("package_id").primaryKey(),
  ownerId: text("owner_id").notNull(),
  displayName: text("display_name").notNull().default(""),
  sha256: text(),
  archived: boolean().notNull().default(false),
  archivedBy: text("archived_by"),
  archivedAt: timestamp("archived_at", { withTimezone: true }),
  supplierId: uuid("supplier_id").references(() => scormSuppliers.id),
  dependencyScan: jsonb("dependency_scan"),
  runtimeInfo: jsonb("runtime_info"),
  publishChecks: jsonb("publish_checks").notNull().default({}),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index("scorm_package_records_sha256").on(t.sha256)]);

export const scormPilotSessions = pgTable("scorm_pilot_sessions", {
  id: uuid().primaryKey().defaultRandom(),
  tokenHash: text("token_hash").notNull().unique(),
  ownerId: text("owner_id").notNull(),
  packageId: uuid("package_id").notNull(),
  attemptId: integer("attempt_id").notNull(),
  sha256: text().notNull(),
  launchPath: text("launch_path").notNull(),
  launchQuery: text("launch_query").notNull().default(""),
  allowedOrigins: jsonb("allowed_origins").notNull().default([]),
  appOrigin: text("app_origin").notNull(),
  bridgeNonce: text("bridge_nonce").notNull(),
  cspReports: jsonb("csp_reports").notNull().default([]),
  lastSeq: integer("last_seq").notNull().default(0),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  endedAt: timestamp("ended_at", { withTimezone: true }),
});

export const scormPilotAttempts = pgTable("scorm_pilot_attempts", {
  id: serial().primaryKey(),
  ownerId: text("owner_id").notNull(),
  packageId: uuid("package_id").notNull(),
  attemptNo: integer("attempt_no").notNull(),
  syntheticLearnerId: text("synthetic_learner_id").notNull(),
  syntheticLearnerName: text("synthetic_learner_name").notNull(),
  isPilot: boolean("is_pilot").notNull().default(true),
  cmiValues: jsonb("cmi_values").notNull().default([]),
  interactions: jsonb().notNull().default([]),
  lessonStatus: text("lesson_status").notNull().default("not attempted"),
  scoreRaw: text("score_raw").notNull().default(""),
  lessonLocation: text("lesson_location").notNull().default(""),
  exitMode: text("exit_mode").notNull().default(""),
  totalTime: text("total_time").notNull().default("0000:00:00.00"),
  sessionCount: integer("session_count").notNull().default(0),
  commitCount: integer("commit_count").notNull().default(0),
  closed: boolean().notNull().default(false),
  startedAt: timestamp("started_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  finishedAt: timestamp("finished_at", { withTimezone: true }),
}, (t) => [uniqueIndex("scorm_pilot_attempts_owner_pkg_no").on(t.ownerId, t.packageId, t.attemptNo)]);

export const scormAuditLog = pgTable("scorm_audit_log", {
  id: serial().primaryKey(),
  actorId: text("actor_id").notNull(),
  action: text().notNull(),
  subjectType: text("subject_type").notNull(),
  subjectId: text("subject_id").notNull(),
  detail: jsonb().notNull().default({}),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});
