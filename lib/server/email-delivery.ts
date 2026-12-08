import { randomUUID } from "node:crypto";
import type { RequestLanguage } from "../contracts/request";
import {
  CLOUDFLARE_API_URL,
  type CloudflareEmailConfig,
  type EmailAttachment,
  cloudflareEmailConfigFromEnvironment,
  cloudflareEmailConfigured,
  cloudflareEmailTransport,
  type OutgoingEmail,
  type SendOutcome,
  senderHeader,
} from "./cloudflare-email";
import { CommandError } from "./commands";
import { database, type Database, type Transaction } from "./database";
import { type AccountEmailParameters, isAccountEmailTemplate } from "./account-emails";
import { type EmailParameters, type EmailSecrets, type EmailTemplate, isEmailTemplate, renderEmail } from "./email-templates";
import { publishJob, type ClaimedJob, type JobHandler } from "./jobs";
import { assertMessagingAdmitted, gateTransport, type MessagingTransport } from "./messaging";
import { openToken, sealToken, type TokenKey, tokenKeyFromEnvironment } from "./token-encryption";
import { reportOutboxStages } from "./outbox-analytics";

// Durable transactional email (design decision 5). The domain transaction that
// needs an email calls enqueueEmail, which freezes the sender, recipients,
// template, language and non-secret parameters, seals the secret parameters (the
// booking link, a confirmation link) under the token key, and publishes the
// email_delivery job, all in that transaction. The job then:
//   1. rechecks that the recipient is still current for the purpose, otherwise
//      the delivery is suppressed;
//   2. moves the delivery to dispatching and commits before any network call;
//   3. renders the template, opening the sealed secrets, and sends once;
//   4. records accepted only when every recipient is delivered or queued,
//      rejected on a bounce or a refusal, and uncertain on a timeout, a lost
//      response or a server error. Every final state deletes the sealed secrets.
// A delivery found in dispatching by a later attempt may have gone out: it
// becomes uncertain and is never sent again.

export const EMAIL_DELIVERY_JOB = "email_delivery";
export const PRODUCT_SENDER = "no-reply@findmeatime.com";

export type EmailKind = EmailTemplate;

export type DeliveryState = "queued" | "dispatching" | "accepted" | "rejected" | "uncertain" | "suppressed";

export type EnqueueEmail = {
  readonly kind: EmailKind;
  // Null only on an account email (self-service-account-deletion D5), which
  // must outlive the deletion of the host's requests.
  readonly requestId: string | null;
  // One delivery per (kind, dedupeKey): a concurrent or retried publication
  // returns the existing delivery, and changed input cannot replace it.
  readonly dedupeKey: string;
  readonly recipient: string;
  readonly language: RequestLanguage;
  readonly parameters: EmailParameters;
  readonly secrets: EmailSecrets;
  readonly tokenKey: TokenKey;
  // The complete From header; the product name on CLOUDFLARE_EMAIL_FROM, else on
  // the product sender.
  readonly from?: string;
  // The frozen Reply-To and non-secret attachments of a booking confirmation.
  readonly replyTo?: string | null;
  readonly attachments?: readonly EmailAttachment[];
};

export function secretContext(deliveryId: string) {
  return `email_delivery:${deliveryId}`;
}

// The configured sending address, which a group invitation's calendar part
// also names as its organizer.
export function senderAddress(env: Readonly<Record<string, string | undefined>> = process.env) {
  return env.CLOUDFLARE_EMAIL_FROM?.trim() || PRODUCT_SENDER;
}

// The From header frozen on a delivery: the product's name, or the host's
// display name on a booking confirmation, on the configured sending address.
export function frozenSender(env: Readonly<Record<string, string | undefined>> = process.env, name?: string) {
  return senderHeader(senderAddress(env), name);
}

