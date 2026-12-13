import { createHostDeletionHandler, HOST_DELETION_JOB } from "./account-deletion";
import { ACCOUNT_REQUESTS_CLOSE_JOB, createAccountRequestsCloseHandler } from "./account-requests-close";
import { EMAIL_RECEIPT_JOB } from "./agentmail-receiver";
import { CALENDAR_ANALYSIS_JOB, createCalendarAnalysisHandler } from "./analysis";
import { BOOKING_CANCEL_JOB, createBookingCancelHandler } from "./booking-cancellation";
import { BOOKING_JOB, BOOKING_PENDING_JOB, createBookingHandler, createBookingPendingHandler } from "./bookings";
import { createOpsAlertHandler, OPS_ALERT_JOB } from "./ops-alerts";
import { createEmailDeliveryHandler, EMAIL_DELIVERY_JOB } from "./email-delivery";
import { createEmailMeetingBookingHandler, EMAIL_MEETING_BOOKING_JOB } from "./email-meeting-booking";
import { createMeetingExpiryHandler, MEETING_EXPIRY_JOB } from "./email-meetings";
import { createEmailReceiptHandler } from "./email-receipts";
import { createEmailReplyHandler, EMAIL_REPLY_JOB } from "./email-replies";
import { createEvaluationHandler, EVALUATION_JOB } from "./evaluation";
import { createGroupCloseHandler, createGroupLapseHandler } from "./group-close";
import { GROUP_CLOSE_JOB } from "./group-meetings";
import { createImessageSendHandler, IMESSAGE_SEND_JOB } from "./imessage-outbox";
import { createImessageNoticeHandler } from "./imessage-notice-job";
import { IMESSAGE_NOTICE_JOB } from "./imessage-notices";
import { createImessageReceiptHandler } from "./imessage-receipts";
import type { JobHandler } from "./jobs";
import { createGroupTurnHandler, GROUP_TURN_JOB } from "./kakaotalk-group-turn";
import { createRoomCallHandler, ROOM_CALL_JOB } from "./kakaotalk-room-call";
import { createRoomChoiceHandler, ROOM_CHOICE_JOB } from "./kakaotalk-room-commands";
import { createRoomHostlessEndHandler, createRoomLapseHandler, createRoomReadyHandler, ROOM_HOSTLESS_END_JOB, ROOM_LAPSE_JOB } from "./kakaotalk-room-meetings";
import { createRoomOptionsRepostHandler, ROOM_OPTIONS_REPOST_JOB } from "./kakaotalk-room-options-repost";
import { createRoomProgressHandler, ROOM_PROGRESS_JOB } from "./kakaotalk-room-progress";
import { ROOM_READY_JOB } from "./kakaotalk-room-ready";
import { createLinkResendHandler, LINK_RESEND_JOB } from "./link-resend";
import { createNoteWritebackHandler, NOTE_WRITEBACK_JOB } from "./note-decisions";
import { createWeeklyNoteCheckHandler, createWeeklyNoteListHandler, createWeeklyNoteReviewHandler } from "./note-weekly-check";
import { WEEKLY_NOTE_CHECK_JOB, WEEKLY_NOTE_LIST_JOB, WEEKLY_NOTE_REVIEW_JOB } from "./note-weekly-store";
import { ONBOARDING_SLOT_IMAGE_JOB } from "./onboarding-note-step";
import { IMESSAGE_RECEIPT_JOB } from "./photon-receiver";
import { createRequestExpiryHandler, GROUP_LAPSE_JOB, REQUEST_EXPIRY_JOB } from "./request-lifecycle";
import { createOnboardingSlotImageHandler } from "./setup-channel-tools";

