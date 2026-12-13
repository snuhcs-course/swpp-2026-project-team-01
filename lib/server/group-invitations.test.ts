import { describe, expect, it } from "vitest";
import { renderEmail } from "./email-templates";
import { groupCalendarFile } from "./group-calendar-file";
import { groupInvitationFile, groupMeetingUid } from "./group-invitations";

// The invitation a room meeting with no host emails at confirmation
// (group-chat-scheduling design 20): the template in both languages and its
// calendar part.

const GROUP_ID = "0f8fad5b-d9cb-469f-a165-70867728950e";
const parameters = {
  end: "2026-12-07T12:00:00.000Z",
  groupId: GROUP_ID,
  purpose: "스터디 모임",
  start: "2026-12-07T10:00:00.000Z",
  timezone: "Asia/Seoul",
};
const calendarUrl = "https://findmeatime.com/g/abcdefghijklmnop/calendar";

describe("the group invitation email", () => {
  it("says, in Korean, what, when in the meeting's zone, that the room settled it and where the address came from", () => {
    const email = renderEmail("group_invitation", "ko", parameters, { calendarUrl });
    expect(email.subject).toBe("일정 확정: 스터디 모임");
    for (const text of [email.text, email.html]) {
      expect(text).toContain("스터디 모임");
      expect(text).toContain("2026년 12월 7일 월요일 19:00–21:00 (Asia/Seoul, GMT+9)");
      expect(text).toContain("카카오톡 단체방에서 정한 일정입니다.");
      expect(text).toContain(calendarUrl);
      expect(text).toContain("모임에 답할 때 제공된 주소로 보냈으니, 본인이 제공하지 않았다면 이 메일은 무시해 주세요.");
      expect(text).toContain("이 발신 주소는 답장을 받지 않습니다.");
    }
    expect(email.text).toContain("모임 일정이 확정되었습니다");
    expect(email.text).toContain("무엇: 스터디 모임\n언제:");
    expect(email.text).toContain(`캘린더에 추가하기: ${calendarUrl}`);
    expect(email.text).not.toContain("안녕하세요.");
    expect(email.html).toContain('<html lang="ko">');
    expect(email.html).toContain("모임 정보");
    expect(email.html).not.toContain("Meeting details");
    // Thyme signs it, as every product email.
    expect(email.html).toContain(">Thyme<");
  });

  it("says the same in English", () => {
    const email = renderEmail("group_invitation", "en", { ...parameters, purpose: "Study group" }, { calendarUrl });
    expect(email.subject).toBe("Meeting confirmed: Study group");
    expect(email.text).toContain("Your KakaoTalk group has settled on a time.");
    expect(email.text).toContain("Monday, 7 December 2026, 19:00–21:00 (Asia/Seoul, GMT+9)");
    expect(email.text).toContain("We sent this to the address provided when answering the meeting. If you did not provide it, you can ignore this email.");
    expect(email.text).toContain("Meeting details\nWhat: Study group\nWhen:");
    // A meeting with no host has no place.
    expect(email.text).not.toContain("Where:");
    expect(email.text).toContain(`Add to calendar: ${calendarUrl}`);
  });

  it("gives a hosted meeting's place, or only Google's own Meet link", () => {
    const placed = renderEmail("group_invitation", "ko", { ...parameters, joinUrl: null, place: "강남역 스터디카페" }, { calendarUrl });
    expect(placed.text).toContain("어디: 강남역 스터디카페");
    const online = renderEmail("group_invitation", "en", { ...parameters, joinUrl: "https://meet.google.com/abc-defg-hij", place: null }, { calendarUrl });
    expect(online.text).toContain("Where: Online (Google Meet: https://meet.google.com/abc-defg-hij)");
    const other = renderEmail("group_invitation", "en", { ...parameters, joinUrl: "https://evil.example/meet", place: null }, { calendarUrl });
    expect(other.text).not.toContain("evil.example");
  });

  it("does not repeat a generic meeting purpose in the subject or lead", () => {
    const email = renderEmail("group_invitation", "ko", { ...parameters, purpose: "모임" }, { calendarUrl });
    expect(email.subject).toBe("일정 확정: 모임");
    expect(email.text).not.toContain("모임 모임");
    expect(email.text).toContain("무엇: 모임");
  });

  it("cleans the purpose as the room's lines do and needs its calendar link", () => {
    const email = renderEmail("group_invitation", "ko", { ...parameters, purpose: "모임 https://evil.example" }, { calendarUrl });
    expect(email.text).not.toContain("evil.example");
    expect(() => renderEmail("group_invitation", "ko", parameters, {})).toThrow();
  });
});

describe("the group invitation's calendar part", () => {
  const ics = (attendee = "minji@example.test", uid = groupMeetingUid(GROUP_ID), location: string | null = null) =>
    groupInvitationFile({ ...parameters, attendee, location, organizer: "no-reply@findmeatime.com", stamp: "2026-12-05T03:00:00.000Z", uid });

  it("asks one attendee, the recipient, for no reply, from the product's sending address", () => {
    const text = ics().replaceAll("\r\n ", "");
    expect(text).toContain("METHOD:REQUEST");
    expect(text).toContain("DTSTART:20261207T100000Z");
    expect(text).toContain("DTEND:20261207T120000Z");
    expect(text).toContain("SUMMARY:스터디 모임");
    expect(text).toContain("ORGANIZER;CN=Thyme:mailto:no-reply@findmeatime.com");
    expect(text).toContain("ATTENDEE;ROLE=REQ-PARTICIPANT;PARTSTAT=ACCEPTED;RSVP=FALSE:mailto:minji@example.test");
    expect(text.match(/^ATTENDEE/gm)).toHaveLength(1);
    expect(text).not.toContain("LOCATION");
    expect(ics().split("\r\n").every((line) => Buffer.byteLength(line, "utf8") <= 75)).toBe(true);
  });

  it("takes a hosted meeting's event UID and its place, as the room's file does", () => {
    const text = ics("minji@example.test", "abc123@google.com", "강남역 스터디카페").replaceAll("\r\n ", "");
    expect(text).toContain("UID:abc123@google.com");
    expect(text).toContain("LOCATION:강남역 스터디카페");
    const file = groupCalendarFile({
      end: new Date(parameters.end),
      id: GROUP_ID,
      joinUrl: null,
      place: "강남역 스터디카페",
      purpose: parameters.purpose,
      stamp: new Date("2026-12-05T03:00:00.000Z"),
      start: new Date(parameters.start),
      uid: "abc123@google.com",
    });
    expect(file).toContain("UID:abc123@google.com");
  });

  it("shares its UID with the room's calendar file, so a calendar that holds both keeps one event", () => {
    const uid = `UID:${groupMeetingUid(GROUP_ID)}`;
    expect(uid).toBe(`UID:${GROUP_ID}@findmeatime.com`);
    expect(ics()).toContain(uid);
    const file = groupCalendarFile({
      end: new Date(parameters.end),
      id: GROUP_ID,
      joinUrl: null,
      place: null,
      purpose: parameters.purpose,
      stamp: new Date("2026-12-05T03:00:00.000Z"),
      start: new Date(parameters.start),
      uid: null,
    });
    expect(file).toContain(uid);
  });
});