export async function enqueueEmail(tx: Transaction, email: EnqueueEmail): Promise<{ id: string; created: boolean }> {
  const id = randomUUID();
  const sealed = sealToken(email.tokenKey, JSON.stringify(email.secrets), secretContext(id));
  const [created] = await tx<{ id: string }[]>`
    insert into app.email_deliveries
      (id, kind, request_id, dedupe_key, sender, recipients, template, language, parameters,
       secret_ciphertext, secret_key_id, reply_to, attachments)
    values
      (${id}, ${email.kind}, ${email.requestId}, ${email.dedupeKey}, ${email.from ?? frozenSender()},
       ${[email.recipient]}, ${email.kind}, ${email.language},
       ${tx.json(email.parameters as Parameters<typeof tx.json>[0])}, ${sealed.ciphertext}, ${sealed.keyId},
       ${email.replyTo ?? null}, ${tx.json((email.attachments ?? []) as unknown as Parameters<typeof tx.json>[0])})
    on conflict (kind, dedupe_key) do nothing
    returning id
  `;

  if (!created) {
    const [existing] = await tx<{ id: string }[]>`
      select id from app.email_deliveries where kind = ${email.kind} and dedupe_key = ${email.dedupeKey}
    `;
    return { created: false, id: existing!.id };
  }

  await publishJob(tx, { dedupeKey: `email:${id}`, kind: EMAIL_DELIVERY_JOB, payload: { deliveryId: id } });
  reportOutboxStages(tx, [{ channel: "email", failure_category: null, kind: email.kind, state: "queued" }]);
  return { created: true, id };
}

type DeliveryRow = {
  readonly id: string;
  readonly kind: EmailKind;
  readonly request_id: string | null;
  readonly sender: string;
  readonly recipients: string[];
  readonly template: string;
  readonly language: RequestLanguage;
  readonly parameters: EmailParameters;
  readonly secret_ciphertext: string | null;
  readonly secret_key_id: string | null;
  readonly dispatch_id: string;
  readonly state: DeliveryState;
  readonly reply_to: string | null;
  readonly attachments: EmailAttachment[];
};

