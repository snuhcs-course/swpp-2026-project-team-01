"use client";

import { mergeCalendarEvents, ROOM_CALENDAR_LIMIT, type RoomAnswerView, type RoomCalendar, type RoomCalendarEvent, type RoomMeetingTerms, type RoomPaintedAnswer, type RoomProgress } from "@lib/contracts/group-meeting";
import { type MsSpan, msSpans, type RoomSpan, slotOverlaps, spansOfSlots } from "@lib/contracts/room-grid";
import { zoneLabel } from "@lib/contracts/timezone";
import { mealHours } from "@lib/contracts/meal-hours";
import { ROOM_GRID_HOURS } from "@lib/contracts/room-grid";
import { type ReactNode, useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { Brand, InkStage } from "@/app/_components/ink/chrome";
import { GoogleLogo } from "@/app/_components/ink/icons";
import { startDraft } from "./guest-start";
import { noticeOf } from "./notices";
import { ROOM_COPY, type RoomCopy } from "./room-copy";
import { gridSlots, RoomGrid, type SlotEvent } from "./room-grid";
import { browserLanguage, guestTimeZone, useGuestTimezone } from "./timezone";
import { cta } from "@/lib/analytics";
import { asksGoogleStart, isKakaoTalkBrowser, withGoogleStart, withoutGoogleStart } from "@/lib/in-app-browser";

// A room meeting's link (group-chat-scheduling design 4, D4, D15): a group
// meeting started from a KakaoTalk group. One thing at a time: the shared
// link first asks only how to answer, **구글 캘린더에서 일정 불러오기** or **구글 없이 직접
// 칠하기**; then one grid with one send. The Google way continues on the
// member's own link (RoomAnswer) after group-scheduling's consent; the
// painted way stays on the shared link (RoomMeeting), where the device's own
// answer comes back while it holds the edit token cookie. Every screen shows
// the done count and nothing about who is done.
//
// On the Google member's grid, before the first send (#552): a browser the
// shared link sent straight here is told its calendar is already connected;
// one collapsed control chooses which calendars are read, the primary one
// until then, so the path stays two taps; and a tap on a calendar event's
// block marks that event as a time the member can make, and another tap
// turns it back. While the browser holds the titles cookie its Google return
// set (as long as the marker, until the member signs out of this browser), each block is named by its event's title, on the grid
// itself and in each slot's accessible name, so the member can tell which
// event it is (2026-12-02); without it the grid is as before, with one quiet
// line that continues with Google again to bring the titles back. The titles
// come only to this page and the send carries only the freed events' times.
//
// One read carries the calendar list with every calendar's events
// (2026-12-02), so a tick redraws the grid on the page at once from the
// ticked calendars' events; the choice is saved behind it, latest only, and
// the view read again quietly once saved, which is then the truth again.
// Sending waits for that, so it sends the saved choice's fingerprint.

function RoomFrame({ children, progress, terms }: { readonly children: ReactNode; readonly progress: RoomProgress; readonly terms: RoomMeetingTerms }) {
  const copy = ROOM_COPY[terms.language];
  return (
    <InkStage locale={terms.language}>
      <div className="inner" data-screen="room-meeting">
        <header className="top site-header">
          <Brand />
        </header>
        <main className="room">
          <p className="room-kicker">{copy.kicker}</p>
          <h1>{terms.purpose}</h1>
          <p className="lede">{copy.terms(terms)}</p>
          <p className="room-count" data-room-count="">
            {copy.count(progress)}
          </p>
          {children}
        </main>
      </div>
    </InkStage>
  );
}

function Legend({ copy, freed = false, mode }: { readonly copy: RoomCopy; readonly freed?: boolean; readonly mode: "busy" | "free" }) {
  const words = mode === "busy" ? copy.answer : copy.painted;
  return (
    <ul className="rg-legend">
      {mode === "busy" ? (
        <li>
          <span aria-hidden className="rg-swatch locked" />
          {copy.answer.legendLocked}
        </li>
      ) : null}
      {freed ? (
        <li>
          <span aria-hidden className="rg-swatch freed" />
          {copy.answer.legendFreed}
        </li>
      ) : null}
      <li>
        <span aria-hidden className="rg-swatch painted" />
        {words.legendPainted}
      </li>
      <li>
        <span aria-hidden className="rg-swatch free" />
        {words.legendFree}
      </li>
    </ul>
  );
}

// How long a refusal asked to wait before trying again, in milliseconds.
function retryAfter(response: Response) {
  const seconds = Number(response.headers.get("retry-after"));
  return (Number.isFinite(seconds) && seconds > 0 ? Math.min(seconds, 10) : 2) * 1000 + 250;
}

// The slots any span covers.
function covered(slots: readonly string[], spans: readonly RoomSpan[]) {
  const ms = msSpans(spans);
  return new Set(slots.filter((slot) => slotOverlaps(slot, ms)));
}

function usePaint(initial: () => ReadonlySet<string>) {
  const [painted, setPainted] = useState(initial);
  const [dirty, setDirty] = useState(false);
  const paint = useCallback((next: ReadonlySet<string>) => {
    setPainted(next);
    setDirty(true);
  }, []);
  return { dirty, paint, painted, setDirty, setPainted };
}

// The screen after an answer is sent (the owner, 2026-12-04: it was unclear
// whether pressing send was the end): that it went, what happens next and
// where, and one button back to the grid (none once the meeting is closed).
// Focus moves to its heading when it follows a send, so a screen reader says
// it. The note is a fixed line of the page's copy, never one that names an event.
// invited: the answer as sent has an address (Google's, or one typed on a
// painted answer), so the screen promises the invitation by email.
function SentScreen({
  children,
  copy,
  focus,
  invited,
  note,
  onEdit,
  terms,
}: {
  readonly children?: ReactNode;
  readonly copy: RoomCopy;
  readonly focus: boolean;
  readonly invited: boolean;
  readonly note?: string | null;
  readonly onEdit: (() => void) | null;
  readonly terms: RoomMeetingTerms;
}) {
  const id = useId();
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (focus) heading.current?.focus();
  }, [focus]);
  return (
    <section aria-labelledby={`${id}-title`} className="room-card room-sent">
      <span aria-hidden className="room-sent-mark">
        ✓
      </span>
      <h2 aria-describedby={`${id}-next`} id={`${id}-title`} ref={heading} tabIndex={-1}>
        {copy.sentScreen.title}
      </h2>
      <p className="lede" id={`${id}-next`}>
        {copy.sentScreen.next(terms.hostName, invited, terms.roomPosts)}
      </p>
      <p className="fine">
        {copy.sentScreen.rest}
        {onEdit ? ` ${copy.sentScreen.change}` : ""}
      </p>
      {note ? <p className="room-status">{note}</p> : null}
      {onEdit ? (
        <div className="room-sent-actions">
          <button className="secondary-btn" onClick={onEdit} type="button">
            {copy.sentScreen.edit}
          </button>
        </div>
      ) : null}
      {children}
    </section>
  );
}

