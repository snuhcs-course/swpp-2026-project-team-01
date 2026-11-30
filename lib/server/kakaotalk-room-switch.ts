// The server-side switch of group-chat-scheduling's room meetings, off by
// default: KAKAOTALK_ROOM_MEETINGS=1 turns them on. Every entry point checks
// it: the room's fixed commands, the group conversation's three tools and its
// instructions about them, the call's kept facts, and every room line. Off, a
// KakaoTalk group message is handled exactly as before the change: kept as
// context, or answered by the group conversation with no tools. So a relay
// rebuild for another reason (one that starts sending isOpenChat) can never
// turn the feature on by itself.
//
// This module imports nothing, so the group conversation, the posts and the
// agent can all read it.

export const ROOM_MEETINGS_FLAG = "KAKAOTALK_ROOM_MEETINGS";

export function roomMeetingsEnabled(env: Readonly<Record<string, string | undefined>> = process.env) {
  return env[ROOM_MEETINGS_FLAG]?.trim() === "1";
}
