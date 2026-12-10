import type { Copy } from "./copy";

// Adding Thyme as a KakaoTalk friend by ID, the step most hosts have not done before (host-kakaotalk-channel
// design 6): numbered steps, then a picture of KakaoTalk's Add Friends window whose numbers match steps 1 to 3.
// KakaoTalk has no link that adds a friend by ID, so the host does it by hand. The KakaoTalk code screens on
// the /app link step, the landing's KakaoTalk start and the messaging card all show it between the ID and
// the code. The picture is the Mac window; a phone's ID screen has the same search field and 1:1 Chat.
export const KAKAOTALK_FRIEND_IMAGE = { height: 776, src: "/kakaotalk-add-friend-by-id.webp", width: 598 } as const;

export function KakaoTalkFriendGuide({ id, t }: { readonly id: string; readonly t: Copy["kt"]["code"]["guide"] }) {
  return (
    <div className="flex w-full min-w-0 flex-col gap-3 text-left" data-testid="kakaotalk-friend-guide">
      <p className="text-sm font-semibold">{t.title}</p>
      <ol className="flex list-decimal flex-col gap-1.5 pl-5 text-sm leading-relaxed marker:font-semibold">
        <li>
          {t.add} <span className="block text-xs text-muted-foreground">{t.where}</span>
        </li>
        <li>{t.search(id)}</li>
        <li>{t.profile}</li>
        <li>{t.send}</li>
      </ol>
      <img
        alt={t.imageAlt}
        className="mx-auto h-auto w-full max-w-[240px] rounded-2xl"
        decoding="async"
        height={KAKAOTALK_FRIEND_IMAGE.height}
        src={KAKAOTALK_FRIEND_IMAGE.src}
        width={KAKAOTALK_FRIEND_IMAGE.width}
      />
    </div>
  );
}
