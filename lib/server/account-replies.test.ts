import { describe, expect, it } from "vitest";
import { deferredAcknowledgement, placeQuestion, scheduleReply, setupConfirmationReply } from "./account-replies";
import { hostRequestsForModel } from "./host-review-tools";
import { scheduleForModel } from "./host-schedule";
import type { readHostSchedule } from "./host-schedule";

describe("complete account replies", () => {
  it.each(["ko", "en"] as const)("reports approved meetings still being added in %s without calling the week empty", (language) => {
    const now = new Date("2026-11-26T01:00:00Z");
    const schedule = scheduleForModel({ events: [{ source: "thyme", state: "booking", id: "thyme:b", title: "Eunwoo", start: "2026-12-01T01:00:00Z", end: "2026-12-01T01:30:00Z", allDay: false, location: null }], timeZone: "Asia/Seoul", googleWarning: null, weeklyWindows: [] }, { from: "2026-11-30", last: "2026-12-06" }, now);
    const reply = scheduleReply(schedule, hostRequestsForModel([], "Asia/Seoul", now), language);
    expect(reply.text).toContain(language === "ko" ? "승인됨 · Google Calendar에 추가 중" : "Approved · Adding to Google Calendar");
    expect(reply.text).toContain("Eunwoo");
    expect(reply.text).not.toMatch(/확정|없어요|Booked meeting|No meetings/);
  });

  it("acknowledges the host from the assistant's perspective", () => {
    const ownWords = "음, 좀 생각해볼게";
    const reply = deferredAcknowledgement("ko");
    expect(reply).not.toBe(ownWords);
    expect(reply).toContain("결정해 주세요");
  });
  it("keeps the place question together instead of selecting only meeting mode", () => {
    const question = placeQuestion("ko");
    expect(question).toContain("3/4");
    expect(question).toContain("어디에서");
    expect(question).toContain("온라인");
    expect(question).toContain("이동");
  });
  it("keeps a booking link in the same confirmation reply as completion and the tutorial offer", () => {
    const reply = setupConfirmationReply("ko", "https://findmeatime.test/host", "샘플 연습을 해볼까요?", true);
    expect(reply.parts.map(part => part.kind)).toEqual(["status", "booking_link", "tutorial_offer"]);
    expect(reply.text).toContain("설정이 끝났어요.");
    expect(reply.text).toContain("https://findmeatime.test/host");
    expect(reply.text).toContain("예약 링크: https://findmeatime.test/host\n이 링크를 공유해 미팅 일정을 잡아보세요.");
    expect(reply.text).toContain("샘플 연습을 해볼까요?");
  });
  it("links the group invitation guide only on a first save when it is available", () => {
    const guide = "https://findmeatime.test/app?view=dashboard&guide=group";
    const first = setupConfirmationReply("ko", "https://findmeatime.test/host", null, true, guide);
    expect(first.text).toContain(`단체 미팅을 잡고 싶다면 초대 방법을 확인해 주세요: ${guide}`);
    expect(setupConfirmationReply("ko", "https://findmeatime.test/host", null, false, guide).text).not.toContain(guide);
  });
  it("keeps the labeled booking link when no tutorial is offered", () => {
    const reply = setupConfirmationReply("en", "https://findmeatime.test/host", null, true);
    expect(reply.parts.map(part => part.kind)).toEqual(["status", "booking_link"]);
    expect(reply.text).toBe("✅ Setup is done.\n\nBooking link: https://findmeatime.test/host\nShare this link with people you want to meet.");
  });
  it("makes an empty next week and this week's confirmed meeting part of one reply", () => {
    const now = new Date("2026-11-26T01:00:00Z");
    const schedule: Awaited<ReturnType<typeof readHostSchedule>> = { current: { now: "now", thisWeek: "2026-11-23 to 2026-11-29", nextWeek: "2026-11-30 to 2026-12-06" }, period: { from: "2026-11-30", through: "2026-12-06", timezone: "Asia/Seoul" }, entries: [], googleCalendar: "read", dataNote: "data", replyNote: "note" };
    const requests = hostRequestsForModel([{ requestId: "cd498360-13dd-47b6-bde4-cf8efa687ea8", sample: false, requesterName: "박도현", purpose: "투자 상담", state: "booked", needsDecision: false, bookedStart: now.toISOString(), proposalStart: null, updatedAt: now.toISOString() }], "Asia/Seoul", now);
    const reply = scheduleReply(schedule, requests, "ko");
    expect(reply.sections).toMatchObject([{ kind: "requested_period", entries: [] }, { kind: "also_confirmed", received: [{ requester: '"박도현"' }] }]);
    expect(reply.text).toContain("다음 주에 확정된 미팅은 없어요.");
    expect(reply.text).toContain("이번 주");
    expect(reply.text).toContain("박도현");
    expect(reply.text).toContain("투자 상담");
  });
});
