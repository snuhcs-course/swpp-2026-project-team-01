"use client";

import { type DiscussionEvent, isRedeliveredInput } from "@lib/contracts/discussion-events";
import { REVISED_SUMMARY_PREFIX } from "@lib/contracts/request";
import { HOST_QUESTION_PREFIX } from "@lib/contracts/host-question";
import { catsOfThread } from "@lib/contracts/thyme-cat";
import { isCurrentTurnBoundaryEvent } from "eve/client";
import { conversationReducer, type EveMessage } from "eve/react";
import { AlertCircleIcon, XIcon } from "lucide-react";
import { type ReactNode, type RefObject, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ChatComposer } from "@/components/chat/composer";
import { ChatConversation, ChatConversationContent, ChatItem, ChatScrollButton } from "@/components/chat/conversation";
import { AgentMessage, AgentThinking } from "@/components/chat/message";
import { Button } from "@/components/ui/button";
import { ChatRequestError, type DiscussionStatus } from "@/lib/chat/discussion";
import type { GuestDiscussionClient } from "@/lib/chat/guest";

// The guest thread on the booking page (design decisions 2 and 12), following the host
// workspace (host-workspace.tsx): history and live output come from the
// application's events route from a discussion cursor, a message is posted with
// a retry identity kept until it is accepted, the reply streams in as the
// runtime records it, and the unsent text stays in the composer on a failure or
// a temporary limit. Every card is an entry of the thread, placed among the
// messages by the time the conversation called for it, so it follows the
// assistant message or tool result that raised it and stays in the history.
// Only the composer and any sent-request actions sit below the thread, and only once the fixed steps hand over to the assistant
// (guest-flow-completion U9).

type Phase = "loading" | "ready" | "sending" | "streaming";

// One card or receipt in the thread, placed by `at`.
export type ThreadEntry = { readonly id: string; readonly at: string; readonly node: ReactNode };

// An application-authored message starts with one of these lines and is shown
// as a quiet note rather than as the requester's own words: a request's intake
// summary from before D13, and a revised request's summary of the earlier one
// (guest-flow-completion design 5).
const AUTHORED_NOTES = [
  { note: "Your details from the public page were passed on to Thyme.", prefix: "Intake summary from the public page, written by Find Me a Time" },
  { note: "Your earlier request's details were passed on to Thyme.", prefix: REVISED_SUMMARY_PREFIX },
] as const;

function hasOpenTurn(events: readonly DiscussionEvent[]) {
  let open = false;

  for (const event of events) {
    if (isRedeliveredInput(event)) continue;
    if (event.type === "turn.started") open = true;
    else if (isCurrentTurnBoundaryEvent(event)) open = false;
  }

  return open;
}

export function projectMessages(events: readonly DiscussionEvent[]) {
  return project(events).messages;
}

// Each message's time is the meta.at of the event that first produced it,
// which places the thread's cards among the messages.
function project(events: readonly DiscussionEvent[]) {
  let state = conversationReducer.initial();
  const times = new Map<string, number>();

  for (const event of events) {
    if (isRedeliveredInput(event)) continue;
    state = conversationReducer.reduce(state, event);
    const at = event.meta?.at ? Date.parse(event.meta.at) : Number.NaN;
    if (Number.isNaN(at)) continue;
    // New messages are appended, so only the tail can be unseen.
    for (let index = state.messages.length - 1; index >= 0; index -= 1) {
      const id = state.messages[index]!.id;
      if (times.has(id)) break;
      times.set(id, at);
    }
  }

  return { messages: state.messages, times };
}

type Placed =
  | { readonly kind: "message"; readonly index: number; readonly message: EveMessage }
  | { readonly kind: "entry"; readonly entry: ThreadEntry };

type OpenEntryAnchor = { readonly at: string; readonly afterMessageId: string | null };

function messageBeforeEntry(messages: readonly EveMessage[], times: ReadonlyMap<string, number>, entry: ThreadEntry) {
  const entryAt = Date.parse(entry.at);
  let previousId: string | null = null;

  for (let index = 0; index < messages.length; index += 1) {
    const message = messages[index]!;
    const started = times.get(message.id);
    if (started !== undefined && started > entryAt) {
      const previous = messages[index - 1];
      // A clock offset must not split a guest message from the assistant turn
      // that answered it. Keep an entry with that response when its timestamp
      // lands between the two.
      if (previous?.role === "user" && message.role === "assistant") return message.id;
      return previousId;
    }
    previousId = message.id;
  }

  return previousId;
}

