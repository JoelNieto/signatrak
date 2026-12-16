CREATE TABLE "webhook_deliveries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"subscription_id" uuid NOT NULL,
	"event_id" uuid NOT NULL,
	"type" text NOT NULL,
	"envelope_id" uuid,
	"recipient_id" uuid,
	"livemode" boolean DEFAULT true NOT NULL,
	"payload" jsonb,
	"status" text DEFAULT 'pending' NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"last_status" integer,
	"last_error" text,
	"last_duration_ms" integer,
	"next_attempt_at" timestamp with time zone,
	"locked_until" timestamp with time zone,
	"delivered_at" timestamp with time zone,
	"occurred_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "api_keys" ADD COLUMN "sender_inactive_notified_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "webhook_subscriptions" ADD COLUMN "description" text;--> statement-breakpoint
ALTER TABLE "webhook_subscriptions" ADD COLUMN "modes" jsonb DEFAULT '["test","live"]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "webhook_subscriptions" ADD COLUMN "previous_secret_encrypted" text;--> statement-breakpoint
ALTER TABLE "webhook_subscriptions" ADD COLUMN "previous_secret_expires_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "webhook_subscriptions" ADD COLUMN "failing_since" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "webhook_subscriptions" ADD COLUMN "last_success_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "webhook_subscriptions" ADD COLUMN "disabled_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "webhook_subscriptions" ADD COLUMN "created_by" uuid NOT NULL;--> statement-breakpoint
ALTER TABLE "webhook_deliveries" ADD CONSTRAINT "webhook_deliveries_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "webhook_deliveries" ADD CONSTRAINT "webhook_deliveries_subscription_id_webhook_subscriptions_id_fk" FOREIGN KEY ("subscription_id") REFERENCES "public"."webhook_subscriptions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "webhook_deliveries_due_idx" ON "webhook_deliveries" USING btree ("status","next_attempt_at");--> statement-breakpoint
CREATE INDEX "webhook_deliveries_subscription_idx" ON "webhook_deliveries" USING btree ("subscription_id","created_at");--> statement-breakpoint
CREATE INDEX "webhook_deliveries_created_idx" ON "webhook_deliveries" USING btree ("created_at");--> statement-breakpoint
ALTER TABLE "webhook_subscriptions" ADD CONSTRAINT "webhook_subscriptions_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
-- FRD-08: queue one delivery per matching active subscription, in the same transaction as the change.
CREATE FUNCTION "webhook_fan_out"(p_org uuid, p_type text, p_envelope uuid, p_recipient uuid, p_livemode boolean) RETURNS void
LANGUAGE sql AS $$
  INSERT INTO "webhook_deliveries" ("organization_id", "subscription_id", "event_id", "type", "envelope_id", "recipient_id", "livemode", "next_attempt_at", "occurred_at")
  SELECT p_org, s."id", ev."id", p_type, p_envelope, p_recipient, p_livemode, now(), now()
  FROM (SELECT gen_random_uuid() AS "id") ev, "webhook_subscriptions" s
  WHERE s."organization_id" = p_org
    AND s."status" = 'active'
    AND s."modes" ? (CASE WHEN p_livemode THEN 'live' ELSE 'test' END)
    AND (jsonb_array_length(s."events") = 0 OR s."events" ? p_type);
$$;--> statement-breakpoint
-- Mirrors WEBHOOK_EVENT_FOR_AUDIT in libs/shared/domain/src/lib/webhooks.ts.
CREATE FUNCTION "audit_events_webhooks"() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  event text;
  live boolean;
BEGIN
  event := CASE NEW."type"
    WHEN 'envelope.sent' THEN 'envelope.sent'
    WHEN 'recipient.notified' THEN 'recipient.notified'
    WHEN 'recipient.corrected' THEN 'recipient.corrected'
    WHEN 'recipient.viewed' THEN 'recipient.viewed'
    WHEN 'recipient.signed' THEN 'recipient.signed'
    WHEN 'recipient.declined' THEN 'recipient.declined'
    WHEN 'recipient.email_bounced' THEN 'recipient.email_bounced'
    WHEN 'envelope.sealed' THEN 'envelope.completed'
    WHEN 'envelope.voided' THEN 'envelope.voided'
    WHEN 'envelope.expired' THEN 'envelope.expired'
    ELSE NULL
  END;
  IF event IS NULL THEN
    RETURN NULL;
  END IF;
  SELECT "livemode" INTO live FROM "envelopes" WHERE "id" = NEW."envelope_id";
  PERFORM "webhook_fan_out"(
    NEW."organization_id",
    event,
    NEW."envelope_id",
    NULLIF(COALESCE(NEW."payload"->>'recipientId', NEW."actor"->>'recipientId'), '')::uuid,
    COALESCE(live, true)
  );
  RETURN NULL;
END;
$$;--> statement-breakpoint
CREATE TRIGGER "audit_events_webhooks" AFTER INSERT ON "audit_events" FOR EACH ROW EXECUTE FUNCTION "audit_events_webhooks"();--> statement-breakpoint
CREATE FUNCTION "envelopes_created_webhooks"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  PERFORM "webhook_fan_out"(NEW."organization_id", 'envelope.created', NEW."id", NULL, NEW."livemode");
  RETURN NULL;
END;
$$;--> statement-breakpoint
CREATE TRIGGER "envelopes_created_webhooks" AFTER INSERT ON "envelopes" FOR EACH ROW EXECUTE FUNCTION "envelopes_created_webhooks"();
