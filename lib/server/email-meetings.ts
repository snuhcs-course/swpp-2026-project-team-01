import type { RequestLanguage } from "../contracts/request";
import { isValidTimeZone } from "../contracts/timezone";
import { DEFAULT_MEETING_MINUTES } from "../contracts/setup";
import { newText, type ReceivedMessage, type ReplyRecipients, senderHash, senderName } from "./agentmail";
import { admitConversationInput } from "./conversation-admission";
import {
  AGENT_VERSION,
  agentUrlFromEnvironment,
  type ConversationDependencies,
  eveRuntime,
  ConversationInputError,
  deliverNext,
  latestSession,
  type SessionRow,
  withPrincipalAuthority,
} from "./conversations";
import { database, type Database, type Queryable, type Transaction } from "./database";
import {
  type MeetingPerson,
  inputHeader,
  insertPerson,
  MEETING_ATTENDEE_LIMIT,
  MEETING_PEOPLE_LIMIT,
  namedAddresses,
  readPeople,
  recipientsOf,
  updatePeopleFrom,
  withoutAddresses,
} from "./email-meeting-people";
import { recordReply } from "./email-replies";
import { activeBindingOfHost, bindingRecipient } from "./imessage-links";
import { recordOutbound } from "./imessage-outbox";
import { internalSigningKey, signInternalBearer } from "./internal-bearer";
import { type JobHandler, publishJob } from "./jobs";
import { type Principal, sessionIdHash } from "./model-limits";
import { EMAIL_MEETING_NOTICES } from "./channel-texts";
import { readReadiness } from "./readiness";
import { protectInput } from "./redaction";
import { sealToken, type TokenKey, tokenKeyFromEnvironment } from "./token-encryption";

// Host email delegation (host-email-cc): a host copies the product inbox on an
// email, and Thyme settles a time with the people on the thread under the
// host's calendars and settings. This module recognizes a delegation in the
// email_receipt job (design 1 and 2), keeps the meeting's people from accepted
// messages (design 3), turns each accepted message into one input of the
// meeting's own eve session (design 5), and stops a meeting (design 8).
//
// Everything here is off unless EMAIL_DELEGATION is on: with it off, a host's
// email follows the guest rules as before.

type Environment = Readonly<Record<string, string | undefined>>;

export function delegationEnabled(env: Environment = process.env) {
  return (env.EMAIL_DELEGATION ?? "").trim().toLowerCase() === "on";
}

export const MEETING_DAILY_LIMIT = 20;
export const MEETING_DAYS = 14;
const OPEN_STATES = ["offering", "awaiting_host", "booking", "booked"] as const;

export type MeetingState = "offering" | "awaiting_host" | "booking" | "booked" | "stopped" | "expired" | "cancelled";

export type EmailMeetingDependencies = {
  readonly db: Database;
  readonly tokenKey: TokenKey;
  readonly tokenKeys: readonly TokenKey[];
  readonly conversation: ConversationDependencies;
};

export type MeetingReceipt = {
  readonly id: string;
  readonly inbox_id: string;
  readonly thread_id: string;
  readonly message_id: string;
};

export type MeetingOutcome = "started" | "forwarded" | "replied" | "ignored";

