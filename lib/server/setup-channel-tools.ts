import { SETUP_REVIEW_PATH } from "../contracts/setup-review";
import { scheduleReply, setupConfirmationReply } from "./account-replies";
import { createHash } from "node:crypto";
import { listSentRequests } from "./host-sent-requests";
import { z } from "zod";
import { readHostSchedule, readHostScheduleImage, type ReadScheduleInput, readScheduleToolInput, type ScheduleImageInput, scheduleImageToolInput } from "./host-schedule";
import { readCalendarRoles, saveCalendarRolesCommand, recordDestinationAccess } from "./calendar-roles";
import { channelOfTurn, linkedMessagingTurn, smsReferenceProblem } from "./channel-selection";
import { CommandError, runCommand } from "./commands";
import { CalendarAccessError, openHostCalendar } from "./google-calendar";
import { hostRequestsForModel, openProposalVersions } from "./host-review-tools";
import { completedTutorialForTurn, chooseTutorialCommand, TUTORIAL_TEXT, tutorialChoiceInput } from "./host-tutorial";
import { listHostRequests, readHostTimezone } from "./host-requests";
import { settingsRef } from "./request-ref";
import { agentShareLinks, computeSetupProposal, differsFromConfirmed, readSetupState, missingFields, setupDependenciesFromEnvironment, withStatedAnswers, type SetupDependencies } from "./setup";
import { confirmSettingsCommand } from "./setup-commands";
import { savedChangeProblem, saveReadyHostChange } from "./setup-saved-change";
import { authorizeSetupTool, type SetupToolCall } from "./setup-tools";
import { activeBindingOfHost, bindingRecipient } from "./imessage-links";
import { dashboardGroupGuideUrl } from "./kakaotalk-room-guide";
import { disconnectHostCalendar } from "./host-calendar-disconnect";
import { encodeDisplayName } from "./entry-documents";
import { hostConversationLanguage, textLanguage } from "./channel-language";
import { recordOutbound } from "./imessage-outbox";
import { redactCredentials } from "./redaction";
import { lockCalendarRoles, lockDraft } from "./analysis";
import { normalizeBusy } from "./feasibility";
import { computeSlotPreview, nextWeekRange } from "./slot-preview";
import type { SlotPreview } from "../contracts/slot-preview";
import { channelReplies, onboardingChangeSummary } from "./channel-texts";
import type { Queryable, Transaction } from "./database";
import type { ClaimedJob, JobHandler } from "./jobs";
import { slotPreviewNoteExclusions } from "./note-decisions";
import { readNoteReview } from "./note-review";
import { latestSlotImage, noteReviewLinkKey, noteStepOf, queueSlotImageAfterWait, slotImageDelivery } from "./onboarding-note-step";
import { stripChannelMarkers } from "../contracts/messaging-channel";
import { SETUP_FIELD_SCHEMAS } from "../contracts/setup";
import { withSetupStep } from "../contracts/setup-progress";

// The host's actions from setup in their own words (channel-actions-in-words
// D1, issue #138). list_host_requests answers "do I have any requests?" in setup,
// on the web and in the linked conversation alike, since it only reads.
// confirm_settings saves the reviewed settings when the host, writing from
// their linked iMessage, WhatsApp or SMS, clearly says to save them; on
// the web the host presses Confirm and save proposed settings. It names the
// review it confirms by its reference, as `confirm <ref>` does, and runs the
// same command, so a review that moved on saves nothing.

export async function listHostRequestsForSetupTool(deps: SetupDependencies, call: SetupToolCall) {
  const actor = await authorizeSetupTool(deps.db, call.auth, call.sessionId);
  const listing = hostRequestsForModel(await listHostRequests(deps.db, actor.id), await readHostTimezone(deps.db, actor.id), new Date(), await listSentRequests(deps.db, actor.id), await openProposalVersions(deps.db, actor.id));
  const completedTutorial = await completedTutorialForTurn(deps.db, actor.id, call.sessionId);
  return { reply: completedTutorial?.reply ?? null, completedTutorial, ...listing };
}

// What an SMS turn is told for an action with no reference to name (sms-channel D14).
export const SMS_WEB_ONLY = "By SMS this is not available, so nothing changed: caller ID can be forged. Tell the host to do it on the web at findmeatime.com/app.";

