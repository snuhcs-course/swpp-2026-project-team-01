import { describe, expect, it } from "vitest";
import { dashboardGroupGuideAccountId, dashboardGroupGuideUrl } from "./kakaotalk-room-guide";

const configured = {
  KAKAOTALK_ACCOUNT_ID: "findmeatime",
  KAKAOTALK_ACTIVE_RELAY: "mac",
  KAKAOTALK_RELAY_INBOUND_SECRET: "inbound",
  KAKAOTALK_RELAY_OUTBOX_SECRET: "outbox",
  KAKAOTALK_ROOM_MEETINGS: "1",
};

describe("dashboardGroupGuideAccountId", () => {
  it("offers the configured ID when KakaoTalk room meetings are active", () => {
    expect(dashboardGroupGuideAccountId(configured)).toBe("findmeatime");
    expect(dashboardGroupGuideUrl("https://findmeatime.com/", configured)).toBe("https://findmeatime.com/app?view=dashboard&guide=group");
  });

  it("hides the guide when the room flow cannot run", () => {
    expect(dashboardGroupGuideAccountId({ ...configured, KAKAOTALK_ROOM_MEETINGS: "0" })).toBe("");
    expect(dashboardGroupGuideAccountId({ ...configured, KAKAOTALK_ACTIVE_RELAY: "android" })).toBe("");
    expect(dashboardGroupGuideAccountId({ ...configured, KAKAOTALK_ACCOUNT_ID: "" })).toBe("");
    expect(dashboardGroupGuideAccountId({ ...configured, KAKAOTALK_RELAY_INBOUND_SECRET: "" })).toBe("");
    expect(dashboardGroupGuideAccountId({ ...configured, KAKAOTALK_RELAY_OUTBOX_SECRET: "" })).toBe("");
    expect(dashboardGroupGuideUrl("https://findmeatime.com", { ...configured, KAKAOTALK_ROOM_MEETINGS: "0" })).toBeNull();
  });
});
