import { PERMISSION_REASONS } from "@lib/contracts/permission-reasons";
import { durationText, roomName, roomPurpose, roomRangeText } from "@lib/server/channel-texts";
import type { ClaimView } from "@lib/server/kakaotalk-room-meetings";
import { GoogleLogo } from "@/app/_components/ink/icons";

// The claim page's body for each view of a KakaoTalk room's claim link
// (group-chat-scheduling design 3a). Names and the purpose are shown cleaned,
// as the room posts show them (roomName, roomPurpose).
export function ClaimBody({ token, view }: { readonly token: string; readonly view: ClaimView }) {
  if (view.state === "closed") {
    return (
      <>
        <h1>이 링크는 닫혔어요</h1>
        <p className="lede">이미 쓰였거나 기한이 지난 링크예요. 모임을 다시 잡으려면 카카오톡 방에서 Thyme을 불러 주세요.</p>
      </>
    );
  }

  if (view.state === "waiting") {
    return (
      <>
        <p className="lede small">카카오톡 모임</p>
        <h1>{roomPurpose(view.terms.purpose)}</h1>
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
        <h1>{roomPurpose(view.purpose)}</h1>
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
  const name = roomName(view.callerName);
  const caller = name ? `${name}님` : "방에서 부른 분";
  // What a claim gives and does not give (design 3a, "What a claim records"):
  // this one meeting only; the standing tie needs the caller's own confirmation
  // in the room. Told before either way of claiming.
  const standing = (
    <p className="lede small" data-claim="standing">
      주최해도 이 모임 하나만 이 계정으로 열려요. {caller}이 방에서 &lsquo;Thyme 맞아&rsquo;를 보내 확인하면, 그다음부터 {caller}이 카카오톡 방에서 Thyme을 부를 때마다 이 계정으로 모임이 열려요.
    </p>
  );
  return (
    <>
      <p className="lede small">카카오톡 모임 주최하기</p>
      <h1>{roomPurpose(terms.purpose)}</h1>
      <p className="lede">
        {caller}이 {roomRangeText(terms.rangeStart, terms.rangeEnd)}에 {durationText(terms.durationMinutes, "ko")} 모임을 잡아 달라고 했어요.
      </p>
      <p className="lede small">
        계속하는 사람이 이 모임의 주최자가 돼요. 주최자의 구글 캘린더로 시간을 찾고, 초대도 주최자 캘린더에서 보내요. 방에는 주최한 구글 계정의 이름을
        알려요. {caller}은 방에서 &lsquo;Thyme 취소&rsquo;로 언제든 취소할 수 있어요. 처음이라면 설정을 마친 뒤에 방에 모임 링크가 올라가요.
      </p>
      {view.viewer === "signed_out" ? (
        <>
          {standing}
          <div className="start">
            <a className="gbtn" href={`/auth/sign-in?return=claim&token=${encodeURIComponent(token)}`}>
              <GoogleLogo />
              <span>구글로 계속하기</span>
            </a>
            <p className="fine why">{PERMISSION_REASONS.ko.googleSignIn}</p>
          </div>
        </>
      ) : view.viewer === "can_claim" ? (
        <>
          {standing}
          <form action={`/g/claim/${encodeURIComponent(token)}/confirm`} className="start" method="post">
            <button className="primary-btn" type="submit">
              이 계정으로 주최하기
            </button>
          </form>
        </>
      ) : (
        <p className="lede small" role="status">
          이 계정으로는 주최할 수 없어요.
        </p>
      )}
    </>
  );
}
