-- KakaoTalk user identities (group-chat-scheduling design 2, D2): a keyed hash
-- of a KakaoTalk user ID, never the ID itself, mapped to the one host account
-- it belongs to. user_hash is the HMAC of "kakaotalk-user:<user ID>" under the
-- sender namespace (lib/server/kakaotalk-identities.ts), apart from the room
-- ID hashes of bindings and receipts.
-- kind says how the mapping was learned:
--   linked   from the host's own bound 1:1 room on the Mac relay: the room's
--            member is the user who sent the link code or writes there. It
--            names its binding, which must be an active KakaoTalk binding of
--            the same account (the composite foreign key and the trigger
--            kakaotalk_identities_active_binding), and ends with it (the
--            trigger imessage_bindings_end_kakaotalk_identity deletes it when
--            the binding stops being active, the foreign key when it is
--            deleted).
--   claimed  recorded when the account claims a room start through its claim
--            link, for that start's caller. It only lets a group call from
--            this user ID start a meeting for the account; it gives no
--            conversation. An account holds at most one. Its binding_id is
--            null, so the composite foreign key does not apply to it.
-- A user ID maps to one account: a link for a user ID replaces any claimed or
-- older linked identity of it, on any account. Identities go with the account.
CREATE TABLE "app"."kakaotalk_identities" (
  "user_hash" text PRIMARY KEY CHECK ("user_hash" ~ '^[0-9a-f]{64}$'),
  "host_account_id" uuid NOT NULL REFERENCES "app"."host_accounts" ("id") ON DELETE CASCADE,
  "kind" text NOT NULL CHECK ("kind" IN ('linked', 'claimed')),
  "binding_id" uuid UNIQUE,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "kakaotalk_identities_linked" CHECK (("kind" = 'linked') = ("binding_id" IS NOT NULL)),
  CONSTRAINT "kakaotalk_identities_binding_host_fkey" FOREIGN KEY ("binding_id", "host_account_id")
    REFERENCES "app"."imessage_bindings" ("id", "host_account_id") ON DELETE CASCADE
);

CREATE UNIQUE INDEX "kakaotalk_identities_claimed_host_key" ON "app"."kakaotalk_identities" ("host_account_id") WHERE "kind" = 'claimed';

ALTER TABLE "app"."kakaotalk_identities" ENABLE ROW LEVEL SECURITY;
