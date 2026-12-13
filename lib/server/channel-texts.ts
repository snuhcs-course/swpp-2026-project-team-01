import type { StoredChannel } from "../contracts/messaging-channel";
import type { RequestState } from "../contracts/request";
import { type MeetingMode, type SetupFieldName, type TravelMode, WEEKDAYS, type Weekday, type WeeklyWindow } from "../contracts/setup";
import type { HoursSuggestion, LocalRange, SlotPreview, SlotPreviewDay } from "../contracts/slot-preview";
import type { AnalysisEvidence } from "../contracts/analysis";
import { PERMISSION_REASONS } from "../contracts/permission-reasons";
import type { ChannelLanguage } from "./channel-language";
import { withSetupStep } from "../contracts/setup-progress";

// The fixed replies of a linked conversation, in English and Korean
// (channel-actions-in-words D3, D4). None of them asks the host to type a
// command or a reference: each says what the host can tell Thyme instead, or
// points to the browser. The exact commands still work (D2); their replies are
// these texts too.

type Texts<T> = { readonly [L in ChannelLanguage]: T };

export function locale(language: ChannelLanguage) {
  return language === "ko" ? "ko-KR" : "en-US";
}

export const STATE_WORDS: Texts<Readonly<Record<RequestState, string>>> = {
  en: {
    awaiting_host_approval: "awaiting your approval",
    booked: "booked",
    booking: "booking",
    cancelled: "cancelled",
    declined: "declined",
    draft: "draft",
    expired: "expired",
    gathering: "gathering details",
    negotiating: "finding a time",
    withdrawn: "withdrawn",
  },
  ko: {
    awaiting_host_approval: "승인 대기 중",
    booked: "예약됨",
    booking: "예약 중",
    cancelled: "취소됨",
    declined: "거절됨",
    draft: "작성 중",
    expired: "만료됨",
    gathering: "정보 수집 중",
    negotiating: "시간 조율 중",
    withdrawn: "철회됨",
  },
};

export const FIELD_LABELS: Texts<Readonly<Record<SetupFieldName, string>>> = {
  en: {
    bufferAfterMinutes: "Buffer after",
    bufferBeforeMinutes: "Buffer before",
    displayName: "Name on your page",
    durationMinutes: "Meeting length",
    handle: "Booking link handle",
    location: "Where you meet",
    meetingMode: "Meeting mode",
    noteExclusions: "Excluded note entries",
    timezone: "Timezone",
    travelBufferMinutes: "Extra travel time",
    travelMode: "How you travel",
    weeklyLimit: "Weekly meeting limit",
    weeklyLimitCounts: "Counted toward the limit",
    groupTrips: "Group trips by day",
    weeklyWindows: "Meeting hours",
    scheduleOverrides: "Week-specific hours",
  },
  ko: {
    bufferAfterMinutes: "미팅 후 여유 시간",
    bufferBeforeMinutes: "미팅 전 여유 시간",
    displayName: "페이지에 표시할 이름",
    durationMinutes: "미팅 길이",
    handle: "예약 링크 핸들",
    location: "만나는 장소",
    meetingMode: "미팅 방식",
    noteExclusions: "제외한 메모 일정",
    timezone: "시간대",
    travelBufferMinutes: "추가 이동 시간",
    travelMode: "이동 수단",
    weeklyLimit: "주간 미팅 한도",
    weeklyLimitCounts: "한도에 세는 미팅",
    groupTrips: "이동 같은 날로 묶기",
    weeklyWindows: "미팅 가능 시간",
    scheduleOverrides: "격주 및 특정 주 시간",
  },
};

const WEEKDAYS_KO: Readonly<Record<string, string>> = {
  friday: "금",
  monday: "월",
  saturday: "토",
  sunday: "일",
  thursday: "목",
  tuesday: "화",
  wednesday: "수",
};

export function weekdayShort(weekday: string, language: ChannelLanguage) {
  return language === "ko" ? (WEEKDAYS_KO[weekday] ?? weekday) : weekday.slice(0, 3);
}

// ---------------------------------------------------------------------------
// The chat onboarding's times, days and meeting details (host-onboarding-in-chat
// design 3 and 5), shared by the onboarding texts below and the slot image.

function clockMinutes(clock: string) {
  const [hour, minute] = clock.split(":").map(Number);
  return hour * 60 + minute;
}

// A clock as a chat reads it: "9시", "9시 반", "22시"; "9am", "9:30am", "noon".
export function clockText(clock: string, language: ChannelLanguage) {
  const [hour, minute] = clock.split(":").map(Number);
  if (language === "ko") return `${hour}시${minute === 0 ? "" : minute === 30 ? " 반" : ` ${minute}분`}`;
  if (minute === 0 && hour % 12 === 0) return hour === 12 ? "noon" : "midnight";
  return `${hour % 12 || 12}${minute === 0 ? "" : `:${String(minute).padStart(2, "0")}`}${hour % 24 < 12 ? "am" : "pm"}`;
}

// "9시~22시" or "9am–10pm"; an end at or before the start is on the next day.
export function rangeText(range: LocalRange, language: ChannelLanguage) {
  const nextDay = range.end !== "24:00" && clockMinutes(range.end) <= clockMinutes(range.start);
  return language === "ko"
    ? `${clockText(range.start, "ko")}~${nextDay ? "다음 날 " : ""}${clockText(range.end, "ko")}`
    : `${clockText(range.start, "en")}–${clockText(range.end, "en")}`;
}

// The Korean particle after a word: 으로 or 로, 을 or 를, by its last syllable.
function finalConsonant(word: string) {
  const code = word.charCodeAt(word.length - 1) - 0xac00;
  return code >= 0 && code < 11172 ? code % 28 : 0;
}
const ro = (word: string) => `${word}${[0, 8].includes(finalConsonant(word)) ? "로" : "으로"}`;
const eul = (word: string) => `${word}${finalConsonant(word) === 0 ? "를" : "을"}`;

