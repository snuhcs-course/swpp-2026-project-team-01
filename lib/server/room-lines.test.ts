import { describe, expect, it } from "vitest";
import { cleanPlace, cleanPurpose, GREETING_NAME, ROOM_COUNT_MINIMUM, ROOM_HOST_NOTICES, ROOM_LINES } from "./channel-texts";
import { roomOptions, type StoredOption } from "./group-close";
import { callsAssistant, GROUP_NAMES, groupSettings } from "./kakaotalk-groups";

// Every fixed line the room gets (group-chat-scheduling task 4.1; design 5),
// rendered from what the service holds about a meeting: participants with
// names, events, places and emails, and a host with rules and other meetings.
// The lines take only what "What the room sees" allows, so none of the rest
// can appear, whatever the service passes along.

const FIXTURE = {
  caller: "김민수",
  claimer: { email: "claimer.person@example.test", googleName: "Jamie Claimer" },
  host: { displayName: "박주최", email: "host.private@example.test", notes: "금요일 오후는 비워 두기", otherMeeting: "투자자 미팅", hours: "평일 10:00–20:00" },
  participants: [
    { email: "junho.lee@example.test", event: "데일리 스탠드업", name: "이준호", place: "판교 테크노밸리" },
    { email: "seoyeon.park@example.test", event: "야간 실험", name: "박서연", place: "서울대학교 301동" },
    { email: "woojin.choi@example.test", event: "클라이언트 콜", name: "최우진", place: "성수동 카페거리" },
    { email: "haeun.jung@example.test", event: "헬스", name: "정하은", place: "잠실 롯데월드타워" },
  ],
  purpose: "스터디 모임",
};

const PRIVATE = [
  FIXTURE.claimer.email,
  FIXTURE.host.email,
  FIXTURE.host.notes,
  FIXTURE.host.otherMeeting,
  FIXTURE.host.hours,
  ...FIXTURE.participants.flatMap((person) => [person.email, person.event, person.name, person.place]),
];

const zone = "Asia/Seoul";
const at = (day: number, clock: string) => new Date(`2026-12-${String(7 + day).padStart(2, "0")}T${clock}:00+09:00`);

// The options as the close stores them: who cannot make each is kept, by name,
// for the host's own notice.
const STORED: StoredOption[] = [
  { end: at(0, "21:00"), missing: [], mode: "in_person", place: "강남역 스터디카페", position: 1, start: at(0, "19:00") },
  { end: at(1, "21:00"), missing: ["이준호"], missingPainted: [false], mode: "in_person", place: "신논현역", position: 2, start: at(1, "19:00") },
  { end: at(2, "20:00"), missing: ["박서연", "최우진"], missingPainted: [false, true], mode: "online", place: null, position: 3, start: at(2, "19:00") },
];

const LINK = "https://findmeatime.com/g/AbCdEfGhIjKlMnOpQrStUvWxYz0123456789_-abcd";

// A meeting with no host's options (design 12): times with no place.
const UNPLACED: StoredOption[] = STORED.map((option) => ({ ...option, mode: "unplaced", place: null }));

// A line sent as several messages (the introduction, design 13), as one text.
const joined = (line: string | readonly string[]) => (typeof line === "string" ? line : line.join("\n"));

const TERMS = { durationMinutes: 120, participants: 6, purpose: FIXTURE.purpose, rangeEnd: "2026-12-11", rangeStart: "2026-12-07" };
const HOSTED = { ...TERMS, caller: FIXTURE.caller, host: FIXTURE.host.displayName, link: LINK };
const NO_HOST = { ...TERMS, caller: FIXTURE.caller, host: null, link: LINK };

