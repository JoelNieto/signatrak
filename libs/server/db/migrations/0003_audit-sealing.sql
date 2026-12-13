CREATE TYPE "public"."sealing_job_status" AS ENUM('pending', 'running', 'done', 'failed');--> statement-breakpoint
CREATE TABLE "sealing_jobs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"envelope_id" uuid NOT NULL,
	"status" "sealing_job_status" DEFAULT 'pending' NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"next_attempt_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "documents" ADD COLUMN "completed_sha256" text;--> statement-breakpoint
ALTER TABLE "completed_artifacts" ADD COLUMN "certificate_hash" text NOT NULL;--> statement-breakpoint
ALTER TABLE "completed_artifacts" ADD COLUMN "seal_certificate_fingerprint" text NOT NULL;--> statement-breakpoint
ALTER TABLE "completed_artifacts" ADD COLUMN "timestamped_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "completed_artifacts" ADD COLUMN "sealed_at" timestamp with time zone NOT NULL;--> statement-breakpoint
ALTER TABLE "sealing_jobs" ADD CONSTRAINT "sealing_jobs_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sealing_jobs" ADD CONSTRAINT "sealing_jobs_envelope_id_envelopes_id_fk" FOREIGN KEY ("envelope_id") REFERENCES "public"."envelopes"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "sealing_jobs_envelope_uq" ON "sealing_jobs" USING btree ("envelope_id");--> statement-breakpoint
CREATE INDEX "sealing_jobs_due_idx" ON "sealing_jobs" USING btree ("status","next_attempt_at");--> statement-breakpoint
-- FR-06-002: the audit trail is append-only for every role. TRUNCATE (owner
-- only) is not a row operation and stays available for test resets; a future
-- retention purge (BR-06-10) will run as the owner with this trigger disabled.
CREATE FUNCTION "audit_events_append_only"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'audit_events is append-only (FR-06-002): % refused', TG_OP
    USING ERRCODE = 'insufficient_privilege';
END;
$$;--> statement-breakpoint
CREATE TRIGGER "audit_events_append_only"
  BEFORE UPDATE OR DELETE ON "audit_events"
  FOR EACH ROW EXECUTE FUNCTION "audit_events_append_only"();
