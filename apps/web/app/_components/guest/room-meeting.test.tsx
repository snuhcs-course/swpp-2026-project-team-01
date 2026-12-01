import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ROOM_COPY } from "./room-copy";
import { gridSlots, RoomGrid } from "./room-grid";
import { eventUnder, RoomAnswer, RoomMeeting } from "./room-meeting";

const TOKEN = "t".repeat(43);

const terms = {
  durationMinutes: 120,
  hostName: "김주최",
  language: "ko" as const,
  purpose: "동아리 회식",
  rangeEnd: "2026-12-11",
  rangeStart: "2026-12-07",
  timezone: "Asia/Seoul",
};

describe("the room meeting's link", () => {
  it("asks only how to answer, with the done count and nobody's name", () => {
    const html = renderToStaticMarkup(<RoomMeeting mine={null} progress={{ done: 4, open: true, participants: 6 }} terms={terms} token={TOKEN} />);
    expect(html).toContain("6명 중 4명 완료");
    expect(html).toContain("구글로 계속하기");
    expect(html).toContain("구글 없이 직접 칠하기");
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
    expect(closed).toContain("정해진 시간은 단톡방에 올라와요");
    expect(closed).not.toContain("null");
  });

  it("says a closed meeting takes no answers", () => {
    const html = renderToStaticMarkup(<RoomMeeting mine={null} progress={{ done: 6, open: false, participants: 6 }} terms={terms} token={TOKEN} />);
    expect(html).toContain("마감된 모임이에요");
    expect(html).not.toContain("구글로 계속하기");
  });

  it("brings back the device's own painted answer, with its name and painted times", () => {
    const html = renderToStaticMarkup(
      <RoomMeeting
        mine={{ answerId: "6f1f7f9e-6c1d-4b8f-9d55-0f6a0c1d2e3f", available: [{ end: "2026-12-11T12:00:00.000Z", start: "2026-12-11T10:00:00.000Z" }], name: "박서연" }}
        progress={{ done: 7, open: true, participants: 6 }}
        terms={terms}
        token={TOKEN}
      />,
    );
    expect(html).toContain('value="박서연"');
    expect(html).toContain("7명 완료");
    expect(html).toContain('aria-label="12월 11일 금요일 19:00–19:30, 되는 시간으로 칠했어요"');
    expect(html.match(/aria-selected="true"/g)).toHaveLength(4);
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

  it("names each calendar block by its event's title, once per run in a day's column, and in every slot's name", () => {
    // Monday 19:00–20:00 (two slots) is the club dinner; Tuesday 10:00 is an untitled event, already marked free.
    const dinner = ["2026-12-07T10:00:00.000Z", "2026-12-07T10:30:00.000Z"];
    const untitled = "2026-12-08T01:00:00.000Z";
    const events = new Map([
      [dinner[0]!, { key: "dinner", title: "동아리 회식" }],
      [dinner[1]!, { key: "dinner", title: "동아리 회식" }],
      [untitled, { key: "untitled", title: ROOM_COPY.ko.answer.untitled }],
    ]);
    const html = renderToStaticMarkup(
      <RoomGrid
        events={events}
        freed={new Set([untitled])}
        labels={ROOM_COPY.ko}
        locked={new Set(dinner)}
        mode="busy"
        onChange={() => {}}
        onToggleEvent={() => {}}
        painted={new Set()}
        rangeEnd={terms.rangeEnd}
        rangeStart={terms.rangeStart}
        timeZone={terms.timezone}
      />,
    );
    // The title is drawn once, in the run's first slot, over its two slots, and kept out of the accessibility tree there.
    expect(html.match(/class="rg-title"/g)).toHaveLength(2);
    expect(html).toContain('class="rg-cell rg-locked rg-toggle rg-named" data-column="0" data-row="22"');
    expect(html).toContain('<span aria-hidden="true" class="rg-title" style="-webkit-line-clamp:2">동아리 회식</span>');
    expect(html).toContain('<span aria-hidden="true" class="rg-title" style="-webkit-line-clamp:1">(제목 없음)</span>');
    // Each slot names the event before its state, busy or freed.
    expect(html).toContain('aria-label="12월 7일 월요일 19:00–19:30, 동아리 회식, 캘린더 일정이 있어요, 누르면 되는 시간으로 바꿔요"');
    expect(html).toContain('aria-label="12월 7일 월요일 19:30–20:00, 동아리 회식, 캘린더 일정이 있어요, 누르면 되는 시간으로 바꿔요"');
    expect(html).toContain('aria-label="12월 8일 화요일 10:00–10:30, (제목 없음), 캘린더 일정이지만 되는 시간으로 바꿨어요, 누르면 되돌려요"');
    // A free slot names no event.
    expect(html).toContain('aria-label="12월 7일 월요일 20:00–20:30, 돼요"');
  });

  it("names, on each slot, the event a press there flips: the shortest one still busy", () => {
    const span = (start: string, end: string) => [{ end: Date.parse(end), start: Date.parse(start) }];
    const workshop = { key: "workshop", span: span("2026-12-10T00:00:00.000Z", "2026-12-10T09:00:00.000Z"), titles: ["워크숍"] };
    const meeting = { key: "meeting", span: span("2026-12-10T05:00:00.000Z", "2026-12-10T06:00:00.000Z"), titles: ["워크숍 중 미팅"] };
    const inside = "2026-12-10T05:00:00.000Z";
    expect(eventUnder(inside, [workshop, meeting], new Set())).toEqual({ event: meeting, frees: true });
    // Once the meeting is free, a press there frees the workshop; once both are, it turns the meeting back.
    expect(eventUnder(inside, [workshop, meeting], new Set(["meeting"]))).toEqual({ event: workshop, frees: true });
    expect(eventUnder(inside, [workshop, meeting], new Set(["meeting", "workshop"]))).toEqual({ event: meeting, frees: false });
    expect(eventUnder("2026-12-10T01:00:00.000Z", [workshop, meeting], new Set())).toEqual({ event: workshop, frees: true });
    expect(eventUnder("2026-12-11T01:00:00.000Z", [workshop, meeting], new Set())).toBeNull();
  });

  it("says which event a press changed, and keeps the old words for an untitled one", () => {
    const words = ROOM_COPY.ko.answer;
    expect(words.eventFreed(["동아리 회식"])).toBe("'동아리 회식' 일정을 되는 시간으로 바꿨어요. 다시 누르면 되돌려요.");
    expect(words.eventBusy(["동아리 회식"])).toBe("'동아리 회식' 일정을 다시 안 되는 시간으로 돌렸어요.");
    expect(words.eventFreed(["회의", "스터디"])).toBe("'회의', '스터디' 일정을 되는 시간으로 바꿨어요. 다시 누르면 되돌려요.");
    expect(words.eventFreed([])).toBe("그 일정을 되는 시간으로 바꿨어요. 다시 누르면 되돌려요.");
    expect(words.eventBusy([])).toBe("그 일정을 다시 안 되는 시간으로 돌렸어요.");
    expect(ROOM_COPY.en.answer.eventFreed(["Club dinner"])).toBe("“Club dinner” now counts as a time you can make. Press it again to undo.");
    expect(ROOM_COPY.en.answer.eventBusy([])).toBe("That event counts as busy again.");
  });

  it("tells a member before Google that their events are shown to them alone", () => {
    const html = renderToStaticMarkup(<RoomMeeting mine={null} progress={{ done: 0, open: true, participants: 6 }} terms={terms} token={TOKEN} />);
    expect(html).toContain("일정 내용은 본인에게만 보이고, 답은 김주최님에게만 가요.");
    expect(html).not.toContain("바쁜 시간만");
  });

  it("keeps the answer grid out of session replay and autocapture", () => {
    // posthog-js 1.447.6 blocks an element with the class ph-no-capture from
    // replay (its recorder's default blockClass, which the app does not
    // override) and leaves it and its children out of autocapture, heatmaps
    // and dead clicks.
    const painted = renderToStaticMarkup(
      <RoomMeeting mine={{ answerId: "6f1f7f9e-6c1d-4b8f-9d55-0f6a0c1d2e3f", available: [], name: "박서연" }} progress={{ done: 1, open: true, participants: 6 }} terms={terms} token={TOKEN} />,
    );
    const google = renderToStaticMarkup(<RoomAnswer bookingId="6f1f7f9e-6c1d-4b8f-9d55-0f6a0c1d2e3f" done={false} progress={{ done: 1, open: true, participants: 6 }} terms={terms} />);
    for (const html of [painted, google]) {
      expect(html).toContain('<div class="rg-board ph-no-capture">');
      // The grid itself sits inside the blocked board.
      expect(html.indexOf('class="rg-board ph-no-capture"')).toBeLessThan(html.indexOf('role="grid"'));
    }
  });

  it("offers no painting to a browser that answered with Google", () => {
    const html = renderToStaticMarkup(<RoomMeeting answeredWithGoogle mine={null} progress={{ done: 1, open: true, participants: 6 }} terms={terms} token={TOKEN} />);
    expect(html).toContain("구글로 계속하기");
    expect(html).not.toContain("구글 없이 직접 칠하기");
    expect(html).toContain("이 기기에서는 구글로 답했어요.");
  });
});
