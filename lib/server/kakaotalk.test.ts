import { describe, expect, it } from "vitest";
import {
  activeRelayOf,
  codeHashMatches,
  KAKAOTALK_NUDGE_TEXT,
  KAKAOTALK_REQUEUE_DELAYS_SECONDS,
  KAKAOTALK_REQUEUES,
  KAKAOTALK_RETRY_DELAYS_SECONDS,
  kakaotalkAccountIdIfConfigured,
  kakaotalkCodeHash,
  kakaotalkConfig,
  kakaotalkRetryDelaySeconds,
  openKakaoTalkText,
  parseKakaoTalkEvent,
  RELAY_NONCE_HEADER,
  RELAY_SIGNATURE_HEADER,
  RELAY_TIMESTAMP_HEADER,
  relayHeaders,
  relayOfBody,
  relaySignature,
  sealedKakaoTalkText,
  verifyRelaySignature,
} from "./kakaotalk";
import { channelHash } from "./photon-receiver";

// The KakaoTalk relay protocol (host-kakaotalk-channel design 2 and 3): the
// signature over method, path, timestamp, nonce and body with two secrets per
// route class, the 1:1 message and void_code events, and the sender's own hash
// namespace. The vectors are the relay app's (apps/kakaotalk-relay/PROTOCOL.md).

const webhookBody =
  '{"eventId":"486083133936417:1795662000123:0","roomId":"486083133936417","isGroup":false,"senderName":"Test Host","text":"hello","postedAt":"2026-11-26T03:00:00.123Z"}';
const nonce = "00112233445566778899aabbccddeeff";

function signed(secret: string, path: string, body: string, timestamp = 1795662000) {
  return { body, headers: new Headers(relayHeaders(secret, "POST", path, body, timestamp, nonce)), method: "POST", path };
}