// History entries follow timestamps; open entries follow the message identity
// captured when they first appeared, so newer messages do not move them.
export function placeEntries(
  messages: readonly EveMessage[],
  times: ReadonlyMap<string, number>,
  entries: readonly ThreadEntry[],
  anchors: ReadonlyMap<string, OpenEntryAnchor> = new Map(),
): Placed[] {
  // Keep history receipts time-ordered. Pin an open card to the message that
  // preceded it when it first appeared, so later messages do not drag it to
  // the end of the thread. The initial position is inferred from timestamps;
  // the live view then preserves it by message identity.
  const sorted = [...entries]
    .filter((entry) => !entry.id.startsWith("open:"))
    .sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  const openEntries = [...entries]
    .filter((entry) => entry.id.startsWith("open:"))
    .sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  const messageIds = new Set(messages.map((message) => message.id));
  const openAfter = new Map<string | null, ThreadEntry[]>();

  for (const entry of openEntries) {
    const saved = anchors.get(entry.id);
    let afterMessageId = saved?.at === entry.at ? saved.afterMessageId : messageBeforeEntry(messages, times, entry);
    if (afterMessageId !== null && !messageIds.has(afterMessageId)) afterMessageId = messages.at(-1)?.id ?? null;
    const attached = openAfter.get(afterMessageId) ?? [];
    attached.push(entry);
    openAfter.set(afterMessageId, attached);
  }

  const placed: Placed[] = [];
  let next = 0;
  let previous = Number.NEGATIVE_INFINITY;

  for (const entry of openAfter.get(null) ?? []) placed.push({ entry, kind: "entry" });

  messages.forEach((message, index) => {
    const started = times.get(message.id) ?? previous;
    previous = started;
    while (next < sorted.length && Date.parse(sorted[next]!.at) < started) {
      placed.push({ entry: sorted[next]!, kind: "entry" });
      next += 1;
    }
    placed.push({ index, kind: "message", message });
    for (const entry of openAfter.get(message.id) ?? []) placed.push({ entry, kind: "entry" });
  });

  for (; next < sorted.length; next += 1) placed.push({ entry: sorted[next]!, kind: "entry" });
  return placed;
}

function isWritingText(message: EveMessage | undefined) {
  const part = message?.role === "assistant" ? message.parts.at(-1) : undefined;
  return (part?.type === "text" || part?.type === "reasoning") && part.state === "streaming";
}

function authoredNote(message: EveMessage) {
  const part = message.parts[0];
  if (message.role !== "user" || part?.type !== "text") return null;
  // #327 host-question: show the exact host question as an application note,
  // not as words the guest wrote. Remove with the provisional question action.
  if (part.text.startsWith(HOST_QUESTION_PREFIX)) return part.text;
  return AUTHORED_NOTES.find((authored) => part.text.startsWith(authored.prefix))?.note ?? null;
}

function errorMessage(error: unknown) {
  return error instanceof ChatRequestError ? error.message : "Something went wrong. Try again.";
}