// Fixed replies to a host whose email could not start a meeting (design 2),
// sent to the host alone.
export const DELEGATION_REPLIES = {
  notCopied: {
    en: "Put Thyme in To or Cc so it can reply to everyone. It did not read this email.",
    ko: "모두에게 답할 수 있도록 Thyme을 받는 사람이나 참조에 넣어 주세요. 이 메일은 읽지 않았습니다.",
  },
  notSetUp: {
    en: "Finish setting up Find Me a Time at findmeatime.com first. Then copy Thyme on the email again.",
    ko: "먼저 findmeatime.com에서 Find Me a Time 설정을 마쳐 주세요. 그다음 메일에 Thyme을 다시 참조로 넣어 주세요.",
  },
  noRecipients: {
    en: "Thyme schedules with the people you write to. Write to them with Thyme in Cc, and it will reply to everyone.",
    ko: "Thyme은 메일을 받는 분들과 일정을 잡습니다. 그분들께 쓰면서 Thyme을 참조에 넣으면 모두에게 답합니다.",
  },
  tooMany: {
    en: `Thyme can schedule with up to ${MEETING_ATTENDEE_LIMIT} people in To and ${MEETING_PEOPLE_LIMIT} on the thread. Write to fewer people and copy Thyme again.`,
    ko: `Thyme은 받는 사람 ${MEETING_ATTENDEE_LIMIT}명, 스레드 전체 ${MEETING_PEOPLE_LIMIT}명까지 일정을 잡을 수 있습니다. 인원을 줄여 다시 참조로 넣어 주세요.`,
  },
  limited: {
    en: `Thyme has started ${MEETING_DAILY_LIMIT} email meetings for you in the last day, which is the limit. Try again later.`,
    ko: `지난 하루 동안 이메일 일정을 ${MEETING_DAILY_LIMIT}개 시작해 한도에 이르렀습니다. 나중에 다시 시도해 주세요.`,
  },
} as const satisfies Record<string, Record<RequestLanguage, string>>;

// The meeting's own fixed replies in the thread (design 8).
export const MEETING_REPLIES = {
  stopped: {
    en: (host: string) => `${host}'s assistant is stepping away from this thread.`,
    ko: (host: string) => `${host}님의 어시스턴트는 이 스레드에서 물러납니다.`,
  },
  expired: {
    en: (host: string) => `No time was settled in two weeks, so ${host}'s assistant is stepping away from this thread.`,
    ko: (host: string) => `2주 동안 시간이 정해지지 않아 ${host}님의 어시스턴트는 이 스레드에서 물러납니다.`,
  },
  cancelled: {
    en: (host: string) => `${host} cancelled this meeting. The calendar invitation is cancelled too.`,
    ko: (host: string) => `${host}님이 이 일정을 취소했습니다. 캘린더 초대도 취소되었습니다.`,
  },
} as const;

const HANGUL = /[가-힣]/;

function languageOf(text: string): RequestLanguage {
  return HANGUL.test(text) ? "ko" : "en";
}

// ---------------------------------------------------------------------------
// Lookup

export type DelegatingHost = { readonly hostAccountId: string; readonly ready: boolean };

// The active host whose Google sign-in address sent this message, matched by
// the keyed hash written at sign-in (design 2). An identity from before that
// hash existed is matched by its address once and gains its hash then.
export async function findDelegatingHost(db: Queryable, key: TokenKey, address: string): Promise<DelegatingHost | null> {
  const hash = senderHash(key, address);
  const [row] = await db<{ host_account_id: string; google_subject: string; email_hash: string | null }[]>`
    select g.host_account_id, g.google_subject, g.email_hash
    from app.google_identities g join app.host_accounts a on a.id = g.host_account_id
    where a.status = 'active' and a.deleted_at is null
      and (g.email_hash = ${hash} or (g.email_hash is null and lower(g.email) = ${address.toLowerCase()}))
    limit 1
  `;
  if (!row) return null;
  if (row.email_hash === null) {
    await db`update app.google_identities set email_hash = ${hash} where google_subject = ${row.google_subject} and email_hash is null`;
  }
  return { hostAccountId: row.host_account_id, ready: (await readReadiness(db, row.host_account_id)).ready };
}

export type MeetingRow = {
  readonly id: string;
  readonly host_account_id: string;
  readonly state: MeetingState;
  readonly language: RequestLanguage;
  readonly latest_message_id: string;
};

export async function meetingOfThread(q: Queryable, inboxId: string, threadId: string) {
  const [row] = await q<MeetingRow[]>`
    select id, host_account_id, state, language, latest_message_id from app.email_meetings
    where inbox_id = ${inboxId} and thread_id = ${threadId}
  `;
  return row ?? null;
}