describe("relay signature", () => {
  it("matches the relay app's known answer", () => {
    expect(relaySignature("test-inbound-secret", "POST", "/kakaotalk/webhook", "1795662000", nonce, webhookBody)).toBe(
      "83ea0d183792ab410a9b1795d8837af1c85087b3c04263f43d8358b7117a90e9",
    );
  });

  it("matches the relay app's claim vector", () => {
    expect(
      relaySignature("test-outbox-secret", "POST", "/kakaotalk/outbox/claim", "1795662000", "ffeeddccbbaa99887766554433221100", '{"postedRooms":["486083133936417"],"locked":false}'),
    ).toBe("c7760506fd48489399251e46543b56529c93fc1a425b560bc9d46ac7e205e7a5");
  });

  it("accepts a correctly signed request within five minutes and returns its nonce", () => {
    expect(verifyRelaySignature(["s1"], signed("s1", "/kakaotalk/webhook", webhookBody), 1795662000 + 299)).toBe(nonce);
  });

  it("refuses a signature made for another route, body, secret or time", () => {
    const request = signed("s1", "/kakaotalk/webhook", webhookBody);
    expect(verifyRelaySignature(["s1"], { ...request, path: "/kakaotalk/outbox/claim" }, 1795662000)).toBeNull();
    expect(verifyRelaySignature(["s1"], { ...request, body: `${webhookBody} ` }, 1795662000)).toBeNull();
    expect(verifyRelaySignature(["s1"], { ...request, method: "PUT" }, 1795662000)).toBeNull();
    expect(verifyRelaySignature(["other"], request, 1795662000)).toBeNull();
    expect(verifyRelaySignature(["s1"], request, 1795662000 + 301)).toBeNull();
    expect(verifyRelaySignature(["s1"], request, 1795662000 - 301)).toBeNull();
  });

  it("refuses a malformed nonce, timestamp or signature header", () => {
    const request = signed("s1", "/kakaotalk/webhook", webhookBody);
    const tamper = (name: string, value: string) => {
      const headers = new Headers(request.headers);
      headers.set(name, value);
      return { ...request, headers };
    };
    expect(verifyRelaySignature(["s1"], tamper(RELAY_NONCE_HEADER, "short"), 1795662000)).toBeNull();
    expect(verifyRelaySignature(["s1"], tamper(RELAY_TIMESTAMP_HEADER, "1795662000.5"), 1795662000)).toBeNull();
    expect(verifyRelaySignature(["s1"], tamper(RELAY_SIGNATURE_HEADER, "zz"), 1795662000)).toBeNull();
  });

  it("accepts the previous secret while it is configured, and nothing once it is removed (rotation)", () => {
    const old = signed("old-secret", "/kakaotalk/outbox/claim", "{}");
    expect(verifyRelaySignature(kakaotalkConfig({ KAKAOTALK_RELAY_OUTBOX_SECRET: "new", KAKAOTALK_RELAY_OUTBOX_SECRET_PREVIOUS: "old-secret" }).outboxSecrets, old, 1795662000)).toBe(nonce);
    expect(verifyRelaySignature(kakaotalkConfig({ KAKAOTALK_RELAY_OUTBOX_SECRET: "new" }).outboxSecrets, old, 1795662000)).toBeNull();
  });

  it("refuses everything when the route class has no secret", () => {
    const config = kakaotalkConfig({ KAKAOTALK_RELAY_INBOUND_SECRET: "in" });
    expect(config.outboxSecrets).toEqual([]);
    expect(verifyRelaySignature(config.outboxSecrets, signed("", "/kakaotalk/outbox/claim", "{}"), 1795662000)).toBeNull();
  });

  it("offers KakaoTalk only with the account ID and both current relay secrets", () => {
    const full = { KAKAOTALK_ACCOUNT_ID: "findmeatime", KAKAOTALK_RELAY_INBOUND_SECRET: "in", KAKAOTALK_RELAY_OUTBOX_SECRET: "out" };
    expect(kakaotalkAccountIdIfConfigured(full)).toBe("findmeatime");
    expect(kakaotalkAccountIdIfConfigured({ ...full, KAKAOTALK_RELAY_OUTBOX_SECRET: "" })).toBe("");
    expect(kakaotalkAccountIdIfConfigured({ ...full, KAKAOTALK_RELAY_INBOUND_SECRET: undefined, KAKAOTALK_RELAY_INBOUND_SECRET_PREVIOUS: "old" })).toBe("");
    expect(kakaotalkAccountIdIfConfigured({ ...full, KAKAOTALK_ACCOUNT_ID: "" })).toBe("");
  });

  it("is not configured without an account ID, and keeps the two route classes apart", () => {
    expect(kakaotalkConfig({})).toEqual({ accountId: "", activeRelay: "android", inboundSecrets: [], outboxSecrets: [] });
    const config = kakaotalkConfig({ KAKAOTALK_ACCOUNT_ID: " findmeatime ", KAKAOTALK_RELAY_INBOUND_SECRET: "in", KAKAOTALK_RELAY_OUTBOX_SECRET: "out" });
    expect(config).toEqual({ accountId: "findmeatime", activeRelay: "android", inboundSecrets: ["in"], outboxSecrets: ["out"] });
    expect(verifyRelaySignature(config.outboxSecrets, signed("in", "/kakaotalk/outbox/claim", "{}"), 1795662000)).toBeNull();
  });
});

