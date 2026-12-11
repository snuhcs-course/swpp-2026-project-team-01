import { describe, expect, it } from "vitest";
import { inboundMessage, MEMBER_MENTION_LABEL, normalizeAddress, normalizeSender, photonSignature, verifyPhotonSignature } from "./photon-receiver";

// Photon's webhook signature (`v0=` and the hex HMAC-SHA256 of
// `v0:{timestamp}:{raw body}`, five-minute window), the sender identifier
// format (D2) and the `messages` payload the receiver stores.

const secret = "whsec_test_photon_secret";
const body = '{"event":"messages"}';
const now = Math.floor(new Date("2026-10-23T12:00:00Z").getTime() / 1000);

function headers(signature: string, timestamp = String(now)) {
  return new Headers({ "x-spectrum-signature": signature, "x-spectrum-timestamp": timestamp });
}

describe("verifyPhotonSignature", () => {
  const valid = photonSignature(secret, String(now), body);

  it("accepts the signature over the raw body", () => {
    expect(valid).toMatch(/^v0=[0-9a-f]{64}$/);
    expect(verifyPhotonSignature(secret, headers(valid), body, now)).toBe(true);
  });

  it("refuses a changed body, timestamp or secret", () => {
    expect(verifyPhotonSignature(secret, headers(valid), `${body} `, now)).toBe(false);
    expect(verifyPhotonSignature(secret, headers(valid, String(now + 1)), body, now)).toBe(false);
    expect(verifyPhotonSignature("another", headers(valid), body, now)).toBe(false);
  });

  it("refuses a timestamp more than five minutes away, and a missing one", () => {
    const old = String(now - 301);
    expect(verifyPhotonSignature(secret, headers(photonSignature(secret, old, body), old), body, now)).toBe(false);
    const edge = String(now - 300);
    expect(verifyPhotonSignature(secret, headers(photonSignature(secret, edge, body), edge), body, now)).toBe(true);
    expect(verifyPhotonSignature(secret, new Headers({ "x-spectrum-signature": valid }), body, now)).toBe(false);
  });
});

describe("normalizeSender", () => {
  it("keeps an E.164 number and lower-cases an Apple ID email", () => {
    expect(normalizeSender("+15551234567")).toBe("+15551234567");
    expect(normalizeSender(" +821012345678 ")).toBe("+821012345678");
    expect(normalizeSender("Host@iCloud.com")).toBe("host@icloud.com");
  });

  it("refuses anything else", () => {
    expect(normalizeSender("15551234567")).toBeNull();
    expect(normalizeSender("+1 555 123 4567")).toBeNull();
    expect(normalizeSender("any;-;+15551234567")).toBeNull();
    expect(normalizeSender(42)).toBeNull();
  });
});

describe("inboundMessage", () => {
  const event = {
    event: "messages",
    message: {
      content: { text: "request K7Q2MX", type: "text" },
      direction: "inbound",
      id: "msg_1",
      platform: "imessage",
      sender: { id: "+15551234567", platform: "imessage" },
      space: { id: "any;-;+15551234567", phone: "+15550000000", platform: "imessage", type: "dm" },
      timestamp: "2026-10-23T12:00:00.000Z",
    },
    space: { id: "any;-;+15551234567", phone: "+15550000000", platform: "imessage", type: "dm" },
  };

  it("reads a direct text message", () => {
    expect(inboundMessage(event)).toEqual({
      channel: "imessage",
      contentType: "text",
      messageId: "msg_1",
      sender: "+15551234567",
      sentAt: new Date("2026-10-23T12:00:00.000Z"),
      spaceId: "any;-;+15551234567",
      spaceType: "dm",
      text: "request K7Q2MX",
    });
  });

  it("keeps group conversations and other content without text, for the job to refuse", () => {
    const group = { ...event, space: { ...event.space, id: "chat123", type: "group" } };
    expect(inboundMessage(group)?.spaceType).toBe("group");
    const attachment = { ...event, message: { ...event.message, content: { id: "a1", mimeType: "image/png", name: "a.png", type: "attachment" } } };
    expect(inboundMessage(attachment)).toMatchObject({ contentType: "attachment", text: null });
  });

  it("drops other events, outbound echoes and payloads without locators", () => {
    expect(inboundMessage({ ...event, event: "reactions" })).toBeNull();
    expect(inboundMessage({ ...event, message: { ...event.message, direction: "outbound" } })).toBeNull();
    expect(inboundMessage({ ...event, message: { ...event.message, sender: { id: "unknown" } } })).toBeNull();
    expect(inboundMessage({ ...event, message: { ...event.message, id: "" } })).toBeNull();
    expect(inboundMessage(null)).toBeNull();
  });

  it("takes Photon's own spelling of the platform", () => {
    const spelled = {
      ...event,
      message: { ...event.message, platform: "iMessage", sender: { id: "+15551234567", platform: "iMessage" }, space: { ...event.space, platform: "iMessage" } },
      space: { ...event.space, platform: "iMessage" },
    };
    expect(inboundMessage(spelled)?.messageId).toBe("msg_1");
  });

  it("drops messages from any other platform, even with a phone-number sender", () => {
    // WhatsApp Business on the same Photon project reaches the same webhook.
    const whatsapp = {
      ...event,
      message: {
        ...event.message,
        platform: "whatsapp_business",
        sender: { id: "+15551234567", platform: "whatsapp_business" },
        space: { ...event.space, platform: "whatsapp_business" },
      },
      space: { ...event.space, platform: "whatsapp_business" },
    };
    expect(inboundMessage(whatsapp)).toBeNull();
    // One field saying another platform is enough to refuse it.
    expect(inboundMessage({ ...event, space: { ...event.space, platform: "WhatsApp" } })).toBeNull();
    expect(inboundMessage({ ...event, message: { ...event.message, sender: { id: "+15551234567", platform: "kakaotalk" } } })).toBeNull();
  });

  it("drops an event that names no platform at all", () => {
    const { platform: _message, ...unlabelled } = event.message;
    const { platform: _space, ...space } = event.space;
    const bare = { ...event, message: { ...unlabelled, sender: { id: "+15551234567" }, space }, space };
    expect(inboundMessage(bare)).toBeNull();
  });

  it.each(["read", "typing"])("does not turn an inbound %s signal into a message", (type) => {
    expect(inboundMessage({ ...event, message: { ...event.message, content: { type } } })).toBeNull();
  });
});

