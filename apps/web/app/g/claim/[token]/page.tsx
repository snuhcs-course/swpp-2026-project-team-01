import { readClaimPage } from "@lib/server/kakaotalk-room-meetings";
import type { Metadata } from "next";
import { cookies } from "next/headers";
import { connection } from "next/server";
import { Suspense } from "react";
import { Brand, InkStage } from "@/app/_components/ink/chrome";
import { ClaimBody } from "@/app/_components/room-claim/claim-body";

// A KakaoTalk room's claim link (group-chat-scheduling: Claiming a room
// start). It names the meeting's terms and the caller, and says what claiming
// means; opening it claims nothing. A signed-out person continues with the
// ordinary host sign-in, which claims when it completes; a signed-in one taps
// once. An unknown, expired or spent link names no one, except to the account
// that claimed it, which sees where its meeting stands and goes on to /app to
// set up. The token is the only credential: looked up by hash, never sent as a
// referrer, indexed or cached (the /g/ headers in next.config.ts).
type Params = Promise<{ token: string }>;

export const metadata: Metadata = {
  referrer: "same-origin",
  robots: { follow: false, index: false },
  title: "모임 주최하기",
};

export default function Page({ params }: { readonly params: Params }) {
  return (
    <Suspense fallback={<p className="sr-only" role="status">불러오는 중…</p>}>
      <Claim params={params} />
    </Suspense>
  );
}

async function Claim({ params }: { readonly params: Params }) {
  await connection();
  const { token } = await params;
  const cookie = (await cookies())
    .getAll()
    .map(({ name, value }) => `${name}=${value}`)
    .join("; ");
  const view = await readClaimPage(token, cookie);

  return (
    <InkStage locale="ko">
      <div className="inner" data-screen={`room-claim-${view.state}`}>
        <header className="top site-header">
          <Brand />
        </header>
        <main className="handoff">
          <ClaimBody token={token} view={view} />
        </main>
      </div>
    </InkStage>
  );
}
