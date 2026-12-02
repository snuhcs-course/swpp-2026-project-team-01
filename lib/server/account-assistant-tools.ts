import { TIMES_FIELD_NOTE } from "./time-rules";
import { stripChannelMarkers } from "../contracts/messaging-channel";
import { textLanguage } from "./channel-language";
import { z } from "zod";
import { channelOfTurn, matchHostRequests, namesReference, smsReferenceProblem } from "./channel-selection";
import type { Database, Transaction } from "./database";
import type { HostRequestView } from "../contracts/host-request";
import { HostReviewToolDeniedError, proposeSharedChangesToolInput, type HostReviewToolCall } from "./host-review-tools";
import { listHostRequests, readHostRequest } from "./host-requests";
import { listSentRequests } from "./host-sent-requests";
import { approveCommand, declineCommand, declinedDatesSchema } from "./bookings";
import { cancelBookingCommand } from "./booking-cancellation";
import { finishSampleCommand, tutorialCompletionText } from "./host-tutorial";
import { assertRevision, CommandError, runCommand, type CommandDefinition } from "./commands";
import { questionSchema } from "./host-assistant-context";
import { requestRef } from "./request-ref";
import { authorizeSetupTool } from "./setup-tools";
import { draftRequestReviewToolInput, type RequestToolCall } from "./request-tools";
import { CLARIFICATION_CATEGORIES } from "../contracts/request";

export const accountRequestInput = z.object({ ref: z.string().trim().min(1).max(120) }).strict();

export async function accountRequestCall(db: Database, call: HostReviewToolCall, ref: string, action?: "approve" | "decline" | "cancel"): Promise<HostReviewToolCall> {
  const actor = await authorizeSetupTool(db, call.auth, call.sessionId);
  if (!(await channelOfTurn(db, call.sessionId, actor.id))) throw new HostReviewToolDeniedError();
  const requests = await listHostRequests(db, actor.id, { limit: null, includeFinishedSamples: action === undefined });
  const matches = requests.filter(item => item.requestId === ref);
  let found = matches.length ? matches : matchHostRequests(requests, ref, { exactName: true });
  if (action === "approve" && found.length > 1) {
    const awaiting = found.filter(item => item.state === "awaiting_host_approval");
    if (awaiting.length === 1) found = awaiting;
  }
  if (found.length !== 1) throw new Error("Request unavailable or ambiguous. List requests and ask about this item alone; do not repeat completed actions.");
  return { ...call, requestId: found[0]!.requestId };
}

export async function accountSentCall(db: Database, call: RequestToolCall, ref: string): Promise<RequestToolCall> {
  const actor = await authorizeSetupTool(db, call.auth, call.sessionId);
  if (!(await channelOfTurn(db, call.sessionId, actor.id))) throw new HostReviewToolDeniedError();
  const matches = (await listSentRequests(db, actor.id, null)).filter(item => item.requestId === ref || requestRef(item.requestId) === ref.toUpperCase());
  if (matches.length !== 1) throw new Error("Sent request unavailable or ambiguous. Use a reference from list_host_requests.");
  return { ...call, requesterRequestId: matches[0]!.requestId };
}

