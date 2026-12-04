import { createHash, randomUUID } from "node:crypto";
import { z } from "zod";
import { GROUP_OPEN_EXPIRY } from "../contracts/group-meeting";
import { REQUEST_LANGUAGES, type RequestDetails, type RequestLanguage, type RequestState } from "../contracts/request";
import { isValidTimeZone } from "../contracts/timezone";
import { hashBookingId, openBookingLink, sealBookingLink } from "./booking-links";
import { type CommandDefinition, CommandError } from "./commands";
import { issueContactConfirmation } from "./contact-confirmation";
import type { Queryable, Transaction } from "./database";
import { hostAcceptsRequests, hostCanContinueRequests, type LockedParticipation, type LockedRequest, lockOpenRequest } from "./request-guard";
import { requestExpiresAt } from "./request-lifecycle";
import { recordRequesterGrants, type RequesterGoogleIdentity } from "./requester-grants";
import type { TokenKey } from "./token-encryption";

// One guest thread from the web start (design decision 2; guest-flow-completion
// U7, U8, which replace D13's first message).
//
// request.start runs when the guest presses **Continue with Google** or
// **Continue without Google** on a ready host's /{handle}, after the two fixed
// opening messages and before any model call: in one transaction it rechecks the host through the shared guard (an unready,
// suspended or unknown host gets the neutral unavailable result), checks the
// draft bounds under advisory locks, and writes a request in the state draft,
// its hashed and sealed booking link and its requester discussion. The actor is
// the anonymous starter, identified by the hash of the tab's nonce, and the
// retry key is the nonce itself, so a retried start (a second try after a
// cancelled Google consent) answers the same draft and only the tab holding the
// nonce recovers it. The saved outcome holds only the request ID: the route
// opens the sealed link to answer, so no plaintext link is stored with it.
//
// The draft only spans the identity step: it is invisible to the host, accepts
// no message, so no model runs for it, and is deleted with its discussion
// (request-lifecycle.ts, deleteDraft) 24 hours after creation unless the guest
// is identified.
// request.identify (name, email and timezone) or the requester's Google return
// moves it to gathering, sets expires_at to the earlier of creation plus seven
// days and the latest window end, and sends the creation email. The thread and
// the eve session stay the same.

export const START_REQUEST_OPERATION = "request.start";
export const IDENTIFY_REQUEST_OPERATION = "request.identify";

// Drafts created per keyed source and service-wide (D7). The source is a network
// address on the web page and an agent grant, and a contact email address on the
// email and revision paths.
export const CREATION_LIMITS = {
  perSourceHour: 5,
  perSourceDay: 20,
  serviceDay: 500,
} as const;

export type CreationLimits = { readonly [Key in keyof typeof CREATION_LIMITS]: number };

// The bounds where the source is a network address. Hotfix 2026-11-23: no bound counts a network (source) address any more. People on one
// shared network (a campus, an office or a carrier NAT) present one address, so a
// per-address bound blocked them all at once.
// Email-keyed and service-wide bounds stay.
export const NETWORK_CREATION_LIMITS: CreationLimits = {
  ...CREATION_LIMITS,
  perSourceHour: Number.POSITIVE_INFINITY,
  perSourceDay: Number.POSITIVE_INFINITY,
};

export const DRAFT_LIMITS = {
  lifetimeHours: 24,
  // Messages a draft accepts before the guest gives a name and email: none, so
  // the assistant first speaks to an identified guest (U8).
  messages: 0,
} as const;

const NONCE = /^[A-Za-z0-9_-]{22,64}$/;

export function isStarterNonce(value: unknown): value is string {
  return typeof value === "string" && NONCE.test(value);
}

// The anonymous starter's actor ID: the hash of the tab's nonce, never the nonce.
export function starterId(nonce: string) {
  return createHash("sha256").update(nonce, "utf8").digest("hex");
}

export const startRequestInput = z
  .object({
    timezone: z.string().min(1).max(64).refine(isValidTimeZone, "Not a timezone."),
    language: z.enum(REQUEST_LANGUAGES),
  })
  .strict();

export type StartRequestInput = z.infer<typeof startRequestInput>;

export type StartRequestResult = { readonly requestId: string };