export async function disconnectCalendarForTool(deps: SetupDependencies, call: SetupToolCall) {
  const disconnected = await deps.db.begin(async (tx) => {
    const actor = await authorizeSetupTool(tx, call.auth, call.sessionId, { allowReview: true, lock: true });
    const channel = await channelOfTurn(tx, call.sessionId, actor.id);
    const binding = await activeBindingOfHost(tx, actor.id);
    if (!channel || binding?.channel !== channel) return false;
    // A forged text must not cut the host's calendar off (sms-channel D14).
    if (channel === "sms") return "sms" as const;
    await disconnectHostCalendar(tx, actor.id);
    return true;
  });

  if (disconnected === "sms") return { disconnected: false as const, problem: SMS_WEB_ONLY };
  return disconnected
    ? {
        disconnected: true as const,
        message: "Google Calendar is disconnected. New requests are paused. Existing requests stay open, but calendar-dependent work waits until you reconnect and complete setup. Existing bookings and Calendar events stay in place.",
      }
    : {
        disconnected: false as const,
        problem: "Disconnecting Google Calendar works only in your linked iMessage, WhatsApp or SMS conversation. Nothing changed.",
      };
}

// The host's schedule for a period, read-only (host-schedule-views design 2).
export async function readScheduleForSetupTool(deps: SetupDependencies, call: SetupToolCall, input: ReadScheduleInput = {}) {
  const actor = await authorizeSetupTool(deps.db, call.auth, call.sessionId);
  const schedule = await readHostSchedule(deps.db, deps.calendar, actor.id, readScheduleToolInput.parse(input));
  const requests = await listHostRequestsForSetupTool(deps, call);
  return { reply: scheduleReply(schedule, requests, await hostConversationLanguage(deps.db, actor.id)), ...schedule,
    nearbyBookings: requests.requests.filter(item => item.booked?.week === "this_week" || item.booked?.week === "next_week"),
    nearbySentBookings: requests.sent.filter(item => item.booked?.week === "this_week" || item.booked?.week === "next_week"),
  };
}

// The host's schedule as one picture in the linked chat (messenger-schedule-image
// design 4): only for a message from that chat, so the picture goes where the
// host asked. It reads the schedule as read_schedule does and queues one
// schedule_image row for this call; the turn's reply says the schedule in words,
// so it stands alone if the picture cannot be drawn. It never touches the
// settings preview: that is an image row with its review hash.
export const SCHEDULE_IMAGE_NOTE =
  "The service sends the picture by itself, before or around your reply. Say in one line that the picture is on its way, then sum up the period in words from schedule, as for read_schedule, so the reply stands alone. Never describe anything the entries do not list.";

export async function sendScheduleImageForTool(deps: SetupDependencies, call: SetupToolCall, input: ScheduleImageInput = {}) {
  const actor = await authorizeSetupTool(deps.db, call.auth, call.sessionId);
  const turn = await linkedMessagingTurn(deps.db, call.sessionId, actor.id);
  const binding = await activeBindingOfHost(deps.db, actor.id);
  if (!turn || binding?.channel !== turn.channel) {
    return { queued: false as const, problem: "The schedule image goes only to the host's linked iMessage or WhatsApp, for a message from there. Answer from read_schedule in words." };
  }
  // SMS carries no pictures (host-schedule-lookup, sms-channel D12): the schedule is answered in words.
  if (turn.channel === "sms") {
    return { queued: false as const, problem: "SMS cannot carry pictures, so nothing was sent. Call read_schedule and give the period in words, saying a picture is not available by text." };
  }
  const { image, schedule } = await readHostScheduleImage(deps.db, deps.calendar, actor.id, scheduleImageToolInput.parse(input));
  const outcome = await runCommand({ authenticate: async () => actor, db: deps.db }, {
    operation: "setup.send_schedule_image",
    input: z.object({ from: z.string(), through: z.string() }).strict(),
    async run(tx) {
      await authorizeSetupTool(tx, call.auth, call.sessionId, { lock: true });
      if ((await linkedMessagingTurn(tx, call.sessionId, actor.id))?.inputId !== turn.inputId) throw new CommandError("forbidden");
      const active = await activeBindingOfHost(tx, actor.id);
      if (active?.id !== binding.id) throw new CommandError("stale_revision");
      await recordOutbound(tx, {
        kind: "schedule_image", schedule: image, inputId: turn.inputId,
        dedupeKey: `schedule-image:${binding.id}:${call.callId}`, hostAccountId: actor.id, bindingId: binding.id,
        recipient: bindingRecipient(deps.calendar.tokenKeys, binding), recipientHash: binding.sender_hash, tokenKey: deps.calendar.tokenKeys[0]!,
      });
      return { queued: true as const };
    },
  }, { input: { from: image.from, through: image.through }, resourceId: actor.id, retryKey: `tool:${call.callId}` });
  if (!outcome.ok) return { queued: false as const, problem: "The conversation changed; nothing was sent. Answer from read_schedule in words." };
  return { queued: true as const, note: SCHEDULE_IMAGE_NOTE, schedule };
}

