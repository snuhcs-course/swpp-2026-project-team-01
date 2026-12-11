-- The Google identity behind a host account. The unique Google subject is what
-- makes concurrent first sign-ins create one account. email_hash is the keyed
-- hash of the lowercased email (host-email-cc design 2), written at every
-- sign-in, by which the product inbox recognizes a host's own email.
CREATE TABLE "app"."google_identities" (
  "google_subject" text PRIMARY KEY,
  "host_account_id" uuid NOT NULL UNIQUE REFERENCES "app"."host_accounts" ("id") ON DELETE CASCADE,
  "auth_user_id" uuid NOT NULL UNIQUE REFERENCES "auth"."users" ("id") ON DELETE CASCADE,
  "email" text NOT NULL,
  "email_hash" text CHECK ("email_hash" ~ '^[0-9a-f]{64}$'),
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX "google_identities_email_hash_idx" ON "app"."google_identities" ("email_hash") WHERE "email_hash" IS NOT NULL;

ALTER TABLE "app"."google_identities" ENABLE ROW LEVEL SECURITY;