export async function admitCreation(tx: Transaction, sourceHash: string, limits: CreationLimits) {
  await tx`select pg_advisory_xact_lock(hashtextextended(${`app.request_creation_source:${sourceHash}`}, 0))`;
  await tx`select pg_advisory_xact_lock(hashtextextended('app.request_creation_service', 0))`;

  const [counts] = await tx<{ hour: number; day: number; service: number }[]>`
    select
      count(*) filter (where source_hash = ${sourceHash} and created_at > now() - interval '1 hour')::int as hour,
      count(*) filter (where source_hash = ${sourceHash})::int as day,
      count(*)::int as service
    from app.request_creations
    where created_at > now() - interval '24 hours'
  `;

  if (counts!.hour >= limits.perSourceHour || counts!.day >= limits.perSourceDay || counts!.service >= limits.serviceDay) {
    throw new CommandError("rate_limited");
  }
}

// request.start. resourceId is the host account the public page resolved.
export function startRequestCommand(options: {
  readonly tokenKey: TokenKey;
  // The keyed hash of the caller's source address, for the draft bounds.
  readonly sourceHash: string;
  readonly limits?: Partial<CreationLimits>;
}): CommandDefinition<StartRequestInput, StartRequestResult> {
  const limits = { ...NETWORK_CREATION_LIMITS, ...options.limits };

  return {
    input: startRequestInput,
    operation: START_REQUEST_OPERATION,
    async run(tx, context) {
      if (context.actor.kind !== "guest_starter") throw new CommandError("forbidden");
      if (!(await hostAcceptsRequests(tx, context.resourceId))) throw new CommandError("forbidden");

      await admitCreation(tx, options.sourceHash, limits);
      return { requestId: await insertDraftRequest(tx, { ...context.input, hostAccountId: context.resourceId, sourceHash: options.sourceHash, tokenKey: options.tokenKey }) };
    },
  };
}

// The draft request, its hashed and sealed booking link, its requester
// discussion and the creation record, after the caller checked the host and
// admitted the creation. request.start and an agent's create_request share it.
// The request starts with the host's meeting length, and with the form of the
// meeting when the host offers only one (guest-flow-completion U13), so the
// assistant asks only for what is open: the purpose, online or in person when
// the host allows either, and the place for in person.
export async function insertDraftRequest(
  tx: Transaction,
  draft: {
    // Null only for a participant of a group meeting with no host
    // (group-chat-scheduling design 12), whose creation counts toward its
    // organizer (organizerHash) instead.
    readonly hostAccountId: string | null;
    readonly organizerHash?: string | null;
    readonly language: RequestLanguage;
    readonly timezone: string;
    readonly sourceHash: string;
    readonly tokenKey: TokenKey;
    // A group's participant (group-scheduling design 1 and 2): the request
    // holds the group's terms, and neither it nor its booking link expires
    // while the group collects.
    readonly group?: {
      readonly id: string;
      readonly purpose: string;
      readonly durationMinutes: number;
      readonly rangeStart: string;
      readonly rangeEnd: string;
      readonly timezone: string;
    };
  },
) {
  const requestId = randomUUID();
  const bookingId = randomUUID();
  const [offer] = await tx<{ duration_minutes: number | null; meeting_mode: string | null }[]>`
    select (settings ->> 'durationMinutes')::int as duration_minutes, settings ->> 'meetingMode' as meeting_mode
    from app.host_settings where host_account_id = ${draft.hostAccountId}
  `;
  const { group } = draft;
  const details: RequestDetails = group
    ? {
        durationMinutes: group.durationMinutes,
        language: draft.language,
        linkPlan: null,
        location: null,
        mode: null,
        purpose: group.purpose,
        timezone: draft.timezone,
        travelMode: null,
        // The group's dates, which its own search keeps to (group-scheduling).
        times: [{ effect: "only", from: group.rangeStart, to: group.rangeEnd }],
      }
    : {
        durationMinutes: offer?.duration_minutes ?? null,
        language: draft.language,
        linkPlan: null,
        location: null,
        mode: offer?.meeting_mode === "online" || offer?.meeting_mode === "in_person" ? offer.meeting_mode : null,
        purpose: null,
        timezone: draft.timezone,
        times: [],
        travelMode: null,
      };

  await tx`
    insert into app.requests (id, host_account_id, state, details, expires_at, group_meeting_id)
    values (${requestId}, ${draft.hostAccountId}, 'draft', ${tx.json(details as unknown as Parameters<typeof tx.json>[0])},
            now() + make_interval(hours => ${DRAFT_LIMITS.lifetimeHours}), ${group?.id ?? null})
  `;
  const sealed = sealBookingLink(draft.tokenKey, requestId, bookingId);
  await tx`
    insert into app.booking_links (request_id, link_hash, link_ciphertext, link_key_id)
    values (${requestId}, ${hashBookingId(bookingId)}, ${sealed.ciphertext}, ${sealed.keyId})
  `;
  if (group) await tx`update app.booking_links set expires_at = ${GROUP_OPEN_EXPIRY} where request_id = ${requestId}`;
  if (group) await tx`insert into app.group_participants (request_id) values (${requestId})`;
  await tx`
    insert into app.discussions (principal_type, principal_id, audience)
    values ('requester_request', ${requestId}, 'requester')
  `;
  await tx`
    insert into app.request_creations (source_hash, host_account_id, organizer_hash)
    values (${draft.sourceHash}, ${draft.hostAccountId}, ${draft.hostAccountId ? null : (draft.organizerHash ?? null)})
  `;

  return requestId;
}

