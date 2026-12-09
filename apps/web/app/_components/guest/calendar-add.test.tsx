import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { CalendarAdd } from "./calendar-add";

// The calendar page a booked room meeting's confirmation links (group-chat-scheduling design 23).
describe("CalendarAdd", () => {
  const meeting = {
    end: "2026-12-11T11:00:00.000Z",
    joinUrl: null,
    language: "ko" as const,
    place: "강남역",
    purpose: "저녁먹을 일정",
    start: "2026-12-11T09:00:00.000Z",
    timezone: "Asia/Seoul",
  };

  it("shows the meeting and offers Google Calendar and the file, without downloading anything on its own", () => {
    const html = renderToStaticMarkup(<CalendarAdd fileUrl="/g/t/calendar/ics" googleUrl="https://calendar.google.com/calendar/render?action=TEMPLATE" meeting={meeting} />);
    expect(html).toContain("저녁먹을 일정");
    expect(html).toContain("18:00–20:00");
    expect(html).toContain("강남역");
    expect(html).toContain("구글 캘린더에 추가");
    expect(html).toContain('href="/g/t/calendar/ics"');
    expect(html).toContain("파일 받기");
  });
});
