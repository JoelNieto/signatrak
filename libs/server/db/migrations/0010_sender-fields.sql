CREATE TYPE "public"."field_filler" AS ENUM('signer', 'sender');--> statement-breakpoint
ALTER TYPE "public"."field_type" ADD VALUE 'date';--> statement-breakpoint
ALTER TYPE "public"."field_type" ADD VALUE 'number';--> statement-breakpoint
ALTER TYPE "public"."field_type" ADD VALUE 'dropdown';--> statement-breakpoint
ALTER TABLE "fields" ALTER COLUMN "recipient_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "template_fields" ALTER COLUMN "role_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "fields" ADD COLUMN "filled_by" "field_filler" DEFAULT 'signer' NOT NULL;--> statement-breakpoint
ALTER TABLE "fields" ADD COLUMN "key" text;--> statement-breakpoint
ALTER TABLE "fields" ADD COLUMN "options" jsonb;--> statement-breakpoint
ALTER TABLE "fields" ADD COLUMN "default_value" text;--> statement-breakpoint
ALTER TABLE "fields" ADD COLUMN "min_value" double precision;--> statement-breakpoint
ALTER TABLE "fields" ADD COLUMN "max_value" double precision;--> statement-breakpoint
ALTER TABLE "fields" ADD COLUMN "decimals" integer;--> statement-breakpoint
ALTER TABLE "fields" ADD COLUMN "multiline" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "template_fields" ADD COLUMN "filled_by" "field_filler" DEFAULT 'signer' NOT NULL;--> statement-breakpoint
ALTER TABLE "template_fields" ADD COLUMN "key" text;--> statement-breakpoint
ALTER TABLE "template_fields" ADD COLUMN "options" jsonb;--> statement-breakpoint
ALTER TABLE "template_fields" ADD COLUMN "default_value" text;--> statement-breakpoint
ALTER TABLE "template_fields" ADD COLUMN "min_value" double precision;--> statement-breakpoint
ALTER TABLE "template_fields" ADD COLUMN "max_value" double precision;--> statement-breakpoint
ALTER TABLE "template_fields" ADD COLUMN "decimals" integer;--> statement-breakpoint
ALTER TABLE "template_fields" ADD COLUMN "multiline" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "fields" ADD CONSTRAINT "fields_filler_ck" CHECK (("fields"."filled_by" = 'signer' AND "fields"."recipient_id" IS NOT NULL) OR ("fields"."filled_by" = 'sender' AND "fields"."recipient_id" IS NULL AND "fields"."key" IS NOT NULL));--> statement-breakpoint
ALTER TABLE "template_fields" ADD CONSTRAINT "template_fields_filler_ck" CHECK (("template_fields"."filled_by" = 'signer' AND "template_fields"."role_id" IS NOT NULL) OR ("template_fields"."filled_by" = 'sender' AND "template_fields"."role_id" IS NULL AND "template_fields"."key" IS NOT NULL));