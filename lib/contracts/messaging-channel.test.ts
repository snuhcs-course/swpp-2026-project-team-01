import { describe, expect, it } from "vitest";
import {
  appLinkTarget,
  askChannels,
  channelName,
  deviceKind,
  displayWhatsAppNumber,
  isMessagingChannel,
  cameFromMessagingChannel,
  shownChannel,
  smsGatewayHealthy,
  stripChannelMarkers,
  switchChannels,
  telegramLinkFor,
  whatsAppLinkFor,
} from "./messaging-channel";

// Which channel a device is offered across iMessage, WhatsApp and Telegram (host-whatsapp-channel D7,
// host-telegram-channel D7), the wa.me link (WhatsApp D6) and the telegram.me start link (Telegram D6).

const agents = {
  android: "Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0 Mobile Safari/537.36",
  ipad: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15",
  iphone: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1",
  linux: "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0 Safari/537.36",
  windows: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0 Safari/537.36",
};

const all = { imessage: "+15550001111", telegram: "findmeatime_bot", whatsapp: "15550002222" };
const noWhatsApp = { ...all, whatsapp: null };

describe("deviceKind", () => {
  it("tells Android, Apple devices and other computers apart", () => {
    expect(deviceKind(agents.android)).toBe("android");
    expect(deviceKind(agents.iphone)).toBe("apple");
    expect(deviceKind(agents.ipad)).toBe("apple");
    expect(deviceKind(agents.windows)).toBe("other");
    expect(deviceKind(agents.linux)).toBe("other");
  });
});

describe("isMessagingChannel", () => {
  it("accepts the channels and nothing else", () => {
    expect(["imessage", "whatsapp", "telegram", "sms", "kakaotalk"].every(isMessagingChannel)).toBe(true);
    expect(isMessagingChannel("email")).toBe(false);
    expect(isMessagingChannel(null)).toBe(false);
  });
});

describe("whatsAppLinkFor", () => {
  it("builds wa.me with the digits and the encoded message", () => {
    expect(whatsAppLinkFor("+15550001111", "Link my Find Me a Time account: FMAT-ABCDEFGHJK")).toBe(
      "https://wa.me/15550001111?text=Link%20my%20Find%20Me%20a%20Time%20account%3A%20FMAT-ABCDEFGHJK",
    );
  });

  it("refuses a number that is not one", () => {
    expect(whatsAppLinkFor("", "x")).toBeNull();
    expect(whatsAppLinkFor("1-555", "x")).toBeNull();
  });

  it("shows the number with a plus", () => {
    expect(displayWhatsAppNumber("15550001111")).toBe("+15550001111");
  });
});

describe("appLinkTarget", () => {
  it("opens Telegram's start link in a new tab on a computer, so the page that shows Confirm and link stays (#369)", () => {
    expect(appLinkTarget("telegram", false)).toEqual({ rel: "noopener noreferrer", target: "_blank" });
  });

  it("keeps the same tab on a phone and for WhatsApp and Messages", () => {
    expect(appLinkTarget("telegram", true)).toEqual({});
    expect(appLinkTarget("whatsapp", false)).toEqual({});
    expect(appLinkTarget("imessage", false)).toEqual({});
  });
});

describe("telegramLinkFor", () => {
  it("builds the bot's start link with the code as its payload", () => {
    expect(telegramLinkFor("findmeatime_bot", "FMAT-ABCDEFGHJK")).toBe("https://telegram.me/findmeatime_bot?start=FMAT-ABCDEFGHJK");
    expect(telegramLinkFor("@findmeatime_bot", "FMAT-ABCDEFGHJK")).toBe("https://telegram.me/findmeatime_bot?start=FMAT-ABCDEFGHJK");
  });

  it("refuses a username or a payload Telegram would not take", () => {
    expect(telegramLinkFor("", "FMAT-ABCDEFGHJK")).toBeNull();
    expect(telegramLinkFor("bot", "FMAT-ABCDEFGHJK")).toBeNull();
    expect(telegramLinkFor("findmeatime_bot", "FMAT ABC")).toBeNull();
    expect(telegramLinkFor("findmeatime_bot", "x".repeat(65))).toBeNull();
    expect(telegramLinkFor("findmeatime_bot", "")).toBeNull();
  });
});