// Focus for the grid's heading when 답 바꾸기 opened it, so focus does not fall to the page.
function useFocusWhen(on: boolean) {
  const ref = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (on) ref.current?.focus();
  }, [on]);
  return ref;
}

// The grid of a meeting named for a meal opens an hour before the meal, so a
// phone shows the hours that matter without scrolling past the morning
// (design 26); one tap shows the whole day again.
function useMealHours(purpose: string) {
  const meal = mealHours(purpose);
  const start = meal ? Math.max(ROOM_GRID_HOURS[0], Number(meal.start.slice(0, 2)) - 1) : ROOM_GRID_HOURS[0];
  const [whole, setWhole] = useState(false);
  return { fromHour: whole ? ROOM_GRID_HOURS[0] : start, trimmed: !whole && start > ROOM_GRID_HOURS[0], showWhole: () => setWhole(true) };
}

function EarlierTimes({ copy, hours }: { readonly copy: RoomCopy; readonly hours: ReturnType<typeof useMealHours> }) {
  return hours.trimmed ? (
    <button className="link-btn faint rg-earlier" onClick={hours.showWhole} type="button">
      {copy.earlier(hours.fromHour)}
    </button>
  ) : null;
}

function Closed({ copy, progress, terms, text }: { readonly copy: RoomCopy; readonly progress?: RoomProgress; readonly terms: RoomMeetingTerms; readonly text?: string }) {
  const fullRoom = !text && !terms.hostName && terms.roomPosts && !!progress && progress.participants > 0 && progress.done >= progress.participants;
  return (
    <section aria-labelledby="room-closed" className="room-card">
      <h2 id="room-closed">{fullRoom ? copy.fullClosedTitle : copy.closedTitle}</h2>
      <p className="lede" role="status">
        {text ?? (fullRoom ? copy.fullClosed : copy.closed(terms.hostName, terms.roomPosts))}
      </p>
    </section>
  );
}

// ---------------------------------------------------------------------------
// The shared link, /g/{token}

export function RoomMeeting({
  answeredWithGoogle = false,
  mine,
  progress: initialProgress,
  terms,
  token,
}: {
  readonly terms: RoomMeetingTerms;
  readonly token: string;
  readonly progress: RoomProgress;
  // The painted answer this device holds, read from its edit token cookie.
  readonly mine: RoomPaintedAnswer | null;
  // This browser answered with Google, so it is not offered painting too.
  readonly answeredWithGoogle?: boolean;
}) {
  const copy = ROOM_COPY[terms.language];
  const [progress, setProgress] = useState(initialProgress);
  const [painting, setPainting] = useState(Boolean(mine));
  const [notice, setNotice] = useState<string | null>(null);

  // A Google return that did not finish lands here, with its notice.
  useEffect(() => {
    const google = new URLSearchParams(window.location.search).get("google");
    if (!google) return;
    setNotice(noticeOf(copy.notice, google));
    window.history.replaceState(null, "", window.location.pathname);
  }, [copy]);

  let body: ReactNode;
  if (!initialProgress.open) body = <Closed copy={copy} progress={initialProgress} terms={terms} text={mine ? copy.closed(terms.hostName, terms.roomPosts) : undefined} />;
  else if (painting) body = <PaintAnswer copy={copy} mine={mine} onBack={mine ? null : () => setPainting(false)} onProgress={setProgress} terms={terms} token={token} />;
  else body = <Landing answeredWithGoogle={answeredWithGoogle} copy={copy} notice={notice} onPaint={() => setPainting(true)} terms={terms} token={token} />;

  return (
    <RoomFrame progress={progress} terms={terms}>
      {body}
    </RoomFrame>
  );
}

function Landing({
  answeredWithGoogle,
  copy,
  notice,
  onPaint,
  terms,
  token,
}: {
  readonly answeredWithGoogle: boolean;
  readonly copy: RoomCopy;
  readonly notice: string | null;
  readonly onPaint: () => void;
  readonly terms: RoomMeetingTerms;
  readonly token: string;
}) {
  const timezone = useGuestTimezone();
  const google = useRef<HTMLFormElement>(null);
  const [bookingId, setBookingId] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // The hidden form posts once it carries the new participation's booking identifier.
  useEffect(() => {
    if (bookingId) google.current?.submit();
  }, [bookingId]);

  async function continueWithGoogle(zone = timezone.zone) {
    setBusy(true);
    setError(null);
    const started = await startDraft({ kind: "group", token }, zone);
    if (started.ok) return setBookingId(started.bookingId);
    setBusy(false);
    setError(started.message);
  }

  // KakaoTalk's browser sent this link to the phone's own browser with
  // GOOGLE_START (lib/in-app-browser): the member already pressed the Google
  // button there, so it is pressed again for them, once. The query leaves the
  // address first, so a reload or Back shows the page as it is.
  const autoStarted = useRef(false);
  useEffect(() => {
    if (autoStarted.current || !asksGoogleStart(window.location.search)) return;
    autoStarted.current = true;
    window.history.replaceState(null, "", withoutGoogleStart(window.location.href));
    if (isKakaoTalkBrowser(navigator.userAgent)) return;
    void continueWithGoogle(guestTimeZone());
    // continueWithGoogle reads only the token, which this page keeps.
  }, []);

  return (
    <section aria-label={copy.kicker} className="room-start">
      <form action="/connections/google/start" hidden method="post" ref={google}>
        <input name="purpose" type="hidden" value="request" />
        <input name="bookingId" type="hidden" value={bookingId} />
        <input name="timezone" type="hidden" value={timezone.zone} />
        <input name="language" type="hidden" value={browserLanguage()} />
      </form>
      <button className="gbtn" data-google-start={withGoogleStart(`/g/${encodeURIComponent(token)}`)} disabled={busy} onClick={() => void continueWithGoogle()} type="button">
        <GoogleLogo />
        {copy.google}
      </button>
      <p className="fine">{copy.googleNote(terms.hostName)}</p>
      {answeredWithGoogle ? (
        <p className="fine">{copy.answeredWithGoogle}</p>
      ) : (
        <>
          <button className="secondary-btn" disabled={busy} onClick={onPaint} type="button">
            {copy.paint}
          </button>
          <p className="fine">{copy.paintNote}</p>
          <p className="fine">{copy.returning}</p>
        </>
      )}
      <div aria-live="polite" className="room-status error" role="status">
        {error ?? notice}
      </div>
      <p className="alt">
        <a href="/privacy">{copy.privacy}</a>
      </p>
    </section>
  );
}

