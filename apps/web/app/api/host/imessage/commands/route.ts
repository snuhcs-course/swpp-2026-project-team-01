import { createImessageCommandHandler } from "@lib/server/imessage-routes";

const handle = createImessageCommandHandler();

// A Connect iMessage card's command: create a link code, confirm or cancel it,
// send or verify a fallback code, unlink, or share the contact card; or, from
// Connected apps, remove a claimed KakaoTalk identity.
export function POST(request: Request) {
  return handle(request);
}
