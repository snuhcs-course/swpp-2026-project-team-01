"use client";

import { TUTORIAL_FEEDBACK, tutorialFinishResult } from "@lib/contracts/host-tutorial";
import { type HostRequestOperation, type HostRequestView, revisedFromText } from "@lib/contracts/host-request";
import type { RequestState } from "@lib/contracts/request";
import type { WorkspaceRequestItem } from "@lib/contracts/workspace-request";
import { displayTime } from "@lib/contracts/timezone";
import { AlertCircleIcon, ArrowLeftIcon, ArrowRightIcon, ChevronDownIcon, ChevronRightIcon, XIcon } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { GuestCard, GuestCardActions } from "@/app/_components/guest/guest-card";
import { WorkspaceMenu } from "@/app/_components/workspace-menu";
import { SentRequestDetailsPanel } from "./sent-request-details";
import { EmailMeetingCard } from "./email-meeting-card";
import type { EmailMeetingItem } from "@lib/contracts/email-meeting";
import { postEmailMeetingAction, readEmailMeetings } from "@/lib/chat/email-meetings";
import { Button } from "@/components/ui/button";
import { postHostCommand, readHostRequest, readWorkspaceRequests } from "@/lib/chat/host-requests";
import { announceRequestsChanged } from "@/lib/chat/pending-decisions";
import { errorMessage } from "@/lib/chat/discussion";
import { HostWordmark } from "@/app/_components/host-wordmark";
import {
  BookingCard,
  type HostCardContext,
  isChangingBooking,
  nextHostStep,
  ProposalReviewCard,
  RuleTravelCard,
  SuggestionCard,
  SuggestionEditor,
} from "./host-request-cards";
import { type Draft, HostDecisionCalendar, showsDecisionCalendar } from "./host-decision-calendar";

// The host's requests in /app (host-review-and-booking design 2 and 3;
// chat-workspaces: host request inbox). With no request selected, the inbox
// lists the host's requests as expandable cards. The host's decision card
// stays inside the list, without a private request discussion. The requester's
// conversation remains private to them.

const STATE_LABELS: Readonly<Record<RequestState, string>> = {
  awaiting_host_approval: "Waiting for your approval",
  booked: "Booked",
  booking: "Booking in progress",
  cancelled: "Meeting cancelled",
  declined: "Declined",
  draft: "Draft",
  expired: "Expired",
  gathering: "Gathering details",
  negotiating: "Waiting for guest to choose a time",
  withdrawn: "Request withdrawn",
};

// Polls while something is settling that no turn would reveal: a booking, a
// shared suggestion being checked, or an evaluation still running.
const SETTLING_POLL_MS = 3000;

function settling(view: HostRequestView | null) {
  return Boolean(
    view &&
      (view.booking?.state === "reserved" ||
        view.booking?.state === "dispatching" ||
        view.waitingForGuestChange ||
        view.suggestion?.state === "checking" ||
        view.evaluation?.state === "pending"),
  );
}
function ErrorNotice({ message, onDismiss }: { readonly message: string; readonly onDismiss: () => void }) {
  return (
    <div className="mx-auto w-full max-w-2xl px-4 pt-2 sm:px-6" role="alert">
      <div className="flex items-start gap-3 rounded-2xl bg-[color-mix(in_srgb,var(--destructive)_8%,var(--surface))] p-4 text-sm">
        <AlertCircleIcon aria-hidden className="mt-0.5 size-4 shrink-0 text-destructive" />
        <p className="min-w-0 flex-1">{message}</p>
        <Button aria-label="Dismiss" onClick={onDismiss} size="icon-sm" type="button" variant="ghost">
          <XIcon aria-hidden className="size-4" />
        </Button>
      </div>
    </div>
  );
}

export function HostRequests({ onOpenDashboard, request }: { readonly onOpenDashboard?: () => void; readonly request: string | null }) {
  const [notice, setNotice] = useState<string | null>(null);

  return (
    <div className="flex h-dvh min-h-0 flex-col bg-background text-foreground">
      <header className="site-header flex shrink-0 items-center justify-between gap-3 px-5 py-3 sm:px-8">
        <HostWordmark className="min-w-0" />
        <WorkspaceMenu onSelectDashboard={onOpenDashboard} />
      </header>
      {notice ? <ErrorNotice message={notice} onDismiss={() => setNotice(null)} /> : null}
      <Inbox initialRequest={request} onNotice={setNotice} />
    </div>
  );
}