// Handlers by job kind. The worker claims only kinds registered here, so a job
// whose handler is not deployed yet stays pending and visible.
export const JOB_HANDLERS: Readonly<Record<string, JobHandler>> = {
  [OPS_ALERT_JOB]: createOpsAlertHandler(),
  [ACCOUNT_REQUESTS_CLOSE_JOB]: createAccountRequestsCloseHandler(),
  [BOOKING_CANCEL_JOB]: createBookingCancelHandler(),
  [BOOKING_JOB]: createBookingHandler(),
  [BOOKING_PENDING_JOB]: createBookingPendingHandler(),
  [CALENDAR_ANALYSIS_JOB]: createCalendarAnalysisHandler(),
  [EMAIL_DELIVERY_JOB]: createEmailDeliveryHandler(),
  [EMAIL_RECEIPT_JOB]: createEmailReceiptHandler(),
  [EMAIL_REPLY_JOB]: createEmailReplyHandler(),
  [MEETING_EXPIRY_JOB]: createMeetingExpiryHandler(),
  [EMAIL_MEETING_BOOKING_JOB]: createEmailMeetingBookingHandler(),
  [EVALUATION_JOB]: createEvaluationHandler(),
  [GROUP_CLOSE_JOB]: createGroupCloseHandler(),
  [GROUP_LAPSE_JOB]: createGroupLapseHandler(),
  [HOST_DELETION_JOB]: createHostDeletionHandler(),
  [IMESSAGE_NOTICE_JOB]: createImessageNoticeHandler(),
  [IMESSAGE_RECEIPT_JOB]: createImessageReceiptHandler(),
  [IMESSAGE_SEND_JOB]: createImessageSendHandler(),
  [LINK_RESEND_JOB]: createLinkResendHandler(),
  [NOTE_WRITEBACK_JOB]: createNoteWritebackHandler(),
  [ONBOARDING_SLOT_IMAGE_JOB]: createOnboardingSlotImageHandler(),
  [REQUEST_EXPIRY_JOB]: createRequestExpiryHandler(),
  [ROOM_LAPSE_JOB]: createRoomLapseHandler(),
  [ROOM_HOSTLESS_END_JOB]: createRoomHostlessEndHandler(),
  [ROOM_READY_JOB]: createRoomReadyHandler(),
  [ROOM_CALL_JOB]: createRoomCallHandler(),
  [GROUP_TURN_JOB]: createGroupTurnHandler(),
  [ROOM_CHOICE_JOB]: createRoomChoiceHandler(),
  [ROOM_OPTIONS_REPOST_JOB]: createRoomOptionsRepostHandler(),
  [ROOM_PROGRESS_JOB]: createRoomProgressHandler(),
  [WEEKLY_NOTE_CHECK_JOB]: createWeeklyNoteCheckHandler(),
  [WEEKLY_NOTE_LIST_JOB]: createWeeklyNoteListHandler(),
  [WEEKLY_NOTE_REVIEW_JOB]: createWeeklyNoteReviewHandler(),
};

// The most jobs of a kind one worker batch claims; kinds not listed share the
// default batch. A Calendar analysis may read Google for up to 30 seconds and then
// ask the note classifier (two 30-second calls at most), so one fits
// within the 120-second lease; an evaluation stops at its 18-second deadline,
// so four do; a booking revalidates under that deadline and then writes with a
// 10-second timeout, so three do. An email receipt may read AgentMail and then
// deliver into a conversation (25 seconds at most), so four do. An iMessage
// receipt may deliver into a conversation (25 seconds at most), so four of those
// do; a send can wait on three 20-second steps (client, conversation, send), so
// two do. A note writeback exchanges the token and patches one event, each
// with a 10-second timeout, so five do. An onboarding slot image reads the
// conflict calendars for next week, each read with its own timeout, so two do.
// A weekly note list re-sent on WhatsApp may read the listed calendars, so two
// do; the weekly check and its review only read the database. A group close
// reads the host's calendars and runs the engine once per participant and
// place tier with their Routes estimates, so one runs at a time. A KakaoTalk
// room call's start reads its message and, at most once more, the room's kept
// messages with the ranking model, each reading under a 15-second deadline
// with one retry (60 seconds at the very worst, a few seconds as a rule), so
// three are claimed together; a third that outlives its lease is reclaimed
// under a new fence and starts nothing twice, since its start commits with
// the job's completion. A KakaoTalk group's turn job waits out what is left of
// its batch window (at most KAKAOTALK_GROUP_BATCH_SECONDS) before its
// transaction, holding no connection, and the worker runs it after the rest
// of the batch, alongside the others like it, so it delays no other job. Its waits overlap, since each ends
// at its own input's window, and it then delivers into a conversation (25
// seconds at most), so four are claimed on their own, as iMessage receipts are.
export const JOB_BATCH_LIMITS: Readonly<Record<string, number>> = {
  [WEEKLY_NOTE_LIST_JOB]: 2,
  [BOOKING_JOB]: 3,
  [CALENDAR_ANALYSIS_JOB]: 1,
  [ROOM_CALL_JOB]: 3,
  [GROUP_TURN_JOB]: 4,
  [EMAIL_RECEIPT_JOB]: 4,
  [EVALUATION_JOB]: 4,
  [GROUP_CLOSE_JOB]: 1,
  // Reads the host's calendars and writes one event, as a group close does.
  [EMAIL_MEETING_BOOKING_JOB]: 1,
  [IMESSAGE_RECEIPT_JOB]: 4,
  [IMESSAGE_SEND_JOB]: 2,
  [NOTE_WRITEBACK_JOB]: 5,
  [ONBOARDING_SLOT_IMAGE_JOB]: 2,
};
