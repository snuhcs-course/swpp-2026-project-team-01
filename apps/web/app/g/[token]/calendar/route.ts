import { createGroupCalendarHandler } from "@lib/server/group-calendar-file";
import { connection } from "next/server";

const handle = createGroupCalendarHandler();

type Context = { params: Promise<{ token: string }> };

// A booked room meeting's calendar file, which the room's confirmation links
// (group-chat-scheduling D15): a member who painted without Google adds the
// meeting with it.
export async function GET(request: Request, context: Context) {
  await connection();
  return handle(request, context);
}