describe("shownChannel", () => {
  it("gives Android WhatsApp when configured and Telegram otherwise", () => {
    expect(shownChannel("android", all)).toBe("whatsapp");
    expect(shownChannel("android", noWhatsApp)).toBe("telegram");
  });

  it("gives Apple devices iMessage, and asks on other computers until the host chooses", () => {
    expect(shownChannel("apple", all)).toBe("imessage");
    expect(shownChannel("other", all)).toBeNull();
    expect(shownChannel("other", all, "telegram")).toBe("telegram");
    expect(shownChannel("apple", all, "telegram")).toBe("telegram");
  });

  it("goes straight to the only configured channel, and never to one that is not configured", () => {
    expect(shownChannel("other", { imessage: null, telegram: "findmeatime_bot", whatsapp: null })).toBe("telegram");
    expect(shownChannel("apple", { imessage: null, telegram: "findmeatime_bot", whatsapp: null })).toBe("telegram");
    expect(shownChannel("android", { imessage: "+15550001111", telegram: null, whatsapp: null })).toBe("imessage");
    expect(shownChannel("apple", { imessage: "+15550001111", telegram: null, whatsapp: null }, "whatsapp")).toBe("imessage");
    expect(shownChannel("other", { imessage: null, telegram: null, whatsapp: null })).toBeNull();
  });
});

describe("switchChannels", () => {
  it("offers Android the other of WhatsApp and Telegram, never iMessage", () => {
    expect(switchChannels("android", all, "whatsapp")).toEqual(["telegram"]);
    expect(switchChannels("android", all, "telegram")).toEqual(["whatsapp"]);
    expect(switchChannels("android", noWhatsApp, "telegram")).toEqual([]);
  });

  it("offers Apple devices Telegram, then WhatsApp, each if configured", () => {
    expect(switchChannels("apple", all, "imessage")).toEqual(["telegram", "whatsapp"]);
    expect(switchChannels("apple", noWhatsApp, "imessage")).toEqual(["telegram"]);
    expect(switchChannels("apple", { ...all, telegram: null }, "imessage")).toEqual(["whatsapp"]);
    expect(switchChannels("apple", all, "telegram")).toEqual(["imessage", "whatsapp"]);
  });

  it("offers other computers every other configured channel", () => {
    expect(switchChannels("other", all, "whatsapp")).toEqual(["imessage", "telegram"]);
    expect(switchChannels("other", noWhatsApp, "imessage")).toEqual(["telegram"]);
  });
});

describe("askChannels", () => {
  it("lists only the configured channels", () => {
    expect(askChannels(all)).toEqual(["imessage", "whatsapp", "telegram"]);
    expect(askChannels(noWhatsApp)).toEqual(["imessage", "telegram"]);
  });
});

describe("channelName", () => {
  it("names each channel", () => {
    expect(channelName("imessage")).toBe("iMessage");
    expect(channelName("whatsapp")).toBe("WhatsApp");
    expect(channelName("telegram")).toBe("Telegram");
  });
});

// Every outgoing channel reply drops a leading channel marker the model copied (#410).
describe("stripChannelMarkers", () => {
  it.each([
    ["[iMessage] Booked for Friday.", "Booked for Friday."],
    ["[WhatsApp] Booked for Friday.", "Booked for Friday."],
    ["[Telegram] Booked for Friday.", "Booked for Friday."],
    ["[Email] Booked for Friday.", "Booked for Friday."],
    ["[iMessage] [iMessage] Booked for Friday.", "Booked for Friday."],
    ["[iMessage][Telegram]Booked for Friday.", "Booked for Friday."],
    ["  [imessage]: Booked for Friday.", "Booked for Friday."],
    ["**[iMessage]** Booked for Friday.", "Booked for Friday."],
    ["[iMessage]\n금요일로 예약했어요.", "금요일로 예약했어요."],
    ["[iMessage] ", ""],
  ])("strips the marker from %j", (text, expected) => {
    expect(stripChannelMarkers(text)).toBe(expected);
  });

  it("keeps a reply without a leading marker as it is", () => {
    expect(stripChannelMarkers("Booked for Friday.")).toBe("Booked for Friday.");
    expect(stripChannelMarkers("You wrote [iMessage] earlier.")).toBe("You wrote [iMessage] earlier.");
    expect(stripChannelMarkers("[Note] Booked for Friday.")).toBe("[Note] Booked for Friday.");
  });
});

describe("KakaoTalk beside the device default (host-kakaotalk-channel D6)", () => {
  const withKakaoTalk = { ...noWhatsApp, kakaotalk: "findmeatime" };

  it("keeps each device's default and offers Use KakaoTalk instead beside it", () => {
    expect(shownChannel("android", withKakaoTalk)).toBe("telegram");
    expect(switchChannels("android", withKakaoTalk, "telegram")).toEqual(["kakaotalk"]);
    expect(shownChannel("apple", withKakaoTalk)).toBe("imessage");
    expect(switchChannels("apple", withKakaoTalk, "imessage")).toEqual(["telegram", "kakaotalk"]);
    expect(switchChannels("other", withKakaoTalk, "kakaotalk")).toEqual(["imessage", "telegram"]);
    expect(askChannels(withKakaoTalk)).toEqual(["imessage", "telegram"]);
  });

  it("is not offered when it is not configured", () => {
    expect(switchChannels("android", noWhatsApp, "telegram")).toEqual([]);
    expect(askChannels(noWhatsApp)).not.toContain("kakaotalk");
  });

  it("names and marks KakaoTalk text, and drops a copied marker from a reply", () => {
    expect(channelName("kakaotalk")).toBe("KakaoTalk");
    expect(isMessagingChannel("kakaotalk")).toBe(true);
    expect(stripChannelMarkers("[KakaoTalk] 좋아요")).toBe("좋아요");
  });
});

// sms-channel D8 and D16: Apple devices get iMessage, every other device gets
// SMS first when it is configured and its gateway is healthy. A stale gateway
// is left out of the channels, exactly as an unconfigured one.
describe("SMS by device (sms-channel D8)", () => {
  const withSms = { ...all, sms: "+821000000000" };
  const smsAndTelegram = { imessage: null, sms: "+821000000000", telegram: "findmeatime_bot", whatsapp: null };
  const stale = { ...all, sms: null };

  it("gives Android SMS first, then WhatsApp and Telegram, never iMessage", () => {
    expect(shownChannel("android", withSms)).toBe("sms");
    expect(switchChannels("android", withSms, "sms")).toEqual(["whatsapp", "telegram"]);
    expect(shownChannel("android", smsAndTelegram)).toBe("sms");
    expect(switchChannels("android", smsAndTelegram, "sms")).toEqual(["telegram"]);
  });

  it("gives Apple devices iMessage with SMS as a choice", () => {
    expect(shownChannel("apple", withSms)).toBe("imessage");
    expect(switchChannels("apple", withSms, "imessage")).toEqual(["telegram", "whatsapp", "sms"]);
  });

  it("gives other computers SMS without asking, with every other channel as a choice", () => {
    expect(shownChannel("other", withSms)).toBe("sms");
    expect(switchChannels("other", withSms, "sms")).toEqual(["imessage", "whatsapp", "telegram"]);
    expect(shownChannel("other", withSms, "telegram")).toBe("telegram");
  });

  it("falls back to the earlier rule when SMS is not configured or stale", () => {
    for (const channels of [all, stale]) {
      expect(shownChannel("android", channels)).toBe("whatsapp");
      expect(shownChannel("apple", channels)).toBe("imessage");
      expect(shownChannel("other", channels)).toBeNull();
      expect(askChannels(channels)).toEqual(["imessage", "whatsapp", "telegram"]);
      expect(switchChannels("apple", channels, "imessage")).not.toContain("sms");
    }
  });

  it("names and marks SMS text, and drops a copied marker from a reply", () => {
    expect(channelName("sms")).toBe("SMS");
    expect(cameFromMessagingChannel("[SMS] yes")).toBe(true);
    expect(cameFromMessagingChannel("SMS yes")).toBe(false);
    expect(stripChannelMarkers("[SMS] Booked for Friday.")).toBe("Booked for Friday.");
  });
});

describe("smsGatewayHealthy (sms-channel D16)", () => {
  const now = new Date("2026-11-30T12:00:00Z");

  it("is healthy within the threshold and stale after it", () => {
    expect(smsGatewayHealthy(new Date("2026-11-30T11:31:00Z"), now)).toBe(true);
    expect(smsGatewayHealthy("2026-11-30T11:30:00Z", now)).toBe(true);
    expect(smsGatewayHealthy(new Date("2026-11-30T11:29:00Z"), now)).toBe(false);
    expect(smsGatewayHealthy(new Date("2026-11-30T11:50:00Z"), now, 5)).toBe(false);
  });

  it("is stale with no heartbeat or an unreadable one", () => {
    expect(smsGatewayHealthy(null, now)).toBe(false);
    expect(smsGatewayHealthy("not a date", now)).toBe(false);
  });
});
