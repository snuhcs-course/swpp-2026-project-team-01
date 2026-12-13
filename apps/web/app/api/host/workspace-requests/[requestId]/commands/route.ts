import { createSentRequestCommandHandler } from "@lib/server/host-request-routes";
import { connection } from "next/server";

const handle = createSentRequestCommandHandler();
export async function POST(request: Request, context: { params: Promise<{ requestId: string }> }) {
  await connection();
  return handle(request, context);
}
