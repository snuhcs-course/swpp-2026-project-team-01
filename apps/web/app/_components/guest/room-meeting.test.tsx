import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ROOM_COPY } from "./room-copy";
import { gridSlots, RoomGrid } from "./room-grid";
import type { CalendarEvent } from "@lib/server/google-calendar";
import { unavailableTimes } from "@lib/server/group-participants";
import { roomEvents } from "@lib/server/group-room-answers";
import { eventsForChoice, eventUnder, PaintAnswer, RoomAnswer, RoomMeeting } from "./room-meeting";

const TOKEN = "t".repeat(43);

const terms = {
  durationMinutes: 120,
  hostName: "김주최",
  language: "ko" as const,
  purpose: "동아리 회식",
  rangeEnd: "2026-12-11",
  rangeStart: "2026-12-07",
  roomPosts: true,
  timezone: "Asia/Seoul",
};

describe("the room meeting's link", () => {
  it("asks only how to answer, with the done count and nobody's name", () => {
    const html = renderToStaticMarkup(<RoomMeeting mine={null} progress={{ done: 4, open: true, participants: 6 }} terms={terms} token={TOKEN} />);
    expect(html).toContain("6명 중 4명 완료");
    expect(html).toContain("구글 캘린더에서 일정 불러오기");
    expect(html).toContain("구글 없이 직접 칠하기");
    // In KakaoTalk's browser the Google button opens this link, starting Google, in the phone's own browser.
    expect(html).toContain(`data-google-start="/g/${TOKEN}?start=google"`);
    expect(html).toContain("김주최님이 12월 7일(월)–12월 11일(금) 중 2시간 모일 시간을 정하려고 해요.");
    // One thing at a time: no grid before the member chooses how to answer.
    expect(html).not.toContain('role="grid"');
  });

  it("names no host for a meeting with no host, and says only the times that work for everyone reach the room", () => {
    const html = renderToStaticMarkup(<RoomMeeting mine={null} progress={{ done: 0, open: true, participants: 7 }} terms={{ ...terms, hostName: null }} token={TOKEN} />);
    expect(html).toContain("12월 7일(월)–12월 11일(금) 중 2시간 모일 시간을 정하고 있어요.");
    expect(html).toContain("일정 내용은 본인에게만 보이고, 모두 되는 시간(없으면 가장 많은 사람이 되는 시간)만 단톡방에 올려요");
    expect(html).not.toContain("바쁜 시간만");
    expect(html).not.toContain("누가 언제 되는지는");
    expect(html).not.toMatch(/님이|님에게|null/);
    const closed = renderToStaticMarkup(<RoomMeeting mine={null} progress={{ done: 7, open: false, participants: 7 }} terms={{ ...terms, hostName: null }} token={TOKEN} />);
    expect(closed).toContain("일정 수합이 완료되었어요.");
    expect(closed).toContain("모든 멤버의 일정이 등록되어 일정 수합이 완료되었어요. 일정 후보를 골라 단톡방에 올려드릴게요.");
    expect(closed).not.toContain("null");
    const early = renderToStaticMarkup(<RoomMeeting mine={null} progress={{ done: 4, open: false, participants: 7 }} terms={{ ...terms, hostName: null }} token={TOKEN} />);
    expect(early).toContain("마감된 모임이에요");
    expect(early).not.toContain("모든 멤버의 일정이 등록되어");
    // A room the account was stopped in gets no posts, and none is promised (design 20 review).
    const stopped = renderToStaticMarkup(<RoomMeeting mine={null} progress={{ done: 7, open: false, participants: 7 }} terms={{ ...terms, hostName: null, roomPosts: false }} token={TOKEN} />);
    expect(stopped).toContain("답변을 더 받지 않아요. 일정 수합이 완료되었어요.");
    expect(stopped).not.toContain("단톡방");
    expect(ROOM_COPY.ko.answer.closed(null, false)).toBe("답이 마감됐어요. 시간이 정해지면 초대장이 메일로 와요.");
    expect(ROOM_COPY.ko.answer.closed(null, true)).toContain("단톡방에 올라오고");
    expect(ROOM_COPY.en.closed(null, false)).toBe("This meeting takes no more answers.");
    expect(ROOM_COPY.en.answer.closed(null, false)).not.toContain("group chat");
  });

  it("says a closed meeting takes no answers", () => {
    const html = renderToStaticMarkup(<RoomMeeting mine={null} progress={{ done: 6, open: false, participants: 6 }} terms={terms} token={TOKEN} />);
    expect(html).toContain("마감된 모임이에요");
    expect(html).not.toContain("구글 캘린더에서 일정 불러오기");
  });

  it("shows a sent answer's device the sent screen: that it went, to wait for the room, and the way to change it", () => {
    const mine = { answerId: "6f1f7f9e-6c1d-4b8f-9d55-0f6a0c1d2e3f", available: [{ end: "2026-12-11T12:00:00.000Z", start: "2026-12-11T10:00:00.000Z" }], email: null, name: "박서연" };
    const html = renderToStaticMarkup(<RoomMeeting mine={mine} progress={{ done: 7, open: true, participants: 6 }} terms={terms} token={TOKEN} />);
    expect(html).toContain("잘 보냈어요");
    expect(html).toContain("7명 완료");
    expect(html).toContain("단톡방에서 안내를 기다려 주세요.");
    expect(html).toContain("이 창은 닫아도 돼요.");
    // Nobody's name, the member's own included.
    expect(html).not.toContain("박서연");
    expect(html).toContain("답 바꾸기");
    // The grid is behind 답 바꾸기, so nothing reads as still to do.
    expect(html).not.toContain('role="grid"');
    // An answer with an address (Google's, or one typed on a painted answer)
    // is told of the invitation by email, with a host or without (design 20);
    // one with none is told that the room's link adds the time.
    const next = ROOM_COPY.ko.sentScreen.next;
    expect(next("김호스트", true, true)).toContain("김호스트님이 시간을 고르면 초대장이 메일로 와요.");
    expect(next(null, true, true)).toContain("시간이 정해지면 초대장이 메일로 와요.");
    expect(next(null, true, false)).toBe("답이 모이면 모임을 부른 분이 시간을 정해요. 시간이 정해지면 초대장이 메일로 와요.");
    for (const text of [next("김호스트", false, true), next(null, false, true)]) {
      expect(text).not.toContain("초대");
      expect(text).toContain("정해진 시간은 단톡방에 올라오는 링크로 캘린더에 넣을 수 있어요.");
    }
    expect(next(null, false, false)).toBe("답이 모이면 모임을 부른 분이 시간을 정해요.");
    expect(html).not.toContain("초대");
    // A painted answer that holds an address is promised the invitation.
    const withEmail = renderToStaticMarkup(<RoomMeeting mine={{ ...mine, email: "seoyeon@example.com" }} progress={{ done: 7, open: true, participants: 6 }} terms={{ ...terms, hostName: null }} token={TOKEN} />);
    expect(withEmail).toContain("시간이 정해지면 초대장이 메일로 와요.");
    // The sent screen shows no address, the member's own included.
    expect(withEmail).not.toContain("seoyeon@example.com");
    expect(ROOM_COPY.en.sentScreen.next(null, true, true)).toContain("the invitation comes to your email.");
    // A room the account was stopped in gets no posts: the screen does not say to wait there.
    const stopped = renderToStaticMarkup(<RoomMeeting mine={mine} progress={{ done: 7, open: true, participants: 6 }} terms={{ ...terms, roomPosts: false }} token={TOKEN} />);
    expect(stopped).toContain("잘 보냈어요");
    expect(stopped).not.toContain("단톡방");
    expect(ROOM_COPY.en.sentScreen.next(null, false, true)).toContain("Wait for it there.");
  });

  it("brings back the device's own painted answer, with its name and painted times", () => {
    const html = renderToStaticMarkup(
      <PaintAnswer
        copy={ROOM_COPY.ko}
        mine={{ answerId: "6f1f7f9e-6c1d-4b8f-9d55-0f6a0c1d2e3f", available: [{ end: "2026-12-11T12:00:00.000Z", start: "2026-12-11T10:00:00.000Z" }], email: "seoyeon@example.com", name: "박서연" }}
        onBack={null}
        onProgress={() => {}}
        startEditing
        terms={terms}
        token={TOKEN}
      />,
    );
    expect(html).toContain('value="박서연"');
    // Its own address comes back too, for this device alone, and the lede says the invitation comes by email.
    expect(html).toContain('value="seoyeon@example.com"');
    expect(html).toContain("김주최님이 시간을 고르면 초대장이 메일로 와요.");
    expect(html).toContain('aria-label="12월 11일 금요일 19:00–19:30, 되는 시간으로 칠했어요"');
    expect(html.match(/aria-selected="true"/g)).toHaveLength(4);
  });

  it("offers one optional email field under the name, saying truthfully who sees it", () => {
    const paint = (hostName: string | null) =>
      renderToStaticMarkup(<PaintAnswer copy={ROOM_COPY.ko} mine={null} onBack={null} onProgress={() => {}} terms={{ ...terms, hostName }} token={TOKEN} />);
    const hostless = paint(null);
    expect(hostless).toContain("초대장 받을 메일 (선택)");
    expect(hostless).toMatch(/<input[^>]*autoComplete="email"|<input[^>]*autocomplete="email"/);
    expect(hostless).toMatch(/<input[^>]*type="email"/);
    expect(hostless).not.toMatch(/<input[^>]*type="email"[^>]*required/);
    expect(hostless).toContain("시간이 정해지면 이 주소로 초대장을 한 번 보내요. 다른 사람에게는 보이지 않아요.");
    // The name comes before the email, and the email before the grid.
    expect(hostless.indexOf("이름")).toBeLessThan(hostless.indexOf("초대장 받을 메일"));
    expect(hostless.indexOf("초대장 받을 메일")).toBeLessThan(hostless.indexOf('role="grid"'));
    // With a host the address is a guest of the host's event, which shows its guests.
    // With a host too the service sends it and nobody sees it, the host included: it is never a guest of the host's event.
    expect(paint("김주최")).toContain("시간이 정해지면 이 주소로 초대장을 한 번 보내요. 김주최님을 포함해 다른 사람에게는 보이지 않아요.");
    expect(paint("김주최")).not.toContain("손님");
    // Without an email a sent painted answer is told no invitation comes.
    expect(ROOM_COPY.ko.painted.doneLede(null, false, true)).toContain("메일을 남기지 않아 초대장은 가지 않고, 정해진 시간은 방에 올라와요.");
    expect(ROOM_COPY.ko.painted.doneLede(null, true, true)).toContain("시간이 정해지면 초대장이 메일로 와요.");
    // In a room the account was stopped in, nothing is promised there.
    expect(ROOM_COPY.ko.painted.doneLede(null, false, false)).toBe("마감 전까지 이 기기에서 이 링크를 다시 열면 바꿀 수 있어요. 메일을 남기지 않아 초대장은 가지 않아요.");
    expect(ROOM_COPY.en.painted.doneLede(null, false, false)).not.toContain("room");
    expect(ROOM_COPY.en.painted.emailLabel).toBe("Email for the invitation (optional)");
  });

  it("names every slot with its day, time and state, and locks calendar busy times", () => {
    const slots = gridSlots(terms.rangeStart, terms.rangeEnd, terms.timezone);
    expect(slots).toHaveLength(5 * 32);
    const busy = "2026-12-07T10:00:00.000Z";
    const painted = "2026-12-07T10:30:00.000Z";
    const html = renderToStaticMarkup(
      <RoomGrid labels={ROOM_COPY.ko} locked={new Set([busy])} mode="busy" onChange={() => {}} painted={new Set([painted])} rangeEnd={terms.rangeEnd} rangeStart={terms.rangeStart} timeZone={terms.timezone} />,
    );
    expect(html.match(/role="gridcell"/g)).toHaveLength(5 * 32);
    expect(html).toContain('aria-disabled="true" aria-label="12월 7일 월요일 19:00–19:30, 캘린더 일정이 있어요"');
    expect(html).toContain('aria-label="12월 7일 월요일 19:30–20:00, 안 되는 시간으로 칠했어요" aria-selected="true"');
    expect(html).toContain('aria-label="12월 7일 월요일 08:00–08:30, 돼요" aria-selected="false"');
    // One tab stop for the whole grid.
    expect(html.match(/tabindex="0"/g)).toHaveLength(1);
  });

  it("lets a calendar event be marked free where the page allows it, and names each state", () => {
    const busy = "2026-12-07T10:00:00.000Z";
    const freed = "2026-12-07T11:00:00.000Z";
    const html = renderToStaticMarkup(
      <RoomGrid
        freed={new Set([freed])}
        labels={ROOM_COPY.ko}
        locked={new Set([busy])}
        mode="busy"
        onChange={() => {}}
        onToggleEvent={() => {}}
        painted={new Set()}
        rangeEnd={terms.rangeEnd}
        rangeStart={terms.rangeStart}
        timeZone={terms.timezone}
      />,
    );
    // A busy event is no longer disabled: its name says a press frees it.
    expect(html).toContain('aria-label="12월 7일 월요일 19:00–19:30, 캘린더 일정이 있어요, 누르면 되는 시간으로 바꿔요" aria-selected="false" class="rg-cell rg-locked rg-toggle"');
    expect(html).toContain('aria-label="12월 7일 월요일 20:00–20:30, 캘린더 일정이지만 되는 시간으로 바꿨어요, 누르면 되돌려요" aria-selected="false" class="rg-cell rg-freed rg-toggle"');
    expect(html).not.toContain('aria-disabled="true"');
    // A disabled grid toggles nothing.
    const off = renderToStaticMarkup(
      <RoomGrid disabled labels={ROOM_COPY.ko} locked={new Set([busy])} mode="busy" onChange={() => {}} onToggleEvent={() => {}} painted={new Set()} rangeEnd={terms.rangeEnd} rangeStart={terms.rangeStart} timeZone={terms.timezone} />,
    );
    expect(off).not.toContain("rg-toggle");
    expect(off).not.toContain("누르면 되는 시간으로 바꿔요");
  });

  it("names each calendar block by its event's titles, once per run in a day's column, and in every slot's name", () => {
    // Monday 19:00–20:00 (two slots) is the club dinner; Tuesday 10:00 holds two untitled events, already marked free;
    // Wednesday 09:00 holds two titled events and an untitled one; Thursday 09:00 has a title written right to left.
    const dinner = ["2026-12-07T10:00:00.000Z", "2026-12-07T10:30:00.000Z"];
    const untitled = "2026-12-08T01:00:00.000Z";
    const shared = "2026-12-09T00:00:00.000Z";
    const hebrew = "2026-12-10T00:00:00.000Z";
    const events = new Map([
      [dinner[0]!, { key: "dinner", more: 0, titles: ["동아리 회식"] }],
      [dinner[1]!, { key: "dinner", more: 0, titles: ["동아리 회식"] }],
      [untitled, { key: "untitled", more: 2, titles: [] }],
      [shared, { key: "shared", more: 1, titles: ["회의", "스터디"] }],
      [hebrew, { key: "hebrew", more: 0, titles: ["פגישה"] }],
    ]);
    const html = renderToStaticMarkup(
      <RoomGrid
        events={events}
        freed={new Set([untitled])}
        labels={ROOM_COPY.ko}
        locked={new Set([...dinner, shared, hebrew])}
        mode="busy"
        onChange={() => {}}
        onToggleEvent={() => {}}
        painted={new Set()}
        rangeEnd={terms.rangeEnd}
        rangeStart={terms.rangeStart}
        timeZone={terms.timezone}
      />,
    );
    // The titles are drawn once per run, in its first slot, each isolated, and kept out of the accessibility tree there.
    expect(html.match(/class="rg-title"/g)).toHaveLength(4);
    expect(html).toContain('class="rg-cell rg-locked rg-toggle rg-named" data-column="0" data-row="22"');
    expect(html).toContain('class="rg-cell rg-locked rg-toggle" data-column="0" data-row="23"');
    expect(html).toContain('<span class="rg-title"><bdi>동아리 회식</bdi></span>');
    // The dinner's two slots are one block, drawn from its first slot.
    expect(html).toContain('style="--rg-span:2" tabindex="-1"><span aria-hidden="true" class="rg-block rg-block-locked"></span>');
    expect(html.match(/class="rg-block rg-block-/g)).toHaveLength(4);
    expect(html).toContain('<span class="rg-title">(제목 없음) +1</span>');
    expect(html).toContain('<span class="rg-title"><bdi>회의</bdi>, <bdi>스터디</bdi> +1</span>');
    expect(html).toContain('<span class="rg-title"><bdi>פגישה</bdi></span>');
    // Each slot names the event before its state, busy or freed.
    expect(html).toContain('aria-label="12월 7일 월요일 19:00–19:30, 동아리 회식, 캘린더 일정이 있어요, 누르면 되는 시간으로 바꿔요"');
    expect(html).toContain('aria-label="12월 7일 월요일 19:30–20:00, 동아리 회식, 캘린더 일정이 있어요, 누르면 되는 시간으로 바꿔요"');
    expect(html).toContain('aria-label="12월 8일 화요일 10:00–10:30, (제목 없음) +1, 캘린더 일정이지만 되는 시간으로 바꿨어요, 누르면 되돌려요"');
    expect(html).toContain('aria-label="12월 9일 수요일 09:00–09:30, 회의, 스터디 +1, 캘린더 일정이 있어요, 누르면 되는 시간으로 바꿔요"');
    // A free slot names no event, and a grid given no names draws none.
    expect(html).toContain('aria-label="12월 7일 월요일 20:00–20:30, 돼요"');
    const plain = renderToStaticMarkup(
      <RoomGrid labels={ROOM_COPY.ko} locked={new Set(dinner)} mode="busy" onChange={() => {}} onToggleEvent={() => {}} painted={new Set()} rangeEnd={terms.rangeEnd} rangeStart={terms.rangeStart} timeZone={terms.timezone} />,
    );
    expect(plain).not.toContain("rg-title");
    // A range longer than a week shows one week, Monday to Sunday, with the days outside the range left empty, and
    // a block says its event's own time under its titles.
    const long = renderToStaticMarkup(
      <RoomGrid
        events={new Map([[dinner[0]!, { key: "dinner", more: 0, time: "19:00–20:00", titles: ["동아리 회식"] }]])}
        labels={ROOM_COPY.ko}
        locked={new Set(dinner)}
        mode="busy"
        onChange={() => {}}
        painted={new Set()}
        rangeEnd="2026-12-17"
        rangeStart="2026-12-03"
        timeZone={terms.timezone}
      />,
    );
    expect(long).toContain('aria-label="이전 주"');
    expect(long).toContain("12월 3일(목) – 12월 6일(일)");
    expect(long.match(/<th aria-hidden="true" class="rg-out"/g)).toHaveLength(3);
    expect(long).not.toContain("12월 7일 월요일");
    expect(long).not.toContain("rg-time");
    expect(html).not.toContain("rg-weeks");
    expect(plain).toContain('aria-label="12월 7일 월요일 19:00–19:30, 캘린더 일정이 있어요, 누르면 되는 시간으로 바꿔요"');
  });

  it("names, on each slot, the event a press there flips: the shortest one still busy", () => {
    const span = (start: string, end: string) => [{ end: Date.parse(end), start: Date.parse(start) }];
    const workshop = { key: "workshop", more: 0, span: span("2026-12-10T00:00:00.000Z", "2026-12-10T09:00:00.000Z"), titles: ["워크숍"] };
    const meeting = { key: "meeting", more: 0, span: span("2026-12-10T05:00:00.000Z", "2026-12-10T06:00:00.000Z"), titles: ["워크숍 중 미팅"] };
    const inside = "2026-12-10T05:00:00.000Z";
    expect(eventUnder(inside, [workshop, meeting], new Set())).toEqual({ event: meeting, frees: true });
    // Once the meeting is free, a press there frees the workshop; once both are, it turns the meeting back.
    expect(eventUnder(inside, [workshop, meeting], new Set(["meeting"]))).toEqual({ event: workshop, frees: true });
    expect(eventUnder(inside, [workshop, meeting], new Set(["meeting", "workshop"]))).toEqual({ event: meeting, frees: false });
    expect(eventUnder("2026-12-10T01:00:00.000Z", [workshop, meeting], new Set())).toEqual({ event: workshop, frees: true });
    expect(eventUnder("2026-12-11T01:00:00.000Z", [workshop, meeting], new Set())).toBeNull();
  });

  it("draws an unsaved tick from the ticked calendars' events as the server reads that choice once saved", () => {
    const event = (id: string, start: string, end: string, summary: string | null, iCalUID: string | null = null): CalendarEvent => ({
      attendees: [],
      calendarId: "c",
      end: { dateTime: end },
      hasConferenceLink: false,
      iCalUID,
      id,
      location: null,
      recurringEventId: null,
      start: { dateTime: start },
      status: "confirmed",
      summary,
      transparency: null,
      updated: null,
    });
    const range = { end: new Date("2026-12-12T00:00:00+09:00"), start: new Date("2026-12-07T00:00:00+09:00") };
    const shared = ["2026-12-07T19:00:00+09:00", "2026-12-07T21:00:00+09:00"] as const;
    // Two calendars with an event at the same time: titled twice, the second title repeated, and one untitled.
    const personal = [event("p1", ...shared, "동아리 회식"), event("p2", ...shared, "스터디"), event("p3", "2026-12-08T12:00:00+09:00", "2026-12-08T13:00:00+09:00", null)];
    const timetable = [event("t1", ...shared, "스터디"), event("t2", ...shared, null), event("t3", "2026-12-09T14:00:00+09:00", "2026-12-09T15:00:00+09:00", "자료구조")];
    for (const titles of [true, false]) {
      // The server's own path: one busy rule over the calendars' events (readOwnCalendars), then roomEvents.
      const read = (events: readonly CalendarEvent[]) => roomEvents(unavailableTimes(events, [], { range, selfEmail: null, timezone: "Asia/Seoul", withTitles: titles }), { titles });
      const calendar = (id: string, events: readonly CalendarEvent[] | null, selected: boolean) => ({
        events: events ? read(events) : null,
        id,
        listed: true,
        primary: id === "personal",
        selected,
        state: events ? ("read" as const) : ("failed" as const),
        summary: id,
      });
      const view = {
        calendars: [calendar("personal", personal, true), calendar("timetable", timetable, false), calendar("broken", null, false)],
        events: read(personal),
      };
      // What the view gives once both are saved.
      const saved = read([...personal, ...timetable]);
      expect(eventsForChoice(view, new Set(["personal", "timetable"]))).toEqual(saved);
      // An unreadable calendar adds nothing; the choice the view was read with is the view's own events.
      expect(eventsForChoice(view, new Set(["personal", "timetable", "broken"]))).toEqual(saved);
      expect(eventsForChoice(view, new Set(["personal"]))).toBe(view.events);
      expect(eventsForChoice(view, new Set(["timetable"]))).toEqual(read(timetable));
    }
    // One event on both calendars (one iCalUID and start, ends that differ) is one busy time once saved, kept as the
    // first calendar has it; the unsaved drawing shows both until the saved view is read back and takes over.
    const one = [event("p", ...shared, "회의", "uid-1")];
    const other = [event("t", shared[0], "2026-12-07T22:00:00+09:00", "회의", "uid-1")];
    const read = (events: readonly CalendarEvent[]) => roomEvents(unavailableTimes(events, [], { range, selfEmail: null, timezone: "Asia/Seoul", withTitles: true }), { titles: true });
    expect(read([...one, ...other])).toHaveLength(1);
    const view = {
      calendars: [
        { events: read(one), id: "a", listed: true, primary: true, selected: true, state: "read" as const, summary: "a" },
        { events: read(other), id: "b", listed: true, primary: false, selected: false, state: "read" as const, summary: "b" },
      ],
      events: read(one),
    };
    expect(eventsForChoice(view, new Set(["a", "b"]))).toHaveLength(2);
    expect(eventsForChoice({ calendars: null, events: [] }, new Set(["personal", "timetable"]))).toEqual([]);
  });

  it("says which event a press changed by its first title, isolated, and how many more, and promises a turn back only when there is one", () => {
    const words = ROOM_COPY.ko.answer;
    const club = { more: 0, titles: ["동아리 회식"] };
    expect(words.eventFreed(club, true)).toBe("'\u2068동아리 회식\u2069' 일정을 되는 시간으로 바꿨어요. 다시 누르면 되돌려요.");
    // Freed inside a longer event still busy: the next press frees that one, so no turn back is promised.
    expect(words.eventFreed(club, false)).toBe("'\u2068동아리 회식\u2069' 일정을 되는 시간으로 바꿨어요.");
    expect(words.eventBusy(club)).toBe("'\u2068동아리 회식\u2069' 일정을 다시 안 되는 시간으로 돌렸어요.");
    // Several events at one time: the first title and how many more, never every title.
    expect(words.eventFreed({ more: 1, titles: ["회의", "스터디"] }, true)).toBe("'\u2068회의\u2069' 외 2개 일정을 되는 시간으로 바꿨어요. 다시 누르면 되돌려요.");
    // No title, or a page shown without titles: the old words.
    expect(words.eventFreed({ more: 1, titles: [] }, true)).toBe("그 일정을 되는 시간으로 바꿨어요. 다시 누르면 되돌려요.");
    expect(words.eventFreed(null, true)).toBe("그 일정을 되는 시간으로 바꿨어요. 다시 누르면 되돌려요.");
    expect(words.eventBusy(null)).toBe("그 일정을 다시 안 되는 시간으로 돌렸어요.");
    const en = ROOM_COPY.en.answer;
    expect(en.eventFreed({ more: 0, titles: ["Club dinner"] }, true)).toBe("“\u2068Club dinner\u2069” now counts as a time you can make. Press again to undo.");
    expect(en.eventFreed({ more: 2, titles: ["Club dinner"] }, false)).toBe("“\u2068Club dinner\u2069” and 2 more now count as a time you can make.");
    expect(en.eventBusy(null)).toBe("That event counts as busy again.");
  });

  it("tells a member before Google that their events are shown to them alone", () => {
    const html = renderToStaticMarkup(<RoomMeeting mine={null} progress={{ done: 0, open: true, participants: 6 }} terms={terms} token={TOKEN} />);
    expect(html).toContain("일정 내용은 본인에게만 보여요. 계정 만들기도, 다른 질문도 없어요.");
    // Since 2026-12-11 (design 27) the line no longer says the answers go to the host alone.
    expect(html).not.toContain("님에게만 가요");
    expect(html).not.toContain("바쁜 시간만");
  });

  it("keeps the answer grid out of session replay and autocapture", () => {
    // posthog-js 1.447.6 blocks an element with the class ph-no-capture from
    // replay (its recorder's default blockClass, which the app does not
    // override) and leaves it and its children out of autocapture, heatmaps
    // and dead clicks.
    const painted = renderToStaticMarkup(
      <PaintAnswer copy={ROOM_COPY.ko} mine={{ answerId: "6f1f7f9e-6c1d-4b8f-9d55-0f6a0c1d2e3f", available: [], email: "seoyeon@example.com", name: "박서연" }} onBack={null} onProgress={() => {}} startEditing terms={terms} token={TOKEN} />,
    );
    const google = renderToStaticMarkup(<RoomAnswer bookingId="6f1f7f9e-6c1d-4b8f-9d55-0f6a0c1d2e3f" done={false} progress={{ done: 1, open: true, participants: 6 }} terms={terms} />);
    for (const html of [painted, google]) {
      expect(html).toContain('<div class="rg-board ph-no-capture">');
      // The grid itself sits inside the blocked board.
      expect(html.indexOf('class="rg-board ph-no-capture"')).toBeLessThan(html.indexOf('role="grid"'));
    }
    // The typed email's field is blocked too: the address is for the invitation alone.
    expect(painted).toMatch(/<div class="room-name ph-no-capture"><label[^>]*>초대장 받을 메일/);
    expect(painted.indexOf('class="room-name ph-no-capture"')).toBeLessThan(painted.indexOf('value="seoyeon@example.com"'));
    // The Google member's status line names the event a press changed, so it is blocked too.
    expect(google).toMatch(/<p aria-live="polite" class="room-status ph-no-capture[^"]*" role="status">/);
  });

  it("offers no painting to a browser that answered with Google", () => {
    const html = renderToStaticMarkup(<RoomMeeting answeredWithGoogle mine={null} progress={{ done: 1, open: true, participants: 6 }} terms={terms} token={TOKEN} />);
    expect(html).toContain("구글 캘린더에서 일정 불러오기");
    expect(html).not.toContain("구글 없이 직접 칠하기");
    expect(html).toContain("이 기기에서는 구글로 답했어요.");
  });
});