// Whether the recipient is still current for the delivery's purpose. Request
// emails (creation, link resend) need the request open and unexpired with an
// unexpired booking link, and the address still its contact (for a creation
// email, whose confirmation link must not be superseded) or still its
// confirmed contact (for a link resend, which a booked request may also get). Booking emails (host-review-and-booking
// design 9) need their condition to still hold: a confirmation its confirmed
// booking; a new-version notice its version still the latest and unagreed on an
// open request; a decline or expiry notice that closed state; a pending notice
// its booking still unconfirmed and dispatched. A group invitation
// (group-chat-scheduling design 20) needs its meeting still booked and the
// address still that participation's contact.
async function recipientCurrent(tx: Transaction, delivery: DeliveryRow) {
  if (isAccountEmailTemplate(delivery.kind)) return accountEmailCurrent(tx, delivery);
  if (!delivery.request_id || delivery.recipients.length !== 1) return false;

  const recipient = delivery.recipients[0]!.toLowerCase();
  const parameters = delivery.parameters as { version?: number; bookingId?: string; groupId?: string };

  switch (delivery.kind) {
    case "group_invitation": {
      const [row] = await tx<{ current: boolean }[]>`
        select (g.state = 'booked' and r.state = 'booked' and lower(r.contact_email) = ${recipient}) as current
        from app.requests r join app.group_meetings g on g.id = r.group_meeting_id
        where r.id = ${delivery.request_id} and g.id = ${parameters.groupId ?? null}::uuid
      `;
      return row?.current ?? false;
    }
    case "booking_confirmation": {
      const [row] = await tx<{ current: boolean }[]>`
        select exists (
          select 1 from app.bookings where request_id = ${delivery.request_id} and state = 'confirmed'
        ) as current
      `;
      return row?.current ?? false;
    }
    case "status_new_version": {
      const [row] = await tx<{ current: boolean }[]>`
        select (
          r.closed_at is null and r.expires_at > now() and l.expires_at > now()
          and lower(r.contact_email) = ${recipient}
          and p.version = ${parameters.version ?? -1}
          and not exists (select 1 from app.agreements a where a.proposal_id = p.id)
        ) as current
        from app.requests r
        join app.booking_links l on l.request_id = r.id
        join lateral (
          select id, version from app.proposals where request_id = r.id order by version desc limit 1
        ) p on true
        where r.id = ${delivery.request_id}
      `;
      return row?.current ?? false;
    }
    case "agreement_receipt": {
      const [row] = await tx<{ current: boolean }[]>`
        select (r.state = 'awaiting_host_approval' and r.expires_at > now() and l.expires_at > now()
                and lower(r.contact_email) = ${recipient}
                and p.version = ${parameters.version ?? -1}
                and exists (select 1 from app.agreements a where a.proposal_id = p.id)) as current
        from app.requests r join app.booking_links l on l.request_id = r.id
        join lateral (select id, version from app.proposals where request_id = r.id order by version desc limit 1) p on true
        where r.id = ${delivery.request_id}
      `;
      return row?.current ?? false;
    }
    case "status_change_dropped": {
      // Current while the meeting it names still stands and the request is booked.
      const [row] = await tx<{ current: boolean }[]>`
        select (r.state = 'booked' and l.expires_at > now() and lower(r.contact_email) = ${recipient}
                and exists (select 1 from app.bookings b where b.id = ${parameters.bookingId ?? null}::uuid and b.state = 'confirmed')) as current
        from app.requests r join app.booking_links l on l.request_id = r.id
        where r.id = ${delivery.request_id}
      `;
      return row?.current ?? false;
    }
    case "booking_cancelled": {
      const [row] = await tx<{ current: boolean }[]>`
        select (r.state = 'cancelled') as current from app.requests r where r.id = ${delivery.request_id}
      `;
      return row?.current ?? false;
    }
    case "status_declined":
    case "status_expired":
    case "status_cancelled": {
      const [row] = await tx<{ current: boolean }[]>`
        select (r.state = ${delivery.kind === "status_declined" ? "declined" : delivery.kind === "status_expired" ? "expired" : "cancelled"}
                and l.expires_at > now() and lower(r.contact_email) = ${recipient}) as current
        from app.requests r join app.booking_links l on l.request_id = r.id
        where r.id = ${delivery.request_id}
      `;
      return row?.current ?? false;
    }
    case "status_pending": {
      const [row] = await tx<{ current: boolean }[]>`
        select (b.state = 'dispatching' and l.expires_at > now() and lower(r.contact_email) = ${recipient}) as current
        from app.bookings b
        join app.requests r on r.id = b.request_id
        join app.booking_links l on l.request_id = r.id
        where b.id = ${parameters.bookingId ?? null}::uuid and b.request_id = ${delivery.request_id}
      `;
      return row?.current ?? false;
    }
    default: {
      const [row] = await tx<{ current: boolean }[]>`
        select (
          l.expires_at > now()
          and case ${delivery.kind}
            when 'request_creation' then r.closed_at is null and r.expires_at > now()
              and lower(r.contact_email) = ${recipient}
              and not exists (
                select 1 from app.contact_confirmations c
                where c.delivery_id = ${delivery.id} and c.superseded_at is not null
              )
            -- A booked meeting's guest may ask Thyme for the link again
            -- (guest-email-and-agree-notices design 3).
            when 'link_resend' then ((r.closed_at is null and r.expires_at > now()) or r.state = 'booked')
              and lower(coalesce(r.contact_confirmed_email, '')) = ${recipient}
            else false
          end
        ) as current
        from app.requests r
        join app.booking_links l on l.request_id = r.id
        where r.id = ${delivery.request_id}
      `;
      return row?.current ?? false;
    }
  }
}

// Whether an account email's purpose still holds (self-service-account-deletion
// D5): a scheduled email its due time still set, a cancellation no schedule on a
// live account, and a completion or guest notice the account deleted.
async function accountEmailCurrent(tx: Transaction, delivery: DeliveryRow) {
  const parameters = delivery.parameters as Partial<AccountEmailParameters>;
  if (delivery.request_id || delivery.recipients.length !== 1 || typeof parameters.hostAccountId !== "string") return false;

  const [account] = await tx<{ deletion_due_at: Date | null; deleted_at: Date | null }[]>`
    select deletion_due_at, deleted_at from app.host_accounts where id = ${parameters.hostAccountId}::uuid
  `;
  if (!account) return false;

  switch (delivery.kind) {
    case "account_deletion_scheduled":
      return (
        account.deleted_at === null &&
        account.deletion_due_at !== null &&
        typeof parameters.dueAt === "string" &&
        account.deletion_due_at.getTime() === new Date(parameters.dueAt).getTime()
      );
    case "account_deletion_cancelled":
      return account.deleted_at === null && account.deletion_due_at === null;
    default:
      return account.deleted_at !== null;
  }
}