export const confirmSettingsToolInput = z
  .object({
    reviewRef: z
      .string()
      .trim()
      .regex(/^[0-9A-Za-z]{8}$/)
      .describe("read_setup_state's reviewRef for the review the host agreed to."),
  })
  .strict();

export async function confirmSettingsForTool(deps: SetupDependencies, call: SetupToolCall, input: z.infer<typeof confirmSettingsToolInput>) {
  const actor = await authorizeSetupTool(deps.db, call.auth, call.sessionId);
  const channel = await channelOfTurn(deps.db, call.sessionId, actor.id);
  if (!channel) {
    return { problem: "Saving in words works only from the host's linked iMessage, WhatsApp or SMS. On the web, the host presses Confirm and save proposed settings.", saved: false as const };
  }

  const binding = await activeBindingOfHost(deps.db, actor.id);
  if (!binding || binding.channel !== channel) return { saved: false as const, problem: "This conversation is no longer linked." };

  const state = await readSetupState(deps, actor.id);
  if (!state) return { problem: "Setup is not available now.", saved: false as const };
  const current = settingsRef(state.proposalHash);
  // Saved settings that nothing has changed since are already this review.
  if (state.readiness.ready && !state.pendingChanges && current === input.reviewRef.toUpperCase()) {
    return { links: state.links, message: "These settings are already saved.", saved: true as const };
  }
  // KakaoTalk shows no picture, so its review is confirmed on /app
  // (host-kakaotalk-channel Q5) and the command refuses a KakaoTalk save. Said
  // here, before any other refusal, so the model stops instead of reading setup
  // again and retrying (issue #704).
  if (channel === "kakaotalk") {
    return {
      problem: `On KakaoTalk the host confirms the open times on the web; nothing was saved. Do not call confirm_settings again: tell the host to open ${deps.appOrigin.replace(/\/+$/, "")}${SETUP_REVIEW_PATH}, sign in with the linked Google account if needed, and press "Confirm and save proposed settings" there.`,
      saved: false as const,
    };
  }
  if (current !== input.reviewRef.toUpperCase()) {
    return { problem: `That is not the current settings review; the current one is ${current}. Read setup again and tell the host what changed.`, saved: false as const };
  }
  // By SMS the host's text must carry the review's reference (sms-channel D14).
  const unreferenced = await smsReferenceProblem(deps.db, call.sessionId, actor.id, current, `confirm ${current}`);
  if (unreferenced) return { problem: unreferenced, saved: false as const };

  const proposal = await computeSetupProposal(deps.db, actor.id);
  if (!proposal || settingsRef(proposal.proposalHash) !== current) {
    return { problem: "The settings changed meanwhile; nothing was saved. Read setup again.", saved: false as const };
  }
  if (!proposal.roles || missingFields(withStatedAnswers(proposal.proposed), proposal.handleAvailability === "available").length > 0) {
    return { missingFields: proposal.missingFields, problem: "Some settings are still missing; nothing was saved.", saved: false as const };
  }

  const preview = await latestSlotImage(deps.db, actor.id, binding.id);
  if (preview?.state !== "accepted" || preview.review_hash !== proposal.proposalHash) {
    return { saved: false as const, problem: "This review needs a delivered slot preview. Send preview_next_week and wait for the host to agree to it." };
  }

  let live;
  try {
    live = (await (await openHostCalendar(deps.calendar, actor.id)).listCalendars()).calendars;
  } catch (error) {
    if (error instanceof CalendarAccessError) return { problem: "Google Calendar could not be read. The host reconnects it in the browser.", saved: false as const };
    throw error;
  }

  const retryKey = `tool:${call.callId}`;
  const outcome = await runCommand({ authenticate: async () => actor, db: deps.db }, confirmSettingsCommand(live, deps.appOrigin, { bindingId: binding.id, call }), {
    expectedRevision: proposal.records.draftRevision,
    input: { proposalHash: proposal.proposalHash },
    resourceId: actor.id,
    retryKey,
  });

  if (outcome.ok) {
    const language = await hostConversationLanguage(deps.db, actor.id);
    const links = agentShareLinks(deps.appOrigin, outcome.result.handle);
    return {
      reply: setupConfirmationReply(language, links.booking, outcome.result.tutorialOffered ? TUTORIAL_TEXT[language].offer : null, outcome.result.tutorialOffered, dashboardGroupGuideUrl(deps.appOrigin)),
      links,
      // The first save ends setup (issue #368); a later one only saves changes.
      message: outcome.result.tutorialOffered
        ? "Saved, and setup is done. Send reply.text verbatim; it includes the booking link and optional tutorial question."
        : "Saved. Send reply.text verbatim; it includes the booking link.",
      saved: true as const,
      tutorialOffer: outcome.result.tutorialOffered ? TUTORIAL_TEXT[language].offer : null,
    };
  }
  if (outcome.error.reason === "destination_not_writable") {
    await recordDestinationAccess(deps.db, actor.id, live);
    return { problem: "Bookings can no longer be added to the chosen calendar; the host chooses another in the browser. Nothing was saved.", saved: false as const };
  }
  return {
    problem: outcome.error.category === "stale_revision" ? "The settings changed meanwhile; nothing was saved. Read setup again." : "The settings could not be saved here; the host can save them in the browser.",
    saved: false as const,
  };
}

