import { defineDynamic } from "eve/tools";
import { emailMeetingTools } from "../lib/email-meeting-tools";

// The email meeting conversation's tools (host-email-cc design 5), defined in
// agent/lib/email-meeting-tools.ts: only an email_meeting session gets them.
export default defineDynamic({
  events: {
    "session.started": (_event, ctx) => emailMeetingTools(ctx),
    "turn.started": (_event, ctx) => emailMeetingTools(ctx),
  },
});
