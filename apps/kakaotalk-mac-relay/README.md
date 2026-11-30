# KakaoTalk Mac relay

The main KakaoTalk relay of the proposed [`host-kakaotalk-mac-relay`](../../openspec/changes/host-kakaotalk-mac-relay/design.md) change: a daemon on a Mac mini that runs KakaoTalk for Mac, signed in to the product's KakaoTalk account. It uses the phone relay's routes and signing ([`PROTOCOL.md`](../kakaotalk-relay/PROTOCOL.md), "Mac relay"). The Android relay in [`../kakaotalk-relay/`](../kakaotalk-relay/README.md) stays as a standby. Never run both: the service acts only on the relay that `KAKAOTALK_ACTIVE_RELAY` names.

## What it does

- **Watches** the KakaoTalk database every 2 seconds through `kakaocli query`, and posts one signed webhook event per new 1:1 message from the other person. Group text never leaves the Mac; a link code seen in a group is sent only as its hash.
- **Claims** outbox messages and sends them with `kakaocli send`, after checking that the room's name picks it and no other room, in the database and in the chat list. After sending it checks in the database that the message landed in the claimed room. A message found elsewhere is reported `uncertain` with reason `wrong_room`.
- **Never writes first**: it sends into a 1:1 room only after the other person wrote there, and never sends the phone's nudge.
- **Leaves** a group room for a `leave` claim, through the chat window's menu.
- **Checks the room** before it posts in or leaves a group that its name cannot pick (no title of its own, or a title another room's name contains): it opens each chat-list row with the room's label and acts only in the one window that shows what the database holds for the room ([`group-chat-scheduling`](../../openspec/changes/group-chat-scheduling/design.md) design 10, [`PROTOCOL.md`](../kakaotalk-relay/PROTOCOL.md#the-room-check)). The helper cannot read a chat window yet, so this stays off: see [Before the room check runs](#before-the-room-check-runs).
- **Beats** every minute: database readable, accessibility trusted, screen locked, KakaoTalk version and sendable rooms. It claims nothing while the screen is locked.

The marks file (`state.json`) holds only each room's last handled log ID and the first start time. No message text is written to disk.

## Layout

| Path | What |
|---|---|
| `src/relay.ts` | The watch, claim and heartbeat loops |
| `src/delivery.ts` | Sending and leaving, with the wrong-room checks |
| `src/room-check.ts` | The room check's window matching: what a window must show for a room |
| `src/kakao-db.ts`, `src/bplist.ts` | The SQL, row parsing and the display-member decoder |
| `src/rooms.ts`, `src/events.ts` | The room rules and the webhook events |
| `src/signer.ts` | Request signing, checked against PROTOCOL.md's vectors |
| `src/adapters.ts`, `src/main.ts` | `kakaocli`, the helper, the state file and the entry point |
| `src/testing.ts`, `fixtures/` | Test doubles and rows recorded on the Mac mini (IDs and names replaced) |
| `helper/KakaoAX.swift` | `kakao-ax`: `supervise`, `probe`, `rows`, `leave`, and the room check's `room-scan`, `room-post`, `room-leave` |
| `launchd/` | The LaunchAgent template |

Tests: `npm test` runs the unit tests here; `tests/integration/kakaotalk-mac-relay.test.ts` runs the loop against the local service. There are no npm dependencies: Node 24 or later runs the TypeScript sources directly.

## Setting up the Mac

Each step that changes the Mac, signs in an account or sets a secret needs the owner's approval (proposal Q2).

1. **KakaoTalk.** Install KakaoTalk for Mac and sign in to the product's account. Keep the main window open. Turn KakaoTalk's own lock mode off.
2. **One user.** The Mac has only the relay's user account: `kakaocli` takes the database key and message text as arguments, which other users could read with `ps`.
3. **Screen.** The relay sends nothing while the session is locked, because KakaoTalk then exposes no windows. Turn the screen lock off (`sysadminctl -screenLock off -password -`, typed by the owner) and keep the display from sleeping: on 2026-11-26 the session reported itself locked once the display slept, and waking it showed the lock screen. The second LaunchAgent, `launchd/com.findmeatime.kakaotalk-mac-relay.caffeinate.plist`, runs `caffeinate -d` to hold the display on without changing a setting. Keep the Mac in a room that is itself locked, and keep FileVault on.
4. **kakaocli.** Install `kakaocli` 0.6.0 (`brew install silver-flight-group/tap/kakaocli`) and apply the fix below, or build the patched copy: `swift build -c release` in a checkout with the patch.
5. **Database key.** `kakaocli status` cannot find the user ID of an account that `DeviceInfo.userId()` does not detect. Recover it from the `GETCONF*` and `DENYFILE*` key suffixes in `~/Library/Containers/com.kakao.KakaoTalkMac/Data/Library/Preferences/com.kakao.KakaoTalkMac.plist` (SHA-512 of the user ID). Derive the key as `KeyDerivation.swift` does (PBKDF2-SHA256, 100,000 rounds, 128 bytes, from the hardware UUID and the user ID). Write it to `~/.kc-key.txt` with mode 600. Never print it. Check it with `kakaocli query --key "$(cat ~/.kc-key.txt)" "SELECT count(*) FROM NTChatRoom"`.
6. **Files.** Under `~/Library/Application Support/FindMeATime/kakaotalk-mac-relay/`: copy this folder to `app/`, build the helper there (`xcrun swiftc -O -o kakao-ax app/helper/KakaoAX.swift`), copy the patched `kakaocli` binary there as `kakaocli-patched`, and write `config.json` with mode 600:

   ```json
   { "origin": "https://findmeatime.com", "inboundSecret": "…", "outboxSecret": "…", "keyFile": "~/.kc-key.txt", "kakaocli": "/opt/homebrew/bin/kakaocli", "kakaocliSend": "~/Library/Application Support/FindMeATime/kakaotalk-mac-relay/kakaocli-patched", "db": "~/Library/Containers/com.kakao.KakaoTalkMac/Data/Library/Application Support/com.kakao.KakaoTalkMac/<database file>" }
   ```

   `kakaocli` reads the database and `kakaocliSend` sends; on 2026-11-26 the patched build (a 0.4.1 checkout) took tens of seconds per query, so reads use the released 0.6.0. The secrets are the service's `KAKAOTALK_RELAY_INBOUND_SECRET` and `KAKAOTALK_RELAY_OUTBOX_SECRET`. Membership events (a group's member IDs and count when its member list changes) are on unless `"groupEvents": false` is set, as members' group text is unless `"groupMessages": false`; each group message also says the room's member count and whether it is an open chat ([`group-chat-scheduling`](../../openspec/changes/group-chat-scheduling/design.md) design 2). A service without that change ignores the extra fields and answers membership events `200`. The service answers `400` to a membership event that lists more than 1,000 member IDs or whose count is not a whole number (the relay sends `null` when the database gives something else), and the relay then drops it as refused for good; that loses no message, because the event comes from the group's feed row, never from a member's text. `helper` and `state` default to `kakao-ax` and `state.json` in this folder. Keep every path out of `/tmp`, which macOS clears.
7. **Grants.** In System Settings > Privacy & Security, add `kakao-ax` from the folder above to both **Accessibility** and **Full Disk Access**, and turn each on. Without Full Disk Access, `kakaocli` started under the LaunchAgent cannot open KakaoTalk's database ("unable to open database file"), and macOS shows no prompt. The grants belong to the helper's path and build: a rebuilt or moved helper needs them again. Once the helper works, turn off any grant given to `sshd-keygen-wrapper` for testing over SSH.
8. **LaunchAgents.** Fill in `launchd/com.findmeatime.kakaotalk-mac-relay.plist` and `launchd/com.findmeatime.kakaotalk-mac-relay.caffeinate.plist`, copy them to `~/Library/LaunchAgents/`, and load each: `launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/<file>`. The relay's agent starts only in the GUI session, restarts the helper when it stops, and starts again at login. FileVault leaves no automatic login, so after a reboot the relay is down until the user logs in on the Mac.
9. **Service.** Set `KAKAOTALK_ACTIVE_RELAY=mac` on the service and deploy, after stopping the phone relay. Claims start after the Mac's first heartbeat. The log is `~/Library/Logs/kakaotalk-mac-relay.log`.

## Checking and restarting

- **Healthy.** `launchctl print gui/$(id -u)/com.findmeatime.kakaotalk-mac-relay` says `state = running`, and the log's last `relay started` line has no `heartbeat answered`, `database unreadable` or `… failed` line after it. The relay logs a heartbeat only when the service does not answer `200`.
- **Grants.** A one-shot LaunchAgent that runs `kakao-ax probe` prints `"trusted":true` when Accessibility is granted. Running `probe` from a shell or over SSH reports the shell's grants, not the helper's.
- **Restart.** `launchctl kickstart -k gui/$(id -u)/com.findmeatime.kakaotalk-mac-relay`. Stop it with `launchctl bootout gui/$(id -u)/com.findmeatime.kakaotalk-mac-relay`; the daemon finishes its loops first, which can take a minute.
- **Known gap.** If the helper itself is killed with `SIGKILL`, launchd starts a new helper and daemon while the old daemon keeps running (seen on 2026-11-29). Check `pgrep -fl app/src/main.ts` after such a kill and stop the older process.

## The kakaocli patch

KakaoTalk 26 labels chat-list names `_NS:40`, where `kakaocli` 0.6.0 looks for `_NS:18`, so `send` cannot find any chat. In `Sources/KakaoCore/Automation/AXHelpers.swift`, `findChatRow`:

```swift
if role(child) == "AXStaticText" && (identifier(child) == "_NS:18" || identifier(child) == "_NS:40") {
```

The chats tab is also an `AXButton` now, not an `AXCheckBox`, so `kakaocli` no longer presses it (harmless while the chat list is already shown; `kakao-ax rows` presses either). Offering these upstream, with an exact-match option for `send`, is proposal Q3.

## Device checks still open

- One real leave on a test group, and a recording of the chat window's menu as a fixture (task 5.3). Until then `kakao-ax leave` looks the menu up by title and does nothing unless it finds exactly one.
- `fixtures/ax/rows.json` is a `kakao-ax rows` recording from 2026-11-26 with names replaced. Pass the database path as `"db"` in `config.json`: without `--db`, `kakaocli query` spends about 12 seconds detecting the user ID on every call.

## Before the room check runs

The room check ([`group-chat-scheduling`](../../openspec/changes/group-chat-scheduling/design.md) task 5.1, design 10) is built and tested against the stand-ins in `src/testing.ts`, and it is off on the Mac mini. The recorded fixtures hold the chat list only, so the helper does not know which elements of a chat window hold a message, its sender and its text, or the message input field. `roomCheckRecorded` in `helper/KakaoAX.swift` is `false`, so:

- `kakao-ax probe` says `"roomCheck": false`, the relay lists no `checkedRooms`, and the service hands out no room meeting line for a group the name rule cannot address: such a line waits in the outbox, as it did before.
- `room-scan`, `room-post` and `room-leave` answer `{"stage": "unrecorded"}` before they touch anything, and the relay reports the claim `failed` (`chat window not recorded`). A `/kickout` in such a group therefore leaves nothing, and the host of the room's meeting, if there is one, is told that the account is still in the room.
- Rooms the name rule addresses (a title no other room's name contains) are posted in and left by name, as before.

Check on the Mac mini, with a test group, the screen unlocked and names replaced in every recording:

1. **The message list.** Open a group chat window and record its accessibility tree (Xcode's Accessibility Inspector, or a one-off dump) as `fixtures/ax/chat-window.json`. Note which element holds the list of messages, which element holds each message's text, and which holds its sender's name; whether a run of one sender's messages repeats the name or shows it once; how the account's own messages are told apart (they show no sender); and whether the list holds only the rows on screen or every loaded row.
2. **Where an opened window starts.** Whether a window opened from the chat list shows the newest message at its bottom, or opens at the first unread message (`여기까지 읽었습니다`). The relay needs the newest message at the window's end; if KakaoTalk opens at the first unread, the helper must scroll the list to its end first, through the same guarded press, and read it back.
3. **What a message shows.** That a message's text in the window equals `NTChatMessage.message` (line breaks, emoji, links, a long message cut with 전체보기), and which `NTUser` name (`displayName`, `friendNickName`, `nickName`) the window shows for a member; the relay accepts any of them.
4. **The input field.** Which element takes the message, and that focusing it, setting its value, reading the value back and pressing Return sends the message and empties the field (what `kakaocli send` does).
5. **The window's title.** The helper requires an opened window's title to equal the chat-list label. Check it for an untitled group and for a titled one.
6. **An untitled group's label.** That the chat-list label of an untitled group is its members' names in `NTChatRoom.displayMemberIds` order, joined by `", "`, as `chatListLabel` in `src/rooms.ts` computes it (task 1.3). A label formed otherwise matches no row, and nothing is posted or left.
7. **Leaving.** Which menu path leaves a room: the window's menu button's title (`메뉴`, `Menu`, `더보기` or `More` are tried), the leave item's title (`나가기`, `채팅방 나가기`, `Leave`, `Leave Chat`, `Leave chatroom`) and the confirmation button. Record the menu as a fixture (host-kakaotalk-mac-relay task 5.3) and narrow `menuTitles` and `leaveTitles` to what it shows.

Then fill in `windowMessages` and `inputField` in `helper/KakaoAX.swift` from the recording, add a relay unit test that reads the recorded window, set `roomCheckRecorded` to `true`, rebuild the helper (and grant it Accessibility and Full Disk Access again, since a rebuilt helper needs them), and walk these by hand, each once, before turning `KAKAOTALK_ROOM_MEETINGS` on:

- two test groups with the same title: `kakao-ax room-scan --label <title>` reports two windows with the right messages, and a line answering a message in one is posted only there;
- an untitled test group and a second one with the same members: a `/kickout` in one posts the goodbye and leaves only that one;
- a window scrolled away from its newest messages, or a room that gets a message during the check: nothing is posted or left (`failed` or `not_started`).