const threadLock = (receipt: MeetingReceipt) => `app.email_thread:${receipt.inbox_id}:${receipt.thread_id}`;

// ---------------------------------------------------------------------------
// Starting

async function refuse(
  deps: EmailMeetingDependencies,
  receipt: MeetingReceipt,
  reason: keyof typeof DELEGATION_REPLIES,
  language: RequestLanguage,
  sender: string,
): Promise<MeetingOutcome> {
  await deps.db.begin((tx) =>
    recordReply(tx, {
      bindingId: null,
      dedupeKey: `receipt:${receipt.id}`,
      inboxId: receipt.inbox_id,
      kind: "delegation_refusal",
      language,
      recipients: { cc: [], to: [sender] },
      replyToMessageId: receipt.message_id,
      requestId: null,
      text: DELEGATION_REPLIES[reason][language],
      tokenKey: deps.tokenKey,
    }),
  );
  return "replied";
}

type HostTerms = { readonly durationMinutes: number; readonly timezone: string; readonly displayName: string | null };

async function hostTerms(q: Queryable, hostAccountId: string): Promise<HostTerms> {
  const [row] = await q<{ duration: string | null; timezone: string | null; display_name: string | null }[]>`
    select settings ->> 'durationMinutes' as duration, settings ->> 'timezone' as timezone, settings ->> 'displayName' as display_name
    from app.host_settings where host_account_id = ${hostAccountId}
  `;
  const duration = Number(row?.duration);
  return {
    displayName: row?.display_name ?? null,
    durationMinutes: Number.isInteger(duration) && duration >= 5 && duration <= 480 ? duration : DEFAULT_MEETING_MINUTES,
    timezone: row?.timezone && isValidTimeZone(row.timezone) ? row.timezone : "UTC",
  };
}

function localDate(at: Date, timezone: string) {
  return new Intl.DateTimeFormat("en-CA", { day: "2-digit", month: "2-digit", timeZone: timezone, year: "numeric" }).format(at);
}

function addDays(date: string, days: number) {
  const at = new Date(`${date}T00:00:00Z`);
  at.setUTCDate(at.getUTCDate() + days);
  return at.toISOString().slice(0, 10);
}

