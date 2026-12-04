import type { DbMessage, Room } from "./kakao-db.ts";
import { codeHash, linkCodes } from "./signer.ts";

// Webhook events from database messages (host-kakaotalk-mac-relay design 4).
// Each event carries "relay": "mac", which the signature covers.
//   1:1 message from the other person: a message event with the room ID, the
//     log-form event ID, the sender's user ID and name, and the text.
//   Group or open-chat message: each link code in it becomes a void_code
//     event with only the code's HMAC; other member text, with group messages
//     on, a group_message event that also says the room's active member count
//     and whether it is an open chat (group-chat-scheduling design 2 and 10),
//     and `firstInRoom` when it is the first row the database holds for a room
//     the relay had not seen (design 17): KakaoTalk stores a new room's
//     invitation line only when the room's window opens, after this message.
//   Group feed (type 0) with membership events on: the room's member IDs and
//     count and whether it is an open chat; for the feed line that invites the
//     account itself, also `invited` and the line's time (group-chat-scheduling
//     design 14). The line's text, which names the inviter and the members,
//     never leaves the Mac.
// Messages the account wrote, and messages in other rooms (카카오계정), give nothing.

export type WebhookEvent = Readonly<Record<string, unknown>> & { readonly eventId: string };

export type EventOptions = {
  readonly myUserId: string;
  readonly inboundSecret: string;
  readonly groupEvents: boolean;
  // Whether members' group text goes to the service (kakaotalk-group-conversations design 1).
  readonly groupMessages?: boolean;
  // A user's names from NTUser, for a group member's name.
  readonly namesOf?: (userId: string) => readonly string[];
  // The message is the oldest row of a room new to the relay (design 17).
  readonly firstInRoom?: boolean;
};

const TEXT_TYPE = 1;
const FEED_TYPE = 0;
// The feedType of an invitation in a feed line's JSON, the only one recorded (fixtures/db).
const INVITATION_FEED = 1;

// Whether a feed line invites the account itself: an invitation that lists the
// account among its members, as in {"inviter":{…},"members":[{"userId":…}],
// "feedType":1}. A user ID past what a JSON number holds exactly matches
// nothing, so such an invitation is taken as someone else's.
export function invitesAccount(text: string, myUserId: string) {
  let feed: unknown;
  try {
    feed = JSON.parse(text);
  } catch {
    return false;
  }
  if (!feed || typeof feed !== "object") return false;
  const { feedType, members } = feed as { readonly feedType?: unknown; readonly members?: unknown };
  if (feedType !== INVITATION_FEED || !Array.isArray(members)) return false;
  return members.some((member: unknown) => {
    const userId = member && typeof member === "object" ? (member as { readonly userId?: unknown }).userId : undefined;
    const id = typeof userId === "number" && Number.isSafeInteger(userId) ? String(userId) : typeof userId === "string" ? userId : null;
    return id === myUserId;
  });
}

export function eventsFor(message: DbMessage, room: Room | undefined, options: EventOptions): WebhookEvent[] {
  if (!room || message.authorId === options.myUserId) return [];

  if (room.kind === "direct") {
    // Only the other person's messages; a system row (author 0) is neither.
    if (message.authorId !== room.directMemberUserId) return [];
    const nonText = message.type !== TEXT_TYPE;
    return [
      {
        eventId: `${room.chatId}:log:${message.logId}`,
        isGroup: false,
        logId: message.logId,
        postedAt: new Date(Math.round(message.sentAt * 1000)).toISOString(),
        relay: "mac",
        roomId: room.chatId,
        senderName: room.memberNames[0] ?? "",
        senderUserId: message.authorId,
        text: nonText ? "" : message.text,
        ...(nonText ? { nonText: true } : {}),
      },
    ];
  }

  if (room.kind === "group") {
    const events: WebhookEvent[] = [];
    const codes = message.type === TEXT_TYPE ? linkCodes(message.text) : [];
    codes.forEach((code, index) => {
      events.push({ codeHash: codeHash(options.inboundSecret, code), eventId: `void:${room.chatId}:log:${message.logId}:${index}`, kind: "void_code", relay: "mac" });
    });
    // A member's text goes on, unless it carries a code, which never leaves as text.
    if (message.type === TEXT_TYPE && codes.length === 0 && options.groupMessages && message.text.trim() && message.authorId !== "0") {
      events.push({
        eventId: `${room.chatId}:log:${message.logId}`,
        kind: "group_message",
        postedAt: new Date(Math.round(message.sentAt * 1000)).toISOString(),
        relay: "mac",
        roomId: room.chatId,
        roomName: room.chatName,
        senderName: options.namesOf?.(message.authorId)[0] ?? "",
        senderUserId: message.authorId,
        text: message.text,
        // A count the database does not give is left out, never sent as 0.
        ...(Number.isInteger(room.activeMembersCount) && room.activeMembersCount > 0 ? { activeMembersCount: room.activeMembersCount } : {}),
        isOpenChat: room.openChat,
        ...(options.firstInRoom ? { firstInRoom: true } : {}),
      });
    }
    if (message.type === FEED_TYPE && options.groupEvents) {
      // A fact for the service, which decides whether to greet the room.
      const invited = invitesAccount(message.text, options.myUserId);
      events.push({
        activeMembersCount: room.activeMembersCount,
        eventId: `${room.chatId}:members:${message.logId}`,
        isOpenChat: room.openChat,
        kind: "room_members",
        memberUserIds: [...room.memberUserIds],
        relay: "mac",
        roomId: room.chatId,
        ...(invited ? { invited: true, postedAt: new Date(Math.round(message.sentAt * 1000)).toISOString() } : {}),
      });
    }
    return events;
  }

  return [];
}