// iMessage groups (imessage-group-chats design 3, 4 and 6): the receiver keeps
// whether a message mentions the line and where, replaces every other mention
// with a neutral label, and reduces a membership change to its kind and size.
describe("inboundMessage in an iMessage group", () => {
  // The line's own number in this group is the space's phone, not the 1:1 one.
  const groupSpace = { id: "any;+;chat123", phone: "+15550000042", platform: "imessage", type: "group" };
  function groupEvent(content: Record<string, unknown>, extra: Record<string, unknown> = {}) {
    return {
      event: "messages",
      message: {
        content,
        direction: "inbound",
        id: "msg_g1",
        platform: "imessage",
        sender: { id: "+15551234567", platform: "imessage" },
        space: groupSpace,
        timestamp: "2026-12-11T12:00:00.000Z",
        ...extra,
      },
      space: groupSpace,
    };
  }

  it("keeps a group text with no mention as it is", () => {
    expect(inboundMessage(groupEvent({ text: "다음 주 시간 돼?", type: "text" }))).toMatchObject({
      imessageGroup: { lineMention: null, membership: null },
      spaceType: "group",
      text: "다음 주 시간 돼?",
    });
  });

  it("flags a mention of the line, removes its span and keeps its offset", () => {
    const message = inboundMessage(
      groupEvent({ text: "Thyme 다음 주 시간 돼?", type: "text" }, { mentions: [{ address: "+15550000042", length: 5, start: 0 }] }),
    );
    expect(message?.text).toBe("  다음 주 시간 돼?");
    expect(message?.imessageGroup).toEqual({ lineMention: { start: 0 }, membership: null });
  });

  it("matches the line's mention by the group's own number, however the address is written", () => {
    const text = "저기 Thyme 시간 봐줘";
    const formatted = inboundMessage(groupEvent({ text, type: "text" }, { mentions: [{ address: "tel:+1 (555) 000-0042", length: 5, start: 3 }] }));
    expect(formatted?.imessageGroup?.lineMention).toEqual({ start: 3 });
    expect(formatted?.text).toBe("저기   시간 봐줘");
    // The 1:1 number of the person who added the line is not this group's line.
    const other = inboundMessage(groupEvent({ text, type: "text" }, { mentions: [{ address: "+15550000000", length: 5, start: 3 }] }));
    expect(other?.imessageGroup?.lineMention).toBeNull();
    expect(other?.text).toBe(`저기 ${MEMBER_MENTION_LABEL} 시간 봐줘`);
  });

  it("replaces a mention of another member whose text is a phone number, and keeps no number", () => {
    const text = "+82 10-1234-5678 말고 Thyme 너 시간 돼?";
    const message = inboundMessage(groupEvent({ text, type: "text" }, { mentions: [{ address: "+821012345678", length: 16, start: 0 }] }));
    expect(message?.text).toBe(`${MEMBER_MENTION_LABEL} 말고 Thyme 너 시간 돼?`);
    expect(message?.text).not.toMatch(/\d{3}/);
    expect(message?.imessageGroup?.lineMention).toBeNull();
    expect(JSON.stringify(message)).not.toContain("821012345678");
  });

  it("reads mentions nested in the content too, and handles several in one text", () => {
    const text = "jane@example.com, Thyme, 이번 주 금요일";
    const message = inboundMessage(
      groupEvent({
        mentions: [
          { address: "+15550000042", length: 5, start: 18 },
          { address: "Jane@Example.com", length: 16, start: 0 },
        ],
        text,
        type: "text",
      }),
    );
    expect(message?.text).toBe(`${MEMBER_MENTION_LABEL},  , 이번 주 금요일`);
    expect(message?.imessageGroup?.lineMention).toEqual({ start: MEMBER_MENTION_LABEL.length + 2 });
    expect(JSON.stringify(message)).not.toContain("example.com");
  });

  it("keeps no text when any mention cannot be placed exactly", () => {
    const number = "+82 10-1234-5678 hi";
    const unreadable: [string, string, unknown][] = [
      ["a span past the end", number, [{ address: "+821012345678", length: 40, start: 0 }]],
      [
        "spans nested inside another, which must not bring the number back",
        number,
        [
          { address: "+821012345678", length: 16, start: 0 },
          { address: "+15559990000", length: 1, start: 1 },
          { address: "+15559990001", length: 1, start: 3 },
        ],
      ],
      ["a span that splits an emoji, as code-point offsets would", "😀😀 +82 10-1234-5678", [{ address: "+821012345678", length: 16, start: 3 }]],
      ["an entry with no offsets", number, [{ address: "+821012345678" }]],
      ["an entry that is not an object", number, ["+821012345678"]],
      ["a list that is not a list", number, { address: "+821012345678", length: 16, start: 0 }],
    ];
    for (const [_case, text, mentions] of unreadable) {
      const message = inboundMessage(groupEvent({ text, type: "text" }, { mentions }));
      expect(message).toMatchObject({ contentType: "text", imessageGroup: { lineMention: null }, spaceType: "group", text: null });
      expect(JSON.stringify(message)).not.toContain("5678");
    }
  });

  it("places spans after an emoji by UTF-16 code units", () => {
    const text = "😀 +82 10-1234-5678 Thyme";
    const message = inboundMessage(
      groupEvent({ text, type: "text" }, {
        mentions: [
          { address: "+821012345678", length: 16, start: 3 },
          { address: "+15550000042", length: 5, start: 20 },
        ],
      }),
    );
    expect(message?.text).toBe(`😀 ${MEMBER_MENTION_LABEL}  `);
    expect(message?.imessageGroup?.lineMention).toEqual({ start: 3 + MEMBER_MENTION_LABEL.length + 1 });
  });

  it("never joins the words around the line's mention into a link code", () => {
    const message = inboundMessage(groupEvent({ text: "FMAT@ThymeABCDEFGHJK", type: "text" }, { mentions: [{ address: "+15550000042", length: 6, start: 4 }] }));
    expect(message?.text).toBe("FMAT ABCDEFGHJK");
  });

  it("treats every mention as a member's when the group does not say which number the line uses", () => {
    const { phone: _phone, ...spaceWithoutPhone } = groupSpace;
    const event = groupEvent({ text: "Thyme 안녕", type: "text" }, { mentions: [{ address: "+15550000042", length: 5, start: 0 }], space: spaceWithoutPhone });
    const message = inboundMessage({ ...event, space: spaceWithoutPhone });
    expect(message?.imessageGroup?.lineMention).toBeNull();
    expect(message?.text).toBe(`${MEMBER_MENTION_LABEL} 안녕`);
  });

  it("reduces a membership change to its kind, how many it names and whether the line is one", () => {
    const added = inboundMessage(groupEvent({ members: ["+15559990000", "jane@example.com"], type: "addMember" }));
    expect(added).toMatchObject({ contentType: "addMember", text: null });
    expect(added?.imessageGroup).toEqual({ lineMention: null, membership: { change: "addMember", includesLine: false, memberCount: 2 } });
    expect(JSON.stringify(added)).not.toContain("15559990000");

    const lineRemoved = inboundMessage(groupEvent({ members: ["+15550000042"], type: "removeMember" }));
    expect(lineRemoved?.imessageGroup?.membership).toEqual({ change: "removeMember", includesLine: true, memberCount: 1 });

    const left = inboundMessage(groupEvent({ type: "leaveSpace" }));
    expect(left?.imessageGroup?.membership).toEqual({ change: "leaveSpace", includesLine: false, memberCount: 0 });

    const renamed = inboundMessage(groupEvent({ name: "T1x", type: "rename" }));
    expect(renamed).toMatchObject({ contentType: "rename", imessageGroup: { lineMention: null, membership: null }, text: null });
  });

  it("adds nothing to a direct message, even one that carries mentions", () => {
    const dm = groupEvent({ text: "Thyme 안녕", type: "text" }, { mentions: [{ address: "+15550000042", length: 5, start: 0 }] });
    const direct = { ...dm, message: { ...dm.message, space: { ...groupSpace, type: "dm" } }, space: { ...groupSpace, type: "dm" } };
    const message = inboundMessage(direct);
    expect(message?.text).toBe("Thyme 안녕");
    expect(message).not.toHaveProperty("imessageGroup");
  });
});

describe("normalizeAddress", () => {
  it("reads an E.164 number, a formatted one and an Apple ID, with or without a scheme", () => {
    expect(normalizeAddress("+15550000042")).toBe("+15550000042");
    expect(normalizeAddress("tel:+1 (555) 000-0042")).toBe("+15550000042");
    expect(normalizeAddress("mailto:Jane@Example.com")).toBe("jane@example.com");
    expect(normalizeAddress("Thyme")).toBeNull();
    expect(normalizeAddress(42)).toBeNull();
  });
});
