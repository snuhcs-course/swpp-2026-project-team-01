import { GREETING_NAME, ROOM_LINES } from "./channel-texts";
import { database, type Database, type Queryable } from "./database";
import { codeContext, voidAttempt } from "./imessage-links";
import {
  codeHashMatches,
  KAKAOTALK_WEBHOOK_ID,
  type KakaoTalkConfig,
  kakaotalkConfig,
  type KakaoTalkInvitation,
  type KakaoTalkRoomFacts,
  MAX_RELAY_BODY_BYTES,
  parseKakaoTalkEvent,
  RELAY_NONCE_MINUTES,
  relayOfBody,
  type RelayRouteClass,
  relaySecrets,
  verifyRelaySignature,
} from "./kakaotalk";
import { callsAssistant, groupKnown, groupOfRoom, groupSettings, mayAnswer, recordGroupRoom, reviveGroupRoom } from "./kakaotalk-groups";
import { LIMITED_KEY, postRoomLine, ROOM_LINE_KEY } from "./kakaotalk-room-posts";
import { roomMeetingsEnabled } from "./kakaotalk-room-switch";
import { kakaotalkUserHash } from "./kakaotalk-identities";
import { messagingAdmitted } from "./messaging";
import { storeReceipt } from "./photon-receiver";
import { openToken, type TokenKey, tokenKeyFromEnvironment } from "./token-encryption";

// The KakaoTalk relay webhook (host-kakaotalk-channel design 2 and 3, D2 and
// D3). agent/channels/kakaotalk.ts routes POST /kakaotalk/webhook here. Every
// relay route first passes authenticateRelay, in order:
//   1. outside a release origin (and, locally, unless it arrived on a loopback
//      address, as the stand-in calls it) the request is refused with 403
//      before anything is read ("Preserve delivery state on environment denial");
//   2. a route class without a secret refuses with 401;
//   3. the body is at most 64 KB (413);
//   4. the signature must verify under the class's current or previous secret
//      within five minutes, and the nonce must be new; otherwise 401. A refused
//      request reads and changes no delivery state.
// Then a 1:1 message is stored as one receipt (channel kakaotalk, message ID
// kakaotalk:<event ID>) with its imessage_receipt job, in one transaction,
// before 200; the same event again answers 200 and stores nothing, and a
// changed payload under a stored ID answers 409, which the relay drops. A
// group or open-chat event from the phone stores nothing; from the Mac relay, a
// member's group message and a membership change keep the room's member count
// and open-chat flag on its group row (group-chat-scheduling design 2), before
// the message's receipt, so its job reads them. A membership change that is the
// account's own invitation, with room meetings on, makes the group known (again,
// after a leave) and, when recent, greets the room once (greetInvitedRoom,
// design 14). A 1:1 message from the Mac relay
// keeps its sender's KakaoTalk user ID only as a keyed hash, sealed with the
// receipt, from which the receipt job learns a bound host's linked identity
// (group-chat-scheduling design 2); a group message keeps its sender's the same
// way, for the room's commands and the start of a room meeting. void_code voids the pending link
// attempt whose code has that HMAC, with no receipt, link or reply. A failure
// to store answers 500, so the relay retries. From the receipt on, KakaoTalk
// shares the Photon receipt pipeline. An event from the relay that
// KAKAOTALK_ACTIVE_RELAY does not name is answered 409 standby and stores
// nothing (host-kakaotalk-mac-relay design 1).

type Environment = Readonly<Record<string, string | undefined>>;

export type RelayDependencies = {
  readonly config: KakaoTalkConfig;
  readonly db: Database;
  readonly tokenKey: TokenKey;
  readonly tokenKeys: readonly TokenKey[];
  readonly env?: Environment;
  readonly now?: () => number;
};

export function relayDependenciesFromEnvironment(): RelayDependencies {
  return {
    config: kakaotalkConfig(),
    get db() {
      return database();
    },
    get tokenKey() {
      return tokenKeyFromEnvironment();
    },
    get tokenKeys() {
      return [tokenKeyFromEnvironment()];
    },
  };
}

export function relayAnswer(status: number, body?: unknown) {
  return body === undefined
    ? new Response(null, { headers: { "cache-control": "no-store" }, status })
    : new Response(JSON.stringify(body), { headers: { "cache-control": "no-store", "content-type": "application/json" }, status });
}

async function readBody(request: Request) {
  const length = Number(request.headers.get("content-length") ?? "0");
  if (length > MAX_RELAY_BODY_BYTES) return null;
  if (!request.body) return "";

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;

  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_RELAY_BODY_BYTES) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }

  return Buffer.concat(chunks).toString("utf8");
}

