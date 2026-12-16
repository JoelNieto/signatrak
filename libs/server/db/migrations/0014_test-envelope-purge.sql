-- BR-08-06: test envelopes are deleted with their trail 30 days after creation.
-- The audit trail stays append-only for every other row (FR-06-002): only a
-- DELETE of an event whose envelope is a test envelope past that age passes.
CREATE OR REPLACE FUNCTION "audit_events_append_only"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' AND EXISTS (
    SELECT 1 FROM "envelopes" e
    WHERE e."id" = OLD."envelope_id"
      AND e."livemode" = false
      AND e."created_at" < now() - interval '30 days'
  ) THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'audit_events is append-only (FR-06-002): % refused', TG_OP
    USING ERRCODE = 'insufficient_privilege';
END;
$$;
