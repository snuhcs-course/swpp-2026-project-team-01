import { createEmailMeetingListHandler } from "@lib/server/email-meeting-routes";
import { connection } from "next/server";

const handle = createEmailMeetingListHandler();

// The host's email meetings for the /app Requests list (host-email-cc task 5.3).
export async function GET(request: Request) {
  await connection();
  return handle(request);
}