// The verified body of a relay request, or the refusal to answer with.
export async function authenticateRelay(
  request: Request,
  routeClass: RelayRouteClass,
  deps: RelayDependencies,
): Promise<{ readonly body: string } | { readonly refusal: Response }> {
  if (!messagingAdmitted(request.url, deps.env)) return { refusal: relayAnswer(403) };
  const secrets = relaySecrets(deps.config, routeClass);
  if (secrets.length === 0) return { refusal: relayAnswer(401) };

  const body = await readBody(request);
  if (body === null) return { refusal: relayAnswer(413) };

  const now = deps.now ? Math.floor(deps.now() / 1000) : undefined;
  const nonce = verifyRelaySignature(secrets, { body, headers: request.headers, method: request.method, path: new URL(request.url).pathname }, now);
  if (!nonce) return { refusal: relayAnswer(401) };

  // A nonce counts once; the ones past the timestamp window no longer guard anything.
  await deps.db`delete from app.kakaotalk_relay_nonces where seen_at < now() - make_interval(mins => ${RELAY_NONCE_MINUTES})`;
  const [fresh] = await deps.db`
    insert into app.kakaotalk_relay_nonces (nonce, route_class) values (${nonce}, ${routeClass})
    on conflict (nonce) do nothing
    returning nonce
  `;
  if (!fresh) return { refusal: relayAnswer(401) };
  return { body };
}

// Voids every pending attempt whose code has the presented HMAC, under the
// current or previous inbound secret (D3). Only unexpired pending attempts
// still hold their code sealed, and there are few of them.
export async function voidCodeByHash(deps: RelayDependencies, codeHash: string) {
  const pending = await deps.db<{ id: string; code_ciphertext: string; sealed_key_id: string }[]>`
    select id, code_ciphertext, sealed_key_id from app.imessage_links
    where state = 'pending' and method = 'code' and code_ciphertext is not null and expires_at > now()
  `;
  let voided = 0;
  for (const link of pending) {
    let code: string;
    try {
      code = openToken(deps.tokenKeys, { ciphertext: link.code_ciphertext, keyId: link.sealed_key_id }, codeContext(link.id));
    } catch {
      continue;
    }
    if (!codeHashMatches(deps.config.inboundSecrets, code, codeHash)) continue;
    await deps.db.begin((tx) => voidAttempt(tx, link.id));
    voided += 1;
  }
  return voided;
}

// The greeting when the account is invited (group-chat-scheduling design 14):
// only for an invitation at most GREETING_MAX_AGE_MINUTES old by the time the
// service reads it, and no more than GREETING_CLOCK_SKEW_MINUTES ahead of its
// clock, so a relay's backlog, another account's history or a replay never
// greets a room long after the fact.
export const GREETING_MAX_AGE_MINUTES = 30;
export const GREETING_CLOCK_SKEW_MINUTES = 1;
const GREETING_KEY = "greeting:";

// The greetings posted in the last 24 hours across every group: the first
// row of each greeting-and-help pair is limited, so this counts each pair once.
export async function greetingsToday(q: Queryable) {
  const [row] = await q<{ count: number }[]>`
    select count(*)::int as count from app.imessage_outbox
    where kind = 'notice' and dedupe_key like ${`${ROOM_LINE_KEY}${LIMITED_KEY}${GREETING_KEY}%`} and state <> 'suppressed'
      and created_at > now() - interval '24 hours'
  `;
  return row?.count ?? 0;
}

// Greets a group the account was just invited into: in a room the relay says
// is no open chat, for a recent invitation, where the name the greeting gives
// calls the account, while the group's calls may be answered today
// (mayAnswer) and fewer than greetingsDaily groups were greeted in 24 hours.
// The greeting is a limited room line keyed by the invitation's log ID, so the
// same invitation reported again within its age finds that row and posts
// nothing, and a new invitation after a leave has a log ID of its own. It runs
// no model and answers no call, so it counts toward no daily reply. The count
// is taken under mayAnswer's lock, so parallel invitations never pass the cap
// together.
// Whether the group was greeted since the account last joined it: a greeting
// row newer than its last leave (the goodbye's leave_room row), or any when it
// never left.
async function greetedSinceJoining(tx: Queryable, groupId: string) {
  const [row] = await tx`
    select 1 from app.imessage_outbox o
    where o.kind = 'notice' and o.dedupe_key like ${`${ROOM_LINE_KEY}${LIMITED_KEY}${GREETING_KEY}${groupId}:%`}
      and o.created_at > coalesce((
        select max(l.created_at) from app.imessage_outbox l
        where l.kind = 'leave_room' and l.recipient_hash = (select room_hash from app.kakaotalk_groups where id = ${groupId})
      ), '-infinity')
    limit 1
  `;
  return row !== undefined;
}

