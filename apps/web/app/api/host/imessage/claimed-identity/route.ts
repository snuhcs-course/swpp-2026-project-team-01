import { createClaimedIdentityStatusHandler } from "@lib/server/imessage-routes";
import { connection } from "next/server";

const handle = createClaimedIdentityStatusHandler();

// The claimed KakaoTalk identity Connected apps shows in /app.
export async function GET(request: Request) {
  await connection();
  return handle(request);
}
