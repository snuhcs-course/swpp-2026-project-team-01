# Design

## Context

[`host-kakaotalk-channel`](../host-kakaotalk-channel/design.md) puts an Android phone between KakaoTalk and the service. The phone reads notifications, answers through their reply action and pulls its work from four signed routes ([`PROTOCOL.md`](../../../apps/kakaotalk-relay/PROTOCOL.md)). This change adds a second relay behind the same routes: KakaoTalk for Mac on a Mac mini, which reads the app's own database instead of notifications.

The facts below were checked on the Mac mini on 2026-11-26: macOS 27.2.1, KakaoTalk for Mac signed in to the product's sub-account (user ID 448221044), and `kakaocli` 0.6.0 with a one-line patch.

## Goals / Non-Goals

**Goals**

- The Mac relay does everything the phone relay does for hosts, without the nudge: it receives 1:1 messages and sends replies and notices the service starts.
- Private content reaches only the room that was bound, and a send that lands anywhere else is caught at once.
- The group-chat scheduling change gets member IDs, group events and a way to leave a room.
- Only one relay acts on the account at a time.

**Non-Goals**

- Group scheduling itself: group messages, `/kickout`, member identity. The group change owns them. Group conversations, where every member's text reaches the service and the assistant answers when called, are [`kakaotalk-group-conversations`](../kakaotalk-group-conversations/design.md).
- Starting a 1:1 chat with someone who has never written.
- Running the phone and the Mac relay at the same time.
- Sending images or files.

## Decisions

### 1. Relays and the active one

Both relays sign with the same two secrets and call the same four routes. Each Mac relay body carries `"relay": "mac"`, inside the signed body. A body without `relay` comes from the Android relay, so the phone app needs no release.

The service reads `KAKAOTALK_ACTIVE_RELAY`, which is `mac` or `android`, with `android` as the default. A webhook event, claim or heartbeat from the other relay is answered `409` with `{ "status": "standby" }`. It changes no delivery state; only its nonce is recorded, as for every signed request. The Android relay treats `409` from the webhook as a final refusal and drops the event, and backs off on a claim error. A result report is accepted from either relay, because only the lease token decides it, so a lease that was open when the active relay changed can still be reported.

The heartbeat row records which relay sent it (`relay_kind`). A claim hands out nothing unless the last heartbeat came from the active relay. After a switch, claims therefore wait until the new relay's first heartbeat.

Rejected: picking the relay automatically, so that the phone takes over when the Mac is silent. A phone left running would start answering from another device without anyone deciding it. Rejected: separate secrets per relay. The `relay` field is already signed, and a holder of either secret can already act as a relay.

### 2. Room identity

`NTChatRoom.chatId` is the room ID. The phone's tests used room `486083133936417` from the notification tag; the Mac database has the same chat under the same `chatId`. Bindings, hashes (`kakaotalk:<room ID>`) and sealed reply targets therefore stay as they are.

The room types seen in the database on 2026-11-26:

| `type` | `linkId` | Room | Relay treats it as |
|---|---|---|---|
| 0 | 0 | 1:1 chat with a friend (`directChatMemberUserId` set) | 1:1 |
| 1 | 0 | Group chat (`activeMembersCount` 5) | Group |
| 2 | 0 | 카카오계정 notices | Ignored |
| any | not 0 | Open chat (`linkId` is `NTOpenLink.linkId`) | Group |

Any other combination is ignored. A 1:1 message event carries the author's user ID (`NTChatMessage.authorId`) as `senderUserId`. The service checks that it is a decimal ID and stores nothing new in this change; the group change decides whether a hash of it becomes an identity.

### 3. Reading the database

The daemon reads the database with `kakaocli query --key <derived key> <SQL>`. The key is PBKDF2-SHA256 of the hardware UUID and user ID (`KeyDerivation.swift`), saved once in a file only the relay's user can read, and passed only as an argument to `kakaocli`. Every ID is selected as `CAST(... AS TEXT)`, because log IDs have 19 digits and JavaScript numbers hold 15 or 16.