describe("parseKakaoTalkEvent", () => {
  const message = JSON.parse(webhookBody) as Record<string, unknown>;

  it("reads a 1:1 message as a receipt keyed by its event ID, with the sender's name", () => {
    const event = parseKakaoTalkEvent(message);
    expect(event?.kind).toBe("message");
    if (event?.kind !== "message") return;
    expect(event.message).toEqual({
      channel: "kakaotalk",
      contentType: "text",
      kakaotalk: { displayName: "Test Host" },
      messageId: "kakaotalk:486083133936417:1795662000123:0",
      sender: "486083133936417",
      sentAt: new Date("2026-11-26T03:00:00.123Z"),
      spaceId: "486083133936417",
      spaceType: "dm",
      text: "hello",
    });
  });

  it("gives two messages of one notification two IDs and two payload hashes", () => {
    const first = parseKakaoTalkEvent(message);
    const second = parseKakaoTalkEvent({ ...message, eventId: "486083133936417:1795662000123:1", text: "and another" });
    expect(first?.kind === "message" && second?.kind === "message" && first.message.messageId !== second.message.messageId).toBe(true);
    expect(first?.kind === "message" && second?.kind === "message" && first.payloadSha256 !== second.payloadSha256).toBe(true);
  });

  it("hashes the same message the same whatever its key order, and a changed text differently", () => {
    const reordered = Object.fromEntries(Object.entries(message).reverse());
    const hash = (value: unknown) => {
      const event = parseKakaoTalkEvent(value);
      return event?.kind === "message" ? event.payloadSha256 : null;
    };
    expect(hash(reordered)).toBe(hash(message));
    expect(hash({ ...message, text: "changed" })).not.toBe(hash(message));
  });

  it("reads a photo or file as a non-text message with no text", () => {
    const event = parseKakaoTalkEvent({ ...message, nonText: true, text: "사진" });
    expect(event?.kind === "message" && [event.message.contentType, event.message.text]).toEqual(["attachment", null]);
  });

  it("stores nothing from a group or open chat", () => {
    expect(parseKakaoTalkEvent({ ...message, isGroup: true })).toEqual({ kind: "group" });
    expect(parseKakaoTalkEvent({ ...message, isOpenChat: true })).toEqual({ kind: "group" });
  });

  it("reads void_code as the code's hash only", () => {
    const codeHash = kakaotalkCodeHash("test-inbound-secret", "FMAT-7K3Q9M2XWA");
    expect(parseKakaoTalkEvent({ codeHash, eventId: "void:486083133936417:1795662000123:0:0", kind: "void_code" })).toEqual({ codeHash, kind: "void_code" });
    expect(parseKakaoTalkEvent({ codeHash: "FMAT-7K3Q9M2XWA", kind: "void_code" })).toBeNull();
  });

  it("refuses an event whose ID does not name its room, or that has no text", () => {
    expect(parseKakaoTalkEvent({ ...message, eventId: "999:1795662000123:0" })).toBeNull();
    expect(parseKakaoTalkEvent({ ...message, roomId: "room-1", eventId: "room-1:1:0" })).toBeNull();
    expect(parseKakaoTalkEvent({ ...message, text: "" })).toBeNull();
    expect(parseKakaoTalkEvent({ ...message, isGroup: undefined })).toBeNull();
    expect(parseKakaoTalkEvent({ ...message, kind: "other" })).toBeNull();
    expect(parseKakaoTalkEvent(null)).toBeNull();
  });

  it("takes the display name from the notification's sender only, without control characters", () => {
    const event = parseKakaoTalkEvent({ ...message, senderName: "  도현\u0000\n  ", text: "My name is Mallory" });
    expect(event?.kind === "message" && event.message.kakaotalk).toEqual({ displayName: "도현" });
  });
});

describe("void_code hash", () => {
  it("matches the relay app's known answer, under the current or previous secret", () => {
    const hash = "2a6f0e5c45fef716cd8c61d3ebfce454cb918bd2a0fccf178aa204356fa23fa2";
    expect(kakaotalkCodeHash("test-inbound-secret", "fmat-7k3q9m2xwa")).toBe(hash);
    expect(codeHashMatches(["new", "test-inbound-secret"], "FMAT-7K3Q9M2XWA", hash)).toBe(true);
    expect(codeHashMatches(["new"], "FMAT-7K3Q9M2XWA", hash)).toBe(false);
  });
});