export const accountDecisionItem = accountRequestInput.extend({
  action: z.enum(["approve", "decline", "cancel"]),
  version: z.number().int().positive().nullable(),
  expectedRevision: z.number().int().nonnegative(),
  option: z.number().int().min(1).max(3).optional(),
  excludedDates: declinedDatesSchema.describe("Decline only: other dates the host named as no longer working, YYYY-MM-DD in host time; never a reason."),
});
// draft_request_review's input for a sent request, with shorter model guidance:
// the account instructions already cover the requester flow. Validation is the
// requester tool's own.
const sentDraft = draftRequestReviewToolInput.shape;
export const sentDraftToolInput = draftRequestReviewToolInput.extend({
  intent: sentDraft.intent.describe("details/availability to record what the owner stated; question/unknown to ask, changing nothing."),
  details: sentDraft.details.describe(
    `Omit for question/unknown. ${TIMES_FIELD_NOTE} The times are in the owner's timezone. Omit durationMinutes unless stated or given by host.notes.`,
  ),
  inferredTime: sentDraft.inferredTime.describe("True for an assumed time-of-day bound; reviewed before it applies."),
  inferredMode: sentDraft.inferredMode.describe("True if online/in person came from a named place; confirmed before it applies."),
  clarifications: sentDraft.clarifications.describe(
    `For question/unknown, only: ${CLARIFICATION_CATEGORIES.join(", ")} ; missing_time only when no time can be inferred.`,
  ),
});
// propose_shared_changes' input for a received ref, with the same validation and
// shorter field guidance.
const sharedChanges = proposeSharedChangesToolInput.shape.changes;
export const receivedChangesToolInput = proposeSharedChangesToolInput.extend({
  changes: sharedChanges
    .extend({
      start: sharedChanges.shape.start.describe("New start as an ISO 8601 instant with offset, exactly as the host asked, even outside the requester's windows or candidates."),
      durationMinutes: sharedChanges.shape.durationMinutes.describe("Only if the host asked for it."),
      location: sharedChanges.shape.location.describe("In person; only if the host named it."),
      meetingLink: sharedChanges.shape.meetingLink.describe("An https: link the host gave, for online."),
    })
    .describe("Only what the host asked to change. A pending suggestion's other changes stay; to undo one, pass the value the host wants."),
});
export const batchDecisionsInput = z.object({ items: z.array(accountDecisionItem).min(1).max(20) }).strict();

// The host's words without the channel marker of any linked messenger.
const hostWords = (message: string) => stripChannelMarkers(message).trim();

export function unqualifiedAnswer(message: string) {
  return /^(?:yes|yep|yeah|ok|okay|sure|go ahead|네|예|응|그래|좋아|좋아요|넵|ㅇㅇ|ㅇㅋ|👍)[.!\s]*$/iu.test(hostWords(message));
}

// Words that carry no target or context of their own: assent, a decision verb
// and fillers. A message made only of these ("approve it", "응 승인할게",
// "decline") is a bare answer.
const BARE_WORD = /^(?:yes|yep|yeah|ok|okay|sure|go|ahead|please|it|this|that|approve|aprove|accept|decline|reject|cancel|withdraw|네|예|응|그래|좋아|좋아요|넵|ㅇㅇ|ㅇㅋ|👍|그거|이거|그걸|이걸|(?:승인|수락|거절|취소)(?:해|해요|해줘|해주세요|할게|할게요|합니다|하자|요)?|해|해줘|줘|주세요)$/iu;

// A decision word among a bare answer's words. Assent and fillers alone ("yes
// please", "네 좋아요", "go ahead please") are a bare yes however many words they
// take, and decide only the pending question's target.
const DECISION_WORD = /^(?:approve|aprove|accept|decline|reject|cancel|withdraw|(?:승인|수락|거절|취소)(?:해|해요|해줘|해주세요|할게|할게요|합니다|하자|요)?)$/iu;

export function holdsDecisionWord(message: string) {
  return hostWords(message).split(/[\s.,!?~…]+/u).filter(Boolean).some(word => DECISION_WORD.test(word));
}

// A bare answer has no target of its own, so it decides only the target of
// the pending question (or, for a received request, the one waiting request:
// bare-approve-decline); a notice that arrives just before it cannot redirect
// it. A message that says anything more (a ref, a name with a typo, "둘다",
// "방금 보낸 미팅") is resolved by the assistant with the request tools, and the
// command's revision and version checks guard the target it chose.
export function needsPendingQuestion(message: string) {
  if (unqualifiedAnswer(message)) return true;
  const words = hostWords(message).split(/[\s.,!?~…]+/u).filter(Boolean);
  return words.length > 0 && words.every(word => BARE_WORD.test(word));
}