The daemon keeps a mark per room: the last log ID it handled there. Every 2 seconds it reads the rooms, and for each room whose newest log ID (the larger of `lastLogId` and its newest stored message, since a group the account was invited back into keeps `lastLogId` at 0 until someone writes) moved past its mark it reads the newer messages in `logId` order, 100 at a time. One global mark would not do: log IDs grow with time across rooms, and a room that syncs late could bring messages older than another room's newest. The daemon moves a room's mark past a message only after the service answered its events with `2xx` or refused them for good (`400`, `409`, `413`, `422`), and saves the marks after each move, so a crash or restart re-sends at most the unanswered tail, which the webhook's deduplication absorbs. On its first start it marks every room at its `lastLogId`, so no history is replayed. A room it first sees later, such as the 1:1 chat a host opens to send the link code, is read from the first start time. A `409` standby answer counts as final, so a standby relay does not build up a backlog to replay after a switch.

The event ID is `<chatId>:log:<logId>`. `logId` is unique per message in a room, so the receipt ID `kakaotalk:<chatId>:log:<logId>` never collides with a phone event ID (`<room>:<ms>:<index>`). The two relays never run together, so the same message is not expected to arrive under both forms.

`NTChatRoom.displayMemberIds` is a binary property list holding an array of user IDs. The relay decodes it with a small reader for that one shape. The account's own user ID is `NTChatContext.userId`, and messages it authored are never forwarded.

Rejected: `kakaocli sync`. Its NDJSON writes log IDs as JSON numbers, which lose precision in Node, and its resume point is one of those IDs. Rejected: linking SQLCipher into Node, which needs a native module the repository does not otherwise build.

### 4. Events

For each new message the daemon sends one of these:

- **1:1 message** from the other person: `{ relay, eventId, roomId, isGroup: false, senderName, senderUserId, logId, text, postedAt }`, with `nonText: true` for anything but plain text (`type` other than 1). `senderName` is the friend's name from `NTUser`, never from the text.
- **Group or open-chat message**: no text. A link code in it becomes `void_code`, exactly as on the phone (HMAC of the upper-cased code under the inbound secret).
- **Membership** (off unless `FMAT_RELAY_GROUP_EVENTS=1`): `{ relay, kind: "room_members", eventId: "<chatId>:members:<logId>", roomId, memberUserIds, activeMembersCount }` when a group's member list changes, read from `displayMemberIds`, with no text and no names. The service answers `200` and stores nothing until the group change consumes it.

The service accepts the log-form event ID only together with `relay: "mac"`.

### 5. Sending and wrong-room safety

`kakaocli send <name> <text>` activates KakaoTalk, closes other chat windows, finds a chat-list row whose name label contains `<name>` case-insensitively, opens it with Enter and types the text. It never sees a room ID. Three checks keep private content in the right room.

1. **Name rule, in the database.** The daemon computes the name the chat list shows for each room: a group's title (`NTChatMeta` type 3), else the friend's `displayName`, `friendNickName` or `nickName`. An untitled group has no name of its own, because its label lists its members, so the daemon counts its members' names (from `displayMemberIds` and `NTUser`) among the names other rooms may contain, and never addresses the group itself. A room is sendable only when its name is not empty and no other room's name contains it case-insensitively. Room A named "Kim" is not sendable while room B is named "Kim Jisoo". A sendable 1:1 room also has to pass design 6.
2. **Chat-list check, just before sending.** The helper reads the chat list's name labels (`AXTable > AXRow > AXCell > AXStaticText`, id `_NS:18` or `_NS:40`). Exactly one label must contain the name, and that label must equal it. Otherwise nothing is sent and the outcome is `failed`.
3. **Landing check, after sending.** The daemon notes the highest `logId` before the send. For 10 seconds after `kakaocli` returns, it looks for a message above that mark, authored by the account, with exactly the sent text. Found in the expected room: `accepted`. Found in another room: `uncertain` with reason `wrong_room`, an error log line and an operational alert on the service. Not found: `uncertain`.