// A host's authenticated message in a thread with no meeting (design 2): the
// fixed reply to the host alone when it cannot start, else the meeting, its
// people, its discussion and its first input in one transaction, then its turn.
export async function startDelegation(
  deps: EmailMeetingDependencies,
  receipt: MeetingReceipt,
  message: ReceivedMessage,
  host: DelegatingHost,
  sender: string,
): Promise<MeetingOutcome> {
  const language = languageOf(`${message.subject ?? ""} ${newText(message)}`);
  const inbox = receipt.inbox_id.toLowerCase();
  const named = [...namedAddressesWithInbox(message)];
  if (!named.includes(inbox)) return refuse(deps, receipt, "notCopied", language, sender);
  if (!host.ready) return refuse(deps, receipt, "notSetUp", language, sender);

  const addresses = namedAddresses(message, receipt.inbox_id);
  let attendees = addresses.to.filter((entry) => entry.address !== sender);
  let copied = addresses.cc.filter((entry) => entry.address !== sender);
  // The inbox alone in To with the others in Cc: they are the attendees.
  if (attendees.length === 0) [attendees, copied] = [copied, []];
  if (attendees.length === 0) return refuse(deps, receipt, "noRecipients", language, sender);
  if (attendees.length > MEETING_ATTENDEE_LIMIT || attendees.length + copied.length + 1 > MEETING_PEOPLE_LIMIT) {
    return refuse(deps, receipt, "tooMany", language, sender);
  }

  const terms = await hostTerms(deps.db, host.hostAccountId);
  const today = localDate(new Date(), terms.timezone);

  const started = await deps.db.begin(async (tx) => {
    await tx`select pg_advisory_xact_lock(hashtextextended(${threadLock(receipt)}, 0))`;
    const existing = await meetingOfThread(tx, receipt.inbox_id, receipt.thread_id);
    if (existing) return { kind: "existing" as const, meeting: existing };

    await tx`select pg_advisory_xact_lock(hashtextextended(${`app.email_meetings:${host.hostAccountId}`}, 0))`;
    const [count] = await tx<{ count: number }[]>`
      select count(*)::int as count from app.email_meetings
      where host_account_id = ${host.hostAccountId} and created_at > now() - interval '24 hours'
    `;
    if (count!.count >= MEETING_DAILY_LIMIT) return { kind: "limited" as const };

    const [id] = await tx<{ id: string }[]>`select gen_random_uuid() as id`;
    const meetingId = id!.id;
    const subject = message.subject?.trim() ? sealToken(deps.tokenKey, message.subject.trim(), `email_meeting_subject:${meetingId}`) : null;
    await tx`
      insert into app.email_meetings
        (id, host_account_id, inbox_id, thread_id, language, subject_ciphertext, sealed_key_id, duration_minutes,
         range_start, range_end, timezone, latest_message_id, expires_at)
      values
        (${meetingId}, ${host.hostAccountId}, ${receipt.inbox_id}, ${receipt.thread_id}, ${language}, ${subject?.ciphertext ?? null},
         ${deps.tokenKey.id}, ${terms.durationMinutes}, ${today}, ${addDays(today, MEETING_DAYS)}, ${terms.timezone},
         ${receipt.message_id}, now() + make_interval(days => ${MEETING_DAYS}))
    `;
    const taken = new Set<string>();
    const hostPersonId = await insertPerson(tx, deps.tokenKey, meetingId, "host", { address: sender, name: senderName(message.from) ?? terms.displayName }, taken);
    for (const entry of attendees) await insertPerson(tx, deps.tokenKey, meetingId, "attendee", entry, taken);
    for (const entry of copied) await insertPerson(tx, deps.tokenKey, meetingId, "copied", entry, taken);
    await publishExpiry(tx, meetingId);

    const people = await readPeople(tx, deps.tokenKeys, meetingId);
    const hostPerson = people.find((person) => person.id === hostPersonId)!;
    // The first message carries the quoted history the host added Thyme to,
    // so it is read whole, with its subject (design 2).
    const body = (message.text?.trim() || newText(message)).replace(/\r\n/g, "\n");
    const text = meetingInput(hostPerson, people, body, message.subject);
    const discussionId = await lockMeetingDiscussion(tx, meetingId);
    const inputId = await recordMeetingInput(tx, deps, { discussionId, hostAccountId: host.hostAccountId, meetingId, personId: hostPersonId!, receipt, text });
    return { discussionId, inputId, kind: "started" as const, meetingId };
  });

  if (started.kind === "limited") return refuse(deps, receipt, "limited", language, sender);
  if (started.kind === "existing") return "ignored";
  await startMeetingTurn(deps.conversation, started.meetingId, started.discussionId);
  return "started";
}

