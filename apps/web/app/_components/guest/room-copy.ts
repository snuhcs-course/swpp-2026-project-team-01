import type { RoomMeetingTerms, RoomProgress } from "@lib/contracts/group-meeting";

// The words of a room meeting's link (group-chat-scheduling design 4), in the
// meeting's language. The button names are the design's: 구글 캘린더에서 일정 불러오기,
// 이대로 보내기 and 구글 없이 직접 칠하기. Nothing here names another member.
// The Google way says that a member's events are shown to them alone: their
// own grid names each block by its title (2026-12-02), and nobody else sees
// any of it. A meeting with no host (design 12) has a null host: its words
// name none and say that only the times that work for everyone (or the most
// people) reach the room. Since design 20 every meeting emails its invitation
// to a member who answered with Google or left an email on a painted answer,
// and the words promise one exactly then: a Google member of a hosted meeting
// gets Google's from the host's calendar, and every other address the
// service's own email. A typed address is shown to nobody, the host included.
// room: whether the account still posts in the room (roomPosts); without it,
// nothing is promised there.

type Host = string | null;

type Language = RoomMeetingTerms["language"];
// freed: a calendar event the member marked as a time they can make.
export type CellState = "locked" | "painted" | "free" | "freed";

function dateParts(day: string, language: Language) {
  const date = new Date(`${day}T00:00:00Z`);
  const format = (options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(language === "ko" ? "ko-KR" : "en-GB", { ...options, timeZone: "UTC" }).format(date);
  return language === "ko"
    ? { date: `${date.getUTCMonth() + 1}.${date.getUTCDate()}`, long: format({ day: "numeric", month: "long", weekday: "long" }), short: `${format({ day: "numeric", month: "long" })}(${format({ weekday: "short" })})`, weekday: format({ weekday: "short" }) }
    : { date: format({ day: "numeric", month: "short" }), long: format({ day: "numeric", month: "short", weekday: "long" }), short: format({ day: "numeric", month: "short", weekday: "short" }), weekday: format({ weekday: "short" }) };
}

function lengthText(minutes: number, language: Language) {
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (language === "ko") return [hours ? `${hours}시간` : "", rest ? `${rest}분` : ""].filter(Boolean).join(" ");
  return minutes % 60 === 0 ? `${hours} ${hours === 1 ? "hour" : "hours"}` : `${minutes} minutes`;
}

// An event a press changed, as the status line names it: its titles (none
// when the page has them not, or the event has none) and how many of its
// events they leave unnamed.
export type EventName = { readonly titles?: readonly string[]; readonly more?: number };

// The first title in quotes, isolated so a title written right to left cannot
// reorder the line, and how many more events it stands for besides; null with
// no title.
function firstTitle(event: EventName | null, open: string, close: string) {
  const [first, ...others] = event?.titles ?? [];
  return first === undefined ? null : { name: `${open}\u2068${first}\u2069${close}`, rest: others.length + (event?.more ?? 0) };
}

function koEventName(event: EventName | null) {
  const title = firstTitle(event, "'", "'");
  return title ? `${title.name}${title.rest ? ` 외 ${title.rest}개` : ""} 일정을` : "그 일정을";
}

function enEventName(event: EventName | null) {
  const title = firstTitle(event, "“", "”");
  if (!title) return { name: "That event", verb: "counts" };
  return title.rest ? { name: `${title.name} and ${title.rest} more`, verb: "count" } : { name: title.name, verb: "counts" };
}

function rangeText(terms: Pick<RoomMeetingTerms, "rangeStart" | "rangeEnd" | "language">) {
  const first = dateParts(terms.rangeStart, terms.language).short;
  const last = dateParts(terms.rangeEnd, terms.language).short;
  return terms.rangeStart === terms.rangeEnd ? first : `${first}–${last}`;
}

const ko = {
  // The screen after an answer is sent: that it went, what happens next and
  // where, and the way back to the grid. invited: the answer has an address
  // Korean room receipts use the short owner-approved next step; detached
  // meetings still explain the invitation when the answer has an address.
  sentScreen: {
    edit: "답 바꾸기",
    // The last answer closed the meeting: nothing is left to change.
    full: "모두 답변하셔서 일정 수합이 마감됐어요.",
    keep: "그대로 두기",
    next: (host: Host, invited: boolean, room: boolean) => {
      if (room) return "모든 멤버가 응답을 완료하면 단톡방에 일정 후보를 보내드릴게요. 잠시만 기다려주세요.";
      const mail = invited
        ? host
          ? ` ${host}님이 시간을 고르면 초대장이 메일로 와요.`
          : " 시간이 정해지면 초대장이 메일로 와요."
        : "";
      // A room the account was stopped in gets no posts: nothing is promised there.
      return `답이 모이면 모임을 부른 분이 시간을 정해요.${mail}`;
    },
    rest: "더 할 일은 없어요. 이 창은 닫아도 돼요.",
    change: "마감 전까지는 이 기기에서 이 링크로 답을 바꿀 수 있어요.",
    title: "내 일정이 잘 전달됐어요.",
  },
  back: "뒤로",
  cell: {
    busy: { free: "돼요", freed: "캘린더 일정이지만 되는 시간으로 바꿨어요", locked: "캘린더 일정이 있어요", painted: "안 되는 시간으로 칠했어요" },
    free: { free: "칠하지 않았어요, 안 되는 시간", freed: "칠하지 않았어요, 안 되는 시간", locked: "칠할 수 없어요", painted: "되는 시간으로 칠했어요" },
  } satisfies Record<string, Record<CellState, string>>,
  // Added to a calendar event's slot while the event can be marked free.
  cellToggle: "누르면 되는 시간으로 바꿔요",
  cellUndo: "누르면 되돌려요",
  closed: (host: Host, room: boolean) =>
    host ? `답을 더 받지 않아요. ${host}님이 시간을 고르고 있거나, 모임이 마감됐어요.` : `답변을 더 받지 않아요. 일정 수합이 완료되었어요.${room ? " 정해진 시간은 단톡방에 올라와요." : ""}`,
  closedTitle: "마감된 모임이에요",
  fullClosed: "모든 멤버의 일정이 등록되어 일정 수합이 완료되었어요. 일정 후보를 골라 단톡방에 올려드릴게요.",
  fullClosedTitle: "일정 수합이 완료되었어요.",
  count: (progress: RoomProgress) =>
    progress.done > progress.participants ? `${progress.done}명 완료` : `${progress.participants}명 중 ${progress.done}명 완료`,
  day: (day: string) => dateParts(day, "ko"),
  weekAfter: "다음 주",
  weekBefore: "이전 주",
  weekOf: (week: number, weeks: number) => `${weeks}주 중 ${week}번째 주`,
  google: "구글 캘린더에서 일정 불러오기",
  googleNote: (host: Host): string =>
    host
      ? "일정 내용은 본인에게만 보여요. 계정 만들기도, 다른 질문도 없어요."
      : "일정 내용은 본인에게만 보이고, 모두 되는 시간(없으면 가장 많은 사람이 되는 시간)만 단톡방에 올려요. 시간이 정해지면 초대장이 메일로 와요.",
  grid: "시간표",
  gridHint: "누르거나 끌어서 칠하고 지울 수 있어요.",
  // On a touch screen only: a finger on the slots paints, so it scrolls from the hours.
  gridScroll: "스크롤은 왼쪽 시각에서 해요.",
  // For a screen reader and a keyboard only.
  gridKeys: "키보드는 화살표로 옮기고 스페이스로 칠해요.",
  // A meal's grid opens at its hours (design 26); this shows the rest of the day.
  earlier: (hour: number) => `${hour}시 이전 시간도 보기`,
  kicker: "모임 시간 정하기",
  notice: {
    cancelled: "구글 로그인을 취소했어요. 바뀐 건 없어요.",
    failed: "구글 로그인을 끝내지 못했어요. 바뀐 건 없어요. 다시 해 주세요.",
    joined: "이 구글 계정은 이미 답했어요. 보낸 답은 메일로 받은 링크에서 볼 수 있어요.",
    painted: "이 기기에서는 이미 구글 없이 칠한 답을 보냈어요. 그 답을 바꿔 주세요.",
  } as Record<string, string>,
  answeredWithGoogle: "이 기기에서는 구글로 답했어요. 같은 구글 계정으로 계속하면 보낸 답을 보고 바꿀 수 있어요.",
  paint: "구글 없이 직접 칠하기",
  paintNote: "로그인 없이 이름을 적고 되는 시간을 칠해요. 메일을 남기면 초대장도 받아요.",
  privacy: "개인정보 안내",
  returning: "이미 답했다면 같은 구글 계정으로 계속하면 보낸 답을 보고 바꿀 수 있어요.",
  terms: (terms: RoomMeetingTerms) =>
    terms.hostName
      ? `${terms.hostName}님이 ${rangeText(terms)} 중 ${lengthText(terms.durationMinutes, "ko")} 모일 시간을 정하려고 해요.`
      : `${rangeText(terms)} 중 ${lengthText(terms.durationMinutes, "ko")} 모일 시간을 정하고 있어요.`,
  time: "시간",
  zone: (zone: string) => `시간은 모두 ${zone} 기준이에요.`,
  answer: {
    alreadyConnected: "이미 구글 캘린더가 연동되어 있어서 연동 단계는 건너뛰었어요.",
    // A returning member sees the same sent screen without a connection notice.
    alreadyDone: "",
    otherAccount: "내 답이 아니라면 다른 구글 계정으로 답하기",
    calendars: {
      failed: "캘린더를 바꾸지 못했어요. 다시 해 주세요.",
      help: "체크한 캘린더의 일정이 바로 격자에 채워져요.",
      loading: "캘린더 목록을 불러오는 중…",
      none: "캘린더를 하나 이상 골라 주세요.",
      primary: "기본",
      open: "확인할 캘린더 고르기",
      save: "확인",
      saved: "고른 캘린더로 다시 채웠어요.",
      // The grid is already drawn from a tick; this is the choice being saved behind it.
      saving: "저장하는 중…",
      title: "바쁜 시간을 확인할 캘린더",
      unavailable: "캘린더 목록을 지금 읽을 수 없어요. 잠시 뒤에 다시 해 주세요.",
      // Beside a calendar whose events could not be read now.
      unreadable: "지금 읽을 수 없음",
      // Beside a calendar left unread (slow to answer, or past the calendars one view reads): ticked, it is read.
      unread: "체크하면 읽어요",
      // A ticked calendar no longer on the member's Google list, by no name of its own.
      unlisted: "목록에 없는 캘린더",
      // A tick past the most calendar.select takes.
      limit: (most: number) => `캘린더는 ${most}개까지 고를 수 있어요.`,
    },
    calendarConnect: "캘린더 연결하기",
    calendarMissing: "캘린더 권한이 없어서 바쁜 시간을 채우지 못했어요. 안 되는 시간을 직접 칠해서 보내거나, 캘린더를 연결해 주세요.",
    busy: "지금 답이 몰려 있어요. 잠시 뒤에 다시 보내 주세요.",
    calendarUnavailable: "캘린더를 지금 읽을 수 없어요. 잠시 뒤에 다시 해 주세요.",
    closed: (host: Host, room: boolean) =>
      host
        ? `답이 마감됐어요. ${host}님이 시간을 고르면 구글 캘린더 초대가 메일로 와요.`
        : room
          ? "답이 마감됐어요. 시간이 정해지면 단톡방에 올라오고, 초대장이 메일로 와요."
          : "답이 마감됐어요. 시간이 정해지면 초대장이 메일로 와요.",
    doneLede: (host: Host) =>
      `${host ? `${host}님에게 ` : ""}보냈어요. 마감 전까지 이 링크에서 칠한 시간을 바꿀 수 있어요. 캘린더는 다시 읽지 않아요.`,
    doneTitle: "보냈어요",
    // After a press on an event's block, naming the event by its first title
    // ("그 일정" with none); undo: another press there turns it back, which is
    // not so when it lies inside a longer event still busy.
    eventBusy: (event: EventName | null): string => `${koEventName(event)} 다시 안 되는 시간으로 돌렸어요.`,
    eventFreed: (event: EventName | null, undo: boolean): string => `${koEventName(event)} 되는 시간으로 바꿨어요.${undo ? " 다시 누르면 되돌려요." : ""}`,
    gridHint: (zone: string, calendar: boolean): string =>
      `시간은 모두 ${zone} 기준이며, 누르거나 끌어서 칠하고 지울 수 ${calendar ? "있고 캘린더 일정도 눌러서 되는 시간으로 바꾼 뒤 일부만 다시 칠할 수 있어요" : "있어요"}.`,
    failed: "보내지 못했어요. 다시 해 주세요.",
    legendFree: "되는 시간",
    legendFreed: "되는 시간으로 바꾼 캘린더 일정",
    legendLocked: "캘린더 일정",
    legendPainted: "내가 칠한 안 되는 시간",
    lede: "구글 캘린더를 토대로 안 되는 시간을 칠했어요. 안 되는 시간이 더 있다면 직접 칠해주세요",
    // The introduction explains the filled grid; only an empty calendar needs a status.
    loaded: (count: number): string => (count === 0 ? "이 기간에는 캘린더 일정이 없어요." : ""),
    loading: "캘린더에서 바쁜 시간을 읽고 있어요…",
    resend: "바꾼 내용 보내기",
    retry: "다시 읽기",
    send: "이대로 보내기",
    sending: "보내는 중…",
    sent: "보냈어요.",
    stale: "그 사이 캘린더가 바뀌어서 다시 채웠어요. 확인하고 다시 보내 주세요.",
    title: "안 되는 시간이 맞나요?",
    // The way back to the titles, on a grid shown without them.
    titlesAgain: "일정 이름을 보려면 구글로 다시 계속해 주세요.",
    // Forgetting this browser: the room cookies expire, and the answer stays.
    signOut: "이 브라우저에서 로그아웃",
    signOutHelp: "누르면 이 브라우저는 내 답을 더 기억하지 않아요. 여럿이 쓰는 기기라면 눌러 주세요.",
    // The name of a calendar event with no title, on its block.
    untitled: "(제목 없음)",
    allDay: "종일",
  },
  painted: {
    answeredWithGoogle: "이 기기에서는 구글로 답했어요. 구글로 계속해서 그 답을 바꿔 주세요.",
    busy: "지금 답이 몰려 있어요. 잠시 뒤에 다시 보내 주세요.",
    // invited: the answer as sent holds an email (design 20).
    doneLede: (host: Host, invited: boolean, room: boolean) =>
      `마감 전까지 이 기기에서 이 링크를 다시 열면 바꿀 수 있어요. ${
        invited
          ? host
            ? `${host}님이 시간을 고르면 초대장이 메일로 와요.`
            : "시간이 정해지면 초대장이 메일로 와요."
          : room
            ? "메일을 남기지 않아 초대장은 가지 않고, 정해진 시간은 방에 올라와요."
            : "메일을 남기지 않아 초대장은 가지 않아요."
      }`,
    // An optional address for the invitation, under the name. The service
    // emails the invitation itself, with a host or without, and never puts the
    // address on a host's calendar event, so nobody else sees it (design 20).
    emailHelp: (host: Host) =>
      `시간이 정해지면 이 주소로 초대장을 한 번 보내요. ${host ? `${host}님을 포함해 ` : ""}다른 사람에게는 보이지 않아요. 비워 두면 초대장은 가지 않아요.`,
    emailLabel: "초대장 받을 메일 (선택)",
    invalidEmail: "메일 주소를 확인해 주세요. 초대장을 받지 않으려면 비워 두면 돼요.",
    invalidName: "이름에는 링크나 주소를 쓸 수 없어요. 60자 안으로 이름만 적어 주세요.",
    doneTitle: "보냈어요",
    failed: "보내지 못했어요. 다시 해 주세요.",
    full: "이 모임은 직접 칠한 답을 사람 수만큼 받았어요. 더 받지 않아요.",
    legendFree: "안 되는 시간",
    legendPainted: "되는 시간",
    lede: (host: Host) =>
      host ? `칠한 시간만 된다고 보고, 칠하지 않은 시간은 안 되는 시간으로 ${host}님에게 가요.` : "칠한 시간만 된다고 보고, 칠하지 않은 시간은 안 되는 시간으로 봐요.",
    nameHelp: (host: Host) =>
      host ? `${host}님에게 이 이름으로 보여요. 방의 다른 사람에게는 보이지 않아요.` : "이름은 아무에게도 보이지 않아요. 이 기기에서 내 답을 알아보는 데만 써요.",
    nameLabel: "이름",
    nameMissing: "이름을 적어 주세요.",
    nothing: "되는 시간을 한 칸 이상 칠해 주세요.",
    notYours: "이 답은 처음 보낸 기기에서만 바꿀 수 있어요. 바뀐 건 없어요.",
    rateLimited: "지금은 답이 너무 많아요. 잠시 뒤에 다시 해 주세요.",
    resend: "바꾼 내용 보내기",
    send: "보내기",
    sending: "보내는 중…",
    sent: "보냈어요.",
    title: "되는 시간을 칠해 주세요",
  },
};

export type RoomCopy = typeof ko;

const en: RoomCopy = {
  answer: {
    alreadyConnected: "Your Google Calendar is already connected, so that step was skipped.",
    alreadyDone: "You already answered with Google, so that step was skipped.",
    otherAccount: "Not your answer? Answer with another Google account",
    calendars: {
      failed: "The calendars couldn't be changed. Try again.",
      help: "Events in the calendars you tick are filled into the grid at once.",
      loading: "Loading your calendars…",
      none: "Choose at least one calendar.",
      primary: "Primary",
      open: "Choose calendars to check",
      save: "Confirm",
      saved: "Filled in again from the calendars you chose.",
      saving: "Saving…",
      title: "Calendars checked for busy times",
      unavailable: "Your calendar list can't be read right now. Try again in a moment.",
      unreadable: "Can't be read now",
      unread: "Read once ticked",
      unlisted: "A calendar no longer in your list",
      limit: (most) => `You can choose up to ${most} calendars.`,
    },
    calendarConnect: "Connect Calendar",
    calendarMissing: "Calendar access is off, so your busy times are not filled in. Paint the times you cannot make yourself, or connect your calendar.",
    busy: "Many answers are arriving at once. Send again in a moment.",
    calendarUnavailable: "Your calendar can't be read right now. Try again in a moment.",
    closed: (host, room) =>
      host
        ? `Answers are closed. When ${host} picks a time, Google Calendar emails you the invitation.`
        : room
          ? "Answers are closed. The chosen time is posted in the group chat, and the invitation comes to your email."
          : "Answers are closed. Once the time is set, the invitation comes to your email.",
    doneLede: (host) => `Sent${host ? ` to ${host}` : ""}. Until answers close you can change the times you painted on this link. Your calendar isn't read again.`,
    doneTitle: "Sent",
    eventBusy: (event) => {
      const { name, verb } = enEventName(event);
      return `${name} ${verb} as busy again.`;
    },
    eventFreed: (event, undo) => {
      const { name, verb } = enEventName(event);
      return `${name} now ${verb} as a time you can make.${undo ? " Press again to undo." : ""}`;
    },
    gridHint: (zone, calendar) =>
      `Times are in ${zone}; tap or drag to paint or clear${calendar ? ", and press a calendar event to mark it as free, then paint back any part you cannot make" : ""}.`,
    failed: "That didn't go through. Try again.",
    legendFree: "Free",
    legendFreed: "A calendar event marked as free",
    legendLocked: "In your calendar",
    legendPainted: "Painted as a time you can't make",
    lede: "Your calendar's busy times are filled in. Paint any other time you can't make, then send.",
    loaded: (count) => (count === 0 ? "Your calendar has nothing in these dates." : "Your calendar's busy times are filled in."),
    loading: "Reading the busy times in your calendar…",
    resend: "Send the changes",
    retry: "Read again",
    send: "Send as is",
    sending: "Sending…",
    sent: "Sent.",
    stale: "Your calendar changed meanwhile, so the grid was filled in again. Check it and send again.",
    title: "Are these the times you can't make?",
    titlesAgain: "To see your events' names, continue with Google again.",
    signOut: "Sign out of this browser",
    signOutHelp: "This browser then stops remembering your answer. Press it on a device other people use.",
    untitled: "(No title)",
    allDay: "All day",
  },
  sentScreen: {
    edit: "Change my answer",
    full: "Everyone has answered, so answers are closed.",
    keep: "Leave it as it is",
    next: (host, invited, room) => {
      const mail = invited
        ? host
          ? ` Once ${host} picks a time, the invitation comes to your email.`
          : " Once the time is set, the invitation comes to your email."
        : room
          ? " You can add it to your calendar from the link posted there."
          : "";
      if (!room) return `When the answers are in, the person who called the meeting picks a time.${mail}`;
      return `When the answers are in, Thyme posts the options in the group chat, and the chosen time too. Wait for it there.${mail}`;
    },
    rest: "There is nothing more to do, and you can close this window.",
    change: "Until answers close you can change your answer on this link, on this device.",
    title: "Your answer is sent",
  },
  back: "Back",
  cell: {
    busy: { free: "free", freed: "a calendar event marked as free", locked: "busy in your calendar", painted: "painted as a time you can't make" },
    free: { free: "not painted, a time you can't make", freed: "not painted, a time you can't make", locked: "can't be painted", painted: "painted as a time you can make" },
  },
  cellToggle: "press to mark it as free",
  cellUndo: "press to undo",
  closed: (host, room) =>
    host ? `This meeting takes no more answers: ${host} is choosing a time, or it has closed.` : `This meeting takes no more answers.${room ? " The chosen time is posted in the group chat." : ""}`,
  closedTitle: "This meeting is closed",
  fullClosed: "Everyone has submitted their availability. We'll choose candidate times and post them in the group chat.",
  fullClosedTitle: "Availability collection is complete.",
  count: (progress) => (progress.done > progress.participants ? `${progress.done} done` : `${progress.done} of ${progress.participants} done`),
  day: (day) => dateParts(day, "en"),
  weekAfter: "Next week",
  weekBefore: "Previous week",
  weekOf: (week, weeks) => `week ${week} of ${weeks}`,
  google: "Import from Google Calendar",
  googleNote: (host) =>
    host
      ? "Your events are shown to you alone. No account and no questions."
      : "Your events are shown to you alone; only the times that work for everyone (or for the most people, when none does) are posted in the group chat. Once the time is set, the invitation comes to your email. No account and no questions.",
  grid: "Times",
  gridHint: "Tap or drag to paint, and again to clear.",
  gridScroll: "Swipe on the hours at the left to scroll.",
  gridKeys: "With a keyboard, move with the arrow keys and paint with Space.",
  earlier: (hour) => `Show times before ${hour}:00`,
  kicker: "Finding a time",
  notice: {
    cancelled: "Google sign-in was cancelled. Nothing changed.",
    failed: "Google sign-in couldn't finish. Nothing changed; try again.",
    joined: "This Google account has already answered. Your answer is on the link you were emailed.",
    painted: "This device already sent a painted answer. Change that one instead.",
  },
  answeredWithGoogle: "This device answered with Google. Continue with the same Google account to see and change your answer.",
  paint: "Paint without Google",
  paintNote: "No sign-in: type your name and paint the times you can make. Leave an email to get the invitation too.",
  painted: {
    answeredWithGoogle: "This device answered with Google. Import from Google Calendar with the same account to change that answer.",
    busy: "Many answers are arriving at once. Send again in a moment.",
    doneLede: (host, invited, room) =>
      `Until answers close, open this link again on this device to change it. ${
        invited
          ? host
            ? `Once ${host} picks a time, the invitation comes to your email.`
            : "Once the time is set, the invitation comes to your email."
          : room
            ? "With no email left, no invitation comes; the chosen time is posted in the room."
            : "With no email left, no invitation comes."
      }`,
    emailHelp: (host) =>
      `Once the time is set, the invitation is sent here once. No one else${host ? `, ${host} included,` : ""} sees this address. Leave it empty to get no invitation.`,
    emailLabel: "Email for the invitation (optional)",
    invalidEmail: "Check the email address, or leave it empty to get no invitation.",
    invalidName: "A name can't hold a link or an address. Type just a name, up to 60 characters.",
    doneTitle: "Sent",
    failed: "That didn't go through. Try again.",
    full: "This meeting has as many painted answers as it has people, and takes no more.",
    legendFree: "Can't make it",
    legendPainted: "Can make it",
    lede: (host) =>
      host ? `Only the times you paint count as free; every other time goes to ${host} as one you can't make.` : "Only the times you paint count as free; every other time counts as one you can't make.",
    nameHelp: (host) => (host ? `${host} sees this name. Nobody else in the room does.` : "Nobody is shown this name. It only lets this device find your answer."),
    nameLabel: "Your name",
    nameMissing: "Type your name.",
    nothing: "Paint at least one time you can make.",
    notYours: "This answer can be changed only on the device that sent it. Nothing changed.",
    rateLimited: "Too many answers right now. Try again in a moment.",
    resend: "Send the changes",
    send: "Send",
    sending: "Sending…",
    sent: "Sent.",
    title: "Paint the times you can make",
  },
  privacy: "How we handle your data",
  returning: "Already answered? Continue with the same Google account to see and change your answer.",
  terms: (terms) =>
    `${terms.hostName ? `${terms.hostName} is finding` : "Finding"} ${lengthText(terms.durationMinutes, "en")} ${terms.rangeStart === terms.rangeEnd ? "on" : "between"} ${rangeText(terms)}.`,
  time: "Time",
  zone: (zone) => `Times are in ${zone}.`,
};

export const ROOM_COPY: Record<Language, RoomCopy> = { en, ko };