// ---------------------------------------------------------------------------
// The inbox

const tutorialFeedback = TUTORIAL_FEEDBACK.en;
type TutorialCompletion = Exclude<keyof typeof tutorialFeedback, "practice">;

function Inbox({ initialRequest, onNotice }: { readonly initialRequest: string | null; readonly onNotice: (message: string) => void }) {
  const [items, setItems] = useState<WorkspaceRequestItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<"all" | "received" | "sent">("all");
  const [openId, setOpenId] = useState<string | null>(initialRequest);

  const [tutorialCompletion, setTutorialCompletion] = useState<{ requestId: string; action: TutorialCompletion } | null>(null);
  // The host's email meetings (host-email-cc task 5.3), listed with the requests
  // they received; a failed read leaves them out rather than blocking the list.
  const [meetings, setMeetings] = useState<EmailMeetingItem[]>([]);
  const refreshMeetings = useCallback((signal?: AbortSignal) => readEmailMeetings(signal).then(setMeetings).catch(() => undefined), []);
  useEffect(() => {
    const controller = new AbortController();
    void refreshMeetings(controller.signal);
    return () => controller.abort();
  }, [refreshMeetings]);
  // A meeting being booked settles on its own: look again until it has.
  const bookingMeeting = meetings.some((meeting) => meeting.state === "booking");
  useEffect(() => {
    if (!bookingMeeting) return;
    const timer = window.setInterval(() => void refreshMeetings(), SETTLING_POLL_MS);
    return () => window.clearInterval(timer);
  }, [bookingMeeting, refreshMeetings]);

  const refresh = useCallback(() => {
    // A decision here changes the menu's pending count too.
    announceRequestsChanged();
    return readWorkspaceRequests().then(setItems).catch((cause) => setError(errorMessage(cause)));
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    readWorkspaceRequests(controller.signal)
      .then(setItems)
      .catch((cause) => {
        if (!controller.signal.aborted) setError(errorMessage(cause));
      });
    return () => controller.abort();
  }, []);

  useEffect(() => {
    if (items && initialRequest && !items.some((item) => item.direction === "received" && item.requestId === initialRequest)) {
      setOpenId(null);
      if (initialRequest !== tutorialCompletion?.requestId) onNotice("That request is not available.");
    }
  }, [initialRequest, items, onNotice, tutorialCompletion]);

  const pendingRequest = items?.some((item) => item.waitingForGuestChange || item.state === "booking");
  useEffect(() => {
    if (!pendingRequest) return;
    const timer = window.setInterval(() => void refresh(), SETTLING_POLL_MS);
    return () => window.clearInterval(timer);
  }, [pendingRequest, refresh]);

  const received = (items?.filter((item) => item.direction === "received").length ?? 0) + meetings.length;
  const sent = items?.filter((item) => item.direction === "sent").length ?? 0;
  const shown = items?.filter((item) => filter === "all" || item.direction === filter) ?? [];
  const shownMeetings = filter === "sent" ? [] : meetings;
  const total = shown.length + shownMeetings.length;

  return (
    <main aria-labelledby="inbox-heading" className="min-h-0 flex-1 overflow-y-auto">
      <div className={`mx-auto flex w-full max-w-2xl flex-col px-4 pt-8 pb-8 sm:px-6 sm:pt-10${openId ? " lg:max-w-6xl" : ""}`}>
        <h2 className="text-[clamp(32px,3vw,42px)] leading-[1.12] font-[650] tracking-[-0.03em]" id="inbox-heading">
          Requests
        </h2>
        <p className="mt-3 mb-7 text-[15px] text-muted-foreground">Every meeting request you sent or received, in one place. Open, booked and closed requests stay here while your account exists.</p>
        <div aria-label="Filter requests" className="mb-5 flex w-fit max-w-full gap-1 rounded-full bg-secondary p-1" role="group">
          {([[
            "all", "All", (items?.length ?? 0) + meetings.length,
          ], ["received", "Received", received], ["sent", "Sent", sent]] as const).map(([value, label, count]) => (
            <button
              aria-pressed={filter === value}
              className={`min-h-10 rounded-full px-4 text-xs font-semibold transition-colors ${filter === value ? "bg-card text-primary" : "text-muted-foreground hover:text-foreground"}`}
              key={value}
              onClick={() => setFilter(value)}
              type="button"
            >
              {label} <span className="ml-1 opacity-70">{count}</span>
            </button>
          ))}
        </div>
        <div role="status">
          {tutorialCompletion ? <GuestCard id="tutorial-complete" title={tutorialFeedback[tutorialCompletion.action]} description={tutorialFeedback.practice} /> : null}
        </div>
        {error ? <p role="alert">{error}</p> : null}
        {items === null && !error ? (
          <p className="text-muted-foreground" role="status">
            Loading requests...
          </p>
        ) : null}
        {items?.length === 0 && meetings.length === 0 ? (
          <p className="text-muted-foreground">No requests yet. Requests you receive or send with your Google account will appear here.</p>
        ) : null}
        {items && items.length + meetings.length > 0 ? <p aria-live="polite" className="mb-2 text-xs font-semibold text-muted-foreground">{total} {total === 1 ? "request" : "requests"}</p> : null}
        {items && items.length + meetings.length > 0 && total === 0 ? <p className="rounded-2xl bg-card p-5 text-sm text-muted-foreground">No requests in this view yet.</p> : null}
        <ul className="flex flex-col gap-2">
          {shownMeetings.map((meeting) => (
            <li key={`email-${meeting.id}`}>
              <EmailMeetingCard
                item={meeting}
                onAction={async (action) => {
                  try {
                    await postEmailMeetingAction(meeting.id, action);
                    await refreshMeetings();
                    return null;
                  } catch (cause) {
                    return errorMessage(cause);
                  }
                }}
                timezone={Intl.DateTimeFormat().resolvedOptions().timeZone}
              />
            </li>
          ))}
          {shown.map((item) => (
            <li key={item.requestId}>
              <RequestListCard
                item={item}
                onChanged={(action) => {
                  if (action) {
                    setTutorialCompletion({ requestId: item.requestId, action });
                    setOpenId((current) => current === item.requestId ? null : current);
                  }
                  void refresh();
                }}
                onNotice={onNotice}
                onToggle={() => setOpenId(openId === item.requestId ? null : item.requestId)}
                open={openId === item.requestId}
              />
            </li>
          ))}
        </ul>
      </div>
    </main>
  );
}