export function GuestConversation({
  ariaLabel,
  before,
  client,
  closedReason,
  composerFlags,
  entries = [],
  onError,
  lockedReason = null,
  onRecover,
  onSettled,
  placeholder = "Message Thyme",
  sendRef,
}: {
  readonly ariaLabel: string;
  // The start of the thread: the host's identity and the timezone chip.
  readonly before?: ReactNode;
  readonly client: GuestDiscussionClient;
  // Why the composer is closed, when it is.
  readonly closedReason?: string;
  // Actions attached above the composer after the request is sent.
  readonly composerFlags?: ReactNode;
  // The thread's cards and receipts, placed among the messages by time.
  readonly entries?: readonly ThreadEntry[];
  readonly onError?: (error: unknown) => void;
  // **Recover conversation** for a generation that stopped with a terminal
  // failure; absent where the page offers no recovery.
  readonly onRecover?: (generation: number) => Promise<{ readonly status: string; readonly delivered?: boolean }>;
  // A followed turn settled: the cards' records may have changed.
  readonly onSettled?: () => void;
  readonly placeholder?: string;
  // Why the composer cannot be used yet: before the fixed steps hand over to
  // the assistant (guest-flow-completion U9), it is shown but closed.
  readonly lockedReason?: string | null;
  // Filled with this thread's send, for a card whose buttons answer in the
  // conversation (the online or in person choice).
  readonly sendRef?: RefObject<((text: string) => Promise<void>) | null>;
}) {
  const [events, setEvents] = useState<DiscussionEvent[]>([]);
  const eventsRef = useRef<DiscussionEvent[]>([]);
  const [historyLoaded, setHistoryLoaded] = useState(false);
  const [status, setStatus] = useState<DiscussionStatus | null>(null);
  const [phase, setPhase] = useState<Phase>("loading");
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [pendingText, setPendingText] = useState<string | null>(null);
  const retryRef = useRef<{ id: string; text: string } | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const openEntryAnchors = useRef(new Map<string, OpenEntryAnchor>());
  const previousOpenEntryIds = useRef<Set<string> | null>(null);
  const initialOpenAnchorsReady = useRef(false);
  const [openAnchorRevision, setOpenAnchorRevision] = useState(0);
  // Read when a turn settles, so a new callback never restarts the history read.
  const settledRef = useRef(onSettled);
  settledRef.current = onSettled;

  const append = useCallback((event: DiscussionEvent) => {
    eventsRef.current = [...eventsRef.current, event];
    setEvents(eventsRef.current);
  }, []);

  const follow = useCallback(async () => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setPhase("streaming");
    let total = 0;

    try {
      for (;;) {
        let received = 0;

        for await (const event of client.readEvents(eventsRef.current.length, { follow: true, signal: controller.signal })) {
          append(event);
          received += 1;
          total += 1;
          if (event.type === "message.received") {
            const text = event.data.message;
            setPendingText((pending) => (pending === text ? null : pending));
          }
        }

        const next = await client.readStatus(controller.signal);
        setStatus(next);
        if (received === 0 || next.state !== "active" || next.pendingInputs === 0) break;
      }
    } catch (cause) {
      if (!controller.signal.aborted) setError(errorMessage(cause));
    } finally {
      if (abortRef.current === controller) {
        setPendingText(null);
        setPhase("ready");
      }
      settledRef.current?.();
    }

    return total;
  }, [append, client]);

  useEffect(() => {
    const controller = new AbortController();

    void (async () => {
      try {
        const current = await client.readStatus(controller.signal);
        setStatus(current);
        const history: DiscussionEvent[] = [];
        for await (const event of client.readEvents(0, { follow: false, signal: controller.signal })) history.push(event);
        eventsRef.current = history;
        setEvents(history);
        setHistoryLoaded(true);
        setPhase("ready");
        if (hasOpenTurn(history) || current.pendingInputs > 0) await follow();
      } catch (cause) {
        if (!controller.signal.aborted) {
          setError(errorMessage(cause));
          setPhase("ready");
        }
      }
    })();

    return () => {
      controller.abort();
      abortRef.current?.abort();
    };
  }, [client, follow]);

  const send = useCallback(
    async (text: string) => {
      const retry = retryRef.current?.text === text ? retryRef.current : { id: crypto.randomUUID(), text };
      retryRef.current = retry;
      setError(null);
      setPhase("sending");
      setPendingText(text);
      setDraft("");
      const following = status?.state === "active" && status.generation !== null ? follow() : null;

      try {
        const outcome = await client.postMessage(retry.id, text);
        retryRef.current = null;

        if (outcome.status === "sent" || outcome.status === "queued") {
          if (!following || (await following) === 0) await follow();
          return;
        }

        abortRef.current?.abort();
        setPendingText(null);
        setPhase("ready");
      } catch (cause) {
        abortRef.current?.abort();
        setPendingText(null);
        setDraft(text);
        setError(errorMessage(cause));
        onError?.(cause);
        setPhase("ready");
      }
    },
    [client, follow, onError, status],
  );

  useEffect(() => {
    if (sendRef) sendRef.current = send;
  }, [send, sendRef]);

  const { messages, times } = useMemo(() => project(events), [events]);
  useEffect(() => {
    if (!historyLoaded) return;

    const openEntries = entries.filter((entry) => entry.id.startsWith("open:"));
    const previous = previousOpenEntryIds.current;
    const current = new Set(openEntries.map((entry) => entry.id));
    let changed = false;

    for (const entry of openEntries) {
      const saved = openEntryAnchors.current.get(entry.id);
      const appearedAgain = initialOpenAnchorsReady.current && !previous?.has(entry.id);
      if (saved?.at === entry.at && !appearedAgain) continue;

      const afterMessageId = initialOpenAnchorsReady.current
        ? messages.at(-1)?.id ?? null
        : messageBeforeEntry(messages, times, entry);
      openEntryAnchors.current.set(entry.id, { at: entry.at, afterMessageId });
      changed = true;
    }

    previousOpenEntryIds.current = current;
    initialOpenAnchorsReady.current = true;
    if (changed) setOpenAnchorRevision((revision) => revision + 1);
  }, [entries, historyLoaded, messages, times]);

  const placed = useMemo(
    () => placeEntries(messages, times, entries, openEntryAnchors.current),
    [entries, messages, openAnchorRevision, times],
  );
  // Thyme's happy or sorry cat on each reply, from the thread's own records (thyme-mood-cats).
  const cats = useMemo(() => catsOfThread(messages), [messages]);
  const busy = phase !== "ready";
  const openTurn = useMemo(() => hasOpenTurn(events), [events]);
  const lastMessage = messages.at(-1);
  const thinking =
    (phase === "sending" || phase === "streaming") && (pendingText !== null || openTurn) && !isWritingText(lastMessage);
  const failed = status?.state === "failed";
  const [recovering, setRecovering] = useState(false);
  // Only the guest's latest message is a scroll anchor. The scroller jumps to
  // the first anchor it has not scrolled to itself whenever an item is swapped
  // for another (the pending message for the recorded one), and it never
  // scrolled to the anchors that came with the history, so with every guest
  // message marked it jumped back to the oldest one after a send.
  const anchorId = useMemo(() => {
    if (pendingText) return "pending";
    return messages.findLast((message) => message.role === "user" && !authoredNote(message))?.id ?? null;
  }, [messages, pendingText]);

  const recover = useCallback(async () => {
    if (!onRecover || status?.generation == null) return;
    setRecovering(true);
    setError(null);

    try {
      const outcome = await onRecover(status.generation);
      setStatus(await client.readStatus());
      if (outcome.status === "recovered" && outcome.delivered) await follow();
      else if (outcome.status !== "recovered" && outcome.status !== "stale") setError("The conversation could not be recovered yet. Try again in a moment.");
    } catch {
      setError("The conversation could not be recovered yet. Try again in a moment.");
    } finally {
      setRecovering(false);
    }
  }, [client, follow, onRecover, status]);

  return (
    <>
      <main aria-label={ariaLabel} className="flex min-h-0 flex-1 flex-col">
        {error ? <ErrorNotice message={error} onDismiss={() => setError(null)} /> : null}
        <ChatConversation>
          <ChatConversationContent aria-busy={busy} aria-label="Messages" data-guest-thread="">
            {before}
            {placed.map((item) => {
              if (item.kind === "entry") {
                return (
                  <ChatItem key={`entry-${item.entry.id}`} messageId={`entry-${item.entry.id}`}>
                    <div className="flex min-w-0 flex-col">{item.entry.node}</div>
                  </ChatItem>
                );
              }
              const { index, message } = item;
              const note = authoredNote(message);
              return note ? (
                <ChatItem key={message.id} messageId={message.id}>
                  <p className="px-3 text-sm text-muted-foreground">{note}</p>
                </ChatItem>
              ) : (
                <ChatItem key={message.id} messageId={message.id} scrollAnchor={message.id === anchorId}>
                  <AgentMessage
                    canRespond={false}
                    cat={cats[index]}
                    isStreaming={phase === "streaming" && index === messages.length - 1}
                    message={message}
                    onInputResponses={() => {}}
                  />
                </ChatItem>
              );
            })}
            {pendingText ? (
              <ChatItem messageId="pending" scrollAnchor>
                <AgentMessage
                  canRespond={false}
                  isStreaming={false}
                  message={{ id: "pending", parts: [{ state: "done", text: pendingText, type: "text" }], role: "user" }}
                  onInputResponses={() => {}}
                />
              </ChatItem>
            ) : null}
            {failed ? (
              <div className="flex flex-wrap items-center gap-2 px-3 text-sm text-muted-foreground" role="status">
                <p>Thyme stopped responding in this conversation. Your messages are kept; the cards in it still work.</p>
                {onRecover ? (
                  <Button className="min-h-11" disabled={recovering} onClick={() => void recover()} type="button" variant="outline">
                    {recovering ? "Recovering..." : "Recover conversation"}
                  </Button>
                ) : null}
              </div>
            ) : null}
            {thinking ? (
              <ChatItem messageId="thinking">
                <AgentThinking withHeader={pendingText !== null || lastMessage?.role !== "assistant"} />
              </ChatItem>
            ) : null}
          </ChatConversationContent>
          <ChatScrollButton />
        </ChatConversation>
      </main>

      <div className="shrink-0 pb-[max(1rem,env(safe-area-inset-bottom))] sm:pb-6">
        <div className="mx-auto w-full max-w-2xl px-4 sm:px-6">
          {composerFlags}
          <ChatComposer
            autoFocus={false}
            disabled={phase === "loading" || Boolean(closedReason) || Boolean(lockedReason)}
            disabledReason={closedReason ?? lockedReason ?? undefined}
            isBusy={phase === "sending" || phase === "streaming"}
            onChange={setDraft}
            onStop={() => {}}
            onSubmit={send}
            placeholder={lockedReason ?? placeholder}
            value={draft}
          />
        </div>
      </div>
    </>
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
