import type { RequestState, ReviewPatch } from "../contracts/request";
import { THREAD_CARD_KINDS, type ThreadCard, type ThreadCardKind } from "../contracts/requester-view";
import type { Queryable } from "./database";

// The guest thread's cards (design decision 12, D13; DESIGN.md: one thing to
// think about at once), from the domain records. Each card is anchored at the
// moment it was raised, and an answered review, times or proposal card at the
// moment it was answered, since the page shows it as the guest's reply: a
// decision made in words then follows the message that made it. At most
// one card is open: the one for the current next step (currentStep): a pending
// review, then the Calendar step, the meeting question, the proposal to agree
// to, and candidate times; awaiting the host's approval nothing is open. Every
// other card is answered (what was chosen), waiting (raised, not yet the
// current step) or superseded; the booking page shows an answered card as the
// guest's own reply and leaves waiting and superseded ones out
// (guest-flow-completion U12).
//
//   identity   when a gated operation on a draft answered identity_required,
//              or at identification; answered once identified, which on the
//              web happens on the web start before the booking page opens
//              (guest-flow-completion U8)
//   review     each drafted review, when draft_request_review made it
//   host_profile  Use your host settings for this request, from the Google
//              return that matched the guest to another host (design 6);
//              answered once decided, with what is in use
//   status     a line, not a card: the booking link sent, from identification,
//              and the wait for the host, from agreement
//   calendar   the Calendar step, from identification; settled by the web
//              start's identity step, Skip for now or saved calendars
//              (calendar_settled_at)
//   meeting    the meeting step, after Calendar is settled
//              (guest-flow-completion U13): the page's question about the
//              purpose, answered in conversation and recorded through a
//              review; answered once the request has a purpose
//   times      each evaluation, when it was requested; and Find times while
//              there is no current one and finding times is the next step
//   proposal   each proposal version, when Choose this time made it
//   group_question, group_review, group_done   a group participant's steps
//              after Calendar, instead of meeting, times and proposal

const ORDER = new Map(THREAD_CARD_KINDS.map((kind, index) => [kind, index]));

// The host-profile receipt names the items in use.
const PROFILE_LABELS: Readonly<Record<string, string>> = {
  calendars: "your calendars",
  details: "your basic details",
  messenger: "updates in your host conversation",
};

// The review receipt names the applied fields as the cards do.
const FIELD_LABELS: Readonly<Record<string, string>> = {
  contactEmail: "email",
  contactName: "name",
  durationMinutes: "length",
  preferredWindows: "preferred times",
  lessPreferredWindows: "less preferred times",
  preferredWeeklyWindows: "weekly preferences",
  linkPlan: "meeting link",
  location: "place",
  mode: "mode",
  purpose: "purpose",
  timezone: "timezone",
  travelMode: "travel",
  windows: "free times",
};

type RequestRow = {
  agreed_at: Date | null;
  calendar_grant: boolean;
  calendar_settled_at: Date | null;
  contact_email: string | null;
  created_at: Date;
  identified_at: Date | null;
  identity_requested_at: Date | null;
  identity_google: boolean;
  latest_applied: Date | null;
  latest_evaluation: Date | null;
  profile_at: Date | null;
  profile_decided_at: Date | null;
  profile_items: string[] | null;
  // The request is bound to the guest-host's own host conversation (#61).
  profile_messenger: boolean;
  // A group meeting's participant, with when they answered the one question
  // and when they confirmed their review (group-scheduling design 3).
  grouped: boolean;
  group_answered_at: Date | null;
  group_done_at: Date | null;
  purpose: string | null;
  requester_name: string | null;
  state: RequestState;
  updated_at: Date;
};

export type ThreadCurrent = {
  readonly evaluationId: string | null;
  readonly proposalVersion: number | null;
  readonly agreedVersion: number | null;
  readonly pendingReviewId: string | null;
};

// The current next step, whose card is the only open one. A group's
// participant (group-scheduling design 3) goes from Calendar, which has no
// skip, to the one question, the review of their unavailable times and done.
export function currentStep(
  request: Pick<RequestRow, "state" | "identity_requested_at" | "calendar_settled_at" | "purpose" | "profile_at" | "profile_decided_at"> &
    Partial<Pick<RequestRow, "group_answered_at" | "group_done_at" | "grouped">>,
  current: ThreadCurrent,
): ThreadCardKind | null {
  if (request.state === "draft") {
    if (request.identity_requested_at) return "identity";
    return current.pendingReviewId ? "review" : null;
  }

  if (request.grouped) {
    if (request.state !== "gathering") return null;
    if (request.group_done_at) return "group_done";
    if (!request.calendar_settled_at) return "calendar";
    return request.group_answered_at ? "group_review" : "group_question";
  }

  if (request.state !== "gathering" && request.state !== "negotiating") return null;
  if (current.pendingReviewId) return "review";
  if (request.profile_at && !request.profile_decided_at) return "host_profile";
  if (!request.calendar_settled_at) return "calendar";
  if (!request.purpose) return "meeting";
  if (current.proposalVersion !== null && current.agreedVersion !== current.proposalVersion) return "proposal";
  return "times";
}