function namedAddressesWithInbox(message: ReceivedMessage) {
  const addresses = new Set<string>();
  for (const list of [message.to, message.cc]) {
    for (const raw of list ?? []) {
      for (const match of raw.toLowerCase().matchAll(/[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/g)) addresses.add(match[0]);
    }
  }
  return addresses;
}

export function meetingInput(author: MeetingPerson, people: readonly MeetingPerson[], body: string, subject?: string | null) {
  const clean = (value: string) => withoutAddresses(value, people);
  const lines = [inputHeader(author)];
  if (subject?.trim()) lines.push(`Subject: ${clean(subject.trim())}`);
  return `${lines.join("\n")}\n\n${clean(body)}`;
}

// ---------------------------------------------------------------------------
// Messages in a delegated thread

// "stop" from anyone on the meeting stops it without a model turn (design 8).
const STOP = /^\s*(stop|unsubscribe|중지|그만)\s*[.!]?\s*$/i;

export function asksToStop(text: string) {
  const first = text.split("\n").find((line) => line.trim()) ?? "";
  return STOP.test(first);
}

// A message in a thread that holds a meeting (design 1 and 5). Only an
// authenticated message from a person of the meeting is read; anything else is
// stored as its receipt and ignored, and changes no one.
export async function meetingMessage(
  deps: EmailMeetingDependencies,
  receipt: MeetingReceipt,
  message: ReceivedMessage,
  meeting: MeetingRow,
  sender: string,
  authenticated: boolean,
): Promise<MeetingOutcome> {
  if (!authenticated || !OPEN_STATES.includes(meeting.state as (typeof OPEN_STATES)[number])) return "ignored";

  const people = await readPeople(deps.db, deps.tokenKeys, meeting.id);
  const author = people.find((person) => person.addressHash === senderHash(deps.tokenKey, sender));
  if (!author) return "ignored";

  const body = newText(message);
  if (asksToStop(body)) {
    await stopMeeting(deps, meeting.id, { by: author.role === "host" ? "host" : "participant", receipt });
    return "replied";
  }
  if (!body.trim()) return "ignored";

  const addresses = namedAddresses(message, receipt.inbox_id);
  const recorded = await withPrincipalAuthority(deps.db, { id: meeting.id, type: "email_meeting" }, async (tx) => {
    const discussionId = await lockMeetingDiscussion(tx, meeting.id);
    const [seen] = await tx<{ input_id: string }[]>`
      select input_id from app.email_meeting_inputs where meeting_id = ${meeting.id} and provider_message_id = ${receipt.message_id}
    `;
    if (seen) return { discussionId, inputId: seen.input_id };

    const current = await readPeople(tx, deps.tokenKeys, meeting.id);
    const overflow = await updatePeopleFrom(tx, deps.tokenKey, meeting.id, current, [...addresses.to, ...addresses.cc], sender);
    if (overflow) await noticePeopleLimit(tx, deps, meeting);
    await tx`
      update app.email_meetings set latest_message_id = ${receipt.message_id}, updated_at = now() where id = ${meeting.id}
    `;
    const after = await readPeople(tx, deps.tokenKeys, meeting.id);
    const text = meetingInput(after.find((person) => person.id === author.id)!, after, body);
    const inputId = await recordMeetingInput(tx, deps, {
      discussionId,
      hostAccountId: meeting.host_account_id,
      meetingId: meeting.id,
      personId: author.id,
      receipt,
      text,
    });
    return { discussionId, inputId };
  });

  await startMeetingTurn(deps.conversation, meeting.id, recorded.discussionId);
  return "forwarded";
}

// ---------------------------------------------------------------------------
// The meeting's conversation

async function lockMeetingDiscussion(tx: Transaction, meetingId: string) {
  await tx`
    insert into app.discussions (principal_type, principal_id, audience)
    values ('email_meeting', ${meetingId}, 'email_meeting')
    on conflict (principal_type, principal_id, audience, request_id) do nothing
  `;
  const [row] = await tx<{ id: string }[]>`
    select id from app.discussions
    where principal_type = 'email_meeting' and principal_id = ${meetingId} and audience = 'email_meeting'
    for update
  `;
  if (!row) throw new ConversationInputError("invalid_message", "This conversation is not available.");
  return row.id;
}

// One accepted message becomes one input, keyed by its receipt so a retried job
// finds it, with its author's person row, and its turn reply waits for it.
async function recordMeetingInput(
  tx: Transaction,
  deps: EmailMeetingDependencies,
  input: {
    readonly discussionId: string;
    readonly hostAccountId: string;
    readonly meetingId: string;
    readonly personId: string;
    readonly receipt: MeetingReceipt;
    readonly text: string;
  },
) {
  await admitConversationInput(tx, { key: input.hostAccountId, scope: "host" }, deps.conversation.admission);
  const protectedInput = protectInput(deps.conversation.signingKey, input.text, { bareUuids: true });
  const [created] = await tx<{ id: string }[]>`
    insert into app.conversation_inputs (discussion_id, client_input_id, fingerprint, protected_fingerprint, message)
    values (${input.discussionId}, ${input.receipt.id}, ${protectedInput.fingerprint}, ${protectedInput.protectedFingerprint}, ${protectedInput.message})
    returning id
  `;
  await tx`
    insert into app.email_meeting_inputs (input_id, meeting_id, person_id, receipt_id, provider_message_id)
    values (${created!.id}, ${input.meetingId}, ${input.personId}, ${input.receipt.id}, ${input.receipt.message_id})
  `;
  const [meeting] = await tx<{ language: RequestLanguage }[]>`select language from app.email_meetings where id = ${input.meetingId}`;
  await recordReply(tx, {
    bindingId: null,
    dedupeKey: `input:${created!.id}`,
    emailMeetingId: input.meetingId,
    inboxId: input.receipt.inbox_id,
    inputId: created!.id,
    kind: "turn",
    language: meeting!.language,
    replyToMessageId: input.receipt.message_id,
    requestId: null,
  });
  return created!.id;
}

async function createMeetingSession(deps: ConversationDependencies, principal: Principal, discussionId: string, generation: number): Promise<SessionRow> {
  let sessionId: string;
  try {
    sessionId = await deps.runtime.createSession(signInternalBearer({ discussionId, generation, kind: "create", principal }, deps.signingKey));
  } catch (error) {
    const latest = await latestSession(deps.db, discussionId);
    if (latest && latest.generation >= generation) return latest;
    throw error;
  }
  return withPrincipalAuthority(deps.db, principal, async (tx) => {
    await lockMeetingDiscussion(tx, principal.id);
    const latest = await latestSession(tx, discussionId);
    if (latest && latest.generation >= generation) return latest;
    const [row] = await tx<SessionRow[]>`
      insert into app.agent_sessions
        (session_id, session_id_hash, discussion_id, principal_type, principal_id, generation, agent_version)
      values (${sessionId}, ${sessionIdHash(sessionId)}, ${discussionId}, ${principal.type}, ${principal.id}, ${generation}, ${AGENT_VERSION})
      returning session_id, discussion_id, principal_type, principal_id, generation, state, current_input_id, last_stream_index
    `;
    return row!;
  });
}

// Delivers the meeting's next waiting input, starting its session on first
// use. As a group's, a failed generation is replaced here so one failure never
// silences the thread; a turn in flight leaves the input for its turn end.
export async function startMeetingTurn(deps: ConversationDependencies, meetingId: string, discussionId: string) {
  const principal: Principal = { id: meetingId, type: "email_meeting" };
  try {
    let session = (await latestSession(deps.db, discussionId)) ?? (await createMeetingSession(deps, principal, discussionId, 1));
    if (session.state === "failed") {
      session = await createMeetingSession(deps, principal, discussionId, session.generation + 1);
      await deps.db`
        update app.conversation_inputs set state = 'accepted', session_id = null, sent_at = null, received_session_id = null
        where discussion_id = ${discussionId} and state <> 'completed'
      `;
    }
    if (session.state === "active") await deliverNext(deps, principal, discussionId);
  } catch (error) {
    // A runtime refusal leaves the input accepted; the next message or recovery delivers it.
    if (!(error instanceof ConversationInputError && error.code === "runtime_unavailable")) throw error;
  }
}

// ---------------------------------------------------------------------------
// Host notices, stopping and expiry

async function hostName(q: Queryable, hostAccountId: string) {
  const [row] = await q<{ name: string | null }[]>`
    select coalesce(s.settings ->> 'displayName', a.display_name) as name
    from app.host_accounts a left join app.host_settings s on s.host_account_id = a.id where a.id = ${hostAccountId}
  `;
  return row?.name?.trim() || "The host";
}

// The attendees' display names (or labels) a host sees a meeting named by.
export async function attendeeNames(q: Queryable, keys: readonly TokenKey[], meetingId: string) {
  const people = await readPeople(q, keys, meetingId);
  return people.filter((person) => person.role === "attendee").map((person) => person.name ?? person.label);
}

export async function sendMeetingNotice(tx: Transaction, deps: Pick<EmailMeetingDependencies, "tokenKeys">, hostAccountId: string, text: string, dedupeKey: string) {
  const binding = await activeBindingOfHost(tx, hostAccountId);
  if (!binding) return false;
  await recordOutbound(tx, {
    bindingId: binding.id,
    dedupeKey,
    hostAccountId,
    kind: "notice",
    recipient: bindingRecipient(deps.tokenKeys, binding),
    recipientHash: binding.sender_hash,
    text,
    tokenKey: deps.tokenKeys[0]!,
  });
  return true;
}


async function noticePeopleLimit(tx: Transaction, deps: EmailMeetingDependencies, meeting: MeetingRow) {
  const [first] = await tx<{ id: string }[]>`
    update app.email_meetings set people_limit_noticed_at = now() where id = ${meeting.id} and people_limit_noticed_at is null returning id
  `;
  if (!first) return;
  const names = (await attendeeNames(tx, deps.tokenKeys, meeting.id)).join(", ");
  await sendMeetingNotice(tx, deps, meeting.host_account_id, EMAIL_MEETING_NOTICES[meeting.language].peopleLimit(names, MEETING_PEOPLE_LIMIT), `email_meeting_people:${meeting.id}`);
}

// Records one of the meeting's fixed replies, to everyone on it, as its latest
// accepted message names them.
export async function recordMeetingReply(
  tx: Transaction,
  deps: Pick<EmailMeetingDependencies, "tokenKey" | "tokenKeys">,
  meetingId: string,
  kind: "booked" | "offers" | "stopped" | "expired" | "cancelled",
  text: string,
  dedupeKey: string,
  recipients?: ReplyRecipients,
) {
  const [meeting] = await tx<{ inbox_id: string; latest_message_id: string; language: RequestLanguage }[]>`
    select inbox_id, latest_message_id, language from app.email_meetings where id = ${meetingId}
  `;
  return recordReply(tx, {
    bindingId: null,
    dedupeKey,
    emailMeetingId: meetingId,
    inboxId: meeting!.inbox_id,
    kind,
    language: meeting!.language,
    recipients: recipients ?? recipientsOf(await readPeople(tx, deps.tokenKeys, meetingId)),
    replyToMessageId: meeting!.latest_message_id,
    requestId: null,
    text,
    tokenKey: deps.tokenKey,
  });
}

// Stops an open meeting (design 8): its state, one fixed reply in the thread
// and one host notice, once. A booked event stays booked.
export async function stopMeeting(
  deps: Pick<EmailMeetingDependencies, "db" | "tokenKey" | "tokenKeys">,
  meetingId: string,
  options: { readonly by: "host" | "participant"; readonly receipt?: MeetingReceipt },
) {
  return deps.db.begin(async (tx) => {
    const [meeting] = await tx<MeetingRow[]>`
      update app.email_meetings set state = 'stopped', ended_at = now(), updated_at = now()
      where id = ${meetingId} and state in ('offering', 'awaiting_host', 'booked')
      returning id, host_account_id, state, language, latest_message_id
    `;
    // Mid-booking the job decides: it sees this stop, keeps a created event
    // without a booked reply, or ends the meeting if nothing was booked.
    const settling =
      meeting ??
      (
        await tx<MeetingRow[]>`
          select id, host_account_id, state, language, latest_message_id from app.email_meetings
          where id = ${meetingId} and state = 'booking' for update
        `
      )[0];
    if (!settling) return false;
    if (options.receipt) {
      await tx`update app.email_meetings set latest_message_id = ${options.receipt.message_id} where id = ${meetingId}`;
    }
    const name = await hostName(tx, settling.host_account_id);
    await recordMeetingReply(tx, deps, meetingId, "stopped", MEETING_REPLIES.stopped[settling.language](name), `stopped:${meetingId}`);
    const names = (await attendeeNames(tx, deps.tokenKeys, meetingId)).join(", ");
    await sendMeetingNotice(tx, deps, settling.host_account_id, EMAIL_MEETING_NOTICES[settling.language].stopped(names, options.by === "host"), `email_meeting_stopped:${meetingId}`);
    return true;
  });
}

export const MEETING_EXPIRY_JOB = "email_meeting_expiry";

async function publishExpiry(tx: Transaction, meetingId: string) {
  await publishJob(tx, {
    dedupeKey: meetingId,
    kind: MEETING_EXPIRY_JOB,
    maxAttempts: 5,
    payload: { meetingId },
    runAfter: new Date(Date.now() + MEETING_DAYS * 24 * 60 * 60 * 1000),
  });
}

// A meeting that offers again after a released booking may have outlived its
// first expiry check, which skipped it while it was booking: check again at
// its expiry, or at once when that has passed.
export async function rearmExpiry(tx: Transaction, meetingId: string, key: string) {
  const [row] = await tx<{ expires_at: Date }[]>`select expires_at from app.email_meetings where id = ${meetingId}`;
  await publishJob(tx, {
    dedupeKey: `${meetingId}:${key}`,
    kind: MEETING_EXPIRY_JOB,
    maxAttempts: 5,
    payload: { meetingId },
    runAfter: new Date(Math.max(row!.expires_at.getTime(), Date.now())),
  });
}

// Whether someone stopped the meeting while it was booking.
export async function stopRequested(q: Transaction, meetingId: string) {
  const [row] = await q<{ id: string }[]>`select id from app.email_replies where email_meeting_id = ${meetingId} and kind = 'stopped' limit 1`;
  return row !== undefined;
}

// The expiry job (design 8): a meeting with no booking 14 days after it
// started ends as expired, with one reply and one host notice.
export async function expireMeeting(deps: Pick<EmailMeetingDependencies, "db" | "tokenKey" | "tokenKeys">, tx: Transaction, meetingId: string) {
  const [meeting] = await tx<MeetingRow[]>`
    update app.email_meetings set state = 'expired', ended_at = now(), updated_at = now()
    where id = ${meetingId} and state in ('offering', 'awaiting_host') and expires_at <= now()
    returning id, host_account_id, state, language, latest_message_id
  `;
  if (!meeting) return false;
  const name = await hostName(tx, meeting.host_account_id);
  await recordMeetingReply(tx, deps, meetingId, "expired", MEETING_REPLIES.expired[meeting.language](name), `expired:${meetingId}`);
  const names = (await attendeeNames(tx, deps.tokenKeys, meetingId)).join(", ");
  await sendMeetingNotice(tx, deps, meeting.host_account_id, EMAIL_MEETING_NOTICES[meeting.language].expired(names, MEETING_DAYS), `email_meeting_expired:${meetingId}`);
  return true;
}

export function emailMeetingDependenciesFromEnvironment(): EmailMeetingDependencies {
  const db = database();
  const tokenKey = tokenKeyFromEnvironment();
  return {
    conversation: { db, runtime: eveRuntime(agentUrlFromEnvironment()), signingKey: internalSigningKey() },
    db,
    tokenKey,
    tokenKeys: [tokenKey],
  };
}

export function createMeetingExpiryHandler(load: () => Pick<EmailMeetingDependencies, "db" | "tokenKey" | "tokenKeys"> = emailMeetingDependenciesFromEnvironment): JobHandler {
  return async (tx, job) => {
    const meetingId = typeof job.payload.meetingId === "string" ? job.payload.meetingId : null;
    if (!meetingId) return { expired: false };
    return { expired: await expireMeeting(load(), tx, meetingId) };
  };
}
