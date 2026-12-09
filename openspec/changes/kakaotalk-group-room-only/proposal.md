# Proposal

## Why

On 2026-12-09 a KakaoTalk host asked Thyme in their own 1:1 KakaoTalk chat for a one-hour group meeting for five people. Thyme called `create_group_meeting` and sent a `findmeatime.com/g/…` link. That link belongs to `group-scheduling`'s web group, whose page starts each participant in a web chat. Asked what inviting Thyme into a group chat would do, Thyme then said it would mean little.

Both are wrong for KakaoTalk. There a group meeting is set up by inviting Thyme into a KakaoTalk group chat and calling it there (`group-chat-scheduling`, room meetings). Dodo Park confirmed on Slack (#1-all-work, 2026-12-09) that the web chat reached from that link is not intended. The repository owner chose to block it on KakaoTalk only; iMessage and SMS keep the link until the team decides otherwise.

## What Changes

- **No group link from a KakaoTalk chat.** While room meetings are on (`KAKAOTALK_ROOM_MEETINGS=1`), `create_group_meeting` called for a turn from the host's linked KakaoTalk chat creates nothing and returns `kakaotalk_use_room` with a note telling the host to invite Thyme into a KakaoTalk group chat and call it there. With room meetings off, a group chat has no meeting to offer, and the link is made as before.
- **The host is told how it works.** While room meetings are on, the host's linked-chat instructions gain a KakaoTalk section: send the host to a group chat instead of a link, explain what inviting Thyme into a group chat does, and never say it does nothing.
- **Unchanged.** iMessage and SMS hosts still create group links. A KakaoTalk host can still answer another host's group link with `join_group_meeting`. Group links already made stay open.

## Impact

- `lib/server/group-host-tools.ts`: the KakaoTalk check in `createGroupForTool`.
- `agent/instructions/host-imessage.ts`: `KAKAOTALK_GROUP_MEETINGS`, appended to the account and review sessions' linked-chat fragment while room meetings are on.
- Tests: `lib/server/setup-tools.test.ts`, `tests/integration/group-meetings.test.ts`.
- Evals: `evals/account-assistant` AS-K01 and AS-K02, written from a KakaoTalk chat.