describe("KakaoTalk sender identity", () => {
  it("hashes a room ID in its own namespace, apart from the same value on WhatsApp or iMessage", () => {
    const key = { id: "k1", key: Buffer.alloc(32, 7) };
    const kakaotalk = channelHash(key, "kakaotalk", "sender", "486083133936417");
    expect(kakaotalk).not.toBe(channelHash(key, "whatsapp", "sender", "486083133936417"));
    expect(kakaotalk).not.toBe(channelHash(key, "imessage", "sender", "486083133936417"));
  });

  it("seals the text with the sender's name and opens it again", () => {
    const sealed = sealedKakaoTalkText("hello", { displayName: "Test Host" });
    expect(openKakaoTalkText(sealed)).toEqual({ details: { displayName: "Test Host" }, text: "hello" });
    expect(openKakaoTalkText("not json")).toBeNull();
  });

  it("nudges with the fixed text that names no request, person, time or place", () => {
    expect(KAKAOTALK_NUDGE_TEXT).toBe("Find Me a Time에 새 소식이 있어요. 아무 말이나 답장해 주시면 바로 보내드릴게요.");
  });
});

// The Mac relay's additions (host-kakaotalk-mac-relay designs 1 to 4).
describe("Mac relay events", () => {
  const macMessage = {
    eventId: "486083133936417:log:3982372862361772034",
    isGroup: false,
    logId: "3982372862361772034",
    postedAt: "2026-11-26T03:00:00.000Z",
    relay: "mac",
    roomId: "486083133936417",
    senderName: "Test Host",
    senderUserId: "93652019",
    text: "hello",
  };

  it("picks the active relay, the phone by default, and reads the relay a body names", () => {
    expect(activeRelayOf({})).toBe("android");
    expect(activeRelayOf({ KAKAOTALK_ACTIVE_RELAY: " Mac " })).toBe("mac");
    expect(activeRelayOf({ KAKAOTALK_ACTIVE_RELAY: "ios" })).toBe("android");
    expect(kakaotalkConfig({ KAKAOTALK_ACTIVE_RELAY: "mac" }).activeRelay).toBe("mac");
    expect(relayOfBody({})).toBe("android");
    expect(relayOfBody({ relay: "mac" })).toBe("mac");
    expect(relayOfBody({ relay: "pc" })).toBeNull();
  });

  it("stores a Mac message under its log-form ID, in the room's sender namespace", () => {
    const event = parseKakaoTalkEvent(macMessage);
    expect(event).toMatchObject({ kind: "message", message: { messageId: "kakaotalk:486083133936417:log:3982372862361772034", sender: "486083133936417", text: "hello" } });
  });

  it("hands the sender's user ID to the webhook outside the receipt, which seals only its hash (group-chat-scheduling design 2)", () => {
    const event = parseKakaoTalkEvent(macMessage);
    expect(event).toMatchObject({ kind: "message", senderUserId: "93652019" });
    expect(JSON.stringify(event && "message" in event ? event.message : null)).not.toContain("93652019");
    const { senderUserId: _user, ...phoneShaped } = macMessage;
    const fromPhone = parseKakaoTalkEvent({ ...phoneShaped, relay: undefined, eventId: "486083133936417:1764126000000:0" });
    expect(fromPhone).toMatchObject({ kind: "message" });
    expect(fromPhone).not.toHaveProperty("senderUserId");

    const hash = "a".repeat(64);
    expect(openKakaoTalkText(sealedKakaoTalkText("hello", { displayName: "Test Host", userHash: hash }))).toEqual({
      details: { displayName: "Test Host", userHash: hash },
      text: "hello",
    });
    expect(openKakaoTalkText(JSON.stringify({ displayName: "Test Host", text: "hello", userHash: "93652019" }))).toEqual({
      details: { displayName: "Test Host" },
      text: "hello",
    });
  });

  it("refuses the log-form ID from the phone, a log ID for another room, and a malformed user ID", () => {
    const { relay: _relay, senderUserId: _user, ...phoneShaped } = macMessage;
    expect(parseKakaoTalkEvent(phoneShaped)).toBeNull();
    expect(parseKakaoTalkEvent({ ...macMessage, eventId: "512000000000001:log:3982372862361772034" })).toBeNull();
    expect(parseKakaoTalkEvent({ ...macMessage, senderUserId: "93652019x" })).toBeNull();
    expect(parseKakaoTalkEvent({ ...macMessage, relay: "android", senderUserId: "93652019" })).toBeNull();
    expect(parseKakaoTalkEvent({ ...macMessage, relay: "pc" })).toBeNull();
  });

  it("keeps only a Mac membership event's member count, and refuses a malformed one", () => {
    const members = { activeMembersCount: 5, eventId: "486083613488751:members:3982014812382740481", kind: "room_members", memberUserIds: ["93652019"], relay: "mac", roomId: "486083613488751" };
    expect(parseKakaoTalkEvent(members)).toEqual({ invitation: null, kind: "room_members", room: { memberCount: 5, openChat: null, roomId: "486083613488751" } });
    expect(parseKakaoTalkEvent({ ...members, activeMembersCount: 0 })).toEqual({
      invitation: null,
      kind: "room_members",
      room: { memberCount: null, openChat: null, roomId: "486083613488751" },
    });
    expect(parseKakaoTalkEvent({ ...members, activeMembersCount: 2.5 })).toBeNull();
    expect(parseKakaoTalkEvent({ ...members, relay: undefined })).toBeNull();
    expect(parseKakaoTalkEvent({ ...members, memberUserIds: ["Kim"] })).toBeNull();
    expect(parseKakaoTalkEvent({ ...members, roomId: "1" })).toBeNull();
  });

  it("reads a membership event's open-chat flag, and the account's own invitation by its feed line's log ID and time (group-chat-scheduling design 14)", () => {
    const members = { activeMembersCount: 3, eventId: "486083613488751:members:3982014812382740481", kind: "room_members", memberUserIds: ["93652019"], relay: "mac", roomId: "486083613488751" };
    const invited = { ...members, invited: true, isOpenChat: false, postedAt: "2026-12-02T03:00:00.000Z" };
    expect(parseKakaoTalkEvent(invited)).toEqual({
      invitation: { logId: "3982014812382740481", postedAt: new Date("2026-12-02T03:00:00.000Z") },
      kind: "room_members",
      room: { memberCount: 3, openChat: false, roomId: "486083613488751" },
    });
    expect(parseKakaoTalkEvent({ ...members, isOpenChat: true })).toMatchObject({ invitation: null, room: { openChat: true } });
    // An unreadable time is unknown; anything but true is no invitation; neither refuses the event.
    expect(parseKakaoTalkEvent({ ...invited, postedAt: "soon" })).toMatchObject({ invitation: { logId: "3982014812382740481", postedAt: null } });
    for (const value of ["true", 1, false, null]) {
      expect(parseKakaoTalkEvent({ ...invited, invited: value })).toMatchObject({ invitation: null, room: { openChat: false } });
    }
    expect(parseKakaoTalkEvent({ ...invited, isOpenChat: "no" })).toMatchObject({ room: { openChat: null } });
  });
});