export async function chooseTutorialForTool(deps: SetupDependencies, call: SetupToolCall, input: z.infer<typeof tutorialChoiceInput>) {
  const actor = await authorizeSetupTool(deps.db, call.auth, call.sessionId);
  const channel = await channelOfTurn(deps.db, call.sessionId, actor.id);
  const binding = channel ? await activeBindingOfHost(deps.db, actor.id) : null;
  if (!binding || binding.channel !== channel) {
    return { started: false, message: "On the web, use the tutorial buttons beside the booking link." };
  }
  const language = await hostConversationLanguage(deps.db, actor.id);
  const outcome = await runCommand({ authenticate: async () => actor, db: deps.db }, chooseTutorialCommand(language, binding.id), {
    input,
    resourceId: actor.id,
    retryKey: `tool:${call.callId}`,
  });
  if (!outcome.ok) return { started: false, message: "The tutorial couldn't be updated. Try again shortly." };
  if (!input.start) return { started: false, message: "The host skipped the tutorial." };
  return {
    started: outcome.result.requestId !== null,
    message: outcome.result.sampleNotice
      ? "The sample request is sent separately in this conversation with instructions. Briefly acknowledge the host without repeating the sample or its instructions."
      : outcome.result.requestId
        ? "The sample request is already available in your Requests inbox."
        : "The one-time tutorial is no longer available.",
  };
}

const calendarChoice = z.object({ index: z.number().int().min(0), name: z.string().min(1) }).strict();
export const setCalendarRolesToolInput = z.object({
  conflictCalendars: z.array(calendarChoice).min(1).max(50),
  bookingCalendar: calendarChoice,
}).strict();

export async function setCalendarRolesForTool(deps: SetupDependencies, call: SetupToolCall, input: z.infer<typeof setCalendarRolesToolInput>) {
  const actor = await authorizeSetupTool(deps.db, call.auth, call.sessionId);
  const channel = await channelOfTurn(deps.db, call.sessionId, actor.id);
  const binding = await activeBindingOfHost(deps.db, actor.id);
  if (!channel || binding?.channel !== channel) return { saved: false, problem: "Calendar roles can be changed only from the linked conversation." };
  if (channel === "sms") return { saved: false, problem: SMS_WEB_ONLY };
  let live;
  try {
    live = (await (await openHostCalendar(deps.calendar, actor.id)).listCalendars()).calendars;
  } catch (error) {
    if (error instanceof CalendarAccessError) return { saved: false, problem: "Google Calendar could not be read. Reconnect it in the browser." };
    throw error;
  }
  const resolve = (choice: z.infer<typeof calendarChoice>) => {
    const calendar = live[choice.index];
    return calendar && encodeDisplayName(calendar.summary) === choice.name ? calendar.id : null;
  };
  const conflicts = input.conflictCalendars.map(resolve);
  const booking = resolve(input.bookingCalendar);
  if (!booking || conflicts.some(id => id === null)) return { saved: false, problem: "The calendar list changed. Read setup again and use its quoted names and indices." };
  const command = saveCalendarRolesCommand(live);
  const outcome = await runCommand({ authenticate: async () => actor, db: deps.db }, {
    ...command,
    async run(tx, context) {
      await authorizeSetupTool(tx, call.auth, call.sessionId, { lock: true });
      if (await channelOfTurn(tx, call.sessionId, actor.id) !== channel) throw new CommandError("forbidden");
      const active = await activeBindingOfHost(tx, actor.id);
      if (active?.id !== binding.id) throw new CommandError("forbidden");
      return command.run(tx, context);
    },
  }, {
    expectedRevision: (await readCalendarRoles(deps.db, actor.id))?.revision ?? 0,
    input: { conflictCalendarIds: conflicts.filter((id): id is string => id !== null), bookingCalendarId: booking },
    resourceId: actor.id, retryKey: `tool:${call.callId}`,
  });
  if (!outcome.ok) return { saved: false, problem: "The calendars could not be saved. The destination must be writable; read setup again." };
  // A host whose settings are already confirmed books against the new calendars at once.
  const savedChange = await saveReadyHostChange(deps, actor, { call, retryKey: `tool:${call.callId}:save` });
  const savedChangeNote = savedChangeProblem(savedChange, (await computeSetupProposal(deps.db, actor.id))?.proposalHash ?? null);
  return { saved: true, analysisStarted: true, savedChange, ...(savedChangeNote ? { savedChangeProblem: savedChangeNote } : {}) };
}

