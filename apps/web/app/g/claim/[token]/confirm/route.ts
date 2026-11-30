import { createClaimConfirmHandler } from "@lib/server/kakaotalk-room-meetings";

const handle = createClaimConfirmHandler();

// The signed-in person's one tap on the claim page (group-chat-scheduling design 3a).
export async function POST(request: Request, { params }: { readonly params: Promise<{ token: string }> }) {
  return handle(request, (await params).token);
}