// ---------------------------------------------------------------------------
// Identification

export const identifyRequestInput = z
  .object({
    name: z.string().trim().min(1).max(200),
    email: z.email().max(320),
    timezone: z.string().min(1).max(64).refine(isValidTimeZone, "Not a timezone."),
    language: z.enum(REQUEST_LANGUAGES).optional(),
  })
  .strict();

export type IdentifyRequestInput = z.infer<typeof identifyRequestInput>;

export type IdentifyResult = { readonly revision: number; readonly state: RequestState };

export type IdentifyOptions = {
  // The canonical origin the creation email's links point at.
  readonly origin: string;
  readonly tokenKey: TokenKey;
};

// Moves a locked draft to gathering with the guest's name, email and timezone,
// in the caller's transaction: request.identify and the Google return both call
// it. A verified Google address equal to the email is the confirmed contact,
// and the creation email then carries no confirmation link.
export async function identifyDraft(
  tx: Transaction,
  request: LockedRequest | LockedParticipation,
  identity: {
    readonly name: string;
    readonly email: string;
    readonly timezone: string;
    readonly language?: RequestLanguage;
    readonly google?: RequesterGoogleIdentity;
    // The address Google verified when the guest's own account signed in
    // (request.identify_account): the confirmed contact, like a Google return.
    readonly accountVerifiedEmail?: boolean;
  },
  options: IdentifyOptions,
): Promise<IdentifyResult> {
  if (request.state !== "draft") throw new CommandError("invalid_input");
  // A participant of a meeting with no host has no host to check; the group's
  // own state, below, admits them (group-chat-scheduling design 12).
  if (request.host_account_id !== null && !(await hostCanContinueRequests(tx, request.host_account_id))) throw new CommandError("forbidden");
  // A group's participant identifies only while the group collects, and then
  // does not expire until it closes (group-scheduling design 2).
  // The group row is locked so that two tabs with one address identify one
  // after the other: the second finds the first and is refused, and the
  // unique index requests_group_email_idx backs that up. A painted answer's
  // typed address counts for neither (group-chat-scheduling design 20):
  // anyone can type any address, so it never blocks the member it belongs to.
  const [group] = await tx<{ id: string; state: string }[]>`
    select g.id, g.state from app.requests r join app.group_meetings g on g.id = r.group_meeting_id
    where r.id = ${request.id} for update of g
  `;
  if (group && group.state !== "collecting") throw new CommandError("request_closed");
  if (group) {
    const [same] = await tx`
      select 1 from app.requests
      where group_meeting_id = ${group.id} and id <> ${request.id} and closed_at is null
        and edit_token_hash is null and lower(contact_email) = ${identity.email.toLowerCase()}
      limit 1
    `;
    if (same) throw new CommandError("forbidden", { reason: "group_already_joined" });
  }

  const verified =
    identity.accountVerifiedEmail === true ||
    Boolean(identity.google?.emailVerified && identity.google.email?.toLowerCase() === identity.email.toLowerCase());
  const details = {
    ...request.details,
    language: identity.language ?? request.details.language ?? "en",
    timezone: isValidTimeZone(identity.timezone) ? identity.timezone : (request.details.timezone ?? "UTC"),
  };

  await tx`
    update app.requests
    set requester_name = ${identity.name}, contact_email = ${identity.email},
        contact_confirmed_email = ${verified ? identity.email : null},
        details = ${tx.json(details as Parameters<typeof tx.json>[0])},
        state = 'gathering', identified_at = now(),
        identity_requested_at = coalesce(identity_requested_at, now()),
        expires_at = ${group ? GROUP_OPEN_EXPIRY : requestExpiresAt(request.created_at, details)},
        revision = revision + 1, updated_at = now()
    where id = ${request.id}
  `;

  // Identification changes no meeting detail, so a review drafted while a
  // draft stays applicable at the new revision.
  await tx`
    update app.request_reviews set base_revision = ${request.revision + 1}
    where request_id = ${request.id} and state = 'pending' and base_revision = ${request.revision}
  `;

  if (identity.google) await recordRequesterGrants(tx, options.tokenKey, request.id, identity.google);

  // The creation email invites the guest to "meet with" a host: a participant
  // of a meeting with no host gets none, and comes back by continuing with
  // Google on the shared link (group-chat-scheduling design 12).
  if (request.host_account_id !== null) await issueContactConfirmation(tx, { origin: options.origin, requestId: request.id, tokenKey: options.tokenKey });
  // No host notice yet: the host hears once the guest has picked and agreed to a
  // time, from the awaiting-approval summary (#122).

  return { revision: request.revision + 1, state: "gathering" };
}

