import { defineHook } from "eve/hooks";
import type { ServerEventName, ServerEventProperties } from "../../lib/contracts/analytics-events";
import { HOST_REVIEW_AUDIENCE, HOST_SETUP_AUDIENCE } from "../../lib/server/eve-auth";
import { type AnalyticsSubject, captureServerEvent } from "../../lib/server/product-analytics";

// Reports the agent's sessions, turns and tool calls to product analytics
// (web-analytics design D7): the audience, a tool's name and whether it failed,
// a failed turn's code. Never a message, a tool's input or its output. A host's
// discussion is attributed to their host account; a guest's to a hash of its
// session principal. Hooks cannot veto work, and capturing never rejects. Each
// handler returns the send, which eve awaits inside the step that owns the
// session, so the event is sent before the step ends (eve docs, guides/hooks.md,
// "Execution order"). Hooks are at least once: a re-run step sends again.
type Principal = { readonly principalId?: string; readonly attributes?: Readonly<Record<string, unknown>> } | null | undefined;

const HOST_AUDIENCES: ReadonlySet<string> = new Set([HOST_SETUP_AUDIENCE, HOST_REVIEW_AUDIENCE]);

function audienceOf(principal: Principal) {
  const audience = principal?.attributes?.audience;
  return typeof audience === "string" ? audience : null;
}

function subjectOf(principal: Principal): AnalyticsSubject {
  const audience = audienceOf(principal);
  if (audience && HOST_AUDIENCES.has(audience) && principal?.principalId) return { hostAccountId: principal.principalId, kind: "host" };
  return { id: principal?.principalId, kind: "anonymous", scope: "agent" };
}

type AgentEvent = Extract<ServerEventName, `agent_${string}`>;

function capture(event: AgentEvent, principal: Principal, properties: ServerEventProperties<AgentEvent> = {}) {
  return captureServerEvent<AgentEvent>({ event, properties: { audience: audienceOf(principal), ...properties }, subject: subjectOf(principal) });
}

export default defineHook({
  events: {
    "session.started"(_event, ctx) {
      return capture("agent_session_started", ctx.session.auth.current);
    },
    "turn.completed"(_event, ctx) {
      return capture("agent_turn_completed", ctx.session.auth.current);
    },
    "turn.failed"(event, ctx) {
      return capture("agent_turn_failed", ctx.session.auth.current, { code: event.data.code, terminal: event.data.terminal ?? null });
    },
    "action.result"(event, ctx) {
      const result = event.data.result as { readonly isError?: boolean; readonly kind?: string; readonly toolName?: string };
      if (typeof result.toolName !== "string") return;
      return capture("agent_tool_called", ctx.session.auth.current, {
        is_error: result.isError === true || event.data.status !== "completed",
        status: event.data.status,
        tool: result.toolName,
      });
    },
  },
});