export function pendingQuestionMatches(content: unknown, direction: "received" | "sent", ref: string, version: number | null, revision: number | null, action?: string) {
  const question = questionSchema.safeParse(content);
  return question.success && question.data.direction === direction && question.data.ref === ref &&
    question.data.version === version && question.data.expectedRevision === revision &&
    (action === undefined || question.data.decision === action);
}

export async function assertSentAnswer(db: Database, call: RequestToolCall, action: string) {
  const actor = await authorizeSetupTool(db, call.auth, call.sessionId);
  const { linkedMessagingTurn } = await import("./channel-selection");
  const turn = await linkedMessagingTurn(db, call.sessionId, actor.id);
  if (!turn) throw new HostReviewToolDeniedError();
  // By SMS an answer about a sent request names its reference (sms-channel D14).
  if (turn.channel === "sms" && !namesReference(turn.message, requestRef(call.requesterRequestId!))) {
    throw new Error(`By SMS this needs the reference, so nothing changed. Tell the host to send their answer with ${requestRef(call.requesterRequestId!)} in it.`);
  }
  if (!needsPendingQuestion(turn.message)) return;
  const [state] = await db<{ revision: number; version: number | null }[]>`
    select r.revision, (select max(p.version) from app.proposals p where p.request_id = r.id) as version
    from app.requests r where r.id = ${call.requesterRequestId!}
  `;
  const questions = await db<{ content: unknown }[]>`select content from app.host_assistant_context
    where host_account_id = ${actor.id} and kind = 'question' and entry_key = 'latest' and confirmed
      and forgotten_at is null and (expires_at is null or expires_at > now())`;
  if (!state || questions.length !== 1 || !pendingQuestionMatches(questions[0]!.content, "sent", requestRef(call.requesterRequestId!), state.version, state.revision, action)) {
    throw new Error("The pending question is absent, stale or for another target. Ask one clarification; nothing changed.");
  }
}

// A decision in words that names no target ("approve", "aprove", "승인할게",
// "decline it") decides the one received request awaiting approval
// (bare-approve-decline). A bare yes, assent with no decision word, still
// answers only the pending question,
// and with two or more waiting nothing is decided, so a notice arriving just
// before the reply cannot change the target. An open sample counts as waiting,
// so "approve the sample" never falls through to the real request.
async function onlyWaitingDecision(tx: Transaction, hostAccountId: string, view: HostRequestView, action: string, message: string) {
  if (action === "cancel" || !holdsDecisionWord(message) || view.state !== "awaiting_host_approval") return false;
  const waiting = await tx<{ id: string }[]>`
    select id from app.requests where host_account_id = ${hostAccountId} and state = 'awaiting_host_approval'
      and group_meeting_id is null and (not is_sample or (closed_at is null and expires_at > now()))
  `;
  return waiting.length === 1 && waiting[0]!.id === view.requestId;
}

