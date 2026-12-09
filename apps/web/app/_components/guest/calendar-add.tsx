import "./room-grid.css";
import { Brand, InkStage } from "@/app/_components/ink/chrome";

// A booked room meeting's calendar page (group-chat-scheduling design 23):
// the meeting, then Google Calendar's add page and the file for any other
// calendar. A server component: nothing here runs in the browser.
type Meeting = {
  readonly purpose: string;
  readonly start: string;
  readonly end: string;
  readonly timezone: string;
  readonly language: "en" | "ko";
  readonly place: string | null;
  readonly joinUrl: string | null;
};

const COPY = {
  en: {
    file: "Other calendars (Apple, Outlook): download the file",
    fileNote: "Opening the downloaded file adds the meeting to that calendar.",
    google: "Add to Google Calendar",
    kicker: "The meeting is set",
    online: "Online",
  },
  ko: {
    file: "다른 캘린더(애플, 아웃룩): 파일 받기",
    fileNote: "받은 파일을 열면 그 캘린더에 일정이 추가돼요.",
    google: "구글 캘린더에 추가",
    kicker: "모임 시간이 정해졌어요",
    online: "온라인",
  },
} as const;

function when(meeting: Meeting) {
  const locale = meeting.language === "ko" ? "ko-KR" : "en-US";
  const day = new Intl.DateTimeFormat(locale, { day: "numeric", month: "long", timeZone: meeting.timezone, weekday: "short" });
  const time = new Intl.DateTimeFormat(locale, { hour: "2-digit", hourCycle: "h23", minute: "2-digit", timeZone: meeting.timezone });
  const start = new Date(meeting.start);
  const end = new Date(meeting.end);
  return `${day.format(start)} ${time.format(start)}–${time.format(end)}`;
}

export function CalendarAdd({ fileUrl, googleUrl, meeting }: { readonly fileUrl: string; readonly googleUrl: string; readonly meeting: Meeting }) {
  const copy = COPY[meeting.language];
  const where = meeting.place ?? (meeting.joinUrl ? `${copy.online} · ${meeting.joinUrl}` : null);
  return (
    <InkStage locale={meeting.language}>
      <div className="inner" data-screen="room-calendar">
        <header className="top site-header">
          <Brand />
        </header>
        <main className="room">
          <p className="room-kicker">{copy.kicker}</p>
          <h1>{meeting.purpose}</h1>
          <p className="lede">{when(meeting)}</p>
          {where ? <p className="lede">{where}</p> : null}
          <div className="room-calendar-actions">
            <a className="primary-btn" href={googleUrl} rel="noopener noreferrer" target="_blank">
              {copy.google}
            </a>
            <a className="secondary-btn" download href={fileUrl}>
              {copy.file}
            </a>
            <p className="fine">{copy.fileNote}</p>
          </div>
        </main>
      </div>
    </InkStage>
  );
}
