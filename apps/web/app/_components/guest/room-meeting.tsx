"use client";

import type { RoomAnswerView, RoomMeetingTerms, RoomPaintedAnswer, RoomProgress } from "@lib/contracts/group-meeting";
import { msSpans, type RoomSpan, slotOverlaps, spansOfSlots } from "@lib/contracts/room-grid";
import { zoneLabel } from "@lib/contracts/timezone";
import { type ReactNode, useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { Brand, InkStage } from "@/app/_components/ink/chrome";
import { GoogleLogo } from "@/app/_components/ink/icons";
import { startDraft } from "./guest-start";
import { noticeOf } from "./notices";
import { ROOM_COPY, type RoomCopy } from "./room-copy";
import { gridSlots, RoomGrid } from "./room-grid";
import { browserLanguage, useGuestTimezone } from "./timezone";

// A room meeting's link (group-chat-scheduling design 4, D4, D15): a group
// meeting started from a KakaoTalk group. One thing at a time: the shared
// link first asks only how to answer, **구글로 계속하기** or **구글 없이 직접
// 칠하기**; then one grid with one send. The Google way continues on the
// member's own link (RoomAnswer) after group-scheduling's consent; the
// painted way stays on the shared link (RoomMeeting), where the device's own
// answer comes back while it holds the edit token cookie. Every screen shows
// the done count and nothing about who is done.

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

function Legend({ copy, mode }: { readonly copy: RoomCopy; readonly mode: "busy" | "free" }) {
  const words = mode === "busy" ? copy.answer : copy.painted;
  return (
    <ul className="rg-legend">
      {mode === "busy" ? (
        <li>
          <span aria-hidden className="rg-swatch locked" />
          {copy.answer.legendLocked}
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

function Closed({ copy, terms, text }: { readonly copy: RoomCopy; readonly terms: RoomMeetingTerms; readonly text?: string }) {
  return (
    <section aria-labelledby="room-closed" className="room-card">
      <h2 id="room-closed">{copy.closedTitle}</h2>
      <p className="lede" role="status">
        {text ?? copy.closed(terms.hostName)}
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
  if (!initialProgress.open) body = <Closed copy={copy} terms={terms} text={mine ? copy.closed(terms.hostName) : undefined} />;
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

  async function continueWithGoogle() {
    setBusy(true);
    setError(null);
    const started = await startDraft({ kind: "group", token }, timezone.zone);
    if (started.ok) return setBookingId(started.bookingId);
    setBusy(false);
    setError(started.message);
  }

  return (
    <section aria-label={copy.kicker} className="room-start">
      <form action="/connections/google/start" hidden method="post" ref={google}>
        <input name="purpose" type="hidden" value="request" />
        <input name="bookingId" type="hidden" value={bookingId} />
        <input name="timezone" type="hidden" value={timezone.zone} />
        <input name="language" type="hidden" value={browserLanguage()} />
      </form>
      <button className="gbtn" disabled={busy} onClick={() => void continueWithGoogle()} type="button">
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

function PaintAnswer({
  copy,
  mine,
  onBack,
  onProgress,
  terms,
  token,
}: {
  readonly copy: RoomCopy;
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
  const [name, setName] = useState(mine?.name ?? "");
  const [answerId, setAnswerId] = useState(mine?.answerId ?? null);
  const [sent, setSent] = useState(Boolean(mine));
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<{ readonly error: boolean; readonly text: string } | null>(null);
  const [closed, setClosed] = useState(false);
  const none = useMemo(() => new Set<string>(), []);

  async function post() {
    const response = await fetch(`/g/${encodeURIComponent(token)}/answer`, {
      body: JSON.stringify({ available: spansOfSlots(painted), name: name.trim(), ...(answerId ? { answer: answerId } : {}) }),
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
        setSent(true);
        setDirty(false);
        onProgress(body.progress);
        setStatus({ error: false, text: words.sent });
      } else if (body.code === "group_closed") {
        setClosed(true);
      } else {
        const texts: Readonly<Record<string, string>> = {
          answered_with_google: words.answeredWithGoogle,
          busy: words.busy,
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

  if (closed) return <Closed copy={copy} terms={terms} />;

  return (
    <section aria-labelledby={`${id}-title`} className="room-card">
      <h2 id={`${id}-title`} tabIndex={-1}>
        {sent ? words.doneTitle : words.title}
      </h2>
      <p className="lede">{sent ? words.doneLede : words.lede(terms.hostName)}</p>
      <div className="room-name">
        <label htmlFor={`${id}-name`}>{words.nameLabel}</label>
        <input
          aria-describedby={`${id}-name-help`}
          aria-invalid={status?.text === words.nameMissing || status?.text === words.invalidName ? true : undefined}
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
      <Legend copy={copy} mode="free" />
      <p className="fine" id={`${id}-hint`}>
        {copy.gridHint} {copy.zone(zoneLabel(terms.timezone))}
      </p>
      <div className="rg-board ph-no-capture">
        <RoomGrid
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
        <button className="primary-btn" disabled={busy || (sent && !dirty)} onClick={() => void send()} type="button">
          {busy ? words.sending : sent ? words.resend : words.send}
        </button>
        {onBack && !sent ? (
          <button className="link-btn faint" disabled={busy} onClick={onBack} type="button">
            {copy.back}
          </button>
        ) : null}
        <p aria-live="polite" className={`room-status${status?.error ? " error" : ""}`} role="status">
          {status?.text ?? ""}
        </p>
      </div>
    </section>
  );
}

// ---------------------------------------------------------------------------
// A Google member's own link, /booking/{bookingId}

export function RoomAnswer({
  bookingId,
  done: sentBefore,
  progress: initialProgress,
  terms,
}: {
  readonly bookingId: string;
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
  const { dirty, paint, painted, setDirty, setPainted } = usePaint(() => new Set<string>());
  // Until the first answer arrives the grid is drawn whole and empty, so the
  // busy times only change its colours.
  const progress = view?.progress ?? initialProgress;

  const load = useCallback(async (after?: { readonly error: boolean; readonly text: string }) => {
    setLoading(true);
    try {
      const response = await fetch(`/api/requests/${encodeURIComponent(bookingId)}/room-answer`, { cache: "no-store" });
      if (!response.ok) throw new Error(String(response.status));
      const next = (await response.json()) as RoomAnswerView;
      setView(next);
      setPainted(covered(slots, next.unavailable));
      setDirty(false);
      setStatus(after ?? (next.calendar === "read" && !next.done ? { error: false, text: words.loaded(next.busy.length) } : null));
    } catch {
      setStatus({ error: true, text: words.calendarUnavailable });
    }
    setLoading(false);
  }, [bookingId, setDirty, setPainted, slots, words]);

  useEffect(() => {
    if (new URLSearchParams(window.location.search).has("google")) window.history.replaceState(null, "", window.location.pathname);
    void load();
  }, [load]);

  const locked = useMemo(() => covered(slots, view?.busy ?? []), [slots, view]);

  async function post(current: RoomAnswerView) {
    const response = await fetch(`/api/requests/${encodeURIComponent(bookingId)}/commands`, {
      body: JSON.stringify({
        expectedRevision: null,
        input: { fingerprint: current.done ? null : current.fingerprint, unavailable: spansOfSlots([...painted].filter((slot) => !locked.has(slot))) },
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
    setBusy(true);
    setStatus({ error: false, text: words.sending });
    try {
      let { body, response } = await post(view);
      // An answer changes at most every few seconds: wait, then once more.
      if (body?.error?.reason === "answer_changed_recently") {
        await new Promise((resolve) => setTimeout(resolve, retryAfter(response)));
        ({ body, response } = await post(view));
      }
      if (body?.ok && body.result) {
        setView({ ...view, done: true, fingerprint: null, progress: body.result.progress });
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
    }
    setBusy(false);
  }

  if (view && !view.progress.open) {
    return (
      <RoomFrame progress={view.progress} terms={terms}>
        <Closed copy={copy} terms={terms} text={view.done ? words.closed(terms.hostName) : undefined} />
      </RoomFrame>
    );
  }

  const done = view?.done ?? sentBefore;
  const ready = Boolean(view && view.calendar === "read");

  return (
    <RoomFrame progress={progress} terms={terms}>
      <section aria-busy={loading} aria-labelledby={`${id}-title`} className="room-card">
        <h2 id={`${id}-title`}>{done ? words.doneTitle : words.title}</h2>
        <p className="lede">{done ? words.doneLede(terms.hostName) : words.lede}</p>
        <Legend copy={copy} mode="busy" />
        <p className="fine" id={`${id}-hint`}>
          {copy.gridHint} {copy.zone(zoneLabel(terms.timezone))}
        </p>
        <div className="rg-board ph-no-capture">
          <RoomGrid
            describedBy={`${id}-hint`}
            disabled={!ready || busy}
            labels={copy}
            locked={locked}
            mode="busy"
            onChange={paint}
            painted={painted}
            rangeEnd={terms.rangeEnd}
            rangeStart={terms.rangeStart}
            timeZone={terms.timezone}
          />
        </div>
        <div className="room-actions">
          {view?.calendar === "missing" ? (
            <form action="/connections/google/start" method="post">
              <input name="purpose" type="hidden" value="request" />
              <input name="bookingId" type="hidden" value={bookingId} />
              <input name="timezone" type="hidden" value={timezone.zone} />
              <input name="language" type="hidden" value={browserLanguage()} />
              <button className="gbtn" type="submit">
                <GoogleLogo />
                {words.calendarConnect}
              </button>
            </form>
          ) : view?.calendar === "unavailable" ? (
            <button className="secondary-btn" disabled={loading} onClick={() => void load()} type="button">
              {words.retry}
            </button>
          ) : (
            <button className="primary-btn" disabled={!ready || loading || busy || (done && !dirty)} onClick={() => void send()} type="button">
              {busy ? words.sending : done ? words.resend : words.send}
            </button>
          )}
          <p aria-live="polite" className={`room-status${status?.error || (view && view.calendar !== "read") ? " error" : ""}`} role="status">
            {loading && !view
              ? words.loading
              : view?.calendar === "missing"
                ? words.calendarMissing
                : view?.calendar === "unavailable"
                  ? words.calendarUnavailable
                  : (status?.text ?? "")}
          </p>
        </div>
      </section>
    </RoomFrame>
  );
}