function decisionCommand(call: HostReviewToolCall): CommandDefinition<z.infer<typeof accountDecisionItem>, unknown> {
  return {
    operation: "account.decide_request",
    input: accountDecisionItem,
    async run(tx, context) {
      const actor = await authorizeSetupTool(tx, call.auth, call.sessionId);
      const { linkedMessagingTurn } = await import("./channel-selection");
      const turn = await linkedMessagingTurn(tx, call.sessionId, actor.id);
      if (!turn || actor.id !== context.actor.id) throw new CommandError("forbidden");
      const view = await readHostRequest(tx, actor.id, context.resourceId);
      if (!view) throw new CommandError("forbidden");
      // A sample books nothing and a host has one at a time, so even a bare
      // "approve" finishes it without a pending question.
      if (!view.sample && needsPendingQuestion(turn.message)) {
        const questions = await tx<{ content: unknown }[]>`
          select content from app.host_assistant_context where host_account_id = ${actor.id}
            and kind = 'question' and entry_key = 'latest' and confirmed and forgotten_at is null
            and (expires_at is null or expires_at > now()) for update
        `;
        const answersQuestion = questions.length === 1 && pendingQuestionMatches(questions[0]!.content, "received", requestRef(view.requestId), context.input.version, context.expectedRevision, context.input.action);
        if (!answersQuestion && !(await onlyWaitingDecision(tx, actor.id, view, context.input.action, turn.message))) {
          throw new CommandError("invalid_input");
        }
      }
      assertRevision(view.revision, context.expectedRevision);
      if ((view.proposal?.version ?? null) !== context.input.version) throw new CommandError("stale_revision");
      // Delegate to the exact domain command used by web and MCP. The outer
      // command stores each item's original fingerprint/outcome for retries.
      const result = view.sample
        ? await (async () => {
          const finished = await finishSampleCommand.run(tx, { ...context, input: { action: context.input.action === "cancel" ? "end" : context.input.action } });
          return { ...finished, finished: true, message: tutorialCompletionText(textLanguage(turn.message) ?? "en", finished) };
        })()
        : context.input.action === "approve"
          ? context.input.version === null
            ? (() => { throw new CommandError("invalid_input"); })()
            : await approveCommand.run(tx, { ...context, input: { version: context.input.version, ...(context.input.option === undefined ? {} : { option: context.input.option }) } })
          : context.input.action === "decline"
            ? await declineCommand().run(tx, { ...context, input: { excludedDates: context.input.excludedDates } })
            : await cancelBookingCommand().run(tx, { ...context, input: {} });
      await tx`update app.host_assistant_context set content = '{}'::jsonb, confirmed = false,
        forgotten_at = now(), revision = revision + 1, updated_at = now()
        where host_account_id = ${actor.id} and kind = 'question' and confirmed
          and content ->> 'ref' = ${requestRef(view.requestId)}`;
      return result;
    },
  };
}

export async function decideAccountRequests(db: Database, call: HostReviewToolCall, input: z.infer<typeof batchDecisionsInput>) {
  const actor = await authorizeSetupTool(db, call.auth, call.sessionId);
  const results: { ref: string; action: string; result: unknown }[] = [];
  for (const [index, item] of input.items.entries()) {
    try {
      const target = await accountRequestCall(db, call, item.ref, item.action);
      // By SMS each decision names its exact reference (sms-channel D14).
      const base = requestRef(target.requestId!);
      const reference = item.version === null ? base : `${base}-${item.version}${item.action === "approve" && item.option ? `-${item.option}` : ""}`;
      const unreferenced = await smsReferenceProblem(db, call.sessionId, actor.id, reference, `${item.action === "cancel" ? "cancel" : item.action} ${reference}`);
      if (unreferenced) {
        results.push({ ref: item.ref, action: item.action, result: { problem: unreferenced } });
        continue;
      }
      const outcome = await runCommand({ db, authenticate: async () => actor }, decisionCommand(call), {
        resourceId: target.requestId!, expectedRevision: item.expectedRevision,
        retryKey: `tool:${call.callId}:${index}`, input: item,
      });
      results.push({ ref: item.ref, action: item.action, result: outcome });
    } catch {
      results.push({ ref: item.ref, action: item.action, result: { problem: "Unavailable, ambiguous or failed item. Clarify only it; other results stand." } });
    }
  }
  const completedActions = results.flatMap(item => {
    const outcome = z.object({ ok: z.literal(true), result: z.object({ sample: z.literal(true), finished: z.literal(true), message: z.string() }) }).safeParse(item.result);
    return outcome.success ? [{ ref: item.ref, kind: "completed_tutorial", text: outcome.data.result.message }] : [];
  });
  return { reply: completedActions.length === results.length ? { kind: "completed_actions", text: completedActions.map(item => item.text).join("\n") } : null,
    completedActions, results, note: "Use each item result independently. A successful sample:true result finishes the tutorial; repeat its message and do not call another finish or booking-status tool for it. A real approved item is not confirmed booked; read_booking_status reports confirmation only if needed." };
}