// request.identify: **Continue without Google** on the web start. The guest
// chose not to share a calendar, so the Calendar step is settled as skipped and
// times are found on the host's side alone (U9).
export function identifyRequestCommand(options: IdentifyOptions): CommandDefinition<IdentifyRequestInput, IdentifyResult> {
  return {
    input: identifyRequestInput,
    operation: IDENTIFY_REQUEST_OPERATION,
    async run(tx, context) {
      if (context.actor.kind !== "requester_request" || context.actor.id !== context.resourceId) {
        throw new CommandError("forbidden");
      }

      const request = await lockOpenRequest(tx, context.actor.id);
      // A group's participant connects Calendar; there is no start without Google.
      const [grouped] = await tx<{ found: boolean }[]>`
        select true as found from app.requests where id = ${request.id} and group_meeting_id is not null
      `;
      if (grouped) throw new CommandError("forbidden");
      const result = await identifyDraft(tx, request, context.input, options);
      await settleCalendarStep(tx, request.id);
      return result;
    },
  };
}

// The web start decides the Calendar step together with identity (U7, U9,
// U10): without Google, or when the Google consent left out its Calendar part,
// the step is settled as skipped. A granted Calendar leaves it open, for the
// guest to choose which calendars count before any times are found. The guest
// can still change it from the Calendar receipt. A group's participant has no
// skip (group-scheduling design 3): their step stays open until Calendar is
// connected and its calendars are chosen.
export async function settleCalendarStep(tx: Transaction, requestId: string) {
  await tx`
    update app.requests set calendar_settled_at = coalesce(calendar_settled_at, now())
    where id = ${requestId} and group_meeting_id is null
      and not exists (
        select 1 from app.requester_grants g
        where g.request_id = ${requestId} and g.kind = 'calendar' and g.revoked_at is null
      )
  `;
}

// Records that the thread now calls for the identity card: a gated operation
// answered identity_required, or the draft reached its message cap. The first
// time is kept, since it is where the card is anchored.
export async function markIdentityRequested(db: Queryable, requestId: string) {
  await db`
    update app.requests set identity_requested_at = coalesce(identity_requested_at, now())
    where id = ${requestId} and state = 'draft'
  `;
}

// The booking UUID of a request, opened from its sealed copy: for an exact
// start retry and the requester's own Google return only.
export async function openRequestBookingId(db: Queryable, keys: readonly TokenKey[], requestId: string) {
  const [link] = await db<{ link_ciphertext: string; link_key_id: string; request_id: string }[]>`
    select request_id, link_ciphertext, link_key_id from app.booking_links where request_id = ${requestId}
  `;
  return link ? openBookingLink(keys, link) : null;
}
