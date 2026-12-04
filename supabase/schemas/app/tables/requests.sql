-- A meeting request and its lifecycle (design decision 4). Every change advances
-- the revision, which commands check as the expected revision. details holds the
-- purpose, duration, mode, location or link plan, times, requester timezone,
-- language and the requester's travel mode. contact_email is the address the
-- requester gave; contact_confirmed_email is set only when that same address was
-- confirmed (by the creation email's link or a verified Google address), and is
-- what link resend matches. expires_at is the earlier of creation plus seven days
-- and the end of the latest requested window. A closed request (booked, declined,
-- withdrawn, expired, or cancelled after booking) has closed_at; gathering, negotiating and
-- awaiting_host_approval are the actionable states the expiry sweep closes.
-- A draft (design decision 2, D13) is the guest's conversation before they
-- give a name and email: it has neither, is invisible to every host projection,
-- list and count, expires 24 hours after creation and is then deleted with its
-- discussion by the expiry job. identity_requested_at is when the assistant or
-- a gated operation first asked for the guest's identity (where the identity
-- card is anchored in the thread); identified_at is when request.identify or
-- the Google return moved the draft to gathering. calendar_settled_at is when the
-- guest settled the Calendar step (**Skip for now**, or calendars saved), so the
-- thread offers the next step instead of the Calendar card; a new Calendar grant
-- or **Change** clears it. revised_from_request_id names the declined or expired
-- request this one continues (guest-flow-completion design 5); it is unique, so
-- a closed request has at most one direct successor. group_meeting_id names
-- the group meeting a participant request belongs to (group-scheduling design
-- 1): it is invisible to every host projection, list and count, like a draft,
-- and while the group is collecting its expires_at, and its booking link's, is
-- the far-future 9999-12-31 (lib/server/group-meetings.ts, GROUP_OPEN_EXPIRY)
-- so it does not expire; the close sets both again. edit_token_hash marks a
-- painted answer (group-chat-scheduling design 4, D15): a participant request
-- of a group meeting with a typed name and no grant, whose device-bound edit
-- token is stored only as its SHA-256; one token holds one painted answer. Its
-- contact_email is the address the member may type to get the meeting's
-- invitation (design 20), never confirmed, so contact_confirmed_email stays
-- null. host_account_id is null only for a participant of a group meeting with
-- no host (group-chat-scheduling design 12, requests_host_or_group).
CREATE TABLE "app"."requests" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "host_account_id" uuid REFERENCES "app"."host_accounts" ("id") ON DELETE CASCADE,
  "state" text NOT NULL DEFAULT 'gathering' CHECK (
    "state" IN (
      'draft', 'gathering', 'negotiating', 'awaiting_host_approval', 'booking', 'booked', 'declined', 'withdrawn', 'expired',
      'cancelled'
    )
  ),
  "is_sample" boolean NOT NULL DEFAULT false,
  "revision" integer NOT NULL DEFAULT 1 CHECK ("revision" >= 1),
  "details" jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof("details") = 'object'),
  "requester_name" text CHECK (char_length("requester_name") BETWEEN 1 AND 200),
  "contact_email" text CHECK (char_length("contact_email") BETWEEN 3 AND 320),
  "contact_confirmed_email" text,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now(),
  "expires_at" timestamptz NOT NULL,
  "closed_at" timestamptz,
  "identity_requested_at" timestamptz,
  "identified_at" timestamptz,
  "calendar_settled_at" timestamptz,
  "revised_from_request_id" uuid UNIQUE REFERENCES "app"."requests" ("id") ON DELETE SET NULL,
  "group_meeting_id" uuid REFERENCES "app"."group_meetings" ("id") ON DELETE CASCADE,
  "edit_token_hash" text UNIQUE CHECK ("edit_token_hash" ~ '^[0-9a-f]{64}$'),
  CONSTRAINT "requests_closed" CHECK (
    ("state" IN ('booked', 'declined', 'withdrawn', 'expired', 'cancelled')) = ("closed_at" IS NOT NULL)
  ),
  CONSTRAINT "requests_identified_contact" CHECK (
    "state" = 'draft' OR ("requester_name" IS NOT NULL AND ("is_sample" OR "contact_email" IS NOT NULL OR "edit_token_hash" IS NOT NULL))
  ),
  CONSTRAINT "requests_painted" CHECK (
    "edit_token_hash" IS NULL OR ("group_meeting_id" IS NOT NULL AND "contact_confirmed_email" IS NULL AND NOT "is_sample")
  ),
  CONSTRAINT "requests_host_or_group" CHECK ("host_account_id" IS NOT NULL OR ("group_meeting_id" IS NOT NULL AND NOT "is_sample")),
  CONSTRAINT "requests_sample_no_contact" CHECK (NOT "is_sample" OR ("contact_email" IS NULL AND "contact_confirmed_email" IS NULL)),
  CONSTRAINT "requests_confirmed_contact" CHECK (
    "contact_confirmed_email" IS NULL OR "contact_confirmed_email" = "contact_email"
  )
);

CREATE INDEX "requests_host_idx" ON "app"."requests" ("host_account_id", "created_at" DESC);

CREATE INDEX "requests_group_meeting_idx" ON "app"."requests" ("group_meeting_id") WHERE "group_meeting_id" IS NOT NULL;

-- One open participation per address in a group meeting (group-scheduling):
-- the same person cannot fill several seats from other tabs or accounts. A
-- participant who withdrew, or whose request expired, can join again. A
-- painted answer's typed address is left out (group-chat-scheduling design
-- 20): painted answers take no seat, and a typed address must never block a
-- member who signs in with it nor tell the typist that it is taken; the
-- invitations take each address once instead.
CREATE UNIQUE INDEX "requests_group_email_idx" ON "app"."requests" ("group_meeting_id", lower("contact_email"))
  WHERE "group_meeting_id" IS NOT NULL AND "contact_email" IS NOT NULL AND "closed_at" IS NULL AND "edit_token_hash" IS NULL;

CREATE UNIQUE INDEX "requests_one_sample_per_host_idx" ON "app"."requests" ("host_account_id") WHERE "is_sample";

-- The expiry sweep's due requests and drafts.
CREATE INDEX "requests_actionable_expiry_idx" ON "app"."requests" ("expires_at")
  WHERE "state" IN ('draft', 'gathering', 'negotiating', 'awaiting_host_approval');

-- Link resend matches open requests by their confirmed contact.
CREATE INDEX "requests_confirmed_contact_idx" ON "app"."requests" ("contact_confirmed_email")
  WHERE "closed_at" IS NULL AND "contact_confirmed_email" IS NOT NULL;

ALTER TABLE "app"."requests" ENABLE ROW LEVEL SECURITY;