export const previewNextWeekToolInput = z
  .object({
    week: z.enum(["this_week", "next_week"]).optional().describe("The host timezone week to show when explicitly requested. By default, first setup shows this week when it has three meeting starts, otherwise next week."),
    changeSummary: z.string().trim().min(1).max(240).optional()
      .describe("Host-language summary of changed preferences; omit for a plain preview. No open times or questions."),
    skipNoteReview: z
      .boolean()
      .optional()
      .describe("True only when the host said to skip the note review or do it later; the image is then sent with the note candidates still busy."),
    reviewNotesFirst: z.boolean().optional()
      .describe("True only when the host explicitly asks to review possible calendar notes before seeing open times. Otherwise first setup sends the image with unanswered notes still busy."),
  })
  .strict();

type Proposal = NonNullable<Awaited<ReturnType<typeof computeSetupProposal>>>;

// Next week's open slots for the current draft (host-onboarding-in-chat design 5),
// with the draft's note exclusions and the host's confirmed notes no longer busy
// (calendar-note-review design 8). Throws CalendarAccessError when Google cannot
// be read, so no free time is inferred; returns the missing fields instead when
// the draft cannot be previewed yet.
export async function composeNextWeekPreview(deps: SetupDependencies, db: Queryable, hostAccountId: string, proposal: Proposal, now = new Date(), week: "this_week" | "next_week" | "auto" = "next_week") {
  const fields = withStatedAnswers(proposal.proposed);
  const missing = missingFields(fields, proposal.handleAvailability === "available");
  if (!proposal.roles || missing.length) return { missing, preview: null };
  const timezone = SETUP_FIELD_SCHEMAS.timezone.parse(fields.timezone?.value);
  const mode = SETUP_FIELD_SCHEMAS.meetingMode.parse(fields.meetingMode?.value);
  const location = mode === "online" ? null : SETUP_FIELD_SCHEMAS.location.parse(fields.location?.value);
  const calendar = await openHostCalendar(deps.calendar, hostAccountId);
  const noteExclusions = [
    ...SETUP_FIELD_SCHEMAS.noteExclusions.parse(fields.noteExclusions?.value ?? []),
    ...(await slotPreviewNoteExclusions(db, hostAccountId)),
  ];
  const settings = {
    timezone, meetingMode: mode,
    place: location === null ? null : location.kind === "decide_per_meeting" ? "Decide per meeting" : [...location.areas, location.venue].filter(Boolean).join(", "),
    travelMode: mode === "online" ? null : SETUP_FIELD_SCHEMAS.travelMode.parse(fields.travelMode?.value),
    durationMinutes: SETUP_FIELD_SCHEMAS.durationMinutes.parse(fields.durationMinutes?.value),
    weeklyWindows: SETUP_FIELD_SCHEMAS.weeklyWindows.parse(fields.weeklyWindows?.value),
    scheduleOverrides: SETUP_FIELD_SCHEMAS.scheduleOverrides.parse(fields.scheduleOverrides?.value ?? { alternateWeeks: null, weeks: [] }),
    bufferBeforeMinutes: SETUP_FIELD_SCHEMAS.bufferBeforeMinutes.parse(fields.bufferBeforeMinutes?.value),
    bufferAfterMinutes: SETUP_FIELD_SCHEMAS.bufferAfterMinutes.parse(fields.bufferAfterMinutes?.value),
    reviewRef: settingsRef(proposal.proposalHash),
  };
  const patterns = proposal.records.confirmed === null && proposal.analysis?.state === "completed"
    && proposal.analysis.evidence?.timezone === timezone
    ? proposal.analysis.evidence.titlePatterns ?? [] : [];
  const forWeek = async (selected: "this_week" | "next_week") => {
    const range = nextWeekRange(timezone, now, selected);
    const events = (await Promise.all(proposal.roles!.conflictCalendars.map(entry => calendar.listEvents(entry.id, range)))).flat();
    const busy = normalizeBusy(events, { timezone, selfEmail: proposal.records.email, endpointKey: text => text, noteExclusions });
    return computeSlotPreview(settings, busy, now, selected, patterns);
  };
  let preview = await forWeek(week === "auto" ? "this_week" : week);
  if (week === "auto" && (preview.recommended?.length ?? 0) < 3) preview = { ...(await forWeek("next_week")), fallbackFromThisWeek: true };
  if (proposal.records.confirmed === null) preview = { ...preview, informational: false };
  const confirmed = proposal.records.confirmed;
  const saved = confirmed !== null && !differsFromConfirmed(proposal.proposed, proposal.roles, confirmed);
  return { missing, preview: saved ? { ...preview, saved: true } : preview };
}

