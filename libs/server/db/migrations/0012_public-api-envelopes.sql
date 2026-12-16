ALTER TABLE "envelopes" ADD COLUMN "livemode" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "envelopes" ADD COLUMN "metadata" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "envelopes" ADD COLUMN "created_by_api_key_id" uuid;--> statement-breakpoint
ALTER TABLE "recipients" ADD COLUMN "role_key" text;--> statement-breakpoint
ALTER TABLE "envelopes" ADD CONSTRAINT "envelopes_created_by_api_key_id_api_keys_id_fk" FOREIGN KEY ("created_by_api_key_id") REFERENCES "public"."api_keys"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "envelopes_org_created_idx" ON "envelopes" USING btree ("organization_id","livemode","created_at","id");