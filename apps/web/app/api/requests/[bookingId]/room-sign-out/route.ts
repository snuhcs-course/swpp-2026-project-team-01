import { createRoomSignOutHandler } from "@lib/server/group-room-answers";
import { connection } from "next/server";

const handle = createRoomSignOutHandler();

type Context = { params: Promise<{ bookingId: string }> };

// 이 브라우저에서 로그아웃 on a room meeting's Google member's own page: the browser's room cookies expire.
export async function POST(request: Request, context: Context) {
  await connection();
  return handle(request, context);
}