// A member's group message from the Mac relay (kakaotalk-group-conversations design 1).
describe("Mac relay group messages", () => {
  const event = {
    eventId: "486083613488751:log:3982014858587193345",
    kind: "group_message",
    postedAt: "2026-11-26T03:00:00.000Z",
    relay: "mac",
    roomId: "486083613488751",
    roomName: "카톡테스트용",
    senderName: "Kim",
    senderUserId: "260834615",
    text: "이브 화요일 어때?",
  };

  it("stores it as a group receipt from the member, in the room", () => {
    expect(parseKakaoTalkEvent(event)).toMatchObject({
      kind: "message",
      message: { kakaotalk: { displayName: "Kim", roomName: "카톡테스트용" }, sender: "260834615", spaceId: "486083613488751", spaceType: "group", text: "이브 화요일 어때?" },
    });
  });

  it("says the room's member count and whether it is an open chat, and takes an event without them (group-chat-scheduling design 2)", () => {
    expect(parseKakaoTalkEvent({ ...event, activeMembersCount: 7, isOpenChat: true })).toMatchObject({
      kind: "message",
      room: { memberCount: 7, openChat: true, roomId: "486083613488751" },
    });
    // An older relay build sends neither; an unusable value is no count, never a refused message.
    expect(parseKakaoTalkEvent(event)).toMatchObject({ kind: "message", room: { memberCount: null, openChat: null, roomId: "486083613488751" } });
    for (const activeMembersCount of [0, -3, 1.5, "7", 10_001]) {
      expect(parseKakaoTalkEvent({ ...event, activeMembersCount, isOpenChat: "yes" })).toMatchObject({ kind: "message", room: { memberCount: null, openChat: null } });
    }
    // The count is not part of the payload hash: a retry may read the room again.
    const first = parseKakaoTalkEvent({ ...event, activeMembersCount: 7 });
    const retry = parseKakaoTalkEvent({ ...event, activeMembersCount: 8 });
    expect(first && "payloadSha256" in first ? first.payloadSha256 : null).toBe(retry && "payloadSha256" in retry ? retry.payloadSha256 : undefined);
  });

  it("takes the relay's word that a message is its room's first row, outside the payload hash (group-chat-scheduling design 17)", () => {
    expect(parseKakaoTalkEvent({ ...event, firstInRoom: true })).toMatchObject({ firstInRoom: { logId: "3982014858587193345", postedAt: new Date("2026-11-26T03:00:00.000Z") } });
    for (const value of [undefined, false, "true", 1]) expect(parseKakaoTalkEvent({ ...event, firstInRoom: value })).toMatchObject({ firstInRoom: null });
    const first = parseKakaoTalkEvent({ ...event, firstInRoom: true });
    const again = parseKakaoTalkEvent(event);
    expect(first && "payloadSha256" in first ? first.payloadSha256 : null).toBe(again && "payloadSha256" in again ? again.payloadSha256 : undefined);
  });

  it("refuses one from the phone, for another room, without a sender or without text", () => {
    expect(parseKakaoTalkEvent({ ...event, relay: undefined })).toBeNull();
    expect(parseKakaoTalkEvent({ ...event, roomId: "1" })).toBeNull();
    expect(parseKakaoTalkEvent({ ...event, senderUserId: undefined })).toBeNull();
    expect(parseKakaoTalkEvent({ ...event, text: "  " })).toBeNull();
  });

  it("seals the room's name with the sender's", () => {
    const sealed = sealedKakaoTalkText("hi", { displayName: "Kim", roomName: "방" });
    expect(openKakaoTalkText(sealed)).toEqual({ details: { displayName: "Kim", roomName: "방" }, text: "hi" });
    expect(openKakaoTalkText(sealedKakaoTalkText("hi", { displayName: "Kim" }))).toEqual({ details: { displayName: "Kim" }, text: "hi" });
  });
});

describe("requeue delays", () => {
  it("gives every requeue a delay, growing", () => {
    expect(KAKAOTALK_REQUEUE_DELAYS_SECONDS).toHaveLength(KAKAOTALK_REQUEUES);
    expect([...KAKAOTALK_REQUEUE_DELAYS_SECONDS].sort((a, b) => a - b)).toEqual([...KAKAOTALK_REQUEUE_DELAYS_SECONDS]);
  });

  it("waits the short delays, then 10 minutes, 30 minutes and every hour after", () => {
    expect([1, 2, 3, 4, 5, 6, 7, 30].map(kakaotalkRetryDelaySeconds)).toEqual([20, 60, 180, 600, 1800, 3600, 3600, 3600]);
    expect(kakaotalkRetryDelaySeconds(0)).toBe(20);
    expect(KAKAOTALK_RETRY_DELAYS_SECONDS[0]).toBeGreaterThan(KAKAOTALK_REQUEUE_DELAYS_SECONDS.at(-1)!);
  });
});