`kakaocli`'s exit maps as follows. "Chat not found in the chat list" is `failed`, because nothing was typed. "No windows", "input field not found" and its start-up errors (the login screen, a required update, a 2FA prompt) are `not_started`, because all fail before typing. Any other failure, a crash or a 30-second timeout runs the landing check and is `accepted` only when the message is in the right room, and `uncertain` otherwise. Once `kakaocli send` has run, any error of the daemon's own, such as a failed database read during the landing check, is `uncertain`, so a message that may have gone out is never requeued.

**Checks before typing, investigated.** Two signals could confirm the opened window before any text is typed:

- The chat window's title equals the room name. This needs to run between opening the chat and typing. `kakaocli send` does both in one call, so it would need an upstream option (`--expect-title`), or the helper would have to open and type itself.
- `NTChatRoom.lastSeenLogId` of the expected room moves up to `lastLogId` when its window opens. This works only when the room has unread messages. A reply usually follows the host's unread message, so it often does, but a second reply in a row would not.

Neither is in this change. Check 2 runs seconds before `kakaocli` searches the same list with the same rule, so a wrong match needs a new room with a matching name to appear in those seconds, and check 3 catches it. Upstream `--exact` and `--expect-title` options in `kakaocli` are Q3.

The name rule also covers renames. If a host renames their profile to a name that another room contains, their room stops being sendable and its messages wait in the queue. They do not go to the other room.

**Titled groups through the room check, and spaced retries (2026-12-11).** `kakaocli` opens a row by double-clicking it, and KakaoTalk 26 did not always take that: from 2026-12-10, every send to two titled groups ended "no window or input field" while their members' messages kept arriving, and each message was dropped after its fourth try within a minute. While the helper can do the room check (`roomCheck` in its probe), the helper opens a titled group the name rule addresses instead of `kakaocli`, as it opens an untitled group ([`group-chat-scheduling`](../group-chat-scheduling/design.md) design 10): through the row's own menu, with every other chat window closed. Checks 1 to 3 stay; the helper must find exactly one row under the name, and posts only while that window still shows what it read. The room check's content match is not applied, because the name already picks the room, and applying it would fail a busy room's sends for good. `kakaocli` sends to 1:1 rooms and open chats, and to titled groups only while the helper cannot do the room check. The claim's room lists are unchanged. On the service, a send the relay could not start goes back to the queue after 20, 60 and then 180 seconds instead of at once, and its chat's later rows wait with it, because the causes seen (a window not drawn yet, a room that changed under the check, a window that did not open) pass in seconds or minutes.

**1:1 rooms fall back to the helper (2026-12-11).** A reply to a new sender's 1:1 room ended "no window or input field" on all four tries, while 1:1 sends to other rooms landed that day. `kakaocli` stays first for a 1:1 room, since it works for nearly every send. When it reports "no window or input field" (nothing typed; "KakaoTalk not ready" does not count) and the helper can do the room check, the helper opens the same row by the same name through its menu, with other chat windows closed, and posts only when exactly one row shows the name and its window still shows what it read. It gives up without typing once the attempt has run 60 seconds, well inside the service's 120-second lease. The landing check after the post is unchanged. Open chats stay on `kakaocli` alone.