export async function readGuestThread(db: Queryable, requestId: string, current: ThreadCurrent): Promise<ThreadCard[]> {
  const [request] = await db<RequestRow[]>`
    select r.state, r.created_at, r.updated_at, r.identity_requested_at, r.identified_at, r.calendar_settled_at,
           r.requester_name, r.contact_email, r.details ->> 'purpose' as purpose,
           (select max(resolved_at) from app.request_reviews where request_id = r.id and state = 'applied') as latest_applied,
           (select max(created_at) from app.evaluations where request_id = r.id) as latest_evaluation,
           (select max(a.agreed_at) from app.agreements a join app.proposals p on p.id = a.proposal_id
             where p.request_id = r.id) as agreed_at,
           p.created_at as profile_at, p.decided_at as profile_decided_at, p.items as profile_items,
           exists (select 1 from app.requester_imessage_bindings b
                   join app.imessage_bindings h on h.sender_hash = b.sender_hash and h.state = 'active'
                     and h.host_account_id = p.host_account_id
                   where b.request_id = r.id and b.state = 'active' and b.link_id is null) as profile_messenger,
           exists (select 1 from app.requester_grants g
                   where g.request_id = r.id and g.kind = 'calendar' and g.revoked_at is null) as calendar_grant,
           exists (select 1 from app.requester_grants g
                   where g.request_id = r.id and g.kind = 'identity' and g.created_at = r.identified_at) as identity_google,
           r.group_meeting_id is not null as grouped, gp.answered_at as group_answered_at, gp.done_at as group_done_at
    from app.requests r left join app.requester_host_profiles p on p.request_id = r.id
    left join app.group_participants gp on gp.request_id = r.id
    where r.id = ${requestId}
  `;

  if (!request) return [];

  const step = currentStep(request, current);
  const cards: ThreadCard[] = [];
  const iso = (date: Date) => date.toISOString();
  const draft = request.state === "draft";
  const identifiedAt = request.identified_at ?? request.created_at;

  const raised = request.identity_requested_at ?? request.identified_at;
  if (raised) {
    cards.push({
      at: iso(raised),
      id: "identity",
      kind: "identity",
      ...(draft
        ? { status: step === "identity" ? "open" : "waiting" }
        : { receipt: { text: request.identity_google ? "Continued with Google" : [request.requester_name, request.contact_email].filter(Boolean).join(" · ") }, status: "answered" }),
    });
  }

  const reviews = await db<{ created_at: Date; fields: string[] | null; id: string; patch: ReviewPatch | null; resolved_at: Date | null; state: string }[]>`
    select id, state, created_at, resolved_at, patch, (select array_agg(key) from jsonb_object_keys(patch) as key) as fields
    from app.request_reviews where request_id = ${requestId} order by created_at
  `;
  const fieldText = (fields: string[] | null) => (fields ?? []).map((field) => FIELD_LABELS[field] ?? field).join(", ");

  for (const review of reviews) {
    const base = { at: iso(review.created_at), id: `review:${review.id}`, kind: "review" as const };
    if (review.state === "pending") {
      cards.push({ ...base, receipt: { text: fieldText(review.fields) }, status: step === "review" ? "open" : "waiting" });
    } else if (review.state === "superseded") {
      cards.push({ ...base, status: "superseded" });
    } else {
      cards.push({
        ...base,
        at: iso(review.resolved_at ?? review.created_at),
        receipt: { text: review.state === "applied" ? `Applied: ${fieldText(review.fields)}` : "Dismissed", ...(review.state === "applied" && review.patch ? { patch: review.patch } : {}) },
        status: "answered",
      });
    }
  }

  if (request.profile_at) {
    const items = [...(request.profile_items ?? []), ...(request.profile_messenger ? ["messenger"] : [])];
    cards.push({
      at: iso(request.profile_decided_at ?? request.profile_at),
      id: "host_profile",
      kind: "host_profile",
      ...(request.profile_decided_at
        ? { receipt: { text: items.length > 0 ? `Using ${items.map((item) => PROFILE_LABELS[item] ?? item).join(", ")}` : "Not now" }, status: "answered" }
        : { status: step === "host_profile" ? "open" : "waiting" }),
    });
  }

  if (!draft) {
    cards.push({ at: iso(identifiedAt), id: "status:sent", kind: "status", status: "answered" });
    // Just after the agreement it follows, which is anchored at the same moment.
    if (request.agreed_at) {
      cards.push({ at: iso(new Date(request.agreed_at.getTime() + 1)), id: "status:awaiting", kind: "status", status: "answered" });
    }

    const settled = request.calendar_settled_at !== null;
    const calendarAt = request.calendar_settled_at ?? identifiedAt;
    cards.push({
      at: iso(calendarAt),
      id: "calendar",
      kind: "calendar",
      ...(step === "calendar"
        ? { status: "open" }
        : settled
          ? { receipt: { text: request.calendar_grant ? "Connected" : "Skipped" }, status: "answered" }
          : { status: "waiting" }),
    });

    if (request.grouped) {
      // The group's thread: no meeting, times or proposal cards, since the
      // terms are the host's and nobody picks a time.
      const answered = request.group_answered_at;
      const done = request.group_done_at;
      cards.push({ at: iso(calendarAt), id: "group_question", kind: "group_question", status: step === "group_question" ? "open" : answered ? "answered" : "waiting" });
      cards.push({
        at: iso(answered ?? calendarAt),
        id: "group_review",
        kind: "group_review",
        ...(step === "group_review" ? { status: "open" } : done ? { receipt: { text: "Confirmed" }, status: "answered" } : { status: "waiting" }),
      });
      if (done) cards.push({ at: iso(done), id: "group_done", kind: "group_done", status: "open" });
      return cards.sort((a, b) => a.at.localeCompare(b.at) || ORDER.get(a.kind)! - ORDER.get(b.kind)!);
    }

    cards.push({
      at: iso(calendarAt),
      id: "meeting",
      kind: "meeting",
      ...(step === "meeting" ? { status: "open" } : request.purpose ? { receipt: { text: request.purpose }, status: "answered" } : { status: "waiting" }),
    });
  }

  const evaluations = await db<{ created_at: Date; id: string }[]>`
    select id, created_at from app.evaluations where request_id = ${requestId} order by created_at
  `;
  const proposals = await db<
    { agreed_at: Date | null; created_at: Date; end_at: Date; evaluation_id: string; picked_from: number | null; start_at: Date; time_count: number; version: number }[]
  >`
    select p.version, p.evaluation_id, p.start_at, p.end_at, p.created_at, a.agreed_at,
           (p.details -> 'pickedFrom' ->> 'version')::int as picked_from,
           coalesce(jsonb_array_length(case when jsonb_typeof(p.details -> 'times') = 'array' then p.details -> 'times' end), 1) as time_count
    from app.proposals p left join app.agreements a on a.proposal_id = p.id
    where p.request_id = ${requestId} order by p.version
  `;

  for (const evaluation of evaluations) {
    // The host's pick of one time is not the guest's choice (multiple-candidate-times).
    const chosen = proposals.filter((proposal) => proposal.evaluation_id === evaluation.id && proposal.picked_from === null).at(-1);
    const isCurrent = evaluation.id === current.evaluationId;
    const base = { at: iso(evaluation.created_at), id: `times:${evaluation.id}`, kind: "times" as const };

    if (isCurrent && step === "times") cards.push({ ...base, status: "open" });
    else if (chosen) {
      cards.push({
        ...base,
        receipt: { end: iso(chosen.end_at), start: iso(chosen.start_at), text: chosen.time_count > 1 ? `You chose ${chosen.time_count} times` : "You chose" },
        status: "answered",
      });
    } else if (isCurrent) cards.push({ ...base, status: "waiting" });
    else cards.push({ ...base, status: "superseded" });
  }

  if (step === "times" && !current.evaluationId) {
    // Reopening an agreement or changing details invalidates the evaluation.
    // Anchor the new Find times card to that change, not the old search; use
    // the persisted revision time so reloads keep the same thread position.
    const after = [identifiedAt, request.updated_at, request.latest_applied, request.latest_evaluation, request.calendar_settled_at].filter(
      (date): date is Date => date !== null,
    );
    cards.push({
      at: iso(new Date(Math.max(...after.map((date) => date.getTime())) + 1)),
      id: "times:find",
      kind: "times",
      status: "open",
    });
  }

  for (const proposal of proposals) {
    const base = { at: iso(proposal.created_at), id: `proposal:${proposal.version}`, kind: "proposal" as const };
    const window = { end: iso(proposal.end_at), start: iso(proposal.start_at) };

    const picked = proposals.some((entry) => entry.picked_from === proposal.version);
    if (proposal.picked_from !== null && proposal.version === current.agreedVersion) {
      cards.push({ ...base, receipt: { ...window, text: "The host chose" }, status: "answered" });
    } else if (proposal.agreed_at && picked) {
      cards.push({ ...base, at: iso(proposal.agreed_at), receipt: { ...window, text: `You agreed to ${proposal.time_count} times` }, status: "answered" });
    } else if (proposal.version === current.agreedVersion) {
      cards.push({ ...base, at: iso(proposal.agreed_at ?? proposal.created_at), receipt: { ...window, text: proposal.time_count > 1 ? `You agreed to ${proposal.time_count} times` : "You agreed" }, status: "answered" });
    } else if (proposal.version === current.proposalVersion) {
      cards.push({ ...base, receipt: { ...window, text: "Proposed" }, status: step === "proposal" ? "open" : "waiting" });
    } else cards.push({ ...base, status: "superseded" });
  }

  return cards.sort((a, b) => a.at.localeCompare(b.at) || ORDER.get(a.kind)! - ORDER.get(b.kind)!);
}
