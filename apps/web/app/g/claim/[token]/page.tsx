import { PERMISSION_REASONS } from "@lib/contracts/permission-reasons";
import { durationText, roomRangeText } from "@lib/server/channel-texts";
import { type ClaimView, readClaimPage } from "@lib/server/kakaotalk-room-meetings";
import type { Metadata } from "next";
import { cookies } from "next/headers";
import { connection } from "next/server";
import { Suspense } from "react";
import { Brand, InkStage } from "@/app/_components/ink/chrome";
import { GoogleLogo } from "@/app/_components/ink/icons";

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
        <header className="top">
          <Brand />
        </header>
        <main className="handoff">
          <ClaimBody token={token} view={view} />
        </main>
      </div>
    </InkStage>
  );
}

function ClaimBody({ token, view }: { readonly token: string; readonly view: ClaimView }) {
  if (view.state === "closed") {
    return (
      <>
        <h1>이 링크는 닫혔어요</h1>
        <p className="lede">이미 쓰였거나 기한이 지난 링크예요. 모임을 다시 잡으려면 카카오톡 방에서 타임래빗을 불러 주세요.</p>
      </>
    );
  }

  if (view.state === "waiting") {
    return (
      <>
        <p className="lede small">카카오톡 모임</p>
        <h1>{view.terms.purpose}</h1>
        <p className="lede" role="status">
          이 모임의 주최자가 됐어요. 설정을 마치면 방에 모두가 답할 링크를 올릴게요.
        </p>
        <div className="start">
          <a className="primary-btn" href="/app">
            설정 계속하기
          </a>
        </div>
      </>
    );
  }

  if (view.state === "meeting") {
    return (
      <>
        <p className="lede small">카카오톡 모임</p>
        <h1>{view.purpose}</h1>
        <p className="lede" role="status">
          {view.meetingState === "collecting"
            ? "모임이 열렸어요. 방에 모두가 답할 링크를 올렸어요."
            : view.meetingState === "booked"
              ? "모임 시간이 정해졌어요."
              : view.meetingState === "cancelled"
                ? "이 모임은 취소됐어요."
                : "답이 모였어요. 후보 시간을 고르고 있어요."}
        </p>
        <div className="start">
          {view.link ? (
            <a className="primary-btn" href={view.link}>
              모임 링크 열기
            </a>
          ) : null}
          <a className="link-btn" href="/app">
            Find Me a Time 열기
          </a>
        </div>
      </>
    );
  }

  const { terms } = view;
  const caller = view.callerName ? `${view.callerName}님` : "방에서 부른 분";
  return (
    <>
      <p className="lede small">카카오톡 모임 주최하기</p>
      <h1>{terms.purpose}</h1>
      <p className="lede">
        {caller}이 {roomRangeText(terms.rangeStart, terms.rangeEnd)}에 {durationText(terms.durationMinutes, "ko")} 모임을 잡아 달라고 했어요.
      </p>
      <p className="lede small">
        계속하는 사람이 이 모임의 주최자가 돼요. 주최자의 구글 캘린더로 시간을 찾고, 초대도 주최자 캘린더에서 보내요. 방에는 주최한 구글 계정의 이름을
        알려요. {caller}은 방에서 &lsquo;타임래빗 취소&rsquo;로 언제든 취소할 수 있어요. 처음이라면 설정을 마친 뒤에 방에 모임 링크가 올라가요.
      </p>
      {view.viewer === "signed_out" ? (
        <div className="start">
          <a className="gbtn" href={`/auth/sign-in?return=claim&token=${encodeURIComponent(token)}`}>
            <GoogleLogo />
            <span>구글로 계속하기</span>
          </a>
          <p className="fine why">{PERMISSION_REASONS.ko.googleSignIn}</p>
        </div>
      ) : view.viewer === "can_claim" ? (
        <form action={`/g/claim/${encodeURIComponent(token)}/confirm`} className="start" method="post">
          <button className="primary-btn" type="submit">
            이 계정으로 주최하기
          </button>
        </form>
      ) : (
        <p className="lede small" role="status">
          이 계정으로는 주최할 수 없어요.
        </p>
      )}
    </>
  );
}