**1:1 rooms reached by their exact label (2026-12-12, #709).** A host linked from a 1:1 chat on 2026-12-11 and heard nothing back: the host was also in an untitled group with the account, whose label lists the host's name, so the name rule left the host's room out of `replyableRooms` and the service never handed out its five rows. The helper opens a row by its exact label, not by containment as `kakaocli` does, so a contained name does not make such a room unreachable. While the helper can do the room check, the relay lists in `labeledRooms` each 1:1 room that is not an open chat, whose other person wrote (design 6), that the name rule cannot address, and whose name equals no name another room's row might show, case ignored. For another 1:1 room that is any of its friend's names, since the list may show a nickname rather than the name the database gives first. For a group it is its label, and for an untitled group of one display member it is any of that member's names. The service hands such a room the rows it would hand a room in `replyableRooms`. The relay never gives these rooms to `kakaocli`. Just before posting, the chat list must show exactly one label equal to the name, case and form ignored, so a row the database does not know yet stops the send. The helper then posts in that one row while its window still shows what it read, and the landing check applies as before. The room check's content match is not added: whether a 1:1 window shows the friend's sender label has not been recorded on the Mac mini, and a match that never succeeds would stop every such send. Without the room check the relay lists none, and their rows wait as before. A row that never goes out still alerts no one. That is a separate gap: the service sees only a room the relay does not list.

### 6. No first 1:1 message

The daemon lists a 1:1 room as sendable only when it holds at least one message whose `authorId` is the room's `directChatMemberUserId`. A bound host always qualifies, because binding needs their code message. The rule stops the relay from writing first to a friend who added the account and never wrote, whatever the service queues. The Mac relay never sends the nudge, which exists only because the phone cannot write without a notification.

### 7. Leaving a room

A `leave_room` outbox row names a group room by its sealed room ID and carries no text. It is KakaoTalk only. A claim hands it out as `{ id, leaseToken, mode: "leave", roomId, text: "" }` when the room is in the claim's `memberRooms` list. When the Mac relay's claim omits the room, the row is suppressed (`not_member`), because the account has already left. While the Android relay is active, the row is suppressed as `unsupported`.

The helper leaves through the chat window: it opens the room by the same name rule and chat-list check as a send, after closing every other window and reading the row selection back, and goes on only when exactly one chat window opened and its title is the room's name. It then opens the window's menu, presses **나가기** (or **Leave**) and confirms it in the alert. The daemon then checks that the room's row is gone from `NTChatRoom`. Gone within 10 seconds: `accepted`, and a room already gone is `accepted` too. No single chat-list row: `failed`. If any other room disappeared from the database instead, the helper left the wrong room: `failed`, never retried. Anything else (no menu, no item, no alert, or the room still there): `not_started`, which the service retries as any message the relay could not start ([design 10](#10-recovering-messages-the-relay-could-not-start-2026-12-11); before 2026-12-11, up to three times). Leaving a room the account already left does no harm, so nothing here is `uncertain`. A group with no title cannot be left this way, because its chat-list label is a list of member names.

`queueKakaoTalkLeave` in `lib/server/kakaotalk-outbox.ts` creates the row. Nothing calls it in this change; the group change will, for `/kickout`. The chat window's menu could not be read on 2026-11-26 because the screen was locked, so the helper looks it up by title and fails closed. Reading the menu and one real leave on a test group are device tasks (task 5.3).

### 8. Health

The Mac relay sends the same heartbeat every minute with these meanings:

- `listenerEnabled`: the last database read succeeded within two minutes.
- `accessibilityEnabled`: the helper is trusted for accessibility (`AXIsProcessTrusted`).
- `locked`: the console session's screen is locked (`CGSessionCopyCurrentDictionary`, `CGSSessionScreenIsLocked`).
- `kakaoVersion`: `CFBundleShortVersionString` of `/Applications/KakaoTalk.app`.
- `replyableRooms`: the sendable 1:1 rooms (designs 5 and 6). `postedRooms` is always empty.

Claims and heartbeats list at most 1,500 room IDs each, and the service takes up to 3,000 per list, so a claim stays under the 64 KB body limit. Past 1,500 hosts the list needs to name only rooms with queued work.

On 2026-11-26 the mini's screen was locked, and KakaoTalk then exposed no windows to accessibility. Later that day, with the screen lock turned off, the session still reported itself locked after the display slept, and waking the display showed the lock screen. The Mac therefore also keeps its display awake while the relay runs (`caffeinate -d`, a process assertion rather than a setting). A locked Mac cannot send, so the service hands the Mac relay no claim while its last heartbeat or claim reports `locked`, and the daemon does not claim while locked. Messages stay queued. The phone's rule (replies through kept actions while locked) does not apply to the Mac.

On 2026-12-01 KakaoTalk on the mini was found not running, for a cause the logs did not show; for four hours nothing was read or sent until someone opened it. The heartbeat loop therefore opens KakaoTalk (`open -a /Applications/KakaoTalk.app`) when the probe reports it not running, at most once in five minutes, and logs `kakaotalk not running, opening it`. The beat that opens it still reports `listenerEnabled: false`. A KakaoTalk that opens signed out stays unhealthy and needs a person. On 2026-12-02, after the account on the mini was changed, KakaoTalk ran with its main window closed: messages were read, and every send ended `chat list unavailable`. The helper's own reopening through the status menu did not bring the window back, while opening the running app did, so an unreadable chat list is read once more after the relay opens KakaoTalk.

### 9. Process and grants

A LaunchAgent (`~/Library/LaunchAgents/com.findmeatime.kakaotalk-mac-relay.plist`) runs in the logged-in user's GUI session, never over SSH. It starts `kakao-ax supervise`, the Swift helper, which starts the Node daemon as its child and restarts it after a crash. macOS attributes the child processes (`node`, `kakaocli`) to the helper, so the Accessibility grant, and any prompt to read another app's data, belong to the helper's binary and not to `node` in general. A rebuilt helper has a new code hash and needs the grant again.

The daemon reads its settings from `~/Library/Application Support/FindMeATime/kakaotalk-mac-relay/config.json` (mode 600): the service origin, the two secrets, the key file path and the `kakaocli` path. The state file there holds only each room's mark and the first start time. No message text is written to disk by the daemon; KakaoTalk's own database keeps the chat history, as the phone's app does.

Over SSH on 2026-11-26, sending needed Accessibility for `/usr/libexec/sshd-keygen-wrapper`. Once the helper holds its own grant, that grant should be turned off.

### 10. Recovering messages the relay could not start (2026-12-11)

On 2026-12-11 in production, the relay could not open one group room for a day. Every reply to it was reported `not_started`, failed after its fourth try a few minutes later, and lost its sealed text; the room's next message then went out as if nothing had happened. A room meeting's options line was lost the same way, so its organizer could not confirm, and nobody was alerted. The owner asked for a recovery process, and for each chat's messages to go out in order, like a queue, while no chat holds the others back. The service now does the following; the relays are unchanged.

**The long retry.** `not_started` means nothing was typed (designs 5 and 7, and the phone's outcomes in [PROTOCOL.md](../../../apps/kakaotalk-relay/PROTOCOL.md)), so sending the same message again cannot duplicate it. A row that only ever had `not_started` reports keeps its sealed values and is handed out again after 20 seconds, 60 seconds and 3 minutes as before, then after 10 minutes, 30 minutes and every hour (`KAKAOTALK_RETRY_DELAYS_SECONDS`, by its `claim_attempts`), for up to 24 hours from when it was recorded (`KAKAOTALK_RETRY_HOURS`). A `not_started` report after that ends it as `failed` with `retry_expired`, and so does the every-minute relay check (`app.check_kakaotalk_relay`) while no claim runs, so a relay that stays down does not keep sealed text past the window. A leave is left to the next claim, which also tells the room's host. `failed`, `uncertain` and a lease that runs out stay final and are never sent again, because something may have been typed. A nudge keeps its three requeues. Every end clears the sealed values, as before.

- **Why these delays.** The short requeues cover what passes in seconds or minutes (design 5). What lasts longer, such as a room the helper cannot open or KakaoTalk signed out, needs a person, and hourly tries cost one claim and one window each. The 10 and 30 minute steps catch a relay or Mac restart and a short KakaoTalk update without waiting an hour.
- **Why 24 hours.** It covers a night with the Mac mini down until someone is back the next day. A message whose meaning ends sooner ends earlier by its own rule (below), and a notice older than a day is replaced by what the host sees on `/app`, so a day bounds how long a chat can be held.

**Still worth sending.** When a row that is retrying, or that waited behind a row retried after it was recorded, comes up again, the claim checks whether it is still worth sending (`retryOver` in `lib/server/kakaotalk-outbox.ts`, in SQL, reading the dedupe-key patterns `MEETING_LINE_PATTERN` and `LINE_PART_PATTERN`). One that is not ends with `stale`: `failed` if the relay was handed it, `suppressed` if it never was. Both clear its sealed values. A leave that ends this way tells the room's host, as a leave reported `failed` does ([`group-chat-scheduling`](../group-chat-scheduling/design.md) design 9). The rule depends on the row's kind and dedupe key:

| Row | Sent late until |
|---|---|
| A reply (`turn`, a group reply), a link or command answer, a settings preview, a schedule picture | An hour after it was recorded (`KAKAOTALK_STALE_MINUTES`), the age past which a group reply is already never sent ([`kakaotalk-group-conversations`](../kakaotalk-group-conversations/design.md) design 4). A late answer out of context is worse than none |
| A room line that answers a message: a limited line (a refusal, an ask, an acknowledgement, the greeting) and the later parts of one, the goodbye, a failed start | An hour, as a reply |
| A room meeting's line that says how it ended: `confirmed`, `cancelled`, `ended`, `lapsed` | 24 hours: it stays true after the meeting ends |
| A room meeting's other lines: the introduction, the claim link, the options, the progress count, the closing line | While that room meeting is live (its `kakaotalk_room_meetings` row exists, not ended, not detached), and a progress count only while no later count of the same meeting was recorded. Options a person can no longer pick, or a count already passed, would mislead |
| A notice the service starts in a 1:1 chat (a summary, a booking notice), a leave | 24 hours. The claim's other checks still suppress a summary of a superseded proposal, a binding that ended, or a finished sample |

A row that waited behind a retried one is one whose chat has an earlier row, recorded at most 25 hours before it, with two or more claims that ended after this row was recorded. The claim reads this, and the rules, for each chat's head only. A row that waited only for its room to be listed, such as a phone chat with no posted notification, is not judged by these rules: its wait is the design ([`host-kakaotalk-channel`](../host-kakaotalk-channel/design.md) design 5).

**Order within a chat.** A retrying row holds its chat for its whole retry, as during the short requeues: the claim skips a chat whose oldest open row is waiting out its delay, so a later row never goes before an earlier one. A row whose rule already ends it (past 24 hours, a conversational row past an hour, a meeting line of a meeting that is over, a superseded count) no longer counts as waiting, so the next claim ends it and its chat moves on without waiting for the rest of its delay. When a row ends without landing, the chat's next row goes out if it is still worth sending by its own rule:

- The later messages of a line split into several, such as an introduction (`introduction:1`, `:2`), share its fate. `postRoomLine` marks only part 1 `limited:`, so a later part is recognised by its key (`<key>:<n>` with the same key as a part 1, recorded `n - 1` milliseconds after it in the same chat): it follows part 1's rule while retrying or held, and when part 1 ends as `stale` or `retry_expired` the later parts end as `stale` with it, whether or not they waited on retries.
- A room meeting's options, progress count and confirmation each read alone, so they still go out after a lost introduction. People then miss the meeting's link, which the alerts below report so the operator can post it again.
- A reply after a lost reply goes out while it is under an hour old: each answers its own message.

**Chats take turns.** A claim used to try the heads of the chats oldest first, so a chat with a long backlog sent all of it before a newer chat's first message. The heads are now tried least recently served chat first (the latest hand-out of any of the chat's rows in the past day, a chat with none first), then oldest first. A chat waiting out a retry is skipped and holds nobody, and a chat whose head cannot be handed out (its room not listed) is passed over for the next chat, as before. The long poll's work check counts only each chat's head, with the same waiting rule, and no chat holding a lease (plus a requeued nudge whose chat has nothing left, which the claim suppresses), so rows queued behind a head that waits out a long delay do not make an idle Mac run the claim every second. The phone's nudges are unchanged: they are created and requeued as before, three times at most.

**Alerts.** The operator snapshot gains two categories:

- `kakaotalk_retrying`: rows past their short requeues and still in the long retry (`claim_attempts` above 3), oldest first by when they were recorded. The service logs `kakaotalk message moved to the long retry` with the row's ID once per row, when its fourth `not_started` report arrives, about four minutes after the first try.
- `kakaotalk_chat_failing`: chats whose last three rows handed out (claimed at least once, so not an `unreadable` row; nudges aside) all ended without landing (`failed`, including `stale` and `retry_expired`, or `uncertain`), the latest within a day, by that latest row's ID. The service logs `kakaotalk chat failing` with that ID once, when an end brings the streak to exactly three (`KAKAOTALK_FAILING_STREAK`). A row that lands ends the streak.

Neither shows a recipient, a room or text; the log lines carry only row IDs.

**Slack.** The owner asked to hear of these as they happen, so each also posts one line, by row ID only, to the team's Slack channel through the operator alerts of [#702](https://github.com/snuhcs-course/swpp-2026-project-team-01/issues/702) (`SLACK_OPS_WEBHOOK_URL`, `lib/server/ops-alerts.ts`): a row moved to the long retry, a chat failing, a row given up as `retry_expired` after retrying (by a claim's `endRetry`, a `not_started` report past the window, or the every-minute check), a wrong-room report (design 5, marked urgent), and the relay going down (design 8) with its cause, again each hour it stays down. The app-side lines post once the transaction that recorded the event commits and never hold it open. The every-minute check runs in SQL, where a dead relay never reaches app code, so it publishes an `ops_alert` job instead (one per down alert, deduped by its time, and one per given-up row, deduped by its ID), which the worker posts; `wake_worker` wakes it after the insert. The job's payload names a known event and a cause code or row ID, and the line is built in app code, never taken from the row. As with every operator alert, only the production deployment posts, and a failed post never changes the send it reports.