// Whether a status notice of this kind and parameters is still current for the
// request, as its email would be checked at dispatch: the thread copy of a
// notice (requester-email-channel design 7) is suppressed under the same rule.
export async function noticeStillCurrent(
  tx: Transaction,
  kind: EmailKind,
  requestId: string,
  parameters: EmailParameters,
) {
  const [request] = await tx<{ contact_email: string | null }[]>`
    select contact_email from app.requests where id = ${requestId}
  `;
  if (!request?.contact_email) return false;

  return recipientCurrent(tx, {
    attachments: [],
    dispatch_id: "",
    id: "",
    kind,
    language: "en",
    parameters,
    recipients: [request.contact_email],
    reply_to: null,
    request_id: requestId,
    secret_ciphertext: null,
    secret_key_id: null,
    sender: "",
    state: "queued",
    template: kind,
  });
}

// Records a final state and deletes the sealed secrets in the same write.
async function finish(
  tx: Transaction | Database,
  deliveryId: string,
  from: DeliveryState,
  to: Exclude<DeliveryState, "queued" | "dispatching">,
  evidence: Record<string, unknown>,
  messageId: string | null = null,
) {
  const rows = await tx<{ kind: string }[]>`
    update app.email_deliveries
    set state = ${to}, evidence = ${tx.json(evidence as Parameters<typeof tx.json>[0])},
        provider_message_id = ${messageId}, secret_ciphertext = null, secret_key_id = null,
        completed_at = now(), updated_at = now()
    where id = ${deliveryId} and state = ${from}
    returning kind
  `;
  reportOutboxStages(tx, rows.map((row) => ({ channel: "email", failure_category: null, kind: row.kind, state: to })));
  return rows.count > 0;
}

function evidenceOf(outcome: SendOutcome, dispatchId: string): Record<string, unknown> {
  switch (outcome.status) {
    case "accepted":
      return { delivered: outcome.delivered, dispatchId, queued: outcome.queued };
    case "rejected":
      return {
        bounced: outcome.bounced,
        dispatchId,
        httpStatus: outcome.httpStatus,
        reason: outcome.reason,
        ...(outcome.providerErrors?.length ? { providerErrors: outcome.providerErrors } : {}),
      };
    case "uncertain":
      return {
        dispatchId,
        httpStatus: outcome.httpStatus,
        reason: outcome.reason,
        ...(outcome.providerErrors?.length ? { providerErrors: outcome.providerErrors } : {}),
      };
  }
}

export type EmailDeliveryDependencies = {
  // Its own connection: dispatching commits before the send, outside the job's
  // transaction.
  readonly db: Database;
  readonly config: CloudflareEmailConfig;
  readonly tokenKeys: readonly TokenKey[];
  readonly env?: Readonly<Record<string, string | undefined>>;
  readonly transport?: MessagingTransport<OutgoingEmail, SendOutcome>;
};

function deliveryDependenciesFromEnvironment(): EmailDeliveryDependencies {
  return { config: cloudflareEmailConfigFromEnvironment(), db: database(), tokenKeys: [tokenKeyFromEnvironment()] };
}

export type DeliveryJobOutcome = { readonly deliveryId: string | null; readonly state: DeliveryState | "missing" };