function everyLine(done: number) {
  const introduction = ROOM_LINES.introduction(HOSTED);
  const introductionNoHost = ROOM_LINES.introduction(NO_HOST);
  return {
    bookingFailed: ROOM_LINES.bookingFailed(),
    bookingPending: ROOM_LINES.bookingPending(),
    cancelledMeeting: ROOM_LINES.cancelledMeeting(FIXTURE.purpose),
    cancelledStart: ROOM_LINES.cancelledStart(FIXTURE.purpose),
    cannotStart: ROOM_LINES.cannotStart(),
    claimConfirmed: ROOM_LINES.claimConfirmed(),
    claimNoted: ROOM_LINES.claimNoted(),
    claimed: ROOM_LINES.claimed(FIXTURE.claimer.googleName, FIXTURE.caller),
    claimedReady: ROOM_LINES.claimedReady(FIXTURE.claimer.googleName, FIXTURE.caller, introduction),
    closing: ROOM_LINES.closing(),
    confirmation: ROOM_LINES.confirmation({ calendarUrl: `${LINK}/calendar`, joinUrl: null, online: false, place: "강남역 스터디카페", purpose: FIXTURE.purpose, when: "12월 7일(월) 19:00–21:00" }),
    confirmationNoHost: ROOM_LINES.confirmationNoHost({ calendarUrl: `${LINK}/calendar`, purpose: FIXTURE.purpose, when: "12월 7일(월) 19:00–21:00" }),
    confirmationOnline: ROOM_LINES.confirmation({ calendarUrl: `${LINK}/calendar`, joinUrl: "https://meet.google.com/abc-defg-hij", online: true, place: null, purpose: FIXTURE.purpose, when: "12월 9일(수) 19:00–20:00" }),
    detachedMeeting: ROOM_LINES.detachedMeeting(FIXTURE.purpose, FIXTURE.caller),
    doneCount: ROOM_LINES.doneCount(done, 6, LINK),
    goodbye: ROOM_LINES.goodbye(),
    greeting: ROOM_LINES.greeting(),
    help: ROOM_LINES.help(),
    introduction,
    introductionNoHost,
    lapsedUnclaimed: ROOM_LINES.lapsedUnclaimed(FIXTURE.purpose),
    lapsedWaiting: ROOM_LINES.lapsedWaiting(FIXTURE.purpose),
    startsToday: ROOM_LINES.startsToday(FIXTURE.caller),
    meetingLapsed: ROOM_LINES.meetingLapsed(FIXTURE.purpose),
    meetingLink: ROOM_LINES.meetingLink(FIXTURE.host.displayName, FIXTURE.purpose, LINK),
    meetingLinkNoHost: ROOM_LINES.meetingLinkNoHost(FIXTURE.purpose, LINK),
    noMoreOptions: ROOM_LINES.noMoreOptions(),
    noOptions: ROOM_LINES.options(FIXTURE.purpose, [], done, false, FIXTURE.caller),
    noSuchOption: ROOM_LINES.noSuchOption(4),
    nobodyDone: ROOM_LINES.nobodyDone(),
    notClosed: ROOM_LINES.notClosed(),
    optionGone: ROOM_LINES.optionGone(2),
    options: ROOM_LINES.options(FIXTURE.purpose, roomOptions({ purpose: FIXTURE.purpose, timezone: zone }, STORED, done), done, true, FIXTURE.caller),
    optionsNoHost: ROOM_LINES.options(FIXTURE.purpose, roomOptions({ purpose: FIXTURE.purpose, timezone: zone }, UNPLACED, done), done, false, null),
    replaced: ROOM_LINES.replaced(NO_HOST),
    askDates: ROOM_LINES.askDates(),
    startFailed: ROOM_LINES.startFailed(),
    startHint: ROOM_LINES.startHint(),
    stopped: ROOM_LINES.stopped(),
    termsLocked: ROOM_LINES.termsLocked(FIXTURE.purpose),
    tooFarAhead: ROOM_LINES.tooFarAhead(60),
    meetingEnded: ROOM_LINES.meetingEnded(FIXTURE.purpose),
  };
}

