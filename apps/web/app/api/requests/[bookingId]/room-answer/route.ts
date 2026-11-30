import { createRoomAnswerHandler } from "@lib/server/requester-routes";
import { connection } from "next/server";

const handle = createRoomAnswerHandler();

type Context = { params: Promise<{ bookingId: string }> };

// A room meeting's Google member's grid: busy times, what they sent and the done count.
export async function GET(request: Request, context: Context) {
  await connection();
  return handle(request, context);
}
