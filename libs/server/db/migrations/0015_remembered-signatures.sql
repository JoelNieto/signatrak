CREATE TABLE "remembered_signatures" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"email" text NOT NULL,
	"kind" "signature_kind" NOT NULL,
	"method" "signature_method" NOT NULL,
	"font" text,
	"typed_text" text,
	"storage_key" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "signer_sessions" ADD COLUMN "channel" "verification_method";--> statement-breakpoint
CREATE UNIQUE INDEX "remembered_signatures_email_kind_uq" ON "remembered_signatures" USING btree ("email","kind");