export function createEmailDeliveryHandler(
  load: () => EmailDeliveryDependencies = deliveryDependenciesFromEnvironment,
): JobHandler {
  const handler: JobHandler = async (tx: Transaction, job: ClaimedJob): Promise<DeliveryJobOutcome> => {
    const deliveryId = typeof job.payload.deliveryId === "string" ? job.payload.deliveryId : null;

    if (!deliveryId) return { deliveryId, state: "missing" };

    const deps = load();
    const transport = gateTransport(deps.transport ?? cloudflareEmailTransport(deps.config), deps.env);

    // Phase 1, committed before any network call.
    const claim = await deps.db.begin(async (claimTx) => {
      const [delivery] = await claimTx<DeliveryRow[]>`
        select id, kind, request_id, sender, recipients, template, language, parameters,
               secret_ciphertext, secret_key_id, dispatch_id, state, reply_to, attachments
        from app.email_deliveries where id = ${deliveryId}
        for update
      `;

      if (!delivery) return { state: "missing" as const };

      if (delivery.state === "dispatching") {
        // An earlier attempt may have sent it: never again.
        await finish(claimTx, delivery.id, "dispatching", "uncertain", {
          dispatchId: delivery.dispatch_id,
          reason: "interrupted",
        });
        return { state: "uncertain" as const };
      }

      if (delivery.state !== "queued") return { state: delivery.state };

      if (!(await recipientCurrent(claimTx, delivery))) {
        await finish(claimTx, delivery.id, "queued", "suppressed", { reason: "recipient_not_current" });
        return { state: "suppressed" as const };
      }

      // Denied environments and missing configuration fail the attempt before
      // dispatching, leaving the delivery queued; nothing falls back.
      assertMessagingAdmitted(transport.endpoint, deps.env);

      if (!deps.transport && !cloudflareEmailConfigured(deps.config)) {
        throw new CommandError("unavailable_configuration");
      }

      if (!isEmailTemplate(delivery.template) || !delivery.secret_ciphertext || !delivery.secret_key_id) {
        await finish(claimTx, delivery.id, "queued", "rejected", { reason: "unrenderable" });
        return { state: "rejected" as const };
      }

      const secrets = JSON.parse(
        openToken(
          deps.tokenKeys,
          { ciphertext: delivery.secret_ciphertext, keyId: delivery.secret_key_id },
          secretContext(delivery.id),
        ),
      ) as EmailSecrets;

      let rendered: ReturnType<typeof renderEmail>;

      try {
        rendered = renderEmail(delivery.template as EmailTemplate, delivery.language, delivery.parameters, secrets);
      } catch {
        await finish(claimTx, delivery.id, "queued", "rejected", { reason: "unrenderable" });
        return { state: "rejected" as const };
      }

      await claimTx`
        update app.email_deliveries
        set state = 'dispatching', dispatched_at = now(), updated_at = now()
        where id = ${delivery.id} and state = 'queued'
      `;

      return { delivery, rendered, state: "dispatching" as const };
    });

    if (claim.state !== "dispatching") return { deliveryId, state: claim.state };

    const { delivery, rendered } = claim;
    let outcome: SendOutcome;

    try {
      outcome = await transport.send({
        dispatchId: delivery.dispatch_id,
        from: delivery.sender,
        html: rendered.html,
        subject: rendered.subject,
        text: rendered.text,
        to: delivery.recipients,
        ...(delivery.reply_to ? { replyTo: delivery.reply_to } : {}),
        ...(delivery.attachments.length > 0 ? { attachments: delivery.attachments } : {}),
      });
    } catch {
      // The adapter classifies every provider answer; anything thrown past it
      // happened after dispatching was committed, so the send may have run.
      outcome = { httpStatus: null, reason: "lost_response", status: "uncertain" };
    }

    const messageId = outcome.status === "accepted" ? outcome.messageId : null;
    await finish(tx, delivery.id, "dispatching", outcome.status, evidenceOf(outcome, delivery.dispatch_id), messageId);
    return { deliveryId, state: outcome.status };
  };

  // Attempts spent before anything was dispatched (missing configuration, a
  // denied environment): the delivery was never sent and is recorded so.
  handler.onExhausted = async (tx, job) => {
    const deliveryId = typeof job.payload.deliveryId === "string" ? job.payload.deliveryId : null;
    if (deliveryId) await finish(tx, deliveryId, "queued", "rejected", { reason: "not_dispatched" });
  };

  handler.messagingEndpoint = () => {
    try {
      const deps = load();
      return (deps.transport ?? cloudflareEmailTransport(deps.config)).endpoint;
    } catch {
      // Unloadable configuration (no token key): the real endpoint, which only
      // production admits, where the attempt then fails as unconfigured.
      return CLOUDFLARE_API_URL;
    }
  };

  return handler;
}