// startEditing: the grid of a sent answer straight away, as after 답 바꾸기 (the tests' way in).
export function PaintAnswer({
  copy,
  mine,
  onBack,
  onProgress,
  startEditing = false,
  terms,
  token,
}: {
  readonly copy: RoomCopy;
  readonly startEditing?: boolean;
  readonly mine: RoomPaintedAnswer | null;
  readonly onBack: (() => void) | null;
  readonly onProgress: (progress: RoomProgress) => void;
  readonly terms: RoomMeetingTerms;
  readonly token: string;
}) {
  const id = useId();
  const words = copy.painted;
  const slots = useMemo(() => gridSlots(terms.rangeStart, terms.rangeEnd, terms.timezone), [terms]);
  const { dirty, paint, painted, setDirty } = usePaint(() => covered(slots, mine?.available ?? []));
  const hours = useMealHours(terms.purpose);
  const [name, setName] = useState(mine?.name ?? "");
  // The address typed for the invitation, and the one the answer holds as sent.
  const [email, setEmail] = useState(mine?.email ?? "");
  const [savedEmail, setSavedEmail] = useState(mine?.email ?? "");
  const [answerId, setAnswerId] = useState(mine?.answerId ?? null);
  const [sent, setSent] = useState(Boolean(mine));
  // This send closed the meeting.
  const [filled, setFilled] = useState(false);
  // After a send the sent screen stands in for the grid, until the member asks to change the answer.
  const [editing, setEditing] = useState(startEditing);
  const [reopened, setReopened] = useState(false);
  const gridHeading = useFocusWhen(reopened);
  const [justSent, setJustSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<{ readonly error: boolean; readonly text: string } | null>(null);
  const [closed, setClosed] = useState(false);
  const none = useMemo(() => new Set<string>(), []);

  async function post() {
    const response = await fetch(`/g/${encodeURIComponent(token)}/answer`, {
      // An empty field sends no email at all: the server reads its absence as
      // none, so clearing a stored address is sending without one.
      body: JSON.stringify({ available: spansOfSlots(painted), name: name.trim(), ...(email.trim() ? { email: email.trim() } : {}), ...(answerId ? { answer: answerId } : {}) }),
      headers: { "content-type": "application/json" },
      method: "POST",
    });
    return { body: (await response.json().catch(() => ({}))) as { answerId?: string; code?: string; progress?: RoomProgress }, response };
  }

  async function send() {
    if (!name.trim()) return setStatus({ error: true, text: words.nameMissing });
    if (painted.size === 0) return setStatus({ error: true, text: words.nothing });
    setBusy(true);
    setStatus({ error: false, text: words.sending });
    try {
      let { body, response } = await post();
      // An answer changes at most every few seconds: wait as asked, then once more.
      if (body.code === "too_soon") {
        await new Promise((resolve) => setTimeout(resolve, retryAfter(response)));
        ({ body, response } = await post());
      }
      if (response.ok && body.answerId && body.progress) {
        setAnswerId(body.answerId);
        setSavedEmail(email.trim());
        setSent(true);
        setEditing(false);
        setReopened(false);
        setJustSent(true);
        setDirty(false);
        setFilled(!body.progress.open);
        onProgress(body.progress);
        setStatus({ error: false, text: words.sent });
      } else if (body.code === "group_closed") {
        setClosed(true);
      } else {
        const texts: Readonly<Record<string, string>> = {
          answered_with_google: words.answeredWithGoogle,
          busy: words.busy,
          invalid_email: words.invalidEmail,
          invalid_name: words.invalidName,
          not_your_answer: words.notYours,
          painted_full: words.full,
          rate_limited: words.rateLimited,
          too_soon: words.busy,
        };
        setStatus({ error: true, text: noticeOf(texts, body.code ?? null) ?? words.failed });
      }
    } catch {
      setStatus({ error: true, text: words.failed });
    }
    setBusy(false);
  }

  // The refusal is named by the field it is about, which points at the status line.
  const nameInvalid = status?.text === words.nameMissing || status?.text === words.invalidName;
  const emailInvalid = status?.text === words.invalidEmail;

  if (closed) return <Closed copy={copy} terms={terms} />;
  if (sent && !editing) {
    const edit = () => {
      setStatus(null);
      setEditing(true);
      setReopened(true);
    };
    // The answer that brought the done count to the number closed the meeting (design 28): nothing is left to change.
    if (filled) return <SentScreen copy={copy} focus={justSent} invited={Boolean(savedEmail)} note={copy.sentScreen.full} onEdit={null} terms={terms} />;
    return <SentScreen copy={copy} focus={justSent} invited={Boolean(savedEmail)} onEdit={edit} terms={terms} />;
  }

  return (
    <section aria-labelledby={`${id}-title`} className="room-card">
      <h2 id={`${id}-title`} ref={gridHeading} tabIndex={-1}>
        {sent ? words.doneTitle : words.title}
      </h2>
      <p className="lede">{sent ? words.doneLede(terms.hostName, Boolean(savedEmail), terms.roomPosts) : words.lede(terms.hostName)}</p>
      <div className="room-name">
        <label htmlFor={`${id}-name`}>{words.nameLabel}</label>
        <input
          aria-describedby={nameInvalid ? `${id}-name-help ${id}-status` : `${id}-name-help`}
          aria-invalid={nameInvalid ? true : undefined}
          autoComplete="name"
          id={`${id}-name`}
          maxLength={60}
          onChange={(event) => {
            setName(event.target.value);
            setDirty(true);
          }}
          value={name}
        />
        <p className="field-help" id={`${id}-name-help`}>
          {words.nameHelp(terms.hostName)}
        </p>
      </div>
      {/* Optional, for the invitation (design 20). Kept out of session replay
          and autocapture as the grid is: the address is for the invitation alone. */}
      <div className="room-name ph-no-capture">
        <label htmlFor={`${id}-email`}>{words.emailLabel}</label>
        <input
          aria-describedby={emailInvalid ? `${id}-email-help ${id}-status` : `${id}-email-help`}
          aria-invalid={emailInvalid ? true : undefined}
          autoComplete="email"
          id={`${id}-email`}
          inputMode="email"
          maxLength={320}
          onChange={(event) => {
            setEmail(event.target.value);
            setDirty(true);
          }}
          type="email"
          value={email}
        />
        <p className="field-help" id={`${id}-email-help`}>
          {words.emailHelp(terms.hostName)}
        </p>
      </div>
      <Legend copy={copy} mode="free" />
      <p className="fine" id={`${id}-hint`}>
        {copy.gridHint} <span className="rg-touch">{copy.gridScroll} </span>{copy.zone(zoneLabel(terms.timezone))} <span className="sr-only">{copy.gridKeys}</span>
      </p>
      <EarlierTimes copy={copy} hours={hours} />
      <div className="rg-board ph-no-capture">
        <RoomGrid
          fromHour={hours.fromHour}
          describedBy={`${id}-hint`}
          disabled={busy}
          labels={copy}
          locked={none}
          mode="free"
          onChange={paint}
          painted={painted}
          rangeEnd={terms.rangeEnd}
          rangeStart={terms.rangeStart}
          timeZone={terms.timezone}
        />
      </div>
      <div className="room-actions">
        <button className="primary-btn" disabled={busy || (sent && !dirty)} onClick={() => void send()} type="button" {...cta("guest_submit_availability")}>
          {busy ? words.sending : sent ? words.resend : words.send}
        </button>
        {onBack && !sent ? (
          <button className="link-btn faint" disabled={busy} onClick={onBack} type="button">
            {copy.back}
          </button>
        ) : null}
        {sent ? (
          <button className="link-btn faint" disabled={busy} onClick={() => setEditing(false)} type="button">
            {copy.sentScreen.keep}
          </button>
        ) : null}
        <p aria-live="polite" className={`room-status${status?.error ? " error" : ""}`} id={`${id}-status`} role="status">
          {status?.text ?? ""}
        </p>
      </div>
    </section>
  );
}

// ---------------------------------------------------------------------------
// A Google member's own link, /booking/{bookingId}

// One calendar event on the grid, named by its start and end.
function eventKey(event: RoomSpan) {
  return `${event.start}|${event.end}`;
}

// titles: null when the view carries none.
type GridEvent = { readonly key: string; readonly span: readonly MsSpan[]; readonly titles: readonly string[] | null; readonly more: number };

/**
 * The event a press on a slot flips: of the events that cover it, the shortest
 * one still busy, which the press frees, or once all are free the shortest,
 * which it turns back; null where no event covers the slot. So a meeting
 * inside an all-day event is freed alone, and its block is named for it.
 */
export function eventUnder(slot: string, events: readonly GridEvent[], freed: ReadonlySet<string>) {
  const length = (event: GridEvent) => (event.span[0] ? event.span[0].end - event.span[0].start : 0);
  const over = events.filter((event) => slotOverlaps(slot, event.span)).sort((a, b) => length(a) - length(b));
  const busy = over.find((event) => !freed.has(event.key));
  const event = busy ?? over[0];
  return event ? { event, frees: Boolean(busy) } : null;
}

// Which calendars are read for busy times, listed beside or above the grid
// from the start (the owner's call on 2026-12-02: a member should see the
// choice without opening anything): the primary calendar alone until the
// member ticks others. The list and each calendar's events come with the
// view; a tick is the page's choice at once (RoomAnswer saves it behind).
function CalendarChoice({
  calendars,
  chosen,
  copy,
  disabled,
  error,
  onChoose,
  saving,
}: {
  // null: the list could not be read.
  readonly calendars: readonly RoomCalendar[] | null;
  readonly chosen: ReadonlySet<string>;
  readonly copy: RoomCopy;
  readonly disabled: boolean;
  readonly error: string | null;
  readonly onChoose: (next: ReadonlySet<string>) => void;
  readonly saving: boolean;
}) {
  const id = useId();
  const words = copy.answer.calendars;
  // Open from the start. On a phone the list sits above the grid and folds
  // away when the choice is confirmed, leaving one line that opens it again;
  // beside the grid on a wide screen it always shows (room-grid.css).
  const [open, setOpen] = useState(true);
  const root = useRef<HTMLDivElement>(null);

  // On a phone (below the width at which the list stands beside the grid),
  // 확인 folds the list and brings the grid into view in its place.
  function fold() {
    setOpen(false);
    if (!window.matchMedia(ROOM_SIDE_LIST).matches) {
      root.current?.closest(".room-card")?.querySelector(".rg-board")?.scrollIntoView({ block: "start" });
    }
  }

  return (
    <div className={`room-calendars${open ? "" : " is-closed"}`} ref={root}>
      <button aria-controls={`${id}-panel`} aria-expanded={open} className="link-btn room-calendars-open" disabled={disabled} onClick={() => setOpen(true)} type="button">
        {words.open}
      </button>
      <fieldset className="room-calendars-panel" id={`${id}-panel`}>
        <legend>{words.title}</legend>
        <p className="fine">{words.help}</p>
        {calendars ? (
          <>
            <ul>
              {calendars.map((calendar) => (
                <li key={calendar.id}>
                  <label>
                    <input
                      checked={chosen.has(calendar.id)}
                      disabled={disabled}
                      onChange={(event) => {
                        const next = new Set(chosen);
                        if (event.target.checked) next.add(calendar.id);
                        else next.delete(calendar.id);
                        onChoose(next);
                      }}
                      type="checkbox"
                    />
                    <span className="room-calendar-name">{calendar.listed ? calendar.summary : words.unlisted}</span>
                    {calendar.primary ? <span className="room-calendar-tag">{words.primary}</span> : null}
                    {calendar.state === "failed" ? (
                      <span className="room-calendar-tag">{words.unreadable}</span>
                    ) : calendar.state === "read" ? null : (
                      // Left unread (slow, or past the calendars one view reads): it is read once ticked.
                      <span className="room-calendar-tag">{words.unread}</span>
                    )}
                  </label>
                </li>
              ))}
            </ul>
            <p aria-live="polite" className="fine room-calendars-saving" role="status">
              {saving ? words.saving : ""}
            </p>
            <button className="secondary-btn room-calendars-done" onClick={fold} type="button">
              {words.save}
            </button>
          </>
        ) : null}
        <p aria-live="polite" className="room-status error" role="status">
          {error ?? (calendars ? "" : words.unavailable)}
        </p>
      </fieldset>
    </div>
  );
}

// From this width the calendar list stands beside the grid (room-grid.css).
const ROOM_SIDE_LIST = "(min-width: 960px)";

const sameSet = (a: ReadonlySet<string>, b: ReadonlySet<string>) => a.size === b.size && [...a].every((key) => b.has(key));
const selectedOf = (calendars: readonly RoomCalendar[]) => new Set(calendars.filter((calendar) => calendar.selected).map((calendar) => calendar.id));

/**
 * The events the grid shows for a choice of calendars before it is saved: the
 * chosen calendars' events merged as the server merges a view's (the list's
 * order); the view's own events when the choice is the one it was read with.
 */
export function eventsForChoice(view: Pick<RoomAnswerView, "calendars" | "events">, choice: ReadonlySet<string> | null): readonly RoomCalendarEvent[] {
  if (!view.calendars || !choice || sameSet(choice, selectedOf(view.calendars))) return view.events;
  return mergeCalendarEvents(view.calendars.filter((calendar) => choice.has(calendar.id) && calendar.events).map((calendar) => calendar.events!));
}

export function RoomAnswer({
  bookingId,
  done: sentBefore,
  groupToken,
  otherAccountPath,
  progress: initialProgress,
  terms,
}: {
  readonly bookingId: string;
  // The shared link, for someone else at a browser it sent here.
  readonly otherAccountPath?: string;
  // The shared link's token, to continue with Google again for the titles.
  readonly groupToken?: string;
  // Whether the member had already sent, so the heading is right before the grid loads.
  readonly done: boolean;
  readonly progress: RoomProgress;
  readonly terms: RoomMeetingTerms;
}) {
  const copy = ROOM_COPY[terms.language];
  const words = copy.answer;
  const id = useId();
  const timezone = useGuestTimezone();
  const slots = useMemo(() => gridSlots(terms.rangeStart, terms.rangeEnd, terms.timezone), [terms]);
  const [view, setView] = useState<RoomAnswerView | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<{ readonly error: boolean; readonly text: string } | null>(null);
  // After a send the sent screen stands in for the grid, until the member asks to change the answer.
  const [editing, setEditing] = useState(false);
  const [reopened, setReopened] = useState(false);
  const gridHeading = useFocusWhen(reopened);
  const [justSent, setJustSent] = useState(false);
  const { dirty, paint, painted, setDirty, setPainted } = usePaint(() => new Set<string>());
  const hours = useMealHours(terms.purpose);
  // The calendar events marked as times the member can make, each by its key.
  const [freed, setFreed] = useState<ReadonlySet<string>>(() => new Set());
  // The calendars ticked on the page; the last non-empty choice, which the
  // grid is drawn from; and the last choice saved. A tick is saved behind the
  // grid: the latest waiting tick, the save queue running, and whether the
  // boxes were left empty (said, not saved).
  const [chosen, setChosen] = useState<ReadonlySet<string>>(() => new Set());
  const [drawn, setDrawn] = useState<ReadonlySet<string> | null>(null);
  const [saving, setSaving] = useState(false);
  const [listError, setListError] = useState<string | null>(null);
  const saved = useRef<ReadonlySet<string>>(new Set());
  const wanted = useRef<ReadonlySet<string> | null>(null);
  // Resolves to whether every tick was saved and the view read back after it.
  const queue = useRef<Promise<boolean> | null>(null);
  const empty = useRef(false);
  // Reads of the view are numbered, and one older than the last applied is
  // dropped, so a slow read cannot undo a newer one or a send.
  const reads = useRef(0);
  const applied = useRef(0);
  // The latest view, for a send that waited for a save and the read after it.
  const viewRef = useRef<RoomAnswerView | null>(null);
  // Continuing with Google again: the new draft the hidden form starts consent for.
  const again = useRef<HTMLFormElement>(null);
  const [againId, setAgainId] = useState("");
  useEffect(() => {
    if (againId) again.current?.submit();
  }, [againId]);
  // Until the first answer arrives the grid is drawn whole and empty, so the
  // busy times only change its colours.
  const progress = view?.progress ?? initialProgress;

  // A view read is the truth for the saved choice: the boxes and the grid
  // follow it, unless a newer tick waits to be saved or the boxes were left
  // empty.
  const apply = useCallback(
    (next: RoomAnswerView) => {
      viewRef.current = next;
      setView(next);
      // Before the first send the painted times are the page's own: a reload
      // (new calendars, a changed calendar) keeps them, and a slot an event
      // now covers shows and is sent as the event while it counts as busy.
      // After it, they are what was sent.
      setPainted((before) => (next.done ? covered(slots, next.unavailable) : before));
      if (next.done) setDirty(false);
      if (next.calendars) {
        const selected = selectedOf(next.calendars);
        saved.current = selected;
        if (!wanted.current && !empty.current) {
          setChosen(selected);
          setDrawn(selected);
        }
      }
    },
    [setDirty, setPainted, slots],
  );

  const load = useCallback(async (after?: { readonly error: boolean; readonly text: string } | "already") => {
    setLoading(true);
    const read = (reads.current += 1);
    try {
      const response = await fetch(`/api/requests/${encodeURIComponent(bookingId)}/room-answer`, { cache: "no-store" });
      if (!response.ok) throw new Error(String(response.status));
      const next = (await response.json()) as RoomAnswerView;
      if (read < applied.current) return setLoading(false);
      applied.current = read;
      apply(next);
      // The shared link sent this browser here with no Google screen.
      const already = after === "already" && next.calendar === "read" ? { error: false, text: next.done ? words.alreadyDone : words.alreadyConnected } : null;
      const told = after === "already" ? already : after;
      setStatus(told ?? (next.calendar === "read" && !next.done ? { error: false, text: words.loaded(next.busy.length) } : null));
    } catch {
      setStatus({ error: true, text: words.calendarUnavailable });
    }
    setLoading(false);
  }, [apply, bookingId, words]);

  // Whether the shared link sent this browser here, read once from the query
  // before it is cleared, so a second run of the effect still knows.
  const skipped = useRef<boolean | null>(null);
  const [arrived, setArrived] = useState(false);
  useEffect(() => {
    const google = new URLSearchParams(window.location.search).get("google");
    if (skipped.current === null) skipped.current = google === "already";
    setArrived(skipped.current);
    if (google) window.history.replaceState(null, "", window.location.pathname);
    void load(skipped.current ? "already" : undefined);
  }, [load]);

  // The events the grid shows before the first send: those of the ticked
  // calendars, drawn on the page at once (eventsForChoice), and the view's
  // own once the choice is saved and read again.
  const shown = useMemo(() => (view && !view.done ? eventsForChoice(view, drawn) : []), [drawn, view]);
  // An event marked free stays so while the grid still shows it.
  useEffect(() => {
    const keys = new Set(shown.map(eventKey));
    setFreed((before) => ([...before].every((key) => keys.has(key)) ? before : new Set([...before].filter((key) => keys.has(key)))));
  }, [shown]);

  // Before the first send every calendar event is its own block: a slot is
  // locked while any event that covers it still counts as busy, and freed once
  // all of them are marked free. After it, the grid shows what was sent.
  const events = useMemo<GridEvent[]>(
    () => shown.map((event) => ({ key: eventKey(event), more: event.more ?? 0, span: msSpans([event]), titles: view?.named ? (event.titles ?? []) : null })),
    [shown, view],
  );
  const locked = useMemo(
    () => covered(slots, view && !view.done ? shown.filter((event) => !freed.has(eventKey(event))) : (view?.busy ?? [])),
    [freed, shown, slots, view],
  );
  const freedSlots = useMemo(() => {
    const all = covered(slots, shown);
    return new Set([...all].filter((slot) => !locked.has(slot)));
  }, [locked, shown, slots]);

  // An event's own start and end on the meeting's clock, as its block says
  // them under the titles; a day or longer is "all day".
  const timeOf = useMemo(() => {
    const clock = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", hourCycle: "h23", minute: "2-digit", timeZone: terms.timezone });
    return (event: GridEvent) => {
      const span = event.span[0];
      if (!span) return undefined;
      return span.end - span.start >= 86_400_000 ? words.allDay : `${clock.format(span.start)}–${clock.format(span.end)}`;
    };
  }, [terms.timezone, words.allDay]);

  // On a view with titles, each calendar slot's event, the one a press there
  // flips, with its titles, so the grid names the block where the press
  // would pick it; none without.
  const named = useMemo(() => {
    if (!view?.named) return undefined;
    const map = new Map<string, SlotEvent>();
    for (const slot of [...locked, ...freedSlots]) {
      const under = eventUnder(slot, events, freed);
      if (under) map.set(slot, { key: under.event.key, more: under.event.more, time: timeOf(under.event), titles: under.event.titles ?? [] });
    }
    return map;
  }, [events, freed, freedSlots, locked, timeOf, view]);

  // Flips the event under a slot (eventUnder) and says which one it was, and
  // that another press turns it back only when it does: an event freed inside
  // a longer one still busy gives the next press to the longer one.
  function toggleEvent(slot: string) {
    const under = eventUnder(slot, events, freed);
    if (!under) return;
    const next = new Set(freed);
    if (under.frees) next.add(under.event.key);
    else next.delete(under.event.key);
    setFreed(next);
    const name = under.event.titles ? { more: under.event.more, titles: under.event.titles } : null;
    const after = eventUnder(slot, events, next);
    const undo = after?.event.key === under.event.key && !after.frees;
    setStatus({ error: false, text: under.frees ? words.eventFreed(name, undo) : words.eventBusy(name) });
  }

  // A tick: the grid is drawn from the ticked calendars at once, and the
  // choice is saved behind it. At least one calendar is read: an empty choice
  // is said, not saved, and the grid keeps the last one.
  function choose(next: ReadonlySet<string>) {
    // calendar.select takes at most ROOM_CALENDAR_LIMIT: a tick past it is refused here and said.
    if (next.size > ROOM_CALENDAR_LIMIT) return setListError(words.calendars.limit(ROOM_CALENDAR_LIMIT));
    setChosen(next);
    empty.current = next.size === 0;
    if (next.size === 0) return setListError(words.calendars.none);
    setListError(null);
    setDrawn(next);
    wanted.current = next;
    queue.current ??= drain().finally(() => {
      queue.current = null;
    });
  }

  async function saveChoice(ids: readonly string[]) {
    try {
      const response = await fetch(`/api/requests/${encodeURIComponent(bookingId)}/commands`, {
        body: JSON.stringify({ expectedRevision: null, input: { calendarIds: ids }, operation: "calendar.select", retryKey: crypto.randomUUID() }),
        headers: { "content-type": "application/json" },
        method: "POST",
      });
      const body = (await response.json().catch(() => null)) as { ok?: boolean } | null;
      return response.ok && Boolean(body?.ok);
    } catch {
      return false;
    }
  }

  // The view read again with no loading state, so the grid stays usable;
  // whether it was read.
  async function refresh() {
    const read = (reads.current += 1);
    try {
      const response = await fetch(`/api/requests/${encodeURIComponent(bookingId)}/room-answer`, { cache: "no-store" });
      if (!response.ok) return false;
      const next = (await response.json()) as RoomAnswerView;
      if (read >= applied.current) {
        applied.current = read;
        apply(next);
      }
      return true;
    } catch {
      // The page keeps what it shows; a send it no longer matches is held back (send).
      return false;
    }
  }

  // Saves the latest tick, and any made meanwhile, the latest only; once all
  // are saved, reads the view again quietly, which is then the truth. A save
  // that fails ticks the boxes back to the last choice saved, redraws, and
  // says so in the list. Resolves to whether the last tick was saved and the
  // view read back, which a send waiting on it needs (send).
  async function drain() {
    setSaving(true);
    let ok = true;
    while (wanted.current) {
      let changed = false;
      let failed = false;
      while (wanted.current) {
        const ids = [...wanted.current];
        wanted.current = null;
        if (await saveChoice(ids)) {
          saved.current = new Set(ids);
          changed = true;
          failed = false;
        } else failed = true;
      }
      ok = !failed;
      if (failed) {
        setListError(words.calendars.failed);
        empty.current = false;
        setChosen(saved.current);
        setDrawn(saved.current);
      }
      if (changed) {
        if (!(await refresh())) ok = false;
        else if (!failed && !wanted.current) setStatus({ error: false, text: words.calendars.saved });
      }
    }
    setSaving(false);
    return ok;
  }

  // The titles' way back: a new start on the shared link, then Google, whose
  // return proves the same address and comes back here with the titles cookie.
  async function continueAgain() {
    if (!groupToken) return;
    setBusy(true);
    const started = await startDraft({ kind: "group", token: groupToken }, timezone.zone, { fresh: true });
    if (started.ok) return setAgainId(started.bookingId);
    setBusy(false);
    setStatus({ error: true, text: started.message });
  }

  async function post(current: RoomAnswerView) {
    // The view it sends for, which a save that just finished may have read again.
    const busyNow = covered(slots, current.done ? current.busy : current.events.filter((event) => !freed.has(eventKey(event))));
    const response = await fetch(`/api/requests/${encodeURIComponent(bookingId)}/commands`, {
      body: JSON.stringify({
        expectedRevision: null,
        input: {
          fingerprint: current.done ? null : current.fingerprint,
          // A slot painted over an event marked free is a time they can't make.
          unavailable: spansOfSlots([...painted].filter((slot) => !busyNow.has(slot))),
          // Only the freed events' times: their titles never leave the page.
          ...(current.done ? {} : { free: current.events.filter((event) => freed.has(eventKey(event))).map(({ end, start }) => ({ end, start })) }),
        },
        operation: "request.group.room_answer",
        retryKey: crypto.randomUUID(),
      }),
      headers: { "content-type": "application/json" },
      method: "POST",
    });
    return {
      body: (await response.json().catch(() => null)) as { ok?: boolean; result?: { progress: RoomProgress }; error?: { category?: string; reason?: string } } | null,
      response,
    };
  }

  async function send() {
    if (!view) return;
    // The calendars the grid showed when 이대로 보내기 was pressed.
    const shownChoice = drawn;
    setBusy(true);
    setStatus({ error: false, text: words.sending });
    try {
      // A tick still being saved, and the view read after it, come first, so
      // the send names the saved choice's fingerprint. A tick that could not
      // be saved sends nothing: the boxes are back on the saved choice, which
      // the member can look at and send.
      if (queue.current && !(await queue.current)) {
        setStatus({ error: true, text: words.calendars.failed });
        return;
      }
      const current = viewRef.current ?? view;
      // The grid showed another choice than the view was read with (a read
      // after a save that did not come back): read it again, send nothing.
      if (!current.done && current.calendars && shownChoice && !sameSet(shownChoice, selectedOf(current.calendars))) {
        await load({ error: false, text: words.stale });
        return;
      }
      let { body, response } = await post(current);
      // An answer changes at most every few seconds: wait, then once more.
      if (body?.error?.reason === "answer_changed_recently") {
        await new Promise((resolve) => setTimeout(resolve, retryAfter(response)));
        ({ body, response } = await post(current));
      }
      if (body?.ok && body.result) {
        // What was sent is now the answer: the events left as busy.
        const sent: RoomAnswerView = {
          ...current,
          busy: current.done ? current.busy : current.events.filter((event) => !freed.has(eventKey(event))).map(({ end, start }) => ({ end, start })),
          calendars: null,
          done: true,
          events: [],
          fingerprint: null,
          progress: body.result.progress,
        };
        // A read still on its way is older than this answer.
        applied.current = reads.current += 1;
        viewRef.current = sent;
        setView(sent);
        setEditing(false);
        setReopened(false);
        setJustSent(true);
        setFreed(new Set());
        setDirty(false);
        setStatus({ error: false, text: words.sent });
      } else if (body?.error?.category === "stale_revision") {
        await load({ error: false, text: words.stale });
      } else if (body?.error?.category === "request_closed") {
        await load();
      } else {
        setStatus({ error: true, text: body?.error?.category === "rate_limited" ? words.busy : words.failed });
      }
    } catch {
      setStatus({ error: true, text: words.failed });
    } finally {
      setBusy(false);
    }
  }

  if (view && !view.progress.open) {
    return (
      <RoomFrame progress={view.progress} terms={terms}>
        {justSent ? (
          // The answer that filled the meeting: it went, and nothing is left to change.
          <SentScreen copy={copy} focus invited note={copy.sentScreen.full} onEdit={null} terms={terms} />
        ) : (
          <Closed copy={copy} progress={view.progress} terms={terms} text={view.done ? words.closed(terms.hostName, terms.roomPosts) : undefined} />
        )}
      </RoomFrame>
    );
  }

  const done = view?.done ?? sentBefore;
  const signOut = (
    // Forgets this browser: its room cookies expire and it goes to the shared link; the answer stays.
    <form action={`/api/requests/${encodeURIComponent(bookingId)}/room-sign-out`} className="room-sign-out" method="post">
      <button className="link-btn faint" type="submit">
        {words.signOut}
      </button>
      <p className="fine">{words.signOutHelp}</p>
    </form>
  );
  // A sent answer shows the sent screen, not the grid, until the member asks to change it:
  // from the first render for a member who had sent, before the view loads.
  if (done && !editing) {
    const edit = () => {
      setStatus(null);
      setEditing(true);
      setReopened(true);
    };
    return (
      <RoomFrame progress={progress} terms={terms}>
        <SentScreen copy={copy} focus={justSent} invited note={status?.text === words.alreadyDone ? words.alreadyDone : null} onEdit={edit} terms={terms}>
          {arrived && otherAccountPath ? (
            <a className="link-btn faint" href={otherAccountPath}>
              {words.otherAccount}
            </a>
          ) : null}
          {signOut}
        </SentScreen>
      </RoomFrame>
    );
  }
  // A member without a Calendar grant paints by hand on an empty grid
  // (2026-12-11); only a calendar that cannot be read now keeps it shut.
  const ready = Boolean(view && view.calendar !== "unavailable");
  const toggles = ready && !done && locked.size + freedSlots.size > 0;
  const unnamed = Boolean(view && !view.done && view.calendar === "read" && !view.named && view.events.length > 0 && groupToken);

  return (
    <RoomFrame progress={progress} terms={terms}>
      <section aria-busy={loading} aria-labelledby={`${id}-title`} className="room-card">
        {/* Head, list, body: the order a screen reader meets them. From 960px the list stands beside the head and body and stays in view while the page scrolls (room-grid.css). */}
        <div className="room-head">
          <h2 id={`${id}-title`} ref={gridHeading} tabIndex={-1}>
            {done ? words.doneTitle : words.title}
          </h2>
          <p className="lede">{done ? words.doneLede(terms.hostName) : words.lede}</p>
        </div>
        {view && !view.done && view.calendar !== "missing" ? (
          <CalendarChoice calendars={view.calendars} chosen={chosen} copy={copy} disabled={busy} error={listError} onChoose={choose} saving={saving} />
        ) : null}
        <div className="room-body">
          {unnamed ? (
            <div className="room-titles-again">
              <form action="/connections/google/start" hidden method="post" ref={again}>
                <input name="purpose" type="hidden" value="request" />
                <input name="bookingId" type="hidden" value={againId} />
                <input name="timezone" type="hidden" value={timezone.zone} />
                <input name="language" type="hidden" value={browserLanguage()} />
              </form>
              <button className="link-btn faint" data-google-start disabled={busy} onClick={() => void continueAgain()} type="button">
                {words.titlesAgain}
              </button>
            </div>
          ) : null}
          <p className="fine" id={`${id}-hint`}>
            {copy.gridHint} <span className="rg-touch">{copy.gridScroll} </span>{copy.zone(zoneLabel(terms.timezone))} <span className="sr-only">{copy.gridKeys}</span>
          </p>
          <Legend copy={copy} freed={toggles} mode="busy" />
          {toggles ? (
            // What a press on a calendar block does, right above the grid.
            <p className="room-hint ph-no-capture" id={`${id}-events`}>
              <span aria-hidden className="rg-swatch locked" />
              {words.eventHint}
            </p>
          ) : null}
          <EarlierTimes copy={copy} hours={hours} />
          <div className="rg-board ph-no-capture">
            <RoomGrid
              fromHour={hours.fromHour}
              describedBy={toggles ? `${id}-events ${id}-hint` : `${id}-hint`}
              disabled={!ready || busy || loading}
              events={named}
              freed={freedSlots}
              labels={copy}
              locked={locked}
              mode="busy"
              onChange={paint}
              onToggleEvent={toggles ? toggleEvent : undefined}
              painted={painted}
              rangeEnd={terms.rangeEnd}
              rangeStart={terms.rangeStart}
              timeZone={terms.timezone}
            />
          </div>
          <div className="room-actions">
            {view?.calendar === "unavailable" ? (
              <button className="secondary-btn" disabled={loading} onClick={() => void load()} type="button">
                {words.retry}
              </button>
            ) : (
              <button className="primary-btn" disabled={!ready || loading || busy || (done && !dirty)} onClick={() => void send()} type="button" {...cta("guest_submit_availability")}>
                {busy ? words.sending : done ? words.resend : words.send}
              </button>
            )}
            {view?.calendar === "missing" && !done ? (
              <form action="/connections/google/start" method="post">
                <input name="purpose" type="hidden" value="request" />
                <input name="bookingId" type="hidden" value={bookingId} />
                <input name="timezone" type="hidden" value={timezone.zone} />
                <input name="language" type="hidden" value={browserLanguage()} />
                <button className="secondary-btn" type="submit" {...cta("guest_connect_calendar")}>
                  <GoogleLogo />
                  {words.calendarConnect}
                </button>
              </form>
            ) : null}
            {/* It names the event a press changed: out of replay and autocapture, as the grid is. */}
            <p aria-live="polite" className={`room-status ph-no-capture${status?.error || view?.calendar === "unavailable" ? " error" : ""}`} role="status">
              {loading && !view
                ? words.loading
                : view?.calendar === "missing"
                  ? (status?.text ?? words.calendarMissing)
                  : view?.calendar === "unavailable"
                    ? words.calendarUnavailable
                    : (status?.text ?? "")}
            </p>
            {arrived && otherAccountPath ? (
              <a className="link-btn faint" href={otherAccountPath}>
                {words.otherAccount}
              </a>
            ) : null}
            {done ? (
              <button className="link-btn faint" disabled={busy} onClick={() => setEditing(false)} type="button">
                {copy.sentScreen.keep}
              </button>
            ) : null}
          </div>
          {signOut}
        </div>
      </section>
    </RoomFrame>
  );
}