function listEn(items: readonly string[]) {
  return items.length < 2 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`;
}

// The hours of a suggestion by day group; a weekend whose two days match reads as one.
function hourGroups(hours: HoursSuggestion, language: ChannelLanguage) {
  const [first, second] = hours.weekend;
  const sameWeekend = second !== undefined && first.start === second.start && first.end === second.end;
  const weekendLabel = { en: { saturday: "Saturdays", sunday: "Sundays" }, ko: { saturday: "토요일", sunday: "일요일" } }[language];
  return [
    { label: language === "ko" ? "평일" : "weekdays", range: hours.weekdays },
    ...(sameWeekend
      ? [{ label: language === "ko" ? "주말" : "weekends", range: first }]
      : hours.weekend.map((day) => ({ label: weekendLabel[day.weekday], range: day }))),
  ];
}

const MONTHS_EN = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

// The dates of the week starting on a YYYY-MM-DD Monday: "11월 16일~22일", "Nov 16–22".
export function weekText(weekStart: string, language: ChannelLanguage) {
  const start = new Date(`${weekStart}T00:00:00Z`);
  const end = new Date(start.getTime() + 6 * 86_400_000);
  const sameMonth = start.getUTCMonth() === end.getUTCMonth();
  if (language === "ko") {
    return `${start.getUTCMonth() + 1}월 ${start.getUTCDate()}일~${sameMonth ? "" : `${end.getUTCMonth() + 1}월 `}${end.getUTCDate()}일`;
  }
  return `${MONTHS_EN[start.getUTCMonth()]} ${start.getUTCDate()}–${sameMonth ? "" : `${MONTHS_EN[end.getUTCMonth()]} `}${end.getUTCDate()}`;
}

// "월" or "Mon".
export function dayShort(weekday: Weekday, language: ChannelLanguage) {
  return language === "ko" ? weekdayShort(weekday, "ko") : `${weekday[0].toUpperCase()}${weekday.slice(1, 3)}`;
}

export function durationText(minutes: number, language: ChannelLanguage) {
  if (language === "en") return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  return hours === 0 ? `${minutes}분` : `${hours}시간${minutes % 60 === 0 ? "" : ` ${minutes % 60}분`}`;
}

export const MEETING_MODE_TEXTS: Texts<Readonly<Record<MeetingMode, string>>> = {
  en: { either: "In person or online", in_person: "In person", online: "Online" },
  ko: { either: "대면·온라인", in_person: "대면", online: "온라인" },
};

export const TRAVEL_MODE_TEXTS: Texts<Readonly<Record<TravelMode, string>>> = {
  en: { depends: "Travel varies", driving: "By car", transit: "By transit", walking: "On foot" },
  ko: { depends: "이동 수단은 그때그때", driving: "자동차", transit: "대중교통", walking: "도보" },
};

// "월~금", "월·화", "Mon–Fri", "Mon & Tue" for consecutive days.
function runLabel(run: readonly SlotPreviewDay[], language: ChannelLanguage) {
  const first = dayShort(run[0].weekday, language);
  const last = dayShort(run[run.length - 1].weekday, language);
  if (run.length === 1) return first;
  if (run.length === 2) return language === "ko" ? `${first}·${last}` : `${first} & ${last}`;
  return language === "ko" ? `${first}~${last}` : `${first}–${last}`;
}

// Consecutive days split wherever `same` says two neighbours differ; closed days split runs and are left out.
function dayRuns(days: readonly SlotPreviewDay[], same: (a: SlotPreviewDay, b: SlotPreviewDay) => boolean) {
  const runs: SlotPreviewDay[][] = [];
  let previous: SlotPreviewDay | null = null;
  for (const day of days) {
    if (day.open.length === 0) {
      previous = null;
      continue;
    }
    const run = runs.at(-1);
    if (previous && run && same(previous, day)) run.push(day);
    else runs.push([day]);
    previous = day;
  }
  return runs;
}

const SUMMARY_LIMIT = 80;

// The open ranges in one line, days with the same ranges together; when that runs
// long, the open days and their total hours instead.
function openSummary(preview: SlotPreview, language: ChannelLanguage) {
  const sameRanges = (a: SlotPreviewDay, b: SlotPreviewDay) =>
    a.open.length === b.open.length && a.open.every((range, i) => range.start === b.open[i].start && range.end === b.open[i].end);
  const ranges = (day: SlotPreviewDay) => day.open.map((range) => rangeText(range, language)).join(", ");
  const full = dayRuns(preview.days, sameRanges)
    .map((run) => `${runLabel(run, language)} ${ranges(run[0])}`)
    .join(" / ");
  if (full.length <= SUMMARY_LIMIT) return full;

  const days = dayRuns(preview.days, () => true)
    .map((run) => runLabel(run, language))
    .join(language === "ko" ? "·" : ", ");
  const minutes = preview.days
    .flatMap((day) => day.open)
    .reduce((sum, range) => {
      const length = (range.end === "24:00" ? 1440 : clockMinutes(range.end)) - clockMinutes(range.start);
      return sum + (length > 0 ? length : length + 1440);
    }, 0);
  const hours = Math.round(minutes / 60);
  return language === "ko" ? `${days}에 모두 약 ${hours}시간` : `${days}, about ${hours} hours in all`;
}

// Weekly hours in one line, days with the same hours together: "월~금 10시~오후 6시", "Mon–Fri 10 AM–6 PM".
export function weeklyHoursText(windows: readonly WeeklyWindow[], language: ChannelLanguage) {
  const days: SlotPreviewDay[] = WEEKDAYS.map((weekday) => ({
    date: "",
    open: windows.filter((window) => window.weekday === weekday).map(({ end, start }) => ({ end, start })).toSorted((a, b) => a.start.localeCompare(b.start)),
    weekday,
  }));
  const same = (a: SlotPreviewDay, b: SlotPreviewDay) =>
    a.open.length === b.open.length && a.open.every((range, i) => range.start === b.open[i].start && range.end === b.open[i].end);
  return dayRuns(days, same)
    .map((run) => `${runLabel(run, language)} ${run[0].open.map((range) => rangeText(range, language)).join(", ")}`)
    .join(" / ");
}

// The meeting the slots are for: "대면 30분, 역삼동 근처, 대중교통", "30 min, in person, …, by transit".
// A group join's picture as text, for a channel that cannot carry pictures
// (KakaoTalk): the week and every open time, a line for each run of days, then the one line that goes under
// the picture. The answer is given in the chat, so no web link is added. The
// earlier pictures of a range of several weeks carry only "1/2 · week".
export function groupSlotText(preview: SlotPreview, summary: string | null, language: ChannelLanguage) {
  const week = weekText(preview.weekStart, language);
  const open = hasOpenTime(preview)
    ? `${week}\n${openLines(preview, language)}`
    : language === "ko"
      ? `${week}: 비어 있는 시간이 없어요`
      : `${week}: no open time`;
  return summary && !/^\d+\/\d+ · /.test(summary) ? `${open}\n\n${summary}` : open;
}

// Every open range, one line for each run of days with the same ranges. The
// host confirms these times in words, so they are never shortened to a total.
function openLines(preview: SlotPreview, language: ChannelLanguage) {
  const sameRanges = (a: SlotPreviewDay, b: SlotPreviewDay) =>
    a.open.length === b.open.length && a.open.every((range, i) => range.start === b.open[i].start && range.end === b.open[i].end);
  return dayRuns(preview.days, sameRanges)
    .map((run) => `${runLabel(run, language)} ${run[0].open.map((range) => rangeText(range, language)).join(", ")}`)
    .join("\n");
}

function meetingDetails(preview: SlotPreview, language: ChannelLanguage) {
  const mode = MEETING_MODE_TEXTS[language][preview.meetingMode];
  const travel = preview.travelMode ? TRAVEL_MODE_TEXTS[language][preview.travelMode] : null;
  const parts =
    language === "ko"
      ? [`${mode} ${durationText(preview.durationMinutes, "ko")}`, preview.place, travel]
      : [durationText(preview.durationMinutes, "en"), mode.toLowerCase(), preview.place, travel?.toLowerCase()];
  return parts.filter(Boolean).join(", ");
}

// The model supplies the short recap before a slot image. When it recaps this
// combination of host answers, keep the wording about preferences and usual
// travel consistent rather than implying a rule for every meeting.
export function onboardingChangeSummary(summary: string, preview: SlotPreview, language: ChannelLanguage) {
  if (language === "ko" && preview.place && preview.meetingMode === "either" && preview.travelMode === "transit"
    && summary.includes(preview.place) && summary.includes("대면") && summary.includes("온라인") && summary.includes("대중교통")) {
    const place = !preview.place.endsWith("근처") && summary.includes(`${preview.place} 근처`) ? `${preview.place} 근처` : preview.place;
    return `${place}에서 대면 또는 온라인으로 만나는 걸 선호하시고, 주로 대중교통으로 이동하시는 것으로 기록했어요.`;
  }
  return summary;
}

function recommendedText(preview: SlotPreview, language: ChannelLanguage) {
  const slots = preview.recommended ?? [];
  if (!slots.length) return "";
  const reason = {
    en: { room_around: "room around it", another_day: "another day to choose from", available: "fits your meeting hours", coffee_chat_pattern: "you often have casual chats around this time", meeting_pattern: "you often meet around this time" },
    ko: { room_around: "앞뒤로 빈 시간이 남아요", another_day: "다른 날에도 선택지를 남겼어요", available: "이 시간에 미팅이 가능해요", coffee_chat_pattern: "이 시간대에 가벼운 대화를 자주 하셨어요", meeting_pattern: "이 시간대에 미팅을 자주 하셨어요" },
  }[language];
  return slots.map((slot, index) => {
    const day = preview.days.find(value => value.date === slot.date)!;
    return language === "ko"
      ? `${index + 1}. ${Number(slot.date.slice(5, 7))}/${Number(slot.date.slice(8))}(${weekdayShort(day.weekday, "ko")}) ${rangeText(slot, "ko")} — ${reason[slot.reason]}`
      : `${index + 1}. ${dayShort(day.weekday, "en")} ${Number(slot.date.slice(8))}, ${rangeText(slot, "en")} — ${reason[slot.reason]}`;
  }).join("\n");
}

// ---------------------------------------------------------------------------
// The weekly note check's list (calendar-note-review design 10 and 11). Titles
// are calendar text the host or someone else wrote, so each is one line in
// quotes, read as data.

export type WeeklyNoteVerdict = "note" | "event" | "unsure";

export type WeeklyListEntry = {
  readonly number: number;
  readonly title: string;
  readonly start: string;
  readonly allDay: boolean;
  readonly verdict: WeeklyNoteVerdict | null;
};

const TITLE_LIMIT = 60;

// Control characters and line or paragraph separators become spaces.
function oneLine(text: string) {
  return Array.from(text, (character) => {
    const code = character.codePointAt(0)!;
    return code < 0x20 || code === 0x7f || code === 0x2028 || code === 0x2029 ? " " : character;
  }).join("");
}

export function quotedTitle(title: string) {
  const line = oneLine(title)
    .replace(/["\u201c\u201d]/g, "'")
    .replace(/\s+/g, " ")
    .trim();
  return `"${(line.length > TITLE_LIMIT ? `${line.slice(0, TITLE_LIMIT - 1)}…` : line) || "?"}"`;
}

const WEEKDAY_OF_SHORT: Readonly<Record<string, Weekday>> = {
  Fri: "friday", Mon: "monday", Sat: "saturday", Sun: "sunday", Thu: "thursday", Tue: "tuesday", Wed: "wednesday",
};

// "11월 18일(수) 종일", "11월 17일(화) 19:00", "Wed Nov 18, all day".
export function noteWhenText(start: string, allDay: boolean, timeZone: string, language: ChannelLanguage) {
  const at = allDay ? new Date(`${start.slice(0, 10)}T00:00:00Z`) : new Date(start);
  if (Number.isNaN(at.getTime())) return start;
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      day: "numeric", hour: "2-digit", hourCycle: "h23", minute: "2-digit", month: "numeric", timeZone: allDay ? "UTC" : timeZone, weekday: "short",
    }).formatToParts(at).map((part) => [part.type, part.value]),
  );
  const weekday = WEEKDAY_OF_SHORT[parts.weekday ?? ""] ?? "monday";
  const month = Number(parts.month);
  const time = `${parts.hour}:${parts.minute}`;
  return language === "ko"
    ? `${month}월 ${parts.day}일(${dayShort(weekday, "ko")}) ${allDay ? "종일" : time}`
    : `${dayShort(weekday, "en")} ${MONTHS_EN[month - 1]} ${parts.day}, ${allDay ? "all day" : time}`;
}

function numbersText(numbers: readonly number[], language: ChannelLanguage) {
  return language === "ko" ? numbers.map((number) => `${number}번`).join(", ") : listEn(numbers.map(String));
}

const VERDICT_TEXTS: Texts<Readonly<Record<WeeklyNoteVerdict, string>>> = {
  en: { event: "looks like an event", note: "looks like a note", unsure: "not sure" },
  ko: { event: "일정으로 보여요", note: "메모로 보여요", unsure: "판단이 어려워요" },
};

function weeklyLines(entries: readonly WeeklyListEntry[], timeZone: string, language: ChannelLanguage) {
  return entries.map((entry) =>
    [`${entry.number}. ${quotedTitle(entry.title)}`, noteWhenText(entry.start, entry.allDay, timeZone, language), entry.verdict ? VERDICT_TEXTS[language][entry.verdict] : null]
      .filter(Boolean)
      .join(" · "),
  );
}

// The read-back before freeing by number (D8): "1번 "엄마 생일", 3번 "과제 마감"을 비울까요?".
export function noteReadBack(entries: readonly { readonly number: number; readonly title: string }[], language: ChannelLanguage) {
  if (language === "en") return `Free ${listEn(entries.map((entry) => `${entry.number} ${quotedTitle(entry.title)}`))}?`;
  const named = entries.map((entry) => `${entry.number}번 ${quotedTitle(entry.title)}`).join(", ");
  const last = entries.at(-1)?.title.trim() ?? "";
  return `${named}${finalConsonant(last) === 0 ? "를" : "을"} 비울까요?`;
}

// Other calendars named in the calendar step, quoted because Google Calendar
// names are other people's text: at most three, then how many more.
const CALENDAR_LIST_LIMIT = 3;

export function calendarListText(names: readonly string[], language: ChannelLanguage) {
  const shown = names.slice(0, CALENDAR_LIST_LIMIT).map(quotedTitle);
  const more = names.length - shown.length;
  if (language === "ko") return `${shown.join(", ")}${more > 0 ? ` 외 ${more}개` : ""}`;
  return listEn(more > 0 ? [...shown, `${more} more`] : shown);
}

function hoursQuestionEn(hours: HoursSuggestion) {
  const groups = hourGroups(hours, "en");
  const proposed = listEn(groups.map((group) => `${group.label} ${rangeText(group.range, "en")}`));
  if (hours.source === "starter_default") {
    return `Your recent and upcoming calendar is fairly quiet, so I started from ${proposed}. Shall I keep that as your meeting hours, or do you have other times in mind?`;
  }
  return `Your calendar suggests ${proposed} for meetings. Use these hours?`;
}

function hoursQuestionKo(hours: HoursSuggestion) {
  const groups = hourGroups(hours, "ko");
  const proposed = groups.map((group) => `${group.label} ${rangeText(group.range, "ko")}`).join(", ");
  if (hours.source === "starter_default") {
    return `캘린더에 일정이 많지 않아서 기본 시간인 ${eul(proposed)} 넣어봤어요. 미팅 가능 시간을 이대로 잡아둘까요, 아니면 원하시는 시간이 있으세요?`;
  }
  return `캘린더를 바탕으로 미팅 시간을 ${ro(proposed)} 제안해요. 이대로 할까요?`;
}

export function meetingHeatmap(times: AnalysisEvidence["preferredTimes"] | null | undefined, language: ChannelLanguage) {
  if (!times || times.sampleSize < 5 || times.cells.length === 0) return "";
  const weekdays: Weekday[] = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"];
  const bins = weekdays.map(weekday => [0, 1, 2].map(part =>
    times.cells.filter(cell => cell.weekday === weekday && (cell.hour < 12 ? 0 : cell.hour < 18 ? 1 : 2) === part)
      .reduce((total, cell) => total + cell.count, 0)));
  const maximum = Math.max(1, ...bins.flat());
  const shade = (count: number) => count === 0 ? "·" : count / maximum < 0.34 ? "░" : count / maximum < 0.67 ? "▒" : "▓";
  const heading = language === "ko" ? "캘린더 미팅 분포  오전 오후 저녁" : "Calendar meeting pattern  AM PM Eve";
  return `${heading}\n${weekdays.map((weekday, index) => `${weekdayShort(weekday, language)}  ${bins[index]!.map(shade).join("   ")}`).join("\n")}\n${language === "ko" ? "진할수록 미팅이 많았어요." : "Darker means more meetings."}`;
}

const hasOpenTime = (preview: SlotPreview) => preview.days.some((day) => day.open.length > 0);

// The reply to a message that tried to link but whose code did not read (#587):
// what a code looks like, and how to send it again without typing it.
const mistypedEn = (tail: string) =>
  `That link code didn't come through right. A code is FMAT- and 10 letters and digits. Open findmeatime.com/app and send the whole prepared message again without changing it.${tail}`;
const mistypedKo = (tail: string) =>
  `연동 코드를 제대로 읽지 못했어요. 코드는 FMAT- 뒤에 영문과 숫자 10자예요. findmeatime.com/app 에서 준비된 메시지를 고치지 말고 그대로 다시 보내 주세요.${tail}`;

export const CHANNEL_REPLIES = {
  en: {
    help: (origin: string) =>
      [
        "I'm Thyme. Tell me what you need in your own words, for example:",
        '"What requests do I have?"',
        '"Show me the proposal" or "book it"',
        '"Decline it" or "make it 30 minutes"',
        '"Decline it; Dec 3 and 5 don\'t work either"',
        '"Let\'s go back to my settings"',
        `To unlink this conversation, open ${origin}/app.`,
      ].join("\n"),
    stop: {
      imessage: "Unlinked. You won't get iMessages from Find Me a Time.",
      kakaotalk: "Unlinked. You won't get KakaoTalk messages from Find Me a Time.",
      sms: "Find Me a Time: Unlinked. You won't get texts from Find Me a Time. To link again, sign in at findmeatime.com/app.",
      whatsapp: "Unlinked. You won't get WhatsApp messages from Find Me a Time.",
    } satisfies Record<StoredChannel, string>,
    guestStop: {
      imessage: "Stopped. You won't get request updates from Find Me a Time on this channel. To start again, open the booking link from your request email and connect this messenger again.",
      kakaotalk: "Stopped. You won't get request updates from Find Me a Time in KakaoTalk. Updates keep coming by email, and the booking link in it still works.",
      sms: "Find Me a Time: Stopped. You won't get request updates by text. To start again, open the booking link from your request email.",
      whatsapp: "Stopped. You won't get request updates from Find Me a Time on this channel. To start again, open the booking link from your request email and connect this messenger again.",
    } satisfies Record<StoredChannel, string>,
    request: (ref: string, name: string, purpose: string | null) => `Request ${ref} from ${name}${purpose ? `: ${purpose}` : ""}.`,
    proposal: (_version: number, time: string, minutes: number, place: string) => `When: ${time}\nLength: ${minutes} minutes\nWhere: ${place}.`,
    proposalTimes: (_version: number, count: number, minutes: number) => `Times to choose from\n${count} times work for the guest · ${minutes} minutes each. Choose one.`,
    proposalTime: (option: number, time: string, place: string) => `${option}. ${time}\n   ${place}.`,
    online: "online",
    inPerson: (location: string | null) => `in person${location ? ` at ${location}` : ""}`,
    status: (state: string) => `Status: ${state}.`,
    decideInWords: "To approve or decline, name this request or its requester.",
    decideTimeInWords: "To book one, name its number and this request or its requester.",
    decidePrompt: (ref: string) => `Decide on request ${ref}?`,
    buttons: { approve: "Approve", confirm: "Confirm settings", decline: "Decline", details: "Show details" },
    approveTime: (option: number) => `Book time ${option}`,
    savePrompt: "Save these settings?",
    // An undirected "yes" answers only the pending question, so the notice
    // says how to decide this request by message (account-assistant-session).
    // Words, not a command (channel-actions-in-words D3): a decision word alone
    // decides the one request waiting (bare-approve-decline).
    decideByRef: (ref: string) => `To decide by message, just say "approve" or "decline". If another request is waiting too, add its ref ${ref} or the requester's name.`,
    decideTimeByRef: (ref: string) => `To choose by message, say "book time 2 for ${ref}", or "decline ${ref}".`,
    selectedSetup: "We're now talking about your setup.",
    onboarding: {
      // The primary calendar the service saved, and once, the other calendars
      // it could also check (issue #361); no answer keeps the primary only.
      rolesDefault: (calendar: string, others: readonly string[] = []) =>
        withSetupStep(
          "en",
          "calendar",
          `Checking ${calendar} for busy times; bookings go there too. ${
            others.length
              ? `Also check ${calendarListText(others, "en")} for busy times? No reply keeps only ${calendar}.`
              : "Tell me if another calendar should count too."
          }\n\n${PERMISSION_REASONS.en.calendarRoles}`,
          others.length ? "❓" : "🔔",
        ),
      rolesNeeded: withSetupStep("en", "calendar", `Which calendars should I check for busy times, and which one should bookings go into? Just tell me their names.\n${PERMISSION_REASONS.en.calendarRoles}`),
      hoursQuestion: (hours: HoursSuggestion, pattern?: AnalysisEvidence["preferredTimes"] | null) =>
        withSetupStep("en", "hours", [meetingHeatmap(pattern, "en"), hoursQuestionEn(hours)].filter(Boolean).join("\n\n")),
      // The note review link (calendar-note-review design 8), between the place
      // answer and the slot image.
      noteReviewLink: (count: number, url: string) =>
        `❓ ${count === 1 ? "One entry looks" : `${count} entries look`} like just a note. Check which can be free:\n${url}\n\n${PERMISSION_REASONS.en.noteReview}`,
      // Under the image sent after a day without the review (design 8).
      noteReviewLater: (url: string) => `🔔 Entries that look like notes are still busy. You can review them later:\n${url}`,
      slotSummary: (preview: SlotPreview) =>
        hasOpenTime(preview)
          ? `${preview.saved || preview.informational ? "🔔" : "❓"} ${preview.week === "this_week" ? "This week's" : "Next week's"} open times · ${weekText(preview.weekStart, "en")}\n${preview.fallbackFromThisWeek ? "Fewer than three meeting times remain this week, so I checked next week.\n" : ""}${openSummary(preview, "en")}\n${meetingDetails(preview, "en")}\n\nMy suggestions from your open calendar time:\n${recommendedText(preview, "en")}\nThe shaded ranges are all available; the numbered times are my picks.\n\n${preview.saved ? "Guests can book available times now." : preview.informational ? "Preview only." : "Open these settings for booking?"}`
          : `❓ ${preview.week === "this_week" ? "This week" : "Next week"} · ${weekText(preview.weekStart, "en")}\nNo open times with these settings.\n${meetingDetails(preview, "en")}\n\nChange your meeting hours?`,
    },
    notes: {
      weeklyList: (entries: readonly WeeklyListEntry[], total: number, timeZone: string, url: string) =>
        [
          `${total === 1 ? "One calendar entry" : `${total} calendar entries`} to check this week. If any is just a note that can be free, tell me its number (for example "free 1 and 3"); if one is a real event, say so ("2 is a real event").`,
          ...weeklyLines(entries, timeZone, "en"),
          total > entries.length ? `${total - entries.length} more on the page: ${url}` : `See them on a week: ${url}`,
        ].join("\n"),
      noList: (url: string) => `There is no list to answer right now. You can check your entries here: ${url}`,
      staleList: (url: string) => `That list is no longer the current one, so nothing changed. Answer with the numbers of the latest list, or check them here: ${url}`,
      outsideList: (numbers: readonly number[], count: number) =>
        `${listEn(numbers.map(String))} ${numbers.length === 1 ? "is" : "are"} not on the list, so nothing changed. Choose from 1 to ${count}.`,
      changed: (numbers: readonly number[], url: string) =>
        `${listEn(numbers.map(String))} changed after the list was sent, so nothing changed. Check ${numbers.length === 1 ? "it" : "them"} here: ${url}`,
      alreadyAnswered: (numbers: readonly number[]) => `You already answered ${listEn(numbers.map(String))}.`,
      calendarUnavailable: (url: string) => `I couldn't read Google Calendar just now, so nothing changed. Tell me again in a moment, or check here: ${url}`,
    },
    nextStep: {
      analyzing: "I'm looking at your calendars; I'll have suggestions shortly.",
      choose_calendars: "Choose which calendars to check and where bookings go. Tell me here, or open the link below.",
      confirm_settings: "Your settings are ready to review. Ask me to go through them.",
      connect_calendar: `Connect Google Calendar first; that happens in the browser. ${PERMISSION_REASONS.en.googleSignIn}`,
      ready: "You're set up. Ask me about your settings or requests, or tell me what to change.",
      review_suggestions: "Let's go through your suggested settings. Tell me what you prefer.",
    } as Readonly<Record<string, string>>,
    openRequests: "Your open requests:",
    requestLine: (ref: string, name: string, state: string) => `${ref}: ${name}, ${state}`,
    whichRequest: "Tell me which one you'd like to talk about.",
    noOpenRequests: "You have no open requests.",
    ambiguousRef: (origin: string) => `That reference matches more than one request. Open ${origin}/app.`,
    unknownRef: (origin: string) => `I don't recognize that reference. Ask me which requests you have, or open ${origin}/app.`,
    requestGoneHere: "That request isn't available any more. Ask me which requests you have.",
    openToSetUp: (origin: string) => `Open ${origin}/app to set up.`,
    closedNothingChanged: (state: string) => `This request is ${state}; nothing changed.`,
    proposalChanged: "This proposal has changed.",
    notCurrent: (current: string) => `That proposal is no longer current; the current one is ${current}. Ask me to show it.`,
    noProposal: "There's no proposal to decide yet.",
    chooseTime: (count: number) => `The guest can make any of ${count} times. Tell me which one to book, such as "book time 2", or tap its button.`,
    timeUnavailable: "That time is no longer free on your calendar, so nothing was approved. Book another of the times, or decline.",
    approved: "Approved. I'm adding it to your calendar and will tell you when it's confirmed.",
    alreadyApproved: "That proposal is already approved; the booking is under way.",
    declined: "Declined. The requester will be told; nothing was booked.",
    declinedWithDates: (count: number) =>
      `Declined. The requester will be told; nothing was booked. If they write again, their next request leaves out ${count === 1 ? "the other date" : `the ${count} other dates`} you named, without saying why.`,
    cannotDecide: (current: string | null) =>
      current
        ? `That proposal can't be decided now; it may have changed or still need the requester's agreement. Ask me to show the current one (${current}).`
        : "That proposal can't be decided now. Ask me to show the current one.",
    requestClosed: "This request is closed; nothing changed.",
    bookingUnderWay: "A booking for this request is under way; check it in the app.",
    couldNotHere: (origin: string) => `I couldn't do that here. Open ${origin}/app to continue.`,
    noChanges: "There are no suggested changes for this request. Tell me what you'd like to change.",
    suggestedChanges: (ref: string, parts: string) => `Suggested changes ${ref}: ${parts}.`,
    shareOrDrop: "Tell me to send them to the requester, or to drop them.",
    chooseRequestFirst: "Tell me which request you mean first.",
    notCurrentChanges: (current: string) => `Those aren't the current suggestions; the current ones are ${current}. Ask me to show them.`,
    noChangesToAct: "There are no suggested changes to act on.",
    shared: "Shared. I'll check the new time and send it to the requester for agreement.",
    dropped: "Dropped those suggestions; nothing was shared.",
    change: {
      start: (at: string) => `start ${at}`,
      minutes: (n: number) => `${n} minutes`,
      online: "online",
      inPerson: "in person",
      at: (place: string) => `at ${place}`,
      googleMeet: "a Google Meet link",
      requesterLink: "a meeting link the requester gave",
    },
    reviewNotCurrent: (current: string) => `That review is no longer current; the current one is ${current}. Ask me to show it.`,
    calendarUnreadable: (origin: string) => `Google Calendar couldn't be read. Reconnect it at ${origin}/app, then try again.`,
    saved: (link: string) => `Saved. Your booking link is ${link}`,
    // The first save ends setup (issue #368): said plainly, with the link.
    setupDone: (link: string, groupGuideUrl?: string | null) => `✅ Setup is done.\n\nBooking link: ${link}\nShare this link with people you want to meet.${groupGuideUrl ? `\nFor a group meeting, see how to invite Thyme: ${groupGuideUrl}` : ""}`,
    destinationGone: (origin: string) => `Bookings can't be added to that calendar any more. Choose another at ${origin}/app.`,
    settingsMoved: "Your settings changed meanwhile. Ask me to show the current ones.",
    couldNotSave: (origin: string) => `I couldn't save that here. Open ${origin}/app.`,
    settingsHeader: "Your settings for review:",
    calendarsChecked: (names: string) => `Calendars checked: ${names}`,
    bookingsGoTo: (name: string) => `Bookings go to: ${name}`,
    starterDefault: " (starter default)",
    suggested: " (suggested)",
    stillNeeded: (what: string, origin: string) => `Still needed: ${what}. Answer here, or open ${origin}/app.`,
    yourCalendars: "your calendars",
    saveInWords: "If these look right, tell me to save them.",
    reviewTooLong: (origin: string) => `Your settings review is too long for a message. Review and confirm it at ${origin}/app.`,
    minutes: (n: number) => `${n} minutes`,
    perWeek: (n: number) => `${n} a week`,
    none: "none",
    decidePerMeeting: "decide per meeting",
    groupTrips: (on: boolean) => (on ? "on: far meetings go first on days you're already out that way" : "off"),
    tooLong: "That message is too long for Thyme. Please send a shorter one.",
    requestGone: "That request isn't available any more, so this went to your setup conversation. Tell me which request you'd like to talk about.",
    unlinked: {
      imessage: "This number isn't linked to a Find Me a Time host. Sign in at findmeatime.com/app and choose Connect iMessage.",
      kakaotalk: "This KakaoTalk chat isn't linked to Find Me a Time. To book with someone, open their link and choose Start in KakaoTalk. Hosts sign in at findmeatime.com/app and choose Use KakaoTalk instead.",
      sms: "Find Me a Time: This number isn't linked to a host. Sign in at findmeatime.com/app and choose Connect SMS. Reply STOP to opt out.",
      whatsapp: "This number isn't linked to a Find Me a Time host. Sign in at findmeatime.com/app and choose Connect WhatsApp.",
    } satisfies Record<StoredChannel, string>,
    // A message that tried to link but whose code did not read (#587).
    codeMistyped: {
      imessage: mistypedEn(""),
      kakaotalk: mistypedEn(""),
      sms: `Find Me a Time: ${mistypedEn(" Reply STOP to opt out.")}`,
      whatsapp: mistypedEn(""),
    } satisfies Record<StoredChannel, string>,
    textOnly: "I can read text messages only.",
    // KakaoTalk carries no image (host-kakaotalk-channel, Q5): the open times
    // and the schedule are a link to the same view on /app instead.
    kakaotalkSlotReview: (url: string) => `KakaoTalk can't show the picture, so check the open times and confirm them on the web: ${url}`,
    kakaotalkSchedule: (url: string) => `KakaoTalk can't show the picture of your schedule. See it on the web: ${url}`,
    // SMS carries no picture (sms-channel design 4): the open times are a link to /app.
    smsSlotReview: (url: string) => `Texts can't show the picture, so check the open times and confirm them on the web: ${url}`,
    guestClosed: "This request is closed, so messages here no longer reach Thyme.",
    guestSwitched: (host: string) => `Now talking about your request with ${host}.`,
    yourHost: "your host",
    hostSelected: "Now talking about your own Find Me a Time account as a host.",
    picker: (guests: readonly { readonly name: string; readonly ref: string }[], host: boolean) =>
      [
        "Which conversation is this message for?",
        ...guests.map((guest) => `- your request with ${guest.name} (${guest.ref})`),
        ...(host ? ["- your own account as a host"] : []),
        "Tell me which one, for example by the person's name, or say \"I'm the host\".",
      ].join("\n"),
    readyForApproval: "❓ Your approval is needed",
    followsDecline: (ref: string) => `It follows your decline of request ${ref}.`,
    followsExpired: (ref: string) => `It follows request ${ref}, which expired.`,
    followsWithdrawal: (ref: string) => `It follows request ${ref}, which the guest withdrew.`,
    newRequest: (summary: string) => `❓ New request\n${summary}\n\nTell me if you'd like to talk about it here.`,
    booked: (name: string, when: string) => `✅ Booked with ${name}\n${when}\nIt's on your calendar.`,
    bookingFailed: (ref: string, when: string, link: string) => `⚠️ Booking not confirmed\nRequest ${ref} · ${when}\n\nCheck it in Find Me a Time: ${link}`,
    bookingSlow: (ref: string, when: string, link: string) => `🔔 Booking is still being confirmed\nRequest ${ref} · ${when}\n\nCheck it in Find Me a Time: ${link}`,
    bookingCancelled: (name: string, when: string) => `🔔 ${name} cancelled your meeting\n${when}\nIt's being removed from your calendar.`,
    bookingEventLeft: (ref: string, when: string, link: string) =>
      `⚠️ Calendar action needed\nRequest ${ref} · ${when}\nThe meeting is cancelled, but its event couldn't be removed from Google Calendar.\n\nPlease delete it there yourself: ${link}`,
  },
  ko: {
    help: (origin: string) =>
      [
        "Thyme이에요. 필요한 것을 편하게 말씀해 주세요. 예를 들면:",
        "\"들어온 요청 있어?\"",
        "\"제안 보여 줘\" 또는 \"예약해 줘\"",
        "\"거절해 줘\" 또는 \"30분으로 바꿔 줘\"",
        "\"거절해 줘, 12월 3일하고 5일도 안 돼\"",
        "\"설정 얘기로 돌아가자\"",
        `이 대화의 연결을 끊으려면 ${origin}/app 을 열어 주세요.`,
      ].join("\n"),
    stop: {
      imessage: "연결을 끊었어요. 이제 Find Me a Time의 iMessage를 받지 않아요.",
      kakaotalk: "연결을 끊었어요. 이제 Find Me a Time의 KakaoTalk 메시지를 받지 않아요.",
      sms: "Find Me a Time: 연결을 끊었어요. 이제 Find Me a Time의 문자를 받지 않아요. 다시 연결하려면 findmeatime.com/app 에 로그인해 주세요.",
      whatsapp: "연결을 끊었어요. 이제 Find Me a Time의 WhatsApp 메시지를 받지 않아요.",
    } satisfies Record<StoredChannel, string>,
    guestStop: {
      imessage: "중단했어요. 이 채널로는 Find Me a Time의 요청 업데이트를 더 이상 보내지 않아요. 다시 받으려면 요청 이메일의 예약 링크를 열어 이 메신저를 다시 연결해 주세요.",
      kakaotalk: "중단했어요. 이제 카카오톡으로는 Find Me a Time의 요청 업데이트를 보내지 않아요. 업데이트는 이메일로 계속 가고, 이메일의 예약 링크도 그대로 쓸 수 있어요.",
      sms: "Find Me a Time: 중단했어요. 이제 요청 업데이트를 문자로 보내지 않아요. 다시 받으려면 요청 이메일의 예약 링크를 열어 주세요.",
      whatsapp: "중단했어요. 이 채널로는 Find Me a Time의 요청 업데이트를 더 이상 보내지 않아요. 다시 받으려면 요청 이메일의 예약 링크를 열어 이 메신저를 다시 연결해 주세요.",
    } satisfies Record<StoredChannel, string>,
    request: (ref: string, name: string, purpose: string | null) => `${name}님의 요청 ${ref}${purpose ? `: ${purpose}` : ""}`,
    proposal: (_version: number, time: string, minutes: number, place: string) => `시간: ${time}\n길이: ${minutes}분\n장소: ${place}`,
    proposalTimes: (_version: number, count: number, minutes: number) => `고를 수 있는 시간\n게스트는 아래 ${count}개 시간 모두 가능해요 · 각 ${minutes}분. 하나를 골라 주세요.`,
    proposalTime: (option: number, time: string, place: string) => `${option}. ${time}\n   ${place}`,
    online: "온라인",
    inPerson: (location: string | null) => (location ? `대면 (${location})` : "대면"),
    status: (state: string) => `상태: ${state}`,
    decideInWords: "승인하거나 거절하려면 요청 번호나 상대방 이름을 함께 말해 주세요.",
    decideTimeInWords: "하나를 고르려면 시간 번호와 요청 번호나 상대방 이름을 함께 말해 주세요.",
    decidePrompt: (ref: string) => `요청 ${ref}을 결정할까요?`,
    buttons: { approve: "승인", confirm: "설정 저장", decline: "거절", details: "자세히 보기" },
    approveTime: (option: number) => `${option}번 시간 예약`,
    savePrompt: "이 설정을 저장할까요?",
    decideByRef: (ref: string) => `메시지로 "승인" 또는 "거절"이라고만 말씀해 주세요. 다른 요청도 기다리고 있으면 요청 번호 ${ref}나 상대방 이름을 함께 말해 주세요.`,
    decideTimeByRef: (ref: string) => `시간을 고르려면 "${ref} 2번 시간 예약"처럼 말해 주세요. 거절하려면 "${ref} 거절"이라고 말해 주세요.`,
    selectedSetup: "이제 설정에 대해 이야기해요.",
    onboarding: {
      rolesDefault: (calendar: string, others: readonly string[] = []) =>
        withSetupStep(
          "ko",
          "calendar",
          `${calendar}에서 바쁜 시간을 확인하고 예약도 여기에 넣을게요. ${
            others.length
              ? `${calendarListText(others, "ko")}도 바쁜 시간 확인에 쓸까요? 답하지 않으면 ${calendar}만 확인해요.`
              : "다른 캘린더도 확인해야 하면 말씀해 주세요."
          }\n\n${PERMISSION_REASONS.ko.calendarRoles}`,
          others.length ? "❓" : "🔔",
        ),
      rolesNeeded: withSetupStep("ko", "calendar", `어떤 캘린더로 일정을 확인하고, 예약은 어느 캘린더에 넣을까요? 캘린더 이름으로 말씀해 주세요.\n${PERMISSION_REASONS.ko.calendarRoles}`),
      hoursQuestion: (hours: HoursSuggestion, pattern?: AnalysisEvidence["preferredTimes"] | null) =>
        withSetupStep("ko", "hours", [meetingHeatmap(pattern, "ko"), hoursQuestionKo(hours)].filter(Boolean).join("\n\n")),
      noteReviewLink: (count: number, url: string) =>
        `❓ 메모처럼 보이는 기록 ${count}개가 있어요. 일정이 아닌 단순 메모가 있다면 골라 주세요:\n${url}\n\n${PERMISSION_REASONS.ko.noteReview}`,
      noteReviewLater: (url: string) => `🔔 메모처럼 보이는 기록도 일정으로 두고, 그 시간에 일정을 잡지 않을게요. 나중에 여기서 확인할 수 있어요:\n${url}`,
      slotSummary: (preview: SlotPreview) =>
        hasOpenTime(preview)
          ? `${preview.saved || preview.informational ? "🔔" : "❓"} ${preview.week === "this_week" ? "이번 주" : "다음 주"} 예약 가능한 시간 · ${weekText(preview.weekStart, "ko")}\n${preview.fallbackFromThisWeek ? "이번 주엔 미팅 가능한 시간이 충분하지 않아 다음 주를 살펴봤어요.\n" : ""}${openSummary(preview, "ko")}\n${meetingDetails(preview, "ko")}\n\n캘린더의 빈 시간을 바탕으로 고른 추천이에요:\n${recommendedText(preview, "ko")}\n이미지에서 옅게 표시한 곳은 모두 가능한 시간이고, 번호를 붙인 곳이 추천이에요.\n\n${preview.saved ? "지금 게스트가 가능한 시간으로 예약할 수 있어요." : preview.informational ? "이번 주 미리보기예요." : "이 설정으로 예약을 열까요?"}`
          : `❓ ${preview.week === "this_week" ? "이번 주" : "다음 주"} · ${weekText(preview.weekStart, "ko")}\n이 설정으로 비어 있는 시간이 없어요.\n${meetingDetails(preview, "ko")}\n\n미팅 가능 시간을 바꿔볼까요?`,
    },
    notes: {
      weeklyList: (entries: readonly WeeklyListEntry[], total: number, timeZone: string, url: string) =>
        [
          `이번 주 확인할 일정이 ${total}개 있어요. 메모라서 비워도 되는 일정은 번호로 알려주세요(예: "1, 3번 비워줘"). 진짜 일정이면 그렇다고 말씀해 주세요(예: "2번은 일정이야").`,
          ...weeklyLines(entries, timeZone, "ko"),
          total > entries.length ? `외 ${total - entries.length}개는 링크에서 확인해주세요: ${url}` : `한 주로 펼쳐 보려면: ${url}`,
        ].join("\n"),
      noList: (url: string) => `지금 답하실 목록이 없어요. 일정은 여기서 확인할 수 있어요: ${url}`,
      staleList: (url: string) => `그 목록은 지난 목록이라 바꾼 건 없어요. 최신 목록의 번호로 알려주시거나 여기서 확인해주세요: ${url}`,
      outsideList: (numbers: readonly number[], count: number) => `${numbersText(numbers, "ko")}은 목록에 없어서 바꾼 건 없어요. 1번부터 ${count}번 중에서 알려주세요.`,
      changed: (numbers: readonly number[], url: string) => `${numbersText(numbers, "ko")}은 목록을 보낸 뒤 바뀌어서 바꾸지 않았어요. 여기서 다시 확인해주세요: ${url}`,
      alreadyAnswered: (numbers: readonly number[]) => `${numbersText(numbers, "ko")}은 이미 답하셨어요.`,
      calendarUnavailable: (url: string) => `지금 Google 캘린더를 읽지 못해서 바꾼 건 없어요. 잠시 후 다시 말씀하시거나 여기서 확인해주세요: ${url}`,
    },
    nextStep: {
      analyzing: "캘린더를 살펴보고 있어요. 곧 제안을 드릴게요.",
      choose_calendars: "확인할 캘린더와 예약을 넣을 캘린더를 골라 주세요. 여기서 말씀하시거나 아래 링크를 열어 주세요.",
      confirm_settings: "설정을 검토할 준비가 됐어요. 함께 살펴보자고 말씀해 주세요.",
      connect_calendar: `먼저 Google Calendar를 연결해 주세요. 연결은 브라우저에서 해요. ${PERMISSION_REASONS.ko.googleSignIn}`,
      ready: "설정이 끝났어요. 설정이나 요청에 대해 물어보시거나 바꿀 내용을 말씀해 주세요.",
      review_suggestions: "제안된 설정을 함께 살펴봐요. 원하시는 내용을 말씀해 주세요.",
    } as Readonly<Record<string, string>>,
    openRequests: "진행 중인 요청:",
    requestLine: (ref: string, name: string, state: string) => `${ref}: ${name}님, ${state}`,
    whichRequest: "어떤 요청에 대해 이야기할지 말씀해 주세요.",
    noOpenRequests: "진행 중인 요청이 없어요.",
    ambiguousRef: (origin: string) => `그 참조 번호에 해당하는 요청이 여러 개예요. ${origin}/app 을 열어 주세요.`,
    unknownRef: (origin: string) => `그 참조 번호를 찾지 못했어요. 어떤 요청이 있는지 물어보시거나 ${origin}/app 을 열어 주세요.`,
    requestGoneHere: "그 요청은 더 이상 볼 수 없어요. 어떤 요청이 있는지 물어봐 주세요.",
    openToSetUp: (origin: string) => `설정하려면 ${origin}/app 을 열어 주세요.`,
    closedNothingChanged: (state: string) => `이 요청은 ${state} 상태라 바뀐 것이 없어요.`,
    proposalChanged: "제안이 바뀌었어요.",
    notCurrent: (current: string) => `그 제안은 더 이상 현재 제안이 아니에요. 현재 제안은 ${current}이에요. 보여 달라고 말씀해 주세요.`,
    noProposal: "아직 결정할 제안이 없어요.",
    chooseTime: (count: number) => `게스트는 ${count}개 시간 모두 가능해요. "2번 시간으로 예약해 줘"처럼 예약할 시간을 말씀해 주시거나 버튼을 눌러 주세요.`,
    timeUnavailable: "그 시간은 이제 캘린더가 비어 있지 않아 승인하지 않았어요. 다른 시간을 예약하거나 거절해 주세요.",
    approved: "승인했어요. 캘린더에 추가하고 있고, 확정되면 알려 드릴게요.",
    alreadyApproved: "이미 승인한 제안이에요. 예약이 진행 중이에요.",
    declined: "거절했어요. 요청자에게 알려지고, 예약된 것은 없어요.",
    declinedWithDates: (count: number) =>
      `거절했어요. 요청자에게 알려지고, 예약된 것은 없어요. 요청자가 다시 연락하면 다음 요청에서는 말씀하신 다른 날짜 ${count}개를 이유 없이 빼고 찾아요.`,
    cannotDecide: (current: string | null) =>
      current
        ? `지금은 그 제안을 결정할 수 없어요. 바뀌었거나 아직 요청자의 동의가 필요할 수 있어요. 현재 제안(${current})을 보여 달라고 말씀해 주세요.`
        : "지금은 그 제안을 결정할 수 없어요. 현재 제안을 보여 달라고 말씀해 주세요.",
    requestClosed: "이 요청은 종료되어 바뀐 것이 없어요.",
    bookingUnderWay: "이 요청의 예약이 진행 중이에요. 앱에서 확인해 주세요.",
    couldNotHere: (origin: string) => `여기서는 처리하지 못했어요. ${origin}/app 에서 이어서 해 주세요.`,
    noChanges: "이 요청에 제안된 변경 사항이 없어요. 바꾸고 싶은 내용을 말씀해 주세요.",
    suggestedChanges: (ref: string, parts: string) => `제안된 변경 사항 ${ref}: ${parts}`,
    shareOrDrop: "요청자에게 보내 달라고 하시거나, 취소해 달라고 말씀해 주세요.",
    chooseRequestFirst: "먼저 어떤 요청인지 말씀해 주세요.",
    notCurrentChanges: (current: string) => `현재 변경 제안이 아니에요. 현재 제안은 ${current}이에요. 보여 달라고 말씀해 주세요.`,
    noChangesToAct: "처리할 변경 제안이 없어요.",
    shared: "보냈어요. 새 시간을 확인한 뒤 요청자에게 동의를 받으려고 보낼게요.",
    dropped: "변경 제안을 취소했어요. 공유된 것은 없어요.",
    change: {
      start: (at: string) => `시작 ${at}`,
      minutes: (n: number) => `${n}분`,
      online: "온라인",
      inPerson: "대면",
      at: (place: string) => `장소 ${place}`,
      googleMeet: "Google Meet 링크",
      requesterLink: "요청자가 준 미팅 링크",
    },
    reviewNotCurrent: (current: string) => `그 검토는 더 이상 현재 검토가 아니에요. 현재 검토는 ${current}이에요. 보여 달라고 말씀해 주세요.`,
    calendarUnreadable: (origin: string) => `Google Calendar를 읽지 못했어요. ${origin}/app 에서 다시 연결한 뒤 다시 시도해 주세요.`,
    saved: (link: string) => `저장했어요. 예약 링크는 ${link} 이에요.`,
    setupDone: (link: string, groupGuideUrl?: string | null) => `✅ 설정이 끝났어요.\n\n예약 링크: ${link}\n이 링크를 공유해 미팅 일정을 잡아보세요.${groupGuideUrl ? `\n단체 미팅을 잡고 싶다면 초대 방법을 확인해 주세요: ${groupGuideUrl}` : ""}`,
    destinationGone: (origin: string) => `그 캘린더에는 더 이상 예약을 추가할 수 없어요. ${origin}/app 에서 다른 캘린더를 골라 주세요.`,
    settingsMoved: "그사이 설정이 바뀌었어요. 현재 설정을 보여 달라고 말씀해 주세요.",
    couldNotSave: (origin: string) => `여기서는 저장하지 못했어요. ${origin}/app 을 열어 주세요.`,
    settingsHeader: "검토할 설정:",
    calendarsChecked: (names: string) => `확인하는 캘린더: ${names}`,
    bookingsGoTo: (name: string) => `예약을 넣을 캘린더: ${name}`,
    starterDefault: " (기본값)",
    suggested: " (제안)",
    stillNeeded: (what: string, origin: string) => `아직 필요한 것: ${what}. 여기서 답하시거나 ${origin}/app 을 열어 주세요.`,
    yourCalendars: "캘린더 선택",
    saveInWords: "맞으면 저장해 달라고 말씀해 주세요.",
    reviewTooLong: (origin: string) => `설정 검토 내용이 메시지로 보내기에 너무 길어요. ${origin}/app 에서 검토하고 저장해 주세요.`,
    minutes: (n: number) => `${n}분`,
    perWeek: (n: number) => `주 ${n}회`,
    none: "없음",
    decidePerMeeting: "미팅마다 정하기",
    groupTrips: (on: boolean) => (on ? "켜짐: 먼 미팅은 이미 그쪽에 가는 날을 먼저 제안" : "꺼짐"),
    tooLong: "메시지가 너무 길어서 Thyme에게 보낼 수 없어요. 더 짧게 보내 주세요.",
    requestGone: "그 요청은 더 이상 볼 수 없어서 이 메시지는 설정 대화로 보냈어요. 어떤 요청에 대해 이야기할지 말씀해 주세요.",
    unlinked: {
      imessage: "이 번호는 Find Me a Time 호스트와 연결되어 있지 않아요. findmeatime.com/app 에 로그인한 뒤 Connect iMessage를 선택해 주세요.",
      kakaotalk: "이 카카오톡 채팅은 Find Me a Time과 연결되어 있지 않아요. 미팅을 잡으려면 상대가 보낸 링크를 열고 카카오톡으로 시작하기를 눌러 주세요. 호스트는 findmeatime.com/app 에 로그인한 뒤 Use KakaoTalk instead를 선택해 주세요.",
      sms: "Find Me a Time: 이 번호는 호스트와 연결되어 있지 않아요. findmeatime.com/app 에 로그인한 뒤 Connect SMS를 선택해 주세요. 수신을 원하지 않으면 STOP을 보내 주세요.",
      whatsapp: "이 번호는 Find Me a Time 호스트와 연결되어 있지 않아요. findmeatime.com/app 에 로그인한 뒤 Connect WhatsApp을 선택해 주세요.",
    } satisfies Record<StoredChannel, string>,
    codeMistyped: {
      imessage: mistypedKo(""),
      kakaotalk: mistypedKo(""),
      sms: `Find Me a Time: ${mistypedKo(" 수신을 원하지 않으면 STOP을 보내 주세요.")}`,
      whatsapp: mistypedKo(""),
    } satisfies Record<StoredChannel, string>,
    textOnly: "텍스트 메시지만 읽을 수 있어요.",
    kakaotalkSlotReview: (url: string) => `카카오톡에서는 사진을 보여드릴 수 없어서, 열 시간은 웹에서 확인하고 확정해 주세요: ${url}`,
    kakaotalkSchedule: (url: string) => `카카오톡에서는 일정 사진을 보여드릴 수 없어요. 웹에서 확인해 주세요: ${url}`,
    smsSlotReview: (url: string) => `문자로는 사진을 보여드릴 수 없어서, 열 시간은 웹에서 확인하고 확정해 주세요: ${url}`,
    guestClosed: "이 요청은 종료되어 이제 여기 메시지는 Thyme에게 전달되지 않아요.",
    guestSwitched: (host: string) => `이제 ${host}님과의 요청에 대해 이야기해요.`,
    yourHost: "상대 호스트",
    hostSelected: "이제 호스트로서 내 Find Me a Time 계정에 대해 이야기해요.",
    picker: (guests: readonly { readonly name: string; readonly ref: string }[], host: boolean) =>
      [
        "어느 대화에 보내는 메시지인가요?",
        ...guests.map((guest) => `- ${guest.name}님과의 예약 요청 (${guest.ref})`),
        ...(host ? ["- 호스트로서 내 계정"] : []),
        "상대방 이름으로 말씀하시거나, \"호스트예요\"라고 말씀해 주세요.",
      ].join("\n"),
    readyForApproval: "❓ 승인이 필요해요",
    followsDecline: (ref: string) => `거절하신 요청 ${ref}에 이어진 요청이에요.`,
    followsExpired: (ref: string) => `만료된 요청 ${ref}에 이어진 요청이에요.`,
    followsWithdrawal: (ref: string) => `게스트가 철회한 요청 ${ref}에 이어진 요청이에요.`,
    newRequest: (summary: string) => `❓ 새 요청\n${summary}\n\n여기서 이야기하고 싶으시면 말씀해 주세요.`,
    booked: (name: string, when: string) => `✅ ${name}님과 예약됐어요\n${when}\n캘린더에 들어가 있어요.`,
    bookingFailed: (ref: string, when: string, link: string) => `⚠️ 예약이 확정되지 않았어요\n요청 ${ref} · ${when}\n\nFind Me a Time에서 확인해 주세요: ${link}`,
    bookingSlow: (ref: string, when: string, link: string) => `🔔 예약을 확인 중이에요\n요청 ${ref} · ${when}\n\nFind Me a Time에서 확인해 주세요: ${link}`,
    bookingCancelled: (name: string, when: string) => `🔔 ${name}님이 미팅을 취소했어요\n${when}\n캘린더에서 지우고 있어요.`,
    bookingEventLeft: (ref: string, when: string, link: string) =>
      `⚠️ 캘린더에서 직접 삭제해 주세요\n요청 ${ref} · ${when}\n미팅은 취소됐지만 Google Calendar 일정을 지우지 못했어요.\n\n확인: ${link}`,
  },
} as const;

export function channelReplies(language: ChannelLanguage) {
  return CHANNEL_REPLIES[language];
}

// ---------------------------------------------------------------------------
// The fixed lines the service posts in a KakaoTalk group room about a room
// start or meeting (group-chat-scheduling design 3a, 5 and 8). They are Korean,
// as the rooms are, and hold only what "What the room sees" allows: before the
// claim the caller's KakaoTalk name, at the claim the claiming account's Google
// name, then the host's display name, the terms and the links. Task 2.4 adds
// the lines the claim posts; task 4.1 completes the set (the claim line, the
// waiting line, the done count, the options, the confirmation, the cancel line
// and the goodbye) and tests every one against private values. Every name and
// purpose a member or a Google profile chose is cleaned here, at the boundary
// (roomName, roomPurpose), whoever calls.

const WEEKDAY_KO = ["일", "월", "화", "수", "목", "금", "토"];

// "12월 5일(금)" for a YYYY-MM-DD local date.
function roomDay(date: string) {
  const day = new Date(`${date}T00:00:00Z`);
  return `${day.getUTCMonth() + 1}월 ${day.getUTCDate()}일(${WEEKDAY_KO[day.getUTCDay()]})`;
}

// "12월 5일(금)~12월 12일(금)", or one day.
export function roomRangeText(start: string, end: string) {
  return start === end ? roomDay(start) : `${roomDay(start)}~${roomDay(end)}`;
}

export type RoomMeetingTerms = {
  readonly purpose: string;
  readonly durationMinutes: number;
  readonly rangeStart: string;
  readonly rangeEnd: string;
  // Where the members will meet, when the call named it (design 24).
  readonly place?: string | null;
};

// Text a member or a Google profile chose, as a room post or the claim page
// shows it: NFKC, with control, format (bidi overrides, zero-width marks) and
// line and paragraph separator characters taken out and whitespace collapsed,
// so it cannot reorder or split the line it sits in.
export function roomText(value: string | null | undefined) {
  return (value ?? "")
    .normalize("NFKC")
    .replace(/[\p{Cc}\p{Zl}\p{Zp}]/gu, " ")
    .replace(/\p{Cf}/gu, "")
    .replace(/\s+/gu, " ")
    .trim();
}

// Text that could read as a link in the account's own voice: a scheme, "www."
// or a dotted host name (an ASCII or punycode top-level label, with the
// ideographic full stop counted as a dot), even when Hangul follows it.
const LINK_LIKE = /:\/\/|www\.|(?:^|[^\p{L}\p{N}_-])[\p{L}\p{N}-]+(?:[.\u3002][\p{L}\p{N}-]+)*[.\u3002](?:[a-z]{2,}|xn--[a-z0-9-]+)(?![a-z0-9-])/iu;

export function linkLike(value: string | null | undefined) {
  return LINK_LIKE.test(roomText(value));
}

const ROOM_NAME_LIMIT = 30;

// A person's name in a room post: cleaned and cut to 30 characters with an
// ellipsis; null when nothing is left or it reads as a link, so the line uses
// its no-name wording instead.
export function roomName(value: string | null | undefined) {
  // No quote marks: the lines put their own around a purpose or a command.
  const text = roomText(roomText(value).replace(QUOTES, " "));
  if (!text || LINK_LIKE.test(text)) return null;
  const characters = Array.from(text);
  return characters.length > ROOM_NAME_LIMIT ? `${characters.slice(0, ROOM_NAME_LIMIT - 1).join("").trimEnd()}…` : text;
}

// A room meeting's painted participant as the host and the host's agent read
// them (group-chat-scheduling D15): the name they typed, marked so it never
// reads as a verified one, since nobody signed in for it.
export const PAINTED_NAME: Texts<(name: string) => string> = {
  en: (name) => `${name} (painted, not signed in)`,
  ko: (name) => `${name}(직접 칠함, 로그인 안 함)`,
};

// Quote marks, which a room line puts around a purpose, and brackets, which
// the claimed line puts around a name: neither may come from what people chose.
const QUOTES = /['"`\u2018\u2019\u201a\u201b\u201c\u201d\u201e\u201f\u2039\u203a\u00ab\u00bb\u300c-\u300f\u3008-\u300b\uff02\uff07]/gu;
const BRACKETS = /[()[\]{}\uff08\uff09]/gu;
// Seven or more digits in a row, spaces, dots and hyphens between them
// allowed: a phone or account number, never a meeting's purpose.
const DIGIT_RUN = /\d(?:[\s.-]*\d){6,}/u;
const PURPOSE_LIMIT = 40;

// A meeting's purpose as a start keeps it and every room line shows it (it is
// also the title of the host's calendar event): cleaned as room text, quote
// marks taken out, cut to 40 characters; null when nothing is left, or it
// reads as a link or holds a long run of digits, which a start refuses.
export function cleanPurpose(value: string | null | undefined) {
  const text = roomText(roomText(value).replace(QUOTES, " "));
  if (!text || LINK_LIKE.test(text) || DIGIT_RUN.test(text)) return null;
  const characters = Array.from(text);
  return characters.length > PURPOSE_LIMIT ? `${characters.slice(0, PURPOSE_LIMIT - 1).join("").trimEnd()}…` : text;
}

// A meeting's place as a call names it (design 24), kept and shown as a
// purpose is: cleaned as room text, no quote marks, cut to 40 characters;
// null when nothing is left or it reads as a link or holds a long run of
// digits, which a start drops (the meeting then has no place).
export function cleanPlace(value: string | null | undefined) {
  return cleanPurpose(value);
}

// A meeting's purpose in a room post: cleanPurpose, and "모임" (as for a room
// with no title) when it gives nothing.
export function roomPurpose(value: string | null | undefined) {
  return cleanPurpose(value) ?? "모임";
}

// A name inside the claimed line's brackets: no bracket of its own (roomName
// takes the quotes out).
const bracketName = (value: string | null | undefined) => {
  const name = roomName(value);
  // Not roomText again: NFKC would turn the cut name's ellipsis into dots.
  return name ? name.replace(BRACKETS, " ").replace(/\s+/gu, " ").trim() || null : null;
};
// The claimed line (design 3a, after the security review of the branch): it
// says the name is the Google account's, so it cannot read as the caller
// speaking, and asks the caller by their KakaoTalk name to confirm it is them
// ('Thyme 맞아', which alone ties their user ID to the account) or cancel.
const claimedBy = (claimer: string | null) => {
  const name = bracketName(claimer);
  return name ? `주최자가 정해졌어요(구글 계정 이름: ${name}).` : "주최자가 정해졌어요(이름이 없는 구글 계정).";
};
const notYou = (caller: string | null) => {
  const name = roomName(caller);
  return `${name ? `${name}님,` : "부른 분,"} 이 구글 계정이 본인 것이면 'Thyme 맞아'를, 아니면 'Thyme 취소'를 보내 주세요.`;
};
// The caller as a room line addresses them: their KakaoTalk name, or "부른 분".
const callerWho = (caller: string | null) => {
  const name = roomName(caller);
  return name ? `${name}님` : "부른 분";
};
// The organizer as the lines that say who confirms, closes, continues or
// cancels name them (design 27, the owner on 2026-12-11: "회의를 요청한 분
// 대신 실제로 그 사람 이름을 언급해줘"): "모임을 부른 {name}님", their KakaoTalk
// name as their call gave it and as the room already sees it, cleaned; or
// "모임을 부른 분" when the binding holds no name (one from before) or the name
// cleans to nothing. The options line calls them the person who arranged the
// meeting; both phrases take the same particles (이, 만).
const organizerWho = (organizer: string | null, action: "부른" | "주선한" = "부른") => {
  const name = roomName(organizer);
  return name ? `모임을 ${action} ${name}님` : `모임을 ${action} 분`;
};

// One option as the room reads it (design 5 and 6): its number, time, place or
// "online", and how many of the done participants can make it, shown only from
// three done participants up, since below that a count tells the room who
// cannot come. No name, reason or email.
export type RoomOption = {
  readonly position: number;
  readonly when: string;
  readonly place: string | null;
  readonly online: boolean;
  // A time with no place or link: a meeting with no host's option
  // (group-chat-scheduling design 12).
  readonly unplaced?: boolean;
  readonly canMake: number;
  // The facts its short reason states besides the count (design 24), each
  // from the search or the time alone, never about one member.
  readonly reasons?: readonly RoomReason[];
};

// meal: inside the hours of the meal the purpose names, by that meal's word;
// weekend; weekday_evening: a weekday from 18:00 to 22:00; travel: among at
// least ROOM_COUNT_MINIMUM members who answered with Google, no trip to or
// from the meeting's place is too long or could not be estimated.
export type RoomReason = { readonly kind: "meal"; readonly meal: string } | { readonly kind: "weekend" | "weekday_evening" | "travel" };

const REASON_TEXT = (reason: RoomReason) =>
  reason.kind === "meal" ? `${reason.meal} 시간` : reason.kind === "weekend" ? "주말" : reason.kind === "weekday_evening" ? "평일 저녁" : "이동 여유 있음";

const ROOM_PLACE_LIMIT = 60;

export function roomPlace(option: Pick<RoomOption, "place" | "online">) {
  if (option.online) return "온라인";
  // A place is cleaned as a purpose is: no quote marks, no link, no phone or
  // account number.
  const text = roomText(roomText(option.place).replace(QUOTES, " "));
  if (!text || LINK_LIKE.test(text) || DIGIT_RUN.test(text)) return "장소 미정";
  const characters = Array.from(text);
  return characters.length > ROOM_PLACE_LIMIT ? `${characters.slice(0, ROOM_PLACE_LIMIT - 1).join("").trimEnd()}…` : text;
}

const MEET_LINK = /^https:\/\/meet\.google\.com\/[a-z0-9-]{3,40}$/i;

// Google's own Meet link, or null for any other link an event could carry.
export function googleMeetLink(value: string | null | undefined) {
  return value && MEET_LINK.test(value) ? value : null;
}

// The counts a room may see: none below three done participants.
export const ROOM_COUNT_MINIMUM = 3;

// An option's line: its number, time and place, then its short reason
// (design 24): how many can make it, from ROOM_COUNT_MINIMUM done up, then the
// facts of RoomReason, joined by " · ".
function roomOptionLine(option: RoomOption, done: number) {
  const canMake = Math.max(0, Math.min(done, option.canMake));
  const count = done >= ROOM_COUNT_MINIMUM ? [canMake === done ? "모두 가능" : `${done}명 중 ${canMake}명 가능`] : [];
  // The travel fact, like the count, only from ROOM_COUNT_MINIMUM done (design 24).
  const facts = (option.reasons ?? []).filter((entry) => entry.kind !== "travel" || done >= ROOM_COUNT_MINIMUM);
  const reason = [...count, ...facts.map(REASON_TEXT)];
  return `${option.position}) ${option.when}${option.unplaced ? "" : ` · ${roomPlace(option)}`}${reason.length > 0 ? ` — ${reason.join(" · ")}` : ""}`;
}

// A room meeting's introduction (group-chat-scheduling design 8, 12 and 13),
// in the parts the room gets as separate messages, in order.
export type RoomIntroduction = RoomMeetingTerms & {
  // The host's confirmed display name, or null for a meeting with no host.
  readonly host: string | null;
  readonly caller: string | null;
  readonly participants: number;
  readonly link: string;
};

// The meeting's terms as one sentence, naming the host when it has one. A
// hosted meeting's participants are the people who answer on the link, which
// leaves out the host (group-chat-scheduling design 8), so the room is told
// the whole meeting's count, the host included: a host and one member is a
// meeting of 2, never of 1.
const termsSentence = (meeting: RoomIntroduction, host: string | null) => {
  const place = cleanPlace(meeting.place);
  const people = meeting.participants + (meeting.host === null ? 0 : 1);
  const terms = `${roomRangeText(meeting.rangeStart, meeting.rangeEnd)} 중 ${durationText(meeting.durationMinutes, "ko")}, ${people}명 기준으로 ${place ? `${place}에서 ` : ""}'${roomPurpose(meeting.purpose)}' 시간을`;
  return host === null ? `${terms} 정할게요.` : `${host}님이 ${terms} 정하려고 해요.`;
};

// The introduction as the room gets it: three short messages, in order (the
// owner's decision of 2026-11-30, "지금 너무 길다", design 13):
//   1. who it is and the terms used;
//   2. what to do, with the link alone on the last line, so KakaoTalk shows it
//      cleanly: import Google Calendar or paint by hand, then wait for the
//      options once every member has answered (owner, 2026-12-13; design 33);
//   3. what happens next and the controls: only the times that work reach the
//      room and nobody else is shown anyone's calendar contents, the caller can
//      call again to change the terms before anyone answers, and anyone can
//      stop it.
// opening is the first sentence: the greeting, or the replacement's notice.
// The privacy notice is linked from the meeting's page, not the room.
function introductionParts(meeting: RoomIntroduction, opening: string): readonly [string, string, string] {
  const host = meeting.host === null ? null : (roomName(meeting.host) ?? "주최자");
  return [
    `${opening} ${termsSentence(meeting, host)}`,
    `아래 링크를 열고 구글 캘린더를 불러오거나 직접 불가능한 시간을 칠해주세요. 단톡방의 모든 멤버가 응답해주시면 일정 후보를 보내드릴게요.\n${meeting.link}`,
    // Short since 2026-12-10 (the owner: "말이 너무 길어"); the rest is in /help (design 22).
    `일정 내용은 방에 공유하지 않고, 모두 되는 시간을 찾아 여기 올릴게요. 사용법은 /help를 보내 주세요.`,
  ];
}

// The name the greeting tells a room to call the account by. The greeting is
// posted only where it calls the account (callsAssistant over the deployment's
// KAKAOTALK_GROUP_NAMES), so it never promises a name that does not work.
export const GREETING_NAME = "Thyme";

export const ROOM_LINES = {
  // The one greeting when the account is invited into a group (design 14, the owner's decision of
  // 2026-12-02, "인사 + 쓰는법"): hello, and how to call it.
  // Since 2026-12-10 it asks for an @ mention (the owner chose to recommend it
  // and keep the name alone working): KakaoTalk fills the mention with the
  // account's profile name, which holds "Thyme", so it calls the account.
  // The one line /help, /guide or 'Thyme 도움말' posts (design 22, the owner on 2026-12-10:
  // "/help /guide 같은 명령어를 추가하자"), which holds what the introduction no longer says.
  help: () =>
    [
      "😻 Thyme와 함께 모임 잡는 방법을 알려드릴게요!",
      "• 모임 잡기: @로 저(Thyme)를 멘션하고 원하는 날짜나 기간을 알려 주세요. 모임 목적이나 소요 시간도 함께 알려 주시면 반영할게요.",
      "• 일정 수합하기: 올려드린 링크에서 구글 캘린더를 연동하거나 가능한 시간을 직접 칠해 주세요. 일정 수합이 완료되면 모임 시간 후보를 최대 세 개 단톡방에 올려드려요.",
      "• 모임을 주선한 분만: 'Thyme 마감'은 지금 답으로 후보 올리기, '2번으로 확정'은 일정 결정하기, 'Thyme 더'는 다른 시간 추천받기, 'Thyme 취소'는 모임 취소예요. 아무도 답하기 전이면 저를 다시 불러 조건을 바꿀 수 있어요.",
      "• 누구나: 'Thyme 그만'을 보내면 저는 이 방에서 더 이상 말하지 않고, '/kickout'을 보내면 방에서 나가요.",
    ].join("\n"),
  greeting: () =>
    `안녕하세요, AI 에이전트 Thyme이에요. 이 단톡방에서 모임을 잡으려면 @로 저(${GREETING_NAME})를 멘션하고 원하는 날짜나 기간을 알려 주세요. 모임 목적이나 소요 시간도 함께 알려 주시면 반영할게요.`,
  // The room's meeting, its host and its link again: a call to a bound room, and group_meeting_link.
  meetingLink: (host: string | null, purpose: string, link: string) =>
    `이 방의 '${roomPurpose(purpose)}' 모임은 ${roomName(host) ?? "주최자"}님이 주최해요. 아직이면 링크에서 답해 주세요: ${link}`,
  // The same for a meeting with no host (design 12).
  meetingLinkNoHost: (purpose: string, link: string) => `이 방의 '${roomPurpose(purpose)}' 모임 링크예요. 아직이면 링크에서 답해 주세요: ${link}`,
  // The organizer's call with other terms once someone answered (design 12).
  termsLocked: (purpose: string) =>
    `'${roomPurpose(purpose)}' 모임은 이미 답한 분이 있어서 조건을 바꿀 수 없어요. 바꾸려면 'Thyme 취소'를 보낸 뒤 다시 불러 주세요.`,
  // The organizer's call with other terms before anyone answered, or a call that takes over a meeting
  // with no host nobody answered in 24 hours: the new meeting's introduction (design 12), opening
  // with the change instead of the greeting.
  replaced: (meeting: RoomIntroduction) => introductionParts(meeting, "조건을 바꿔 새 링크를 만들었고, 이전 링크는 닫혔어요."),
  // A call for dates that start more than ROOM_HORIZON_DAYS ahead (design 12).
  tooFarAhead: (days: number) => `모임은 오늘부터 ${days}일 안에 시작하는 날짜로만 잡을 수 있어요. 날짜를 바꿔서 다시 불러 주세요.`,
  // A meeting with no host whose dates passed with no time confirmed (design 12).
  meetingEnded: (purpose: string) => `'${roomPurpose(purpose)}' 모임은 날짜가 지나 닫혔어요. 다시 잡으려면 Thyme을 불러 주세요.`,
  // A call in a room whose meeting was detached, from anyone but its organizer (design 3).
  detachedMeeting: (purpose: string, organizer: string | null) =>
    `이 방에는 이미 열린 '${roomPurpose(purpose)}' 모임이 있어요. ${organizerWho(organizer)}만 다시 이어 가거나 취소할 수 있어요.`,
  // A caller who started ORGANIZER_DAILY_STARTS meetings in 24 hours (design 13).
  startsToday: (caller: string | null) => `${callerWho(caller)}은 최근 하루 동안 모임을 다섯 번 시작해서 지금은 더 시작할 수 없어요. 나중에 다시 불러 주세요.`,
  // A caller recognized as a suspended host: neutral, never why (design 3, host-admission).
  cannotStart: () => "지금은 이 모임을 시작할 수 없어요.",
  // The calling message could not be read again just now: nothing starts.
  startFailed: () => "지금은 모임을 시작하지 못했어요. 잠시 뒤에 다시 불러 주세요.",
  // A call for a new meeting that gives no dates, in its own words or in the room's (design 15).
  askDates: () => "약속 시간을 잡아 드릴게요. 언제쯤이 좋을까요? 'Thyme 다음 주에 잡아줘'처럼 날짜나 한 달 안쪽의 기간을 넣어 다시 불러 주세요.",
  // A call whose own text asks for no meeting, or disagrees with what the model read (design 3).
  startHint: () => "모임을 잡으려면 Thyme을 부르는 메시지 하나에 무엇을, 언제, 얼마나 할지 적어 주세요. 예: Thyme, 다음 주 금요일 저녁 2시간 잡아줘",
  // When members finish, at most once every 30 minutes, with no names (D16).
  doneCount: (done: number, participants: number, link: string) => `${done}/${participants}명 완료했어요. 아직이면 링크에서 해 주세요: ${link}`,
  // The organizer's 마감 (design 6), before the options arrive.
  closing: () => "마감했어요. 모임 시간 후보를 찾아 이 방에 올릴게요.",
  // 마감 with nobody done (group-scheduling: Host closes the group early).
  nobodyDone: () => "아직 답한 사람이 없어서 마감하지 않았어요.",
  // The options, with group-scheduling's numbers (design 6). more: options remain to show.
  // organizer: the binding's organizer name, or null (design 27).
  options: (purpose: string, options: readonly RoomOption[], done: number, more: boolean, organizer: string | null) => {
    if (options.length === 0) {
      return `'${roomPurpose(purpose)}' 모임은 범위 안에서 가능한 시간을 찾지 못했어요. ${organizerWho(organizer)}이 'Thyme 취소'를 보내고 다시 잡을 수 있어요.`;
    }
    const example = options[0]!.position;
    return [
      `'${roomPurpose(purpose)}' 일정 후보예요.`,
      ...options.map((option) => roomOptionLine(option, done)),
      `${organizerWho(organizer, "주선한")}이 저를 멘션하고 '${example}번으로 확정'처럼 원하시는 일정을 알려주시면 그 일정으로 최종 결정할게요.${more ? " 다른 후보를 더 추천받고 싶으시다면 'Thyme 더'를 보내 주세요." : ""}`,
    ].join("\n");
  },
  noMoreOptions: () => "더 보여 드릴 후보가 없어요.",
  // A confirmation before the close.
  notClosed: () => "아직 후보가 없어요. 'Thyme 마감'을 보내면 지금 답한 사람들로 후보를 올릴게요.",
  // A number the room was not shown (a stale option).
  noSuchOption: (position: number) => `${position}번 후보는 없어요. 올린 후보의 번호로 확정해 주세요.`,
  // The host's calendar no longer fits the option: no reason (design 6).
  optionGone: (position: number) => `${position}번 시간은 이제 어려워요. 다른 번호로 확정해 주세요.`,
  // An earlier choice is still being written, or the calendar did not answer.
  bookingPending: () => "확정하는 중이에요. 정해지면 이 방에 올릴게요.",
  bookingFailed: () => "지금은 확정하지 못했어요. 잠시 뒤에 다시 보내 주세요.",
  // The one confirmation of a meeting with no host (design 12): the time and
  // the calendar file. Members who answered with Google or left an email get
  // the service's invitation by email (design 20); the file is for the rest.
  // With the meeting's place, when its call named one (design 24).
  confirmationNoHost: (meeting: { readonly purpose: string; readonly when: string; readonly place?: string | null; readonly calendarUrl: string }) =>
    `🔔'${roomPurpose(meeting.purpose)}' 모임이 ${meeting.when}로 정해졌어요.${meeting.place ? ` 장소: ${roomPlace({ online: false, place: meeting.place })}.` : ""}\n\n구글 캘린더로 답변하셨거나 이메일을 남긴 분께는 초대장을 보내드렸어요. 초대장을 받지 않은 분은 아래 일정 파일을 열어 캘린더에 추가해 주세요: ${meeting.calendarUrl}`,
  // The one confirmation (design 5 and 6): the time, the place or Meet link, and the calendar file.
  confirmation: (meeting: { readonly purpose: string; readonly when: string; readonly place: string | null; readonly online: boolean; readonly joinUrl: string | null; readonly calendarUrl: string }) => {
    // Only Google's own Meet link, never another one an event could carry.
    const meet = googleMeetLink(meeting.joinUrl);
    const where = meeting.online ? (meet ? `온라인 (Google Meet: ${meet})` : "온라인") : roomPlace(meeting);
    return (
      `'${roomPurpose(meeting.purpose)}' 모임이 정해졌어요: ${meeting.when} · ${where}. ` +
      `구글로 답했거나 메일을 남긴 분께는 초대장이 가요. 캘린더에 넣기: ${meeting.calendarUrl}`
    );
  },
  // The organizer's 취소 (design 8): a start, or a meeting that is not booked.
  cancelledStart: (purpose: string) => `'${roomPurpose(purpose)}' 모임을 취소했어요.`,
  cancelledMeeting: (purpose: string) => `'${roomPurpose(purpose)}' 모임을 취소했어요. 링크는 닫혔고 아무것도 예약하지 않았어요.`,
  // A closed meeting everyone who answered has left (group-scheduling's lapse).
  meetingLapsed: (purpose: string) => `'${roomPurpose(purpose)}' 모임은 답한 분이 남지 않아 예약하지 않고 닫혔어요. 다시 잡으려면 Thyme을 불러 주세요.`,
  // stop or 그만 (design 8): the last line about the meeting in this room.
  stopped: () => "알겠어요. 이 방에서는 더 말하지 않을게요.",
  // /kickout (design 9).
  goodbye: () => "네! 이제 이 방에서 나갈게요. 저의 도움이 다시 필요하시면 초대한 뒤 이름을 불러 주세요.",
  // At the claim, while the host is not ready yet (design 3a, "What the room is told" 2).
  claimed: (claimer: string | null, caller: string | null) =>
    `${claimedBy(claimer)} 준비가 끝나면 모두가 답할 링크를 올릴게요. ${notYou(caller)}`,
  // The introduction (design 8, 12 and 13), in three messages (introductionParts).
  // A host is named by their confirmed display name (falling back to "주최자");
  // a meeting with no host (host null) names none, and says that nobody else
  // is shown anyone's calendar contents and that only the times that work for everyone
  // (or the most people) reach the room, which in a small room can tell members
  // when someone is free. The link is the service's own.
  introduction: (meeting: RoomIntroduction) => introductionParts(meeting, "안녕하세요, Thyme이에요."),
  // A claimer who can already take requests: the claimed line, then the introduction's messages.
  claimedReady: (claimer: string | null, caller: string | null, introduction: readonly string[]) => [`${claimedBy(claimer)} ${notYou(caller)}`, ...introduction],
  // The caller's 'Thyme 맞아' (design 3a): their user ID now opens meetings on the claiming account.
  claimConfirmed: () => "확인했어요. 다음부터 이 방이나 다른 방에서 부르면 링크 없이 이 주최자 계정으로 모임을 열어요.",
  // 'Thyme 맞아' that records nothing: the ID is held elsewhere, or the account has its own KakaoTalk.
  claimNoted: () => "확인했어요.",
  // The lapses (design 3a, "Lapse"): an unclaimed start, and a claimed one whose host never became ready.
  lapsedUnclaimed: (purpose: string) => `'${roomPurpose(purpose)}' 모임은 주최자가 정해지지 않아 닫혔어요. 다시 잡으려면 Thyme을 불러 주세요.`,
  lapsedWaiting: (purpose: string) => `'${roomPurpose(purpose)}' 모임은 주최자 준비가 끝나지 않아 닫혔어요. 다시 잡으려면 Thyme을 불러 주세요.`,
} as const;

// An option's or a booking's time as a room post shows it, in the meeting's
// zone: "12월 5일(금) 19:00–21:00".
export function roomTimeText(start: Date, end: Date, zone: string) {
  const parts = (date: Date) =>
    Object.fromEntries(
      new Intl.DateTimeFormat("ko-KR", { day: "numeric", hour: "2-digit", hourCycle: "h23", minute: "2-digit", month: "numeric", timeZone: zone, weekday: "short" })
        .formatToParts(date)
        .map((part) => [part.type, part.value]),
    ) as Record<string, string>;
  const from = parts(start);
  const to = parts(end);
  return `${from.month}월 ${from.day}일(${from.weekday}) ${from.hour}:${from.minute}–${to.hour}:${to.minute}`;
}

// What the host is told in their own linked conversation about a room meeting
// (group-chat-scheduling design 3, 6 and 8). The purpose is the room's text,
// quoted and cleaned as in the room's own lines.
export const ROOM_HOST_NOTICES: Texts<{
  readonly created: (purpose: string, ref: string, link: string) => string;
  readonly startReplaced: (purpose: string) => string;
  readonly replaced: (purpose: string, ref: string) => string;
  readonly detached: (purpose: string, ref: string) => string;
  readonly left: (purpose: string, ref: string) => string;
  readonly leaveFailed: (purpose: string, ref: string) => string;
  readonly startLeft: (purpose: string) => string;
  readonly cancelled: (purpose: string, ref: string) => string;
  readonly booked: (purpose: string, ref: string, option: string) => string;
}> = {
  en: {
    booked: (purpose, ref, option) =>
      `The organizer confirmed "${roomPurpose(purpose)}" (${ref}) in its KakaoTalk group: ${option}. It is in your booking calendar, and Google emails the invitations.`,
    cancelled: (purpose, ref) => `The organizer cancelled "${roomPurpose(purpose)}" (${ref}) in its KakaoTalk group. Its link is closed and nothing was booked.`,
    created: (purpose, ref, link) =>
      `A group meeting "${roomPurpose(purpose)}" (${ref}) was started for you from a KakaoTalk group. Its shared link: ${link} I'll send you the options once everyone is done.`,
    detached: (purpose, ref) =>
      `Someone in the KakaoTalk group of "${roomPurpose(purpose)}" (${ref}) asked me to stop posting there. The meeting goes on: its link still works, and you can follow it here.`,
    left: (purpose, ref) => `I was asked to leave the KakaoTalk group of "${roomPurpose(purpose)}" (${ref}). The meeting goes on: its link still works, and you can follow it here.`,
    leaveFailed: (purpose, ref) =>
      `I could not leave the KakaoTalk group of "${roomPurpose(purpose)}" (${ref}) after all, so I am still in it and post nothing more about the meeting there. Anyone there can send /kickout again.`,
    startLeft: (purpose) => `I was asked to leave the KakaoTalk group that asked you to host "${roomPurpose(purpose)}", so that meeting will not start. Nothing else changed.`,
    startReplaced: (purpose) =>
      `A new call in the KakaoTalk group that asked you to host "${roomPurpose(purpose)}" started another meeting there, so that one will not start. Nothing else changed.`,
    replaced: (purpose, ref) =>
      `The organizer changed the terms of "${roomPurpose(purpose)}" (${ref}) in its KakaoTalk group before anyone answered, so its link is closed and nothing was booked; a new meeting takes its place.`,
  },
  ko: {
    booked: (purpose, ref, option) => `"${roomPurpose(purpose)}" (${ref}) 모임을 부른 분이 단톡방에서 확정했어요: ${option}. 예약 캘린더에 넣었고, 구글이 초대장을 보내요.`,
    cancelled: (purpose, ref) => `"${roomPurpose(purpose)}" (${ref}) 모임을 부른 분이 단톡방에서 취소했어요. 링크는 닫혔고 예약된 것은 없어요.`,
    created: (purpose, ref, link) => `카카오톡 단톡방에서 그룹 일정 "${roomPurpose(purpose)}" (${ref})을 시작했어요. 링크: ${link} 모두 답하면 후보를 보내 드릴게요.`,
    detached: (purpose, ref) => `"${roomPurpose(purpose)}" (${ref}) 단톡방에서 그만해 달라고 해서 그 방에는 더 말하지 않아요. 모임은 링크에서 계속되고, 여기서 진행할 수 있어요.`,
    left: (purpose, ref) => `"${roomPurpose(purpose)}" (${ref}) 단톡방에서 나가 달라고 해서 나왔어요. 모임은 링크에서 계속되고, 여기서 진행할 수 있어요.`,
    leaveFailed: (purpose, ref) => `"${roomPurpose(purpose)}" (${ref}) 단톡방에서 결국 나가지 못해서 아직 그 방에 있어요. 모임 이야기는 그 방에 더 올리지 않아요. 누구든 그 방에서 /kickout을 다시 보내면 돼요.`,
    startLeft: (purpose) => `"${roomPurpose(purpose)}" 모임을 맡겨 달라고 한 단톡방에서 나가 달라고 해서 나왔어요. 그 모임은 시작하지 않아요. 다른 것은 그대로예요.`,
    startReplaced: (purpose) => `"${roomPurpose(purpose)}" 모임을 맡겨 달라고 한 단톡방에서 새로 모임을 불러서, 그 모임은 시작하지 않아요. 다른 것은 그대로예요.`,
    replaced: (purpose, ref) =>
      `"${roomPurpose(purpose)}" (${ref}) 모임을 부른 분이 아무도 답하기 전에 단톡방에서 조건을 바꿔서, 이 모임의 링크는 닫혔고 예약된 것은 없어요. 새 모임이 그 자리를 이어요.`,
  },
};

// The fixed SMS texts (sms-channel D9, D12): the service answers keywords
// itself, so each names the brand. Opt-out, HELP and START are the same for
// hosts, guests and senders with no binding, and are sent at most once a day
// per sender. They are bilingual, since an unlinked sender has no language.
export const SMS_SUPPORT_ADDRESS = "support@findmeatime.com";

export const SMS_TEXTS = {
  optOut:
    "Find Me a Time: You're unsubscribed and won't get more texts. To link again, sign in at findmeatime.com. / 수신을 거부했어요. 다시 연결하려면 findmeatime.com 에서 연결해 주세요.",
  help: `Find Me a Time: Scheduling help at findmeatime.com or ${SMS_SUPPORT_ADDRESS}. Reply STOP to opt out. Msg & data rates may apply. / 도움: ${SMS_SUPPORT_ADDRESS}, 수신거부는 STOP`,
  start:
    "Find Me a Time: To get texts again, link this number from findmeatime.com. / 다시 받으려면 findmeatime.com 에서 이 번호를 연결해 주세요.",
  // The per-recipient cap's single notice (D12, design 9).
  limitReached: {
    en: "Find Me a Time: You've reached today's text limit. Let's continue at findmeatime.com/app.",
    ko: "Find Me a Time: 오늘 보낼 수 있는 문자 한도에 도달했어요. findmeatime.com/app 에서 이어서 이야기해요.",
  },
  // A schedule picture asked for by SMS is answered in words (host-schedule-lookup).
  noPictures: {
    en: "SMS can't carry pictures, so here it is in words.",
    ko: "문자로는 사진을 보낼 수 없어서 글로 알려 드릴게요.",
  },
  // A decision by SMS needs its reference (D14): the exact text to send.
  needsReference: {
    en: (text: string) => `To do that by text, send exactly: ${text}`,
    ko: (text: string) => `문자로 하려면 정확히 이렇게 보내 주세요: ${text}`,
  },
} as const;

// What the host is told in their linked conversation about an email meeting
// (host-email-cc design 5 and 8), in the language of the host's first email.
// The names are the attendees' display names, quoted data.
export const EMAIL_MEETING_NOTICES: Texts<{
  readonly awaitingHost: (names: string, time: string) => string;
  readonly booked: (names: string, time: string) => string;
  readonly rejected: (names: string) => string;
  readonly bookingFailed: (names: string) => string;
  readonly peopleLimit: (names: string, limit: number) => string;
  readonly stopped: (names: string, byHost: boolean) => string;
  readonly expired: (names: string, days: number) => string;
  readonly cancelRequested: (names: string) => string;
}> = {
  en: {
    awaitingHost: (names, time) =>
      `Email meeting with ${names}: everyone agreed to ${time}. You asked to check first, so nothing is booked until you name that time, here or in the thread.`,
    booked: (names, time) => `Email meeting with ${names}: booked for ${time}. Google sent the invitations.`,
    cancelRequested: (names) => `Email meeting with ${names}: an attendee asked to cancel. Reply "cancel the email meeting with ${names}" to cancel it.`,
    expired: (names, days) => `Email meeting with ${names}: no time was settled in ${days} days, so Thyme stepped away from the thread.`,
    peopleLimit: (names, limit) =>
      `Email meeting with ${names}: more people were added to the thread than Thyme keeps (${limit}), so the later ones will not get its replies.`,
    bookingFailed: (names) =>
      `Email meeting with ${names}: Thyme could not reach your calendar to book the agreed time, so it offered other times in the thread. Check your calendar and that Find Me a Time is still connected.`,
    rejected: (names) => `Email meeting with ${names}: Google refused to add the event to your booking calendar. Check that Find Me a Time can still write to it.`,
    stopped: (names, byHost) =>
      byHost
        ? `Email meeting with ${names}: stopped. Thyme sends nothing more in that thread.`
        : `Email meeting with ${names}: someone on the thread asked Thyme to stop, so it sends nothing more there. Anything booked stays booked.`,
  },
  ko: {
    awaitingHost: (names, time) => `${names}님과의 이메일 일정: 모두 ${time}에 동의했어요. 먼저 확인하겠다고 하셔서, 여기나 메일 스레드에서 그 시간을 말씀하시기 전까지는 예약하지 않아요.`,
    booked: (names, time) => `${names}님과의 이메일 일정: ${time}로 예약했어요. 구글이 초대장을 보냈어요.`,
    cancelRequested: (names) => `${names}님과의 이메일 일정: 참석자가 취소를 요청했어요. 취소하려면 "${names}님과의 이메일 일정 취소"라고 답해 주세요.`,
    expired: (names, days) => `${names}님과의 이메일 일정: ${days}일 동안 시간이 정해지지 않아 Thyme이 스레드에서 빠졌어요.`,
    peopleLimit: (names, limit) => `${names}님과의 이메일 일정: 스레드에 Thyme이 챙기는 인원(${limit}명)보다 많은 사람이 추가되어, 나중에 추가된 분들은 답장을 받지 않아요.`,
    bookingFailed: (names) => `${names}님과의 이메일 일정: 캘린더에 연결하지 못해 동의한 시간을 예약하지 못했고, 스레드에 다른 시간을 제안했어요. 캘린더와 Find Me a Time 연결을 확인해 주세요.`,
    rejected: (names) => `${names}님과의 이메일 일정: 구글이 예약 캘린더에 일정 추가를 거절했어요. Find Me a Time이 그 캘린더에 쓸 수 있는지 확인해 주세요.`,
    stopped: (names, byHost) =>
      byHost ? `${names}님과의 이메일 일정: 중단했어요. Thyme은 그 스레드에 더 보내지 않아요.` : `${names}님과의 이메일 일정: 스레드의 누군가가 중단을 요청해서 더 보내지 않아요. 예약된 일정은 그대로예요.`,
  },
};
