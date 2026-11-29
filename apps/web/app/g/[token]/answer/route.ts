import { createRoomPaintHandler } from "@lib/server/group-room-answers";
import { connection } from "next/server";

const handle = createRoomPaintHandler();

type Context = { params: Promise<{ token: string }> };

// **보내기** on a room meeting's painting grid: the device's painted answer,
// under the edit token cookie scoped to this link.
export async function POST(request: Request, context: Context) {
  await connection();
  return handle(request, context);
}