async function greetInvitedRoom(
  deps: RelayDependencies,
  group: { readonly id: string; readonly roomHash: string },
  facts: KakaoTalkRoomFacts,
  invitation: KakaoTalkInvitation,
  settings = groupSettings(),
) {
  const age = invitation.postedAt ? (deps.now?.() ?? Date.now()) - invitation.postedAt.getTime() : null;
  const recent = age !== null && age <= GREETING_MAX_AGE_MINUTES * 60_000 && age >= -GREETING_CLOCK_SKEW_MINUTES * 60_000;
  if (facts.openChat !== false || !recent || !callsAssistant(GREETING_NAME, settings.names)) return;
  await deps.db.begin(async (tx) => {
    if (!(await mayAnswer(tx, group, settings)) || (await greetingsToday(tx)) >= settings.greetingsDaily) return;
    // One greeting per time the account joins (design 17): a first message that
    // was greeted, and then the invitation line of the same joining, which has a
    // lower log ID and is read later, or the other way round, post nothing more.
    // An invitation back after a leave is greeted again: the leave ends this.
    if (await greetedSinceJoining(tx, group.id)) return;
    await postRoomLine(tx, deps, group.id, `${GREETING_KEY}${group.id}:${invitation.logId}`, [ROOM_LINES.greeting(), ROOM_LINES.help()], { limited: true });
  });
}

export async function receiveKakaoTalkWebhook(request: Request, load: () => RelayDependencies = relayDependenciesFromEnvironment): Promise<Response> {
  const deps = load();
  const verified = await authenticateRelay(request, "inbound", deps);
  if ("refusal" in verified) return verified.refusal;

  let payload: unknown;
  try {
    payload = JSON.parse(verified.body);
  } catch {
    return relayAnswer(400);
  }

  // Only the active relay's events count (host-kakaotalk-mac-relay design 1):
  // a standby relay's event is refused before anything is stored.
  const relay = relayOfBody(payload);
  if (relay && relay !== deps.config.activeRelay) return relayAnswer(409, { status: "standby" });
  const event = parseKakaoTalkEvent(payload);
  if (!event) return relayAnswer(400);
  if (event.kind === "group") return relayAnswer(200);

  try {
    if (event.kind === "void_code") {
      await voidCodeByHash(deps, event.codeHash);
      return relayAnswer(200);
    }
    if (event.kind === "room_members") {
      // With room meetings on, the account's own invitation shows it is in the
      // room, whatever else holds: it revives a group the account left, however
      // soon after the leave it was posted, and makes the group known, as a
      // member's message does. Any other membership change updates only a
      // group already known.
      if (event.invitation && roomMeetingsEnabled()) {
        await reviveGroupRoom(deps.db, deps.tokenKey, event.room.roomId, event.invitation.postedAt, { invited: true });
        const group = await groupOfRoom(deps.db, deps.tokenKey, event.room.roomId);
        await recordGroupRoom(deps.db, deps.tokenKey, event.room, { create: false });
        if (group) await greetInvitedRoom(deps, group, event.room, event.invitation);
      } else {
        await recordGroupRoom(deps.db, deps.tokenKey, event.room, { create: false });
      }
      return relayAnswer(200);
    }
    // With room meetings on, a member's message well after the account left the
    // room (/kickout) means it was invited back.
    if (event.room && roomMeetingsEnabled()) await reviveGroupRoom(deps.db, deps.tokenKey, event.room.roomId, event.message.sentAt);
    // The first message of a room the relay had not seen, in a group the
    // service does not know: the account was just added with the room, whose
    // invitation line KakaoTalk for Mac stores only later (design 17). It is
    // greeted as the invitation would be, unless the message already calls the
    // account or is /kickout. Decided before the group row is made; a row made
    // minutes ago is this message sent again after a failure, and the greeting
    // itself posts once per joining (greetedSinceJoining).
    const greet = event.room && event.firstInRoom && roomMeetingsEnabled() && !(await groupKnown(deps.db, deps.tokenKey, event.room.roomId));
    if (event.room) await recordGroupRoom(deps.db, deps.tokenKey, event.room, { create: true });
    const firstText = event.message.text ?? "";
    if (greet && event.room && event.firstInRoom && !callsAssistant(firstText, groupSettings().names) && firstText.trim() !== "/kickout") {
      const group = await groupOfRoom(deps.db, deps.tokenKey, event.room.roomId);
      if (group) await greetInvitedRoom(deps, group, event.room, event.firstInRoom);
    }
    // A group message's sender is the member's user ID: its keyed hash is
    // sealed with the receipt too, and is the only thing that makes a member a
    // room meeting's organizer (group-chat-scheduling design 2).
    const senderUserId = event.senderUserId ?? (event.message.spaceType === "group" ? event.message.sender : null);
    const message =
      senderUserId && event.message.kakaotalk
        ? { ...event.message, kakaotalk: { ...event.message.kakaotalk, userHash: kakaotalkUserHash(deps.tokenKey, senderUserId) } }
        : event.message;
    const outcome = await storeReceipt(deps, KAKAOTALK_WEBHOOK_ID, message, event.payloadSha256);
    return relayAnswer(outcome === "conflict" ? 409 : 200);
  } catch {
    return relayAnswer(500);
  }
}
