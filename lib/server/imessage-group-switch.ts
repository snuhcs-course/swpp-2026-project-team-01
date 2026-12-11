// The server-side switch of imessage-group-chats (design 7): IMESSAGE_GROUPS
// is `off` (the default, and the value of any other string), `chat` or
// `meetings`. Off, an iMessage group gets nothing, exactly as before that
// change: a link code sent in a group voids its attempt and every other group
// message is ignored. `chat` gives a group the group conversation with no
// tools; `meetings` also gives it room meetings. It is read beside, and is
// independent of, KAKAOTALK_ROOM_MEETINGS (kakaotalk-room-switch.ts): neither
// changes the other channel's groups.
//
// This module imports nothing, so the receipt job, the group conversation and
// the agent can all read it.

export const IMESSAGE_GROUPS_FLAG = "IMESSAGE_GROUPS";

export type IMessageGroupsMode = "off" | "chat" | "meetings";

export function imessageGroupsMode(env: Readonly<Record<string, string | undefined>> = process.env): IMessageGroupsMode {
  const value = env[IMESSAGE_GROUPS_FLAG]?.trim().toLowerCase();
  return value === "chat" || value === "meetings" ? value : "off";
}

// Whether a group message on this channel gets group handling at all.
// KakaoTalk groups always do (their own switch decides only room meetings);
// iMessage groups only while IMESSAGE_GROUPS is `chat` or `meetings`; every
// other channel never does.
export function groupsOn(channel: string, env: Readonly<Record<string, string | undefined>> = process.env) {
  if (channel === "kakaotalk") return true;
  if (channel === "imessage") return imessageGroupsMode(env) !== "off";
  return false;
}
