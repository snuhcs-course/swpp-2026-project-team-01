-- The SMS gateway phone's latest heartbeat (sms-channel design 11, D16), one row
-- for the one phone: when a system:ping or app:started event last arrived and
-- the device that sent it. SMS is offered and sent only while last_seen_at is
-- within SMS_GATEWAY_STALE_MINUTES. No row means the phone never reported, and
-- SMS is not offered.
CREATE TABLE "app"."sms_gateway_health" (
  "gateway" text PRIMARY KEY DEFAULT 'gateway' CHECK ("gateway" = 'gateway'),
  "last_seen_at" timestamptz NOT NULL DEFAULT now(),
  "device_id" text NOT NULL CHECK (char_length("device_id") BETWEEN 1 AND 100)
);

ALTER TABLE "app"."sms_gateway_health" ENABLE ROW LEVEL SECURITY;
