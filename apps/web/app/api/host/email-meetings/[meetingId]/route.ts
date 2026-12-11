import { createEmailMeetingActionHandler } from "@lib/server/email-meeting-routes";

const handle = createEmailMeetingActionHandler();

// An Email card's Name this time or Cancel (host-email-cc task 5.3).
export function POST(request: Request, context: { params: Promise<{ meetingId: string }> }) {
  return handle(request, context);
}
