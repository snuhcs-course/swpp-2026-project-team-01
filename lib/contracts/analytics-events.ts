// The product analytics event contract: every event name the app sends to
// PostHog and the properties each may carry. The server (lib/server/
// product-analytics.ts) and the browser (apps/web/app/_components/analytics.tsx)
// send only what this file allows, and a property value is either a number, a
// boolean, null or an identifier-like token, so no message, name, address, title
// or error text can be sent. documentations/technical_specification/
// 18_telemetry_map.md says where each event is emitted and how it is read.
//
// Keep existing names: dashboards and insights refer to them. To rename one,
// add the new name, send both for a release, move the dashboards, then remove
// the old name.

// A code such as an operation, a job kind, a channel or an outcome.
export const ANALYTICS_TOKEN = /^[A-Za-z0-9_.:-]{1,64}$/;

export type AnalyticsValue = string | number | boolean | null;

// A command's own event is named after its operation, such as `setup.update_draft`.
export const COMMAND_OPERATION = /^[a-z_]+(\.[a-z_]+)+$/;
export type CommandOperationEvent = `${string}.${string}`;

export const SERVER_EVENTS = {
  // A committed command (lib/server/commands.ts), or a painted room answer.
  command: ["actor_kind", "outcome"],
  command_failed: ["actor_kind", "category", "operation", "reason"],
  job_processed: ["attempt", "kind", "result"],
  channel_message_received: ["channel", "content_type", "space_type", "link_code"],
  // An outbound message's stage: queued, then accepted, failed, uncertain or
  // suppressed (lib/server/imessage-outbox.ts, lib/server/email-delivery.ts).
  message_send: ["channel", "kind", "stage", "category"],
  agent_session_started: ["audience"],
  agent_turn_completed: ["audience"],
  agent_turn_failed: ["audience", "code", "terminal"],
  agent_tool_called: ["audience", "is_error", "status", "tool"],
  // Paths outside the command pipeline.
  host_signed_in: ["outcome"],
  calendar_connected: ["party", "outcome"],
  calendar_disconnected: ["party", "outcome"],
  booking_link_resent: ["outcome"],
  // An agent connection (agent-access): the OAuth step, its outcome and the role.
  agent_authorization: ["step", "outcome", "role"],
  room_claim_confirmed: ["outcome"],
  image_analyzed: ["source", "outcome"],
} as const satisfies Record<string, readonly string[]>;

export type ServerEventName = Exclude<keyof typeof SERVER_EVENTS, "command">;
export type ServerEventProperties<Name extends ServerEventName | CommandOperationEvent> = Partial<
  Record<(Name extends ServerEventName ? (typeof SERVER_EVENTS)[Name] : (typeof SERVER_EVENTS)["command"])[number], AnalyticsValue>
>;

// The browser's explicit funnel steps: a click on a call to action. Completion
// is recorded by the server once the state it leads to is stored.
export const CTA_NAMES = [
  "host_sign_in",
  "host_connect_calendar",
  "host_link_messenger",
  "host_confirm_settings",
  "guest_identify",
  "guest_submit_availability",
  "guest_connect_calendar",
  "guest_change_meeting",
  "guest_cancel_meeting",
  "guest_withdraw_request",
] as const;
export type CtaName = (typeof CTA_NAMES)[number];

export const BROWSER_EVENTS = {
  cta_clicked: ["cta"],
} as const satisfies Record<string, readonly string[]>;

function allowedKeys(event: string): readonly string[] | undefined {
  if (event in SERVER_EVENTS && event !== "command") return SERVER_EVENTS[event as ServerEventName];
  if (event in BROWSER_EVENTS) return BROWSER_EVENTS[event as keyof typeof BROWSER_EVENTS];
  return COMMAND_OPERATION.test(event) ? SERVER_EVENTS.command : undefined;
}

export function isAnalyticsValue(value: unknown): value is AnalyticsValue {
  if (value === null || typeof value === "boolean") return true;
  if (typeof value === "number") return Number.isFinite(value);
  return typeof value === "string" && ANALYTICS_TOKEN.test(value);
}

// The event's properties that the contract allows, or null for an event it does
// not name. A property that is not allowed, or whose value is not a token, is
// dropped rather than sent.
export function contractProperties(event: string, properties: Readonly<Record<string, unknown>> = {}): Record<string, AnalyticsValue> | null {
  const keys = allowedKeys(event);
  if (!keys) return null;
  const kept: Record<string, AnalyticsValue> = {};
  for (const key of keys) {
    const value = properties[key];
    if (value !== undefined && isAnalyticsValue(value)) kept[key] = value;
  }
  return kept;
}
