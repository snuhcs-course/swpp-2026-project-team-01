import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ROOM_COPY } from "./room-copy";
import { gridSlots, RoomGrid } from "./room-grid";
import { RoomAnswer, RoomMeeting } from "./room-meeting";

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
    expect(html).toContain("일정 내용은 누구에게도 보여 주지 않고, 모두 되는 시간(없으면 가장 많은 사람이 되는 시간)만 단톡방에 올려요");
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