function openRanges(preview: SlotPreview) {
  return preview.days.map(day => `${day.date}: ${day.open.map(range => `${range.start}–${range.end}`).join(", ") || "—"}`).join("\n");
}

// The note candidates the chat onboarding asks about: the unanswered items of a
// completed scan, for a host who has not confirmed settings yet.
async function onboardingNoteCandidates(db: Queryable, hostAccountId: string) {
  const [settings] = await db`select 1 from app.host_settings where host_account_id = ${hostAccountId}`;
  if (settings) return 0;
  const review = await readNoteReview(db, hostAccountId);
  return review.state === "ready" ? review.items.filter(item => item.decision === null).length : 0;
}

export async function previewNextWeekForTool(deps: SetupDependencies, call: SetupToolCall, input: z.infer<typeof previewNextWeekToolInput> = {}) {
  const actor = await authorizeSetupTool(deps.db, call.auth, call.sessionId);
  const turn = await linkedMessagingTurn(deps.db, call.sessionId, actor.id);
  const binding = await activeBindingOfHost(deps.db, actor.id);
  if (!turn || binding?.channel !== turn.channel) return { queued: false, problem: "A preview can be sent only from the linked conversation." };
  const proposal = await computeSetupProposal(deps.db, actor.id);
  if (!proposal?.roles) return { queued: false, problem: "Choose calendars first." };
  const missing = missingFields(withStatedAnswers(proposal.proposed), proposal.handleAvailability === "available");
  if (missing.length) return { queued: false, missingFields: missing, problem: "Record the missing host answers before the preview." };
  const informational = input.week === "this_week" && proposal.records.confirmed !== null;
  const language = textLanguage(turn.message) ?? await hostConversationLanguage(deps.db, actor.id);

  // The note step (calendar-note-review design 8): the review link goes first,
  // once per linked chat, and the image follows the review's 확인.
  const step = await noteStepOf(deps.db, binding.id);
  // Keep unanswered note-like entries busy, but do not make their optional
  // review a gate for a new host. Respect an already-sent review link.
  const skip = input.skipNoteReview === true || informational || (proposal.records.confirmed === null && !step?.waiting && input.reviewNotesFirst !== true);
  if (step?.waiting && !skip) {
    return {
      queued: false, waitingForNoteReview: true,
      problem: "The note review link was sent; the slot image follows by itself once the host presses 확인 on that page. Only if the host says to skip it or do it later, call preview_next_week with skipNoteReview true.",
    };
  }
  const candidates = !step && !skip ? await onboardingNoteCandidates(deps.db, actor.id) : 0;
  if (candidates > 0) {
    const sent = await runCommand({ authenticate: async () => actor, db: deps.db }, {
      operation: "setup.send_note_review",
      input: z.object({ proposalHash: z.string() }).strict(),
      async run(tx, context) {
        await authorizeSetupTool(tx, call.auth, call.sessionId, { lock: true });
        if ((await linkedMessagingTurn(tx, call.sessionId, actor.id))?.inputId !== turn.inputId) throw new CommandError("forbidden");
        const active = await activeBindingOfHost(tx, actor.id);
        if (active?.id !== binding.id) throw new CommandError("stale_revision");
        const link = await recordOutbound(tx, {
          kind: "notice", dedupeKey: noteReviewLinkKey(binding.id), hostAccountId: actor.id, bindingId: binding.id,
          recipient: bindingRecipient(deps.calendar.tokenKeys, binding), recipientHash: binding.sender_hash, tokenKey: deps.calendar.tokenKeys[0]!,
          text: channelReplies(language).onboarding.noteReviewLink(candidates, `${deps.appOrigin}/app/notes`),
        });
        // Without 확인 or a skip in time, the image still follows (design 8).
        if (link.created) await queueSlotImageAfterWait(tx, { bindingId: binding.id, channel: binding.channel, hostAccountId: actor.id, linkId: link.id });
        return { proposalHash: context.input.proposalHash };
      },
    }, { input: { proposalHash: proposal.proposalHash }, resourceId: actor.id, retryKey: `tool:${call.callId}` });
    if (!sent.ok) return { queued: false, problem: "The conversation changed. Read setup again." };
    return {
      queued: false, noteReviewSent: true,
      note: "The service sent the host the note review link. The slot image follows by itself once the host presses 확인 there, with the notes they free no longer busy. Do not list times or ask about notes, and call preview_next_week again only if the host says to skip the review or changes a setting. Say in one line what you recorded. In later turns, read_setup_state's chatOnboarding says whether the review is still waiting and whether the image went out.",
    };
  }

  // A chat that received the note review link keeps its next-week preview
  // (host-setup: a previously sent link continues its behavior), so a later
  // call describes the week the job's image showed, whatever the day.
  let composed;
  try {
    composed = await composeNextWeekPreview(deps, deps.db, actor.id, proposal, new Date(), input.week ?? (step ? "next_week" : proposal.records.confirmed === null ? "auto" : "next_week"));
  } catch (error) {
    if (error instanceof CalendarAccessError) return { queued: false, problem: "Google Calendar could not be read; no free times were inferred." };
    throw error;
  }
  if (!composed.preview) return { queued: false, missingFields: composed.missing, problem: "Record the missing host answers before the preview." };
  const { preview } = composed;
  // Before the first save, the image for these settings may already be in the
  // chat, or on its way, whether this tool or the job after the note review's
  // 확인 sent it (issue #216): no second copy. A changed setting is a new
  // proposal hash and sends a new image; an image that was not delivered is
  // sent again. A saved host who asks to see their open times gets one.
  const latest = !informational && proposal.records.confirmed === null ? await latestSlotImage(deps.db, actor.id, binding.id) : null;
  if (latest?.review_hash === proposal.proposalHash && slotImageDelivery(latest.state) !== "not_delivered") {
    return {
      queued: false, alreadySent: true, delivery: slotImageDelivery(latest.state), reviewRef: preview.reviewRef, ranges: openRanges(preview),
      note: "The slot image for the current settings was already sent to the conversation (when delivery is sending, it is still on its way); nothing new was sent. Tell the host it is there and ask whether to open those times, without listing them. If the host changes a setting, record it and call preview_next_week again.",
    };
  }
  const times = channelReplies(language).onboarding.slotSummary(preview);
  // The model's summary leads the image's text, which stands in for the turn
  // reply, so it drops a copied channel marker too (#410).
  const change = input.changeSummary && stripChannelMarkers(redactCredentials(input.changeSummary, { bareUuids: true })).trim();
  const text = change ? `${onboardingChangeSummary(change, preview, language)}\n\n${times.replace(/^[❓🔔] /u, "")}` : times;
  // Before the first save this is setup's last step (issue #368).
  const summary = !informational && proposal.records.confirmed === null ? withSetupStep(language, "openTimes", text) : text;
  const outcome = await runCommand({ authenticate: async () => actor, db: deps.db }, {
    operation: "setup.preview_next_week",
    input: z.object({ proposalHash: z.string() }).strict(),
    async run(tx, context) {
      await authorizeSetupTool(tx, call.auth, call.sessionId, { lock: true });
      if ((await linkedMessagingTurn(tx, call.sessionId, actor.id))?.inputId !== turn.inputId) throw new CommandError("forbidden");
      await lockCalendarRoles(tx, actor.id);
      await lockDraft(tx, actor.id);
      const current = await computeSetupProposal(tx, actor.id);
      const active = await activeBindingOfHost(tx, actor.id);
      if (active?.id !== binding.id || current?.proposalHash !== context.input.proposalHash) throw new CommandError("stale_revision");
      await recordOutbound(tx, {
        kind: "image", image: { preview, language, summary }, inputId: turn.inputId, reviewHash: informational ? createHash("sha256").update(`informational:this_week:${current.proposalHash}`).digest("hex") : current.proposalHash,
        dedupeKey: `slot-preview:${binding.id}:${call.callId}`, hostAccountId: actor.id, bindingId: binding.id,
        recipient: bindingRecipient(deps.calendar.tokenKeys, binding), recipientHash: binding.sender_hash, tokenKey: deps.calendar.tokenKeys[0]!,
      });
      return { queued: true, reviewRef: preview.reviewRef, ranges: openRanges(preview) };
    },
  }, { input: { proposalHash: proposal.proposalHash }, resourceId: actor.id, retryKey: `tool:${call.callId}` });
  return outcome.ok ? outcome.result : { queued: false, problem: "The settings changed. Read setup again before sending a new preview." };
}