**Rejected.**

- Keeping a sealed copy after a final failure to resend by hand: it would keep private text past the end the rest of the outbox guarantees.
- Skipping a retrying row and sending the chat's later rows first: a conversation would read out of order, and a room meeting's lines depend on their order (the introduction before its options).
- Retrying `failed` or `uncertain` rows: something may already be in the room.
- Round-robin across chats by a stored pointer: the last hand-out time is already recorded per row, so no state is added.

## Risks / Trade-offs

- **Name-based sending.** `kakaocli` cannot open a chat by ID. The three checks in design 5 make a wrong send unlikely and visible, not impossible, until upstream options exist (Q3).
- **Arguments are visible.** `kakaocli` takes the database key and the message text as command-line arguments, which any user of the Mac can read with `ps` while the command runs. The Mac mini therefore has one user account, the relay's. Passing them through standard input needs an upstream change (Q3).
- **Rows that wait on the Mac.** A message for a room the Mac relay does not list (a name collision, a renamed host) waits with no nudge and no expiry. The claim reads the oldest 200 chats' heads, so 200 such chats would hide newer ones. The operator snapshot's queue counts show it; listing only serviceable heads is a follow-up.
- **Patched `kakaocli`.** KakaoTalk updates can move the chat-list labels again, as `_NS:18` moved to `_NS:40`. Check 2 then fails closed: nothing is sent, and the outcome is `failed`.
- **Screen must stay unlocked.** An unlocked Mac mini is a physical security exposure. Mitigation: the mini stays in a locked room, KakaoTalk's own lock mode stays off only on this machine, and FileVault stays on.
- **Database format.** The SQL depends on KakaoTalk's private schema. The heartbeat reports the KakaoTalk version, and a failing read turns `listenerEnabled` false, which marks the relay down within five minutes.
- **Terms of service.** As PR #501's Q1.

## Open Questions

- Q1 to Q3 in the [proposal](proposal.md#unresolved-decisions-for-the-team).
- Which `NTChatMessage.status` values mean sent? The 2026-11-26 send showed `1` right after sending and earlier own messages `4`. The landing check therefore does not read `status`.
- Can KakaoTalk for Mac store a room's newest message before older ones it backfills after sleep? The per-room mark would then skip the gap. If a device check shows it, the watcher should re-read a short window below each mark; the webhook's deduplication makes that safe.
- Which feed types (`type` 0, `feedType` in the JSON) mark a member leaving, being removed and the account itself leaving? Only `feedType` 1 (invitation) was seen.