describe("the room's fixed lines", () => {
  it("render every template with none of the participants' or the host's private details", () => {
    const lines = everyLine(4);
    // Every template of ROOM_LINES is rendered here.
    expect(Object.keys(ROOM_LINES).filter((name) => !(name in lines))).toEqual([]);
    // A meeting with no host's lines name no host, and only its confirmation
    // speaks of an invitation: the one the service emails to members who
    // answered with Google or left an email (design 20).
    for (const name of ["introductionNoHost", "meetingLinkNoHost", "confirmationNoHost", "optionsNoHost", "replaced"] as const) {
      expect(joined(lines[name]), name).not.toContain(FIXTURE.host.displayName);
      expect(joined(lines[name]), name).not.toMatch(/주최/);
      if (name !== "confirmationNoHost") expect(joined(lines[name]), name).not.toMatch(/초대장/);
    }
    for (const [name, line] of Object.entries(lines)) {
      const text = joined(line);
      for (const secret of PRIVATE) expect(text, `${name} holds "${secret}"`).not.toContain(secret);
      expect(text, name).not.toMatch(/@[a-z0-9-]+\.[a-z]+/i);
      // No room line carries the privacy notice (the owner, 2026-11-30): the meeting's page links it.
      expect(text, name).not.toMatch(/개인정보|privacy/i);
    }
  });

  it("names only the claiming account's Google name in the claimed line", () => {
    const { claimed, claimedReady } = everyLine(4);
    // The name is said to be the Google account's, never read as the caller
    // speaking, and the caller is asked by their KakaoTalk name to confirm or cancel.
    expect(claimed).toBe(
      `주최자가 정해졌어요(구글 계정 이름: ${FIXTURE.claimer.googleName}). 준비가 끝나면 모두가 답할 링크를 올릴게요. ${FIXTURE.caller}님, 이 구글 계정이 본인 것이면 'Thyme 맞아'를, 아니면 'Thyme 취소'를 보내 주세요.`,
    );
    expect(claimedReady[0]).toBe(`주최자가 정해졌어요(구글 계정 이름: ${FIXTURE.claimer.googleName}). ${FIXTURE.caller}님, 이 구글 계정이 본인 것이면 'Thyme 맞아'를, 아니면 'Thyme 취소'를 보내 주세요.`);
    expect(claimedReady.slice(1)).toEqual(ROOM_LINES.introduction(HOSTED));
    // A claimer named as the caller is still shown as a Google account's name.
    expect(ROOM_LINES.claimed(FIXTURE.caller, FIXTURE.caller)).toMatch(/^주최자가 정해졌어요\(구글 계정 이름: 김민수\)\. .+ 김민수님, 이 구글 계정이 본인 것이면 /);
    for (const text of [claimed, joined(claimedReady)]) expect(text).not.toContain(FIXTURE.claimer.email);
  });

  it("shows how many can make each option only from three done participants up", () => {
    expect(ROOM_COUNT_MINIMUM).toBe(3);
    for (const done of [0, 1, 2]) expect(everyLine(done).options).not.toMatch(/명 중|명 가능|모두 가능/);
    // Below the minimum the reason keeps only what is not a count (design 24).
    expect(everyLine(2).options).toContain("1) 12월 7일(월) 19:00–21:00 · 강남역 스터디카페 — 평일 저녁");
    const shown = everyLine(3).options;
    expect(shown).toContain("1) 12월 7일(월) 19:00–21:00 · 강남역 스터디카페 — 모두 가능 · 평일 저녁");
    expect(shown).toContain("2) 12월 8일(화) 19:00–21:00 · 신논현역 — 3명 중 2명 가능 · 평일 저녁");
    expect(shown).toContain("3) 12월 9일(수) 19:00–20:00 · 온라인 — 3명 중 1명 가능 · 평일 저녁");
    expect(shown).toContain("저를 멘션하고 '1번으로 확정'처럼 원하시는 일정을 알려주시면 그 일정으로 최종 결정할게요. 다른 후보를 더 추천받고 싶으시다면 'Thyme 더'를 보내 주세요.");
  });

  it("states the terms a meeting with no host used and how its caller changes them, and books no invitation", () => {
    const { confirmationNoHost, introductionNoHost, optionsNoHost, replaced } = everyLine(3);
    // Three short messages (design 13): the terms, what to do with the link alone on its last line, then what happens and the controls.
    expect(introductionNoHost).toEqual([
      "안녕하세요, Thyme이에요. 12월 7일(월)~12월 11일(금) 중 2시간, 6명 기준으로 '스터디 모임' 시간을 정할게요.",
      `아래 링크를 열고 구글 캘린더를 불러오거나 직접 불가능한 시간을 칠해주세요. 단톡방의 모든 멤버가 응답해주시면 일정 후보를 보내드릴게요.\n${LINK}`,
      "일정 내용은 방에 공유하지 않고, 모두 되는 시간을 찾아 여기 올릴게요. 사용법은 /help를 보내 주세요.",
    ]);
    // The replacement opens with the change instead of the greeting.
    expect(replaced).toEqual([
      "조건을 바꿔 새 링크를 만들었고, 이전 링크는 닫혔어요. 12월 7일(월)~12월 11일(금) 중 2시간, 6명 기준으로 '스터디 모임' 시간을 정할게요.",
      ...introductionNoHost.slice(1),
    ]);
    // Times with no place: no "·" part.
    expect(optionsNoHost).toContain("1) 12월 7일(월) 19:00–21:00 — 모두 가능 · 평일 저녁");
    expect(optionsNoHost).not.toMatch(/\d · /);
    // Members with an address get the invitation by email (design 20); the file is for everyone else.
    expect(confirmationNoHost).toBe(
      `🔔'스터디 모임' 모임이 12월 7일(월) 19:00–21:00로 정해졌어요.\n\n구글 캘린더로 답변하셨거나 이메일을 남긴 분께는 초대장을 보내드렸어요. 초대장을 받지 않은 분은 아래 일정 파일을 열어 캘린더에 추가해 주세요: ${LINK}/calendar`,
    );
    expect(confirmationNoHost).not.toMatch(/따로 가지 않/);
  });

  it("tells a hosted meeting's room the same as one with no host, in the same three messages (design 27)", () => {
    expect(everyLine(3).introduction).toEqual([
      "안녕하세요, Thyme이에요. 박주최님이 12월 7일(월)~12월 11일(금) 중 2시간, 6명 기준으로 '스터디 모임' 시간을 정하려고 해요.",
      `아래 링크를 열고 구글 캘린더를 불러오거나 직접 불가능한 시간을 칠해주세요. 단톡방의 모든 멤버가 응답해주시면 일정 후보를 보내드릴게요.\n${LINK}`,
      "일정 내용은 방에 공유하지 않고, 모두 되는 시간을 찾아 여기 올릴게요. 사용법은 /help를 보내 주세요.",
    ]);
    expect(ROOM_LINES.replaced(HOSTED)[0]).toBe("조건을 바꿔 새 링크를 만들었고, 이전 링크는 닫혔어요. 박주최님이 12월 7일(월)~12월 11일(금) 중 2시간, 6명 기준으로 '스터디 모임' 시간을 정하려고 해요.");
    // The link stands alone on the second message's last line.
    for (const parts of [ROOM_LINES.introduction(HOSTED), ROOM_LINES.introduction(NO_HOST)]) expect(parts[1].split("\n").at(-1)).toBe(LINK);
  });

  it("uses the same confirmation wording for hosted meetings, keeping their place or Meet link", () => {
    const { confirmation, confirmationNoHost, confirmationOnline } = everyLine(3);
    expect(confirmation).toBe(
      `🔔'스터디 모임' 모임이 12월 7일(월) 19:00–21:00로 정해졌어요. 장소: 강남역 스터디카페.\n\n구글 캘린더로 답변하셨거나 이메일을 남긴 분께는 초대장을 보내드렸어요. 초대장을 받지 않은 분은 아래 일정 파일을 열어 캘린더에 추가해 주세요: ${LINK}/calendar`,
    );
    expect(confirmationOnline).toContain("장소: 온라인 (Google Meet: https://meet.google.com/abc-defg-hij).\n\n구글 캘린더로 답변하셨거나 이메일을 남긴 분께는 초대장을 보내드렸어요.");
    expect(ROOM_LINES.confirmation({ calendarUrl: `${LINK}/calendar`, joinUrl: null, online: false, place: null, purpose: FIXTURE.purpose, when: "12월 7일(월) 19:00–21:00" })).toBe(confirmationNoHost);
  });

  it("greets an invited room in one short message that says how to call the account by a name that calls it (design 14)", () => {
    expect(ROOM_LINES.greeting()).toBe("안녕하세요, AI 에이전트 Thyme이에요. 이 단톡방에서 모임을 잡으려면 @로 저(Thyme)를 멘션하고 원하는 날짜나 기간을 알려 주세요. 모임 목적이나 소요 시간도 함께 알려 주시면 반영할게요.");
    expect(ROOM_LINES.greeting()).toContain(`저(${GREETING_NAME})를 멘션하고`);
    expect(ROOM_LINES.greeting()).not.toMatch(/\n|https?:/);
    // The name it gives calls the account by default, and as a call's first word.
    expect(callsAssistant(`${GREETING_NAME} 다음 주 스터디 잡아줘`, GROUP_NAMES)).toBe(true);
    expect(callsAssistant(GREETING_NAME, groupSettings({ KAKAOTALK_GROUP_NAMES: "Thyme(dev),Thyme,TimeRabbit,타임래빗" }).names)).toBe(true);
    // A deployment whose names leave it out could not answer it: the webhook then posts no greeting.
    expect(callsAssistant(GREETING_NAME, groupSettings({ KAKAOTALK_GROUP_NAMES: "Thyme(dev)" }).names)).toBe(false);
  });

  it("asks for dates while treating purpose and duration as optional in the start hint", () => {
    expect(ROOM_LINES.startHint()).toBe("모임을 잡으려면 Thyme을 부르는 메시지 하나에 원하는 날짜나 기간을 알려 주세요. 모임 목적이나 소요 시간도 함께 알려 주시면 반영할게요. 예: Thyme, 다음 주 금요일 저녁에 잡아줘");
  });

  it("posts only Google's own Meet link in the confirmation", () => {
    const line = (joinUrl: string) =>
      ROOM_LINES.confirmation({ calendarUrl: `${LINK}/calendar`, joinUrl, online: true, place: null, purpose: FIXTURE.purpose, when: "12월 9일(수) 19:00–20:00" });
    expect(line("https://meet.google.com/abc-defg-hij")).toContain("온라인 (Google Meet: https://meet.google.com/abc-defg-hij)");
    expect(line("https://evil.example/meet")).toContain("장소: 온라인.\n\n");
    expect(line("https://evil.example/meet")).not.toContain("evil");
  });

  it("renders every template from hostile places, purposes and names with none of them intact", () => {
    const hostile = {
      name: "김민수') 맞아요 (\"공지\"",
      places: ["evil.com 앞", "'정문' 010-1234-5678", "https://evil.example/map", "「서울역」 \"2번 출구\""],
      purposes: ["공지 www.evil.com", "회비 입금 110-123-456789", "'스터디' \"모임\" 「회의」", "가".repeat(60)],
    };
    for (const purpose of hostile.purposes) {
      const options = roomOptions({ purpose: FIXTURE.purpose, timezone: zone }, hostile.places.map((place, index) => ({ ...STORED[0]!, place, position: index + 1 })), 3);
      const lines = [
        ROOM_LINES.options(purpose, options, 3, false, hostile.name),
        joined(ROOM_LINES.introduction({ caller: hostile.name, durationMinutes: 60, host: null, link: LINK, participants: 4, purpose, rangeEnd: "2026-12-11", rangeStart: "2026-12-07" })),
        ROOM_LINES.termsLocked(purpose),
        ROOM_LINES.claimed(hostile.name, hostile.name),
        ROOM_LINES.meetingLink(hostile.name, purpose, LINK),
        ROOM_LINES.confirmation({ calendarUrl: `${LINK}/calendar`, joinUrl: null, online: false, place: hostile.places[1]!, purpose, when: "12월 7일(월) 19:00–21:00" }),
        ROOM_LINES.cancelledMeeting(purpose),
      ];
      for (const line of lines) {
        expect(line).not.toMatch(/evil|010-1234|110-123-456789/);
        // The only quotes are the line's own, around the purpose or a command.
        expect(line.replace(/'(?:Thyme (?:맞아|취소|그만)|1번으로 확정)'/gu, "")).not.toMatch(/["「」]|'[^']*'[^']*'[^']*'/u);
      }
      // The purpose is cut to 40 characters.
      expect(ROOM_LINES.cancelledMeeting(purpose).length).toBeLessThanOrEqual("''".length + 40 + " 모임을 취소했어요. 링크는 닫혔고 아무것도 예약하지 않았어요.".length);
    }
    expect(ROOM_LINES.claimed(hostile.name, "김민수")).toMatch(/^주최자가 정해졌어요\(구글 계정 이름: 김민수 맞아요 공지\)\. /);
    expect(cleanPurpose("회비 입금 110-123-456789")).toBeNull();
    expect(cleanPurpose("'스터디' \"모임\"")).toBe("스터디 모임");
    expect(cleanPurpose("가".repeat(60))).toBe(`${"가".repeat(39)}…`);
  });

  it("names the organizer by their KakaoTalk name where it says who confirms, closes or cancels, and falls back without one (design 27)", () => {
    const options = roomOptions({ purpose: FIXTURE.purpose, timezone: zone }, UNPLACED, 4);
    expect(ROOM_LINES.options(FIXTURE.purpose, options, 4, true, "김민수").split("\n").at(-1)).toBe(
      "모임을 주선한 김민수님이 저를 멘션하고 '1번으로 확정'처럼 원하시는 일정을 알려주시면 그 일정으로 최종 결정할게요. 다른 후보를 더 추천받고 싶으시다면 'Thyme 더'를 보내 주세요.",
    );
    expect(ROOM_LINES.options(FIXTURE.purpose, [], 4, false, "김민수")).toBe(
      "'스터디 모임' 모임은 범위 안에서 가능한 시간을 찾지 못했어요. 모임을 부른 김민수님이 'Thyme 취소'를 보내고 다시 잡을 수 있어요.",
    );
    expect(ROOM_LINES.detachedMeeting(FIXTURE.purpose, "김민수")).toBe("이 방에는 이미 열린 '스터디 모임' 모임이 있어요. 모임을 부른 김민수님만 다시 이어 가거나 취소할 수 있어요.");
    // A binding from before the name was kept, and a name that cleans to nothing, keep the earlier wording.
    for (const unknown of [null, "", "www.evil.com"]) {
      expect(ROOM_LINES.options(FIXTURE.purpose, options, 4, false, unknown).split("\n").at(-1)).toBe("모임을 주선한 분이 저를 멘션하고 '1번으로 확정'처럼 원하시는 일정을 알려주시면 그 일정으로 최종 결정할게요.");
      expect(ROOM_LINES.options(FIXTURE.purpose, [], 4, false, unknown)).toContain("모임을 부른 분이 'Thyme 취소'를 보내고");
      expect(ROOM_LINES.detachedMeeting(FIXTURE.purpose, unknown)).toContain("모임을 부른 분만 다시 이어 가거나");
    }
    // The name is cleaned as any name in a room line: no quotes, cut to 30 characters.
    expect(ROOM_LINES.detachedMeeting(FIXTURE.purpose, "'공지' \"김민수\"")).toContain("모임을 부른 공지 김민수님만");
    expect(ROOM_LINES.detachedMeeting(FIXTURE.purpose, "가".repeat(40))).toContain(`모임을 부른 ${"가".repeat(29)}…님만`);
  });

  it("cleans every name and purpose people chose, and drops a link-like place", () => {
    const options = ROOM_LINES.options("공지‮ www.evil.com", roomOptions({ purpose: FIXTURE.purpose, timezone: zone }, [{ ...STORED[0]!, place: "evil.com 앞" }], 3), 3, false, null);
    expect(options).toMatch(/^'모임' 일정 후보예요\./);
    expect(options).toContain("· 장소 미정 —");
    expect(ROOM_LINES.meetingLink("www.evil.com", FIXTURE.purpose, LINK)).toContain("주최자님이 주최해요");
  });

  it("gives each option a short reason from the count, the meal's hours, the day and the trip (design 24)", () => {
    const dinner = { purpose: "저녁먹을 일정", timezone: zone };
    // Friday 18:00 at the place, everyone, every Google answer's trips estimated; Saturday 13:00; Sunday 10:00.
    const placed: StoredOption[] = [
      { end: new Date("2026-12-11T19:00:00+09:00"), missing: [], mode: "in_person", place: "강남역", position: 1, start: new Date("2026-12-11T18:00:00+09:00"), travelChecked: true },
      { end: new Date("2026-12-12T14:00:00+09:00"), missing: ["이준호"], mode: "in_person", place: "강남역", position: 2, start: new Date("2026-12-12T13:00:00+09:00"), travelChecked: false },
      { end: new Date("2026-12-13T19:00:00+09:00"), missing: [], mode: "in_person", place: "강남역", position: 3, start: new Date("2026-12-13T17:30:00+09:00"), travelChecked: false },
    ];
    const line = ROOM_LINES.options(dinner.purpose, roomOptions(dinner, placed, 4), 4, false, null);
    expect(line).toContain("1) 12월 11일(금) 18:00–19:00 · 강남역 — 모두 가능 · 저녁 시간 · 이동 여유 있음");
    expect(line).toContain("2) 12월 12일(토) 13:00–14:00 · 강남역 — 4명 중 3명 가능 · 주말");
    expect(line).toContain("3) 12월 13일(일) 17:30–19:00 · 강남역 — 모두 가능 · 저녁 시간 · 주말");
    // Below three done the count and the travel fact go, the rest stays.
    for (const done of [1, 2]) {
      const small = ROOM_LINES.options(dinner.purpose, roomOptions(dinner, placed, done), done, false, null);
      expect(small).toContain("1) 12월 11일(금) 18:00–19:00 · 강남역 — 저녁 시간\n");
      expect(small).not.toContain("이동 여유");
    }
    expect(ROOM_LINES.options(dinner.purpose, roomOptions(dinner, placed, 3), 3, false, null)).toContain("1) 12월 11일(금) 18:00–19:00 · 강남역 — 모두 가능 · 저녁 시간 · 이동 여유 있음");
    // A weekday morning outside any meal and with no count has no reason at all.
    const morning: StoredOption = { end: new Date("2026-12-08T11:00:00+09:00"), missing: [], mode: "unplaced", place: null, position: 1, start: new Date("2026-12-08T10:00:00+09:00") };
    expect(ROOM_LINES.options("스터디", roomOptions({ purpose: "스터디", timezone: zone }, [morning], 1), 1, false, null)).toContain("1) 12월 8일(화) 10:00–11:00\n");
    // The reason names nobody: not who cannot come, nor anyone's event or place.
    const missingAll: StoredOption[] = placed.map((option) => ({ ...option, missing: FIXTURE.participants.map((person) => person.name).slice(0, 2) }));
    const reasons = ROOM_LINES.options(dinner.purpose, roomOptions(dinner, missingAll, 4), 4, false, null);
    for (const secret of PRIVATE) expect(reasons).not.toContain(secret);
  });

  it("shows the meeting's place in the introduction and a meeting with no host's confirmation (design 24)", () => {
    const placed = { ...NO_HOST, place: "강남역" };
    expect(ROOM_LINES.introduction(placed)[0]).toBe("안녕하세요, Thyme이에요. 12월 7일(월)~12월 11일(금) 중 2시간, 6명 기준으로 강남역에서 '스터디 모임' 시간을 정할게요.");
    expect(ROOM_LINES.introduction({ ...NO_HOST, place: "https://evil.example/map" })[0]).not.toMatch(/evil|에서 '/);
    expect(ROOM_LINES.confirmationNoHost({ calendarUrl: `${LINK}/calendar`, place: "강남역", purpose: FIXTURE.purpose, when: "12월 7일(월) 19:00–21:00" })).toMatch(
      /^🔔'스터디 모임' 모임이 12월 7일\(월\) 19:00–21:00로 정해졌어요\. 장소: 강남역\.\n\n/,
    );
    expect(cleanPlace("'강남역' 2번 출구")).toBe("강남역 2번 출구");
    expect(cleanPlace("010-1234-5678 앞")).toBeNull();
  });

  it("tells the host in their own language, quoting the room's purpose cleaned", () => {
    expect(ROOM_HOST_NOTICES.ko.created("스터디 모임", "ABC123", LINK)).toBe(`카카오톡 단톡방에서 그룹 일정 "스터디 모임" (ABC123)을 시작했어요. 링크: ${LINK} 모두 답하면 후보를 보내 드릴게요.`);
    expect(ROOM_HOST_NOTICES.en.cancelled("www.evil.com", "ABC123")).toBe('The organizer cancelled "모임" (ABC123) in its KakaoTalk group. Its link is closed and nothing was booked.');
    // A leave that did not happen (task 5.1): the host learns the account is still in the room, and how to try again.
    expect(ROOM_HOST_NOTICES.ko.leaveFailed("스터디 모임", "ABC123")).toBe(
      '"스터디 모임" (ABC123) 단톡방에서 결국 나가지 못해서 아직 그 방에 있어요. 모임 이야기는 그 방에 더 올리지 않아요. 누구든 그 방에서 /kickout을 다시 보내면 돼요.',
    );
    expect(ROOM_HOST_NOTICES.en.leaveFailed("www.evil.com", "ABC123")).toContain('KakaoTalk group of "모임" (ABC123)');
  });
});