// The job the review's 확인 publishes (calendar-note-review design 8): it sends
// the slot image for the current draft, once, to the chat that got the review
// link. A binding that changed, a step that no longer waits (the host skipped in
// words and the image went out) or a draft that cannot be previewed sends
// nothing. A draft that changed while Google was read, or Google being
// unavailable, retries.
class SlotImageRetry extends Error {}

export function createOnboardingSlotImageHandler(load: () => SetupDependencies = setupDependenciesFromEnvironment): JobHandler {
  return async (tx: Transaction, job: ClaimedJob) => {
    const hostAccountId = typeof job.payload.hostAccountId === "string" ? job.payload.hostAccountId : null;
    const linkId = typeof job.payload.linkId === "string" ? job.payload.linkId : null;
    const bindingId = typeof job.payload.bindingId === "string" ? job.payload.bindingId : null;
    if (!hostAccountId || !linkId || !bindingId) return { skipped: true };
    const binding = await activeBindingOfHost(tx, hostAccountId);
    if (binding?.id !== bindingId) return { skipped: true };
    const step = await noteStepOf(tx, binding.id);
    if (step?.linkId !== linkId || !step.waiting) return { skipped: true };

    const deps = load();
    const proposal = await computeSetupProposal(tx, hostAccountId);
    if (!proposal) return { skipped: true };
    let composed;
    try {
      composed = await composeNextWeekPreview({ ...deps, calendar: { ...deps.calendar, db: tx } }, tx, hostAccountId, proposal);
    } catch (error) {
      if (error instanceof CalendarAccessError && error.category !== "calendar_unavailable") return { skipped: true, problem: error.category };
      if (error instanceof CalendarAccessError) throw new SlotImageRetry("Google Calendar could not be read", { cause: error });
      throw error;
    }
    if (!composed.preview) return { skipped: true, missingFields: composed.missing };

    await lockCalendarRoles(tx, hostAccountId);
    await lockDraft(tx, hostAccountId);
    const current = await computeSetupProposal(tx, hostAccountId);
    if (current?.proposalHash !== proposal.proposalHash) throw new SlotImageRetry("The draft changed while the preview was computed");
    const language = await hostConversationLanguage(tx, hostAccountId);
    const recipient = bindingRecipient(deps.calendar.tokenKeys, binding);
    // 확인 and the wait share this key, so one image goes out whichever comes first.
    const words = channelReplies(language).onboarding;
    const times = words.slotSummary(composed.preview);
    const text = job.payload.waited === true ? `${words.noteReviewLater(`${deps.appOrigin}/app/notes`)}\n\n${times.replace(/^[❓🔔] /u, "")}` : times;
    const summary = proposal.records.confirmed === null ? withSetupStep(language, "openTimes", text) : text;
    await recordOutbound(tx, {
      kind: "image", image: { preview: composed.preview, language, summary }, reviewHash: proposal.proposalHash,
      dedupeKey: `slot-preview:${binding.id}:notes:${linkId}`, hostAccountId, bindingId: binding.id,
      recipient, recipientHash: binding.sender_hash, tokenKey: deps.calendar.tokenKeys[0]!,
    });
    return { queued: true, reviewRef: composed.preview.reviewRef, waited: job.payload.waited === true };
  };
}
