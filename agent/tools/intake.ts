import { defineDynamic, defineTool } from "eve/tools";
import { modelSchema } from "../lib/model-schema";
import { database } from "../../lib/server/database";
import { intakeToolInput, setIntakeForTool } from "../../lib/server/host-intake-tools";
import { isHostSetupSession } from "../../lib/server/setup-tools";
import { isHostReviewSession } from "../../lib/server/host-review-tools";

export default defineDynamic({ events: {
  "session.started": (_event, ctx) => isHostSetupSession(ctx.session.auth.current) || isHostReviewSession(ctx.session.auth.current) ? {
    set_request_intake: defineTool({
      description: "Pause or resume NEW requests when the host asks in linked chat, with intake.revision from read_setup_state or read_settings. Existing requests and links continue; not STOP/unlink. Report saved only when saved=true; accepting also needs setup/calendar readiness.",
      inputSchema: modelSchema(intakeToolInput),
      execute: (input, toolCtx) => setIntakeForTool(database(), { auth: toolCtx.session.auth.current, sessionId: toolCtx.session.id, callId: toolCtx.callId }, input),
    }),
  } : {},
} });
