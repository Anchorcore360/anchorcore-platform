CREATE TABLE "scorm_audit_log" (
	"id" serial PRIMARY KEY,
	"actor_id" text NOT NULL,
	"action" text NOT NULL,
	"subject_type" text NOT NULL,
	"subject_id" text NOT NULL,
	"detail" jsonb DEFAULT '{}' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "scorm_package_records" (
	"package_id" uuid PRIMARY KEY,
	"owner_id" text NOT NULL,
	"display_name" text DEFAULT '' NOT NULL,
	"sha256" text,
	"archived" boolean DEFAULT false NOT NULL,
	"archived_by" text,
	"archived_at" timestamp with time zone,
	"supplier_id" uuid,
	"dependency_scan" jsonb,
	"runtime_info" jsonb,
	"publish_checks" jsonb DEFAULT '{}' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "scorm_pilot_attempts" (
	"id" serial PRIMARY KEY,
	"owner_id" text NOT NULL,
	"package_id" uuid NOT NULL,
	"attempt_no" integer NOT NULL,
	"synthetic_learner_id" text NOT NULL,
	"synthetic_learner_name" text NOT NULL,
	"is_pilot" boolean DEFAULT true NOT NULL,
	"cmi_values" jsonb DEFAULT '[]' NOT NULL,
	"interactions" jsonb DEFAULT '[]' NOT NULL,
	"lesson_status" text DEFAULT 'not attempted' NOT NULL,
	"score_raw" text DEFAULT '' NOT NULL,
	"lesson_location" text DEFAULT '' NOT NULL,
	"exit_mode" text DEFAULT '' NOT NULL,
	"total_time" text DEFAULT '0000:00:00.00' NOT NULL,
	"session_count" integer DEFAULT 0 NOT NULL,
	"commit_count" integer DEFAULT 0 NOT NULL,
	"closed" boolean DEFAULT false NOT NULL,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "scorm_pilot_sessions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"token_hash" text NOT NULL UNIQUE,
	"owner_id" text NOT NULL,
	"package_id" uuid NOT NULL,
	"attempt_id" integer NOT NULL,
	"sha256" text NOT NULL,
	"launch_path" text NOT NULL,
	"launch_query" text DEFAULT '' NOT NULL,
	"allowed_origins" jsonb DEFAULT '[]' NOT NULL,
	"app_origin" text NOT NULL,
	"bridge_nonce" text NOT NULL,
	"csp_reports" jsonb DEFAULT '[]' NOT NULL,
	"last_seq" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"ended_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "scorm_supplier_origins" (
	"id" serial PRIMARY KEY,
	"supplier_id" uuid NOT NULL,
	"origin" text NOT NULL,
	"status" text DEFAULT 'approved' NOT NULL,
	"justification" text DEFAULT '' NOT NULL,
	"added_by" text NOT NULL,
	"added_at" timestamp with time zone DEFAULT now() NOT NULL,
	"revoked_by" text,
	"revoked_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "scorm_suppliers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"name" text NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"data_sharing_reviewed" boolean DEFAULT false NOT NULL,
	"licensing_confirmed" boolean DEFAULT false NOT NULL,
	"notes" text DEFAULT '' NOT NULL,
	"created_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"approved_by" text,
	"approved_at" timestamp with time zone
);
--> statement-breakpoint
CREATE INDEX "scorm_package_records_sha256" ON "scorm_package_records" ("sha256");--> statement-breakpoint
CREATE UNIQUE INDEX "scorm_pilot_attempts_owner_pkg_no" ON "scorm_pilot_attempts" ("owner_id","package_id","attempt_no");--> statement-breakpoint
CREATE UNIQUE INDEX "scorm_supplier_origins_supplier_origin" ON "scorm_supplier_origins" ("supplier_id","origin");--> statement-breakpoint
ALTER TABLE "scorm_package_records" ADD CONSTRAINT "scorm_package_records_supplier_id_scorm_suppliers_id_fkey" FOREIGN KEY ("supplier_id") REFERENCES "scorm_suppliers"("id");--> statement-breakpoint
ALTER TABLE "scorm_supplier_origins" ADD CONSTRAINT "scorm_supplier_origins_supplier_id_scorm_suppliers_id_fkey" FOREIGN KEY ("supplier_id") REFERENCES "scorm_suppliers"("id");