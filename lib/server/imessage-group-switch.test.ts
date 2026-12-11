import { describe, expect, it } from "vitest";

import { groupsOn, imessageGroupsMode } from "./imessage-group-switch";

describe("imessageGroupsMode", () => {
  it("is off when unset, empty or any unknown value", () => {
    expect(imessageGroupsMode({})).toBe("off");
    expect(imessageGroupsMode({ IMESSAGE_GROUPS: "" })).toBe("off");
    expect(imessageGroupsMode({ IMESSAGE_GROUPS: "off" })).toBe("off");
    expect(imessageGroupsMode({ IMESSAGE_GROUPS: "1" })).toBe("off");
    expect(imessageGroupsMode({ IMESSAGE_GROUPS: "true" })).toBe("off");
    expect(imessageGroupsMode({ IMESSAGE_GROUPS: "meeting" })).toBe("off");
  });

  it("reads chat and meetings, ignoring case and surrounding space", () => {
    expect(imessageGroupsMode({ IMESSAGE_GROUPS: "chat" })).toBe("chat");
    expect(imessageGroupsMode({ IMESSAGE_GROUPS: " Meetings\n" })).toBe("meetings");
  });

  it("does not follow KakaoTalk's room-meeting switch", () => {
    expect(imessageGroupsMode({ KAKAOTALK_ROOM_MEETINGS: "1" })).toBe("off");
  });
});

describe("groupsOn", () => {
  it("is always on for KakaoTalk, whatever IMESSAGE_GROUPS says", () => {
    expect(groupsOn("kakaotalk", {})).toBe(true);
    expect(groupsOn("kakaotalk", { IMESSAGE_GROUPS: "off" })).toBe(true);
  });

  it("follows IMESSAGE_GROUPS for iMessage", () => {
    expect(groupsOn("imessage", {})).toBe(false);
    expect(groupsOn("imessage", { KAKAOTALK_ROOM_MEETINGS: "1" })).toBe(false);
    expect(groupsOn("imessage", { IMESSAGE_GROUPS: "chat" })).toBe(true);
    expect(groupsOn("imessage", { IMESSAGE_GROUPS: "meetings" })).toBe(true);
  });

  it("is never on for WhatsApp or SMS", () => {
    expect(groupsOn("whatsapp", { IMESSAGE_GROUPS: "meetings" })).toBe(false);
    expect(groupsOn("sms", { IMESSAGE_GROUPS: "meetings" })).toBe(false);
  });
});
