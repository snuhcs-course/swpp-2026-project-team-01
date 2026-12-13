import { describe, expect, it } from "vitest";
import { agreementNoticeText, type AgreementSummary, readAgreementSummary } from "./agreement-notice";
import type { Queryable } from "./database";
import { guestNoticeKey } from "./imessage-notices";

// The notice a guest gets in their linked chat when they agree to a proposal
// (guest-email-and-agree-notices design 4, #179): what they sent, from the
// agreed version's records, in the request's language, without the booking link.

const summary: AgreementSummary = {
  changesBooking: false,
  durationMinutes: 30,
  end: new Date("2026-11-30T01:30:00Z"),
  hostName: "Ada Lovelace",
  hostNameFallback: false,
  language: "en",
  location: null,
  mode: "online",
  purpose: "Talk about compilers",
  requesterName: "Grace Hopper",
  requesterNameFallback: false,
  start: new Date("2026-11-30T01:00:00Z"),
  timezone: "Asia/Seoul",
  version: 2,
};

describe("the agreement notice text", () => {
  it("lists the people, purpose, time with the zone, length and place, and says it is not booked", () => {
    expect(agreementNoticeText(summary)).toBe(
      [
        "🔔 You sent this to Ada Lovelace:",
        "- People: Ada Lovelace and Grace Hopper",
        "- Purpose: Talk about compilers",
        "- When: Mon, Nov 30, 2026, 10:00 AM–10:30 AM (Asia/Seoul)",
        "- Length: 30 minutes",
        "- Where: Online",
        "",
        "It is waiting for Ada Lovelace's approval and is not booked yet.",
        "I'll tell you here when they decide.",
      ].join("\n"),
    );
  });

  it("names an in-person place, and leaves out a missing purpose", () => {
    const text = agreementNoticeText({ ...summary, location: "Cafe Onion", mode: "in_person", purpose: null });
    expect(text).toContain("- Where: In person at Cafe Onion");
    expect(text).not.toContain("Purpose:");
  });

  it("says a booked meeting stands while a change waits for approval", () => {
    const text = agreementNoticeText({ ...summary, changesBooking: true });
    expect(text).toContain("Your booked meeting stays as it is until then.");
    expect(text).not.toContain("not booked");
  });

  it("renders a Korean request's details and pending status in Korean", () => {
    const text = agreementNoticeText({ ...summary, language: "ko", purpose: "피자 먹기" });
    expect(text).toContain("🔔 Ada Lovelace님에게 일정 제안을 보냈어요:");
    expect(text).toContain("- 참석자: Ada Lovelace, Grace Hopper");
    expect(text).toContain("- 목적: 피자 먹기");
    expect(text).toMatch(/- 시간: 2026년 11월 30일.*오전 10:00–오전 10:30 \(Asia\/Seoul\)/);
    expect(text).toContain("- 소요 시간: 30분");
    expect(text).toContain("- 장소: 온라인");
    expect(text).toContain("호스트의 승인을 기다리고 있어요. 아직 예약되지 않았어요.");
    expect(text).not.toMatch(/People:|When:|Where:|is not booked yet/);
  });

  it("keeps the existing booking clear in a Korean change notice", () => {
    const text = agreementNoticeText({ ...summary, changesBooking: true, language: "ko", location: "카페", mode: "in_person" });
    expect(text).toContain("- 장소: 대면 · 카페");
    expect(text).toContain("기존 예약은 그대로 유지돼요.");
    expect(text).not.toContain("아직 예약되지 않았어요.");
  });

  it("carries no link", () => {
    expect(agreementNoticeText(summary)).not.toMatch(/https?:\/\//);
  });
});

describe("reading the agreed version", () => {
  function queryable(rows: unknown[]) {
    const seen: string[] = [];
    const q = ((strings: TemplateStringsArray) => {
      seen.push(strings.join("?"));
      return Promise.resolve(rows);
    }) as unknown as Queryable;
    return { q, seen };
  }

  it("reads only an agreed version, and falls back to UTC and Your host", async () => {
    const { q, seen } = queryable([
      {
        changes_booking: false,
        end_at: new Date("2026-11-30T02:00:00Z"),
        host_name: null,
        location: "ignored online",
        mode: "online",
        purpose: " ",
        requester_name: "Grace",
        start_at: new Date("2026-11-30T01:00:00Z"),
        timezone: "Not/AZone",
      },
    ]);
    const read = await readAgreementSummary(q, "request", 3);
    expect(read).toMatchObject({ durationMinutes: 60, hostName: "Your host", location: null, purpose: null, timezone: "UTC", version: 3 });
    expect(seen[0]).toContain("from app.agreements a where a.proposal_id = p.id");
    expect(seen[0]).toContain("r.details ->> 'language' as language");
  });

  it("uses the recorded request language and Korean fallbacks", async () => {
    const { q } = queryable([{
      changes_booking: false,
      end_at: new Date("2026-11-30T02:00:00Z"),
      host_name: null,
      language: "ko",
      location: null,
      mode: "online",
      purpose: "피자 먹기",
      requester_name: null,
      start_at: new Date("2026-11-30T01:00:00Z"),
      timezone: "Asia/Seoul",
    }]);
    const read = await readAgreementSummary(q, "request", 3);
    expect(read).toMatchObject({ hostName: "호스트", language: "ko", requesterName: "게스트" });
  });

  it("is null without an agreement row", async () => {
    expect(await readAgreementSummary(queryable([]).q, "request", 1)).toBeNull();
  });
});

describe("the agreement notice's identity", () => {
  it("is one per version and binding", () => {
    expect(guestNoticeKey("r1", { bindingId: "b1", kind: "agreement_sent", version: 2 })).toBe("guest-notice:agreement_sent:r1:v2:b1");
    expect(guestNoticeKey("r1", { bindingId: "b2", kind: "agreement_sent", version: 2 })).not.toBe(
      guestNoticeKey("r1", { bindingId: "b1", kind: "agreement_sent", version: 2 }),
    );
  });
});