export function opensSentRequestPage(item: WorkspaceRequestItem) {
  return item.direction === "sent" && item.state !== "booked" && !item.hasBooking && item.active && item.bookingPath !== null;
}

function RequestListCard({ item, onChanged, onNotice, onToggle, open }: { readonly item: WorkspaceRequestItem; readonly onChanged: (tutorialCompletion?: TutorialCompletion) => void; readonly onNotice: (message: string) => void; readonly onToggle: () => void; readonly open: boolean }) {
  const received = item.direction === "received";
  // Confirmed sent meetings expand to details, including during host changes.
  // Only an active unbooked request continues on its request page.
  const opensPage = opensSentRequestPage(item);
  const status = item.waitingForGuestChange ? received ? "Waiting for guest approval of changes" : "Meeting changes need your approval" : item.needsDecision ? "Needs your decision" : !received && item.state === "awaiting_host_approval" ? "Awaiting host approval" : STATE_LABELS[item.state];
  const content = (
    <>
      <span className="mb-3 flex w-full flex-wrap items-center justify-between gap-x-3 gap-y-2">
        <span className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-semibold ${received ? "border-primary bg-primary text-primary-foreground" : "border-primary bg-card text-primary"}`}>
          {received ? <ArrowLeftIcon aria-hidden className="size-3.5" /> : <ArrowRightIcon aria-hidden className="size-3.5" />}
          {item.sample ? "Sample request" : received ? "Received request" : "Sent request"}
        </span>
        <span className={`text-xs font-semibold ${item.needsDecision ? "text-[#c62828]" : item.state === "booked" ? "text-success" : "text-muted-foreground"}`}>{status}</span>
      </span>
      <span className="text-base font-semibold">{item.counterpartyName}</span>
      {item.purpose ? <span className="truncate text-sm text-body">{item.purpose}</span> : null}
      <span className="mt-4 flex w-full items-center justify-between gap-3 text-xs text-muted-foreground">
        <span>{item.proposalStart ? displayTime(new Date(item.proposalStart), Intl.DateTimeFormat().resolvedOptions().timeZone) : "Time not set yet"}</span>
        {opensPage ? <ChevronRightIcon aria-hidden className="size-4 shrink-0" /> : <ChevronDownIcon aria-hidden className={`size-4 shrink-0 transition-transform ${open ? "rotate-180" : ""}`} />}
      </span>
    </>
  );
  const className = "flex w-full min-w-0 flex-col rounded-2xl bg-card px-5 py-4 text-left hover:bg-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring";
  if (received) return <div className="overflow-hidden rounded-2xl bg-card"><button aria-controls={`request-panel-${item.requestId}`} aria-expanded={open} className={className} onClick={onToggle} type="button">{content}</button>{open ? <RequestPanel onChanged={onChanged} onUnavailable={() => onNotice("That request is not available.")} requestId={item.requestId} /> : null}</div>;
  if (opensPage) return <a className={className} href={item.bookingPath!}>{content}</a>;
  return <div className="overflow-hidden rounded-2xl bg-card"><button aria-controls={`request-panel-${item.requestId}`} aria-expanded={open} className={className} onClick={onToggle} type="button">{content}</button>{open ? <SentRequestDetailsPanel onChanged={onChanged} requestId={item.requestId} /> : null}</div>;
}

// ---------------------------------------------------------------------------
// One request

function RequestPanel({ onChanged, onUnavailable, requestId }: { readonly onChanged: (tutorialCompletion?: TutorialCompletion) => void; readonly onUnavailable: () => void; readonly requestId: string }) {
  const [view, setView] = useState<HostRequestView | null>(null);
  const [editing, setEditing] = useState(false);
  // A time picked on the calendar, and the start the open editor holds.
  // Each pick is a new object, so picking the same time again still applies it.
  const [picked, setPicked] = useState<{ readonly start: string } | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const retryKeys = useRef(new Map<string, string>());

  const reload = useCallback(async () => {
    try {
      const next = await readHostRequest(requestId);
      if (!next) onUnavailable();
      else setView(next);
    } catch {
      // A failed refresh keeps the last view; the next action or poll tries again.
    }
  }, [onUnavailable, requestId]);

  useEffect(() => {
    void reload();
  }, [reload]);

  const busy = settling(view);
  useEffect(() => {
    if (!busy) return;
    const timer = window.setInterval(() => void reload(), SETTLING_POLL_MS);
    return () => window.clearInterval(timer);
  }, [busy, reload]);

  // Each card action keeps its retry key until the service answers, so a
  // repeated press after a lost answer is an exact retry.
  const run = useCallback(
    async (operation: HostRequestOperation, input: unknown, expectedRevision: number | null = view?.revision ?? null) => {
      const identity = `${operation}:${JSON.stringify(input)}:${expectedRevision}`;
      const retryKey = retryKeys.current.get(identity) ?? crypto.randomUUID();
      retryKeys.current.set(identity, retryKey);
      const outcome = await postHostCommand(requestId, operation, input, expectedRevision, retryKey);
      retryKeys.current.delete(identity);
      if (outcome.request) setView(outcome.request);
      if (outcome.ok && ["request.share_changes", "request.dismiss_changes"].includes(operation)) {
        setEditing(false);
        setPicked(null);
        setDraft(null);
      }
      const completion = outcome.ok && operation === "tutorial.finish" ? tutorialFinishResult.safeParse(outcome.result) : null;
      onChanged(completion?.success ? completion.data.action ?? "complete" : undefined);
      return outcome.ok ? { ok: true as const } : { error: outcome.error, ok: false as const };
    },
    [onChanged, requestId, view?.revision],
  );

  return (
    <div className="min-w-0 border-t border-border px-5 pb-5 sm:px-6" id={`request-panel-${requestId}`} role="region">
      {view?.revisedFrom ? (
        // A revised request names the earlier one and how it ended (guest-flow-completion design 5, #59).
        <p className="pt-5 text-sm text-muted-foreground" role="note">
          {revisedFromText(view.revisedFrom)}
        </p>
      ) : null}
      {view ? (
        <div className={showsDecisionCalendar(view, editing) ? "lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)] lg:items-start lg:gap-6" : undefined}>
          <OpenCard
            context={{ run, view }}
            editing={editing}
            onDraft={setDraft}
            picked={picked}
            setEditing={(value) => {
              setEditing(value);
              if (!value) {
                setPicked(null);
                setDraft(null);
              }
            }}
          />
          {showsDecisionCalendar(view, editing) ? (
            <div className="pt-5">
              <HostDecisionCalendar
                draft={editing ? draft : null}
                onPick={(start) => {
                  setPicked({ start });
                  setEditing(true);
                }}
                view={view}
              />
            </div>
          ) : null}
        </div>
      ) : <p className="pt-5 text-sm text-muted-foreground" role="status">Loading request details...</p>}
    </div>
  );
}

function OpenCard({ context, editing, onDraft, picked, setEditing }: { readonly context: HostCardContext; readonly editing: boolean; readonly onDraft: (draft: Draft | null) => void; readonly picked: { readonly start: string } | null; readonly setEditing: (value: boolean) => void }) {
  if (context.view.sample && context.view.state !== "awaiting_host_approval") {
    return <GuestCard id="tutorial-complete" title={tutorialFeedback.complete} description={tutorialFeedback.practice} />;
  }
  const step = nextHostStep(context.view, editing);
  const requestChanges = () => setEditing(true);
  const card = stepCard(step, context, requestChanges, () => setEditing(false), picked, onDraft);
  if (!isChangingBooking(context.view) || step === "booking" || context.view.waitingForGuestChange) return card;

  // A change after booking: the booked meeting stands until a new version is approved.
  const receipt = context.view.booking!.receipt;
  return (
    <div className="flex flex-col gap-3">
      <p className="text-muted-foreground" role="note">
        Changing a booked meeting{receipt ? ` (${displayTime(new Date(receipt.start), context.view.hostTimezone)})` : ""}. The current meeting stays booked until the change is accepted and applied.
      </p>
      {card}
    </div>
  );
}

function stepCard(step: ReturnType<typeof nextHostStep>, context: HostCardContext, requestChanges: () => void, closeEditor: () => void, picked: { readonly start: string } | null, onDraft: (draft: Draft | null) => void) {
  switch (step) {
    case "editor":
      return <SuggestionEditor context={context} onClose={closeEditor} onDraft={onDraft} picked={picked} />;
    case "suggestion":
      return <SuggestionCard context={context} onRequestChanges={requestChanges} />;
    case "booking":
      return <BookingCard context={context} onRequestChanges={requestChanges} />;
    case "rules":
      return <RuleTravelCard context={context} />;
    case "proposal":
      return <ProposalReviewCard context={context} onRequestChanges={requestChanges} />;
    case "find":
      return <FindCard context={context} onRequestChanges={requestChanges} />;
  }
}

// A submitted request that is choosing again waits for the guest.
export function FindCard({ context, onRequestChanges }: { readonly context: HostCardContext; readonly onRequestChanges: () => void }) {
  const closed = ["booked", "declined", "withdrawn", "expired", "cancelled"].includes(context.view.state);
  return (
    <GuestCard
      description={closed ? "This request is closed." : `${context.view.requester.name} is choosing a time. You’ll be asked to review once they submit their choice.`}
      id="find"
      label="Request"
      title={closed ? STATE_LABELS[context.view.state] : "Waiting for guest to choose a time"}
    >
      {closed ? null : <GuestCardActions>
        <Button onClick={onRequestChanges} type="button" variant="outline">Suggest a time</Button>
      </GuestCardActions>}
    </GuestCard>
  );
}
