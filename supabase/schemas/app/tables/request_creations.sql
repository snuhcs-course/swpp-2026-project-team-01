-- One row per request created, keyed by an HMAC of the source address (never the
-- address itself), for the rolling creation bounds per source and service-wide.
-- Rows older than 24 hours are removed by app.cleanup_calendar_analyses. A
-- participation of a group meeting with no host (group-chat-scheduling design
-- 12) has no host: organizer_hash, the meeting's organizer, keys the bounds a
-- host would otherwise key, such as painted answers a day from one network.
CREATE TABLE "app"."request_creations" (
  "id" bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  "source_hash" text NOT NULL,
  "host_account_id" uuid REFERENCES "app"."host_accounts" ("id") ON DELETE CASCADE,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "organizer_hash" text CHECK ("organizer_hash" ~ '^[0-9a-f]{64}$'),
  CONSTRAINT "request_creations_host_or_organizer" CHECK ("host_account_id" IS NOT NULL OR "organizer_hash" IS NOT NULL)
);

CREATE INDEX "request_creations_source_idx" ON "app"."request_creations" ("source_hash", "created_at");

CREATE INDEX "request_creations_created_idx" ON "app"."request_creations" ("created_at");

CREATE INDEX "request_creations_host_idx" ON "app"."request_creations" ("host_account_id");

ALTER TABLE "app"."request_creations" ENABLE ROW LEVEL SECURITY;
