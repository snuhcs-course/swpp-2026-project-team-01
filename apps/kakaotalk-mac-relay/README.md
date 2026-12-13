# KakaoTalk Mac relay

The main KakaoTalk relay of the proposed [`host-kakaotalk-mac-relay`](../../openspec/changes/host-kakaotalk-mac-relay/design.md) change: a daemon on a Mac mini that runs KakaoTalk for Mac, signed in to the product's KakaoTalk account. It uses the phone relay's routes and signing ([`PROTOCOL.md`](../kakaotalk-relay/PROTOCOL.md), "Mac relay"). The Android relay in [`../kakaotalk-relay/`](../kakaotalk-relay/README.md) stays as a standby. Never run both: the service acts only on the relay that `KAKAOTALK_ACTIVE_RELAY` names.

## What it does

- **Watches** the KakaoTalk database every 2 seconds through `kakaocli query`, and posts signed webhook events: each new 1:1 message from the other person; unless `"groupMessages": false`, each member's text message in a group or open chat, with the group's title and the sender's user ID and name; and unless `"groupEvents": false`, each group feed line as the room's member IDs and count (plus, for the account's own invitation, that fact and its time). A message in a group with a link code in it leaves only as the code's hash. The account's own messages, a group's non-text messages and a feed line's text stay on the Mac; a 1:1 non-text message leaves only as a mark that one came.
- **Claims** outbox messages and sends them with `kakaocli send`, after checking that the room's name picks it and no other room, in the database and in the chat list. After sending it checks in the database that the message landed in the claimed room. A message found elsewhere is reported `uncertain` with reason `wrong_room`.
- **Never writes first in a 1:1 room**: it sends into one only after the other person wrote there, and never sends the phone's nudge. In a group it posts only what the service queues: answers, a room meeting's lines, and since [`group-chat-scheduling`](../../openspec/changes/group-chat-scheduling/design.md) design 14 one greeting when the account is invited, which the service queues when the membership event says `invited`.
- **Leaves** a group room for a `leave` claim, through the chat window's menu.
- **Checks the room** before it posts in or leaves a group that its name cannot pick (no title of its own, or a title another room's name contains): it opens each chat-list row with the room's label and acts only in the one window that shows what the database holds for the room ([`group-chat-scheduling`](../../openspec/changes/group-chat-scheduling/design.md) design 10, [`PROTOCOL.md`](../kakaotalk-relay/PROTOCOL.md#the-room-check)). A room with no text message yet, as one the account was just invited into, is posted in only when it is the one group under its label, in the database and in the chat list, and its window shows no text message (design 14). What the helper reads and presses there was recorded on the Mac mini on 2026-11-30: see [The room check on the Mac mini](#the-room-check-on-the-mac-mini).
- **Beats** every minute: database readable, accessibility trusted, screen locked, KakaoTalk version and sendable rooms. It claims nothing while the screen is locked.

The marks file (`state.json`) holds only each room's last handled log ID, the first start time and a SHA-256 of the account's user ID, never the ID itself. When the relay starts signed in to another account, it starts over as on its first start, marking every room at its last log ID, and logs `account changed, starting over`, so it never replays that account's history and the file need not be deleted by hand. A file from before the account was kept takes the current account's on the next start. No message text is written to disk.

## Layout

| Path | What |
|---|---|
| `src/relay.ts` | The watch, claim and heartbeat loops |
| `src/delivery.ts` | Sending and leaving, with the wrong-room checks |
| `src/room-check.ts` | The room check's window matching: what a window must show for a room |
| `src/chat-window.ts` | How a chat window's accessibility tree is read, as the helper reads it, tested against the recorded window |
| `src/kakao-db.ts`, `src/bplist.ts` | The SQL, row parsing and the display-member decoder |
| `src/rooms.ts`, `src/events.ts` | The room rules and the webhook events |
| `src/signer.ts` | Request signing, checked against PROTOCOL.md's vectors |
| `src/adapters.ts`, `src/main.ts` | `kakaocli`, the helper, the state file and the entry point |
| `src/testing.ts`, `fixtures/` | Test doubles, and database rows and accessibility trees recorded on the Mac mini (IDs, names and message texts replaced) |
| `helper/KakaoAX.swift` | `kakao-ax`: `supervise`, `probe`, `rows`, `leave`, and the room check's `room-scan`, `room-post`, `room-leave` |
| `launchd/` | The LaunchAgent template |

Tests: `npm test` runs the unit tests here; `tests/integration/kakaotalk-mac-relay.test.ts` runs the loop against the local service. There are no npm dependencies: Node 24 or later runs the TypeScript sources directly.

## Setting up the Mac

Each step that changes the Mac, signs in an account or sets a secret needs the owner's approval (proposal Q2).

1. **KakaoTalk.** Install KakaoTalk for Mac and sign in to the product's account. Keep the main window open. Turn KakaoTalk's own lock mode off. Keep its language English: the helper finds the chat window's **Menu**, **Leave chatroom**, **Leave** and **Send** by the titles recorded in English, and presses nothing when they read otherwise.
2. **One user.** The Mac has only the relay's user account: `kakaocli` takes the database key and message text as arguments, which other users could read with `ps`.
3. **Screen.** The relay sends nothing while the session is locked, because KakaoTalk then exposes no windows. Turn the screen lock off (`sysadminctl -screenLock off -password -`, typed by the owner) and keep the display from sleeping: on 2026-11-26 the session reported itself locked once the display slept, and waking it showed the lock screen. The second LaunchAgent, `launchd/com.findmeatime.kakaotalk-mac-relay.caffeinate.plist`, runs `caffeinate -d` to hold the display on without changing a setting. Keep the Mac in a room that is itself locked, and keep FileVault on.
4. **kakaocli.** Install `kakaocli` 0.6.0 (`brew install silver-flight-group/tap/kakaocli`) and apply the fix below, or build the patched copy: `swift build -c release` in a checkout with the patch.
5. **Database key.** `kakaocli status` cannot find the user ID of an account that `DeviceInfo.userId()` does not detect. Recover it from the `GETCONF*` and `DENYFILE*` key suffixes in `~/Library/Containers/com.kakao.KakaoTalkMac/Data/Library/Preferences/com.kakao.KakaoTalkMac.plist` (SHA-512 of the user ID). Derive the key as `KeyDerivation.swift` does (PBKDF2-SHA256, 100,000 rounds, 128 bytes, from the hardware UUID and the user ID). Write it to `~/.kc-key.txt` with mode 600. Never print it. Check it with `kakaocli query --key "$(cat ~/.kc-key.txt)" "SELECT count(*) FROM NTChatRoom"`.
6. **Files.** Under `~/Library/Application Support/FindMeATime/kakaotalk-mac-relay/`: copy this folder to `app/`, build the helper there (`xcrun swiftc -O -o kakao-ax app/helper/KakaoAX.swift`), copy the patched `kakaocli` binary there as `kakaocli-patched`, and write `config.json` with mode 600:

   ```json
   { "origin": "https://findmeatime.com", "inboundSecret": "…", "outboxSecret": "…", "keyFile": "~/.kc-key.txt", "kakaocli": "/opt/homebrew/bin/kakaocli", "kakaocliSend": "~/Library/Application Support/FindMeATime/kakaotalk-mac-relay/kakaocli-patched", "db": "~/Library/Containers/com.kakao.KakaoTalkMac/Data/Library/Application Support/com.kakao.KakaoTalkMac/<database file>" }
   ```

   `kakaocli` reads the database and `kakaocliSend` sends; on 2026-11-26 the patched build (a 0.4.1 checkout) took tens of seconds per query, so reads use the released 0.6.0. The secrets are the service's `KAKAOTALK_RELAY_INBOUND_SECRET` and `KAKAOTALK_RELAY_OUTBOX_SECRET`. Membership events (a group's member IDs and count when its member list changes) are on unless `"groupEvents": false` is set, as members' group text is unless `"groupMessages": false`; each group message also says the room's member count and whether it is an open chat ([`group-chat-scheduling`](../../openspec/changes/group-chat-scheduling/design.md) design 2). A membership event also says whether the room is an open chat, and, for the feed line that invites the account itself, `invited` and the line's time, from which the service decides whether to greet the room (design 14); the line's text, which names the inviter and the members, stays on the Mac. A service without that change ignores the extra fields and answers membership events `200`. A group message that is the oldest row of a room the relay had not seen also says `firstInRoom` (design 17): KakaoTalk for Mac stores a new room's invitation line only when the room's window opens, so a group made with the account in it is greeted at its first message instead. The service answers `400` to a membership event that lists more than 1,000 member IDs or whose count is not a whole number (the relay sends `null` when the database gives something else), and the relay then drops it as refused for good; that loses no message, because the event comes from the group's feed row, never from a member's text. `helper` and `state` default to `kakao-ax` and `state.json` in this folder. Keep every path out of `/tmp`, which macOS clears.
7. **Grants.** In System Settings > Privacy & Security, add `kakao-ax` from the folder above to both **Accessibility** and **Full Disk Access**, and turn each on. Without Full Disk Access, `kakaocli` started under the LaunchAgent cannot open KakaoTalk's database ("unable to open database file"), and macOS shows no prompt. The grants belong to the helper's path and build: a rebuilt or moved helper needs them again. Once the helper works, turn off any grant given to `sshd-keygen-wrapper` for testing over SSH.
8. **LaunchAgents.** Fill in `launchd/com.findmeatime.kakaotalk-mac-relay.plist` and `launchd/com.findmeatime.kakaotalk-mac-relay.caffeinate.plist`, copy them to `~/Library/LaunchAgents/`, and load each: `launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/<file>`. The relay's agent starts only in the GUI session, restarts the helper when it stops, and starts again at login. FileVault leaves no automatic login, so after a reboot the relay is down until the user logs in on the Mac.
9. **Service.** Set `KAKAOTALK_ACTIVE_RELAY=mac` on the service and deploy, after stopping the phone relay. Claims start after the Mac's first heartbeat. The log is `~/Library/Logs/kakaotalk-mac-relay.log`.

## Checking and restarting

- **Healthy.** `launchctl print gui/$(id -u)/com.findmeatime.kakaotalk-mac-relay` says `state = running`, and the log's last `relay started` line has no `heartbeat answered`, `database unreadable` or `… failed` line after it. The relay logs a heartbeat only when the service does not answer `200`.
- **KakaoTalk quit.** The heartbeat loop opens KakaoTalk when it is not running, at most once in five minutes, and logs `kakaotalk not running, opening it`. To keep KakaoTalk closed, stop the agent first. If the line repeats, KakaoTalk is not staying open: look at the Mac.
- **Main window closed.** KakaoTalk with its main window closed shows the helper no chat list, and a send ends `chat list unavailable`. The relay opens KakaoTalk and reads the list once more before it gives the send up; a line that still repeats means the window does not come back (signed out, or a dialog in front).
- **Grants.** A one-shot LaunchAgent that runs `kakao-ax probe` prints `"trusted":true` when Accessibility is granted. Running `probe` from a shell or over SSH reports the shell's grants, not the helper's.
- **Restart.** `launchctl kickstart -k gui/$(id -u)/com.findmeatime.kakaotalk-mac-relay`. Stop it with `launchctl bootout gui/$(id -u)/com.findmeatime.kakaotalk-mac-relay`; the daemon finishes its loops first, which can take a minute.
- **A rebuilt helper.** Stop the agent with `bootout`, build `kakao-ax` in place, grant it Accessibility and Full Disk Access again (step 7), then `launchctl bootstrap` the agent. `kakao-ax probe` run by the helper's own agent must say `"trusted": true` and `"roomCheck": true`, and `pgrep -fl app/src/main.ts` one daemon.
- **Known gap.** If the helper itself is killed with `SIGKILL`, launchd starts a new helper and daemon while the old daemon keeps running (seen on 2026-11-29). Check `pgrep -fl app/src/main.ts` after such a kill and stop the older process.

## The kakaocli patch

KakaoTalk 26 labels chat-list names `_NS:40`, where `kakaocli` 0.6.0 looks for `_NS:18`, so `send` cannot find any chat. In `Sources/KakaoCore/Automation/AXHelpers.swift`, `findChatRow`:

```swift
if role(child) == "AXStaticText" && (identifier(child) == "_NS:18" || identifier(child) == "_NS:40") {
```

The chats tab is also an `AXButton` now, not an `AXCheckBox`, so `kakaocli` no longer presses it (harmless while the chat list is already shown; `kakao-ax rows` presses either). Offering these upstream, with an exact-match option for `send`, is proposal Q3.

## Device checks still open

- `kakao-ax leave --name` (a group the name rule addresses) has not left a real group yet. It opens the row and leaves through the window's menu as `room-leave` does, which is recorded below.
- An open chat: the account is in none, so `linkId` and the open-chat flag are checked only from the database's columns.
- `fixtures/ax/rows.json` is a `kakao-ax rows` recording from 2026-11-26 with names replaced. Pass the database path as `"db"` in `config.json`: without `--db`, `kakaocli query` spends about 12 seconds detecting the user ID on every call.

## The room check on the Mac mini

The room check ([`group-chat-scheduling`](../../openspec/changes/group-chat-scheduling/design.md) task 5.1, design 10) reads and acts in a chat window as recorded on the Mac mini on 2026-11-30, with KakaoTalk 26.10.0 in English on macOS 27.2: `roomCheckRecorded` in `helper/KakaoAX.swift` is `true`, `kakao-ax probe` says `"roomCheck": true`, the relay lists `checkedRooms`, and the service hands such a room its meeting lines and its group's replies while `KAKAOTALK_ROOM_MEETINGS` is on. The recordings are `fixtures/ax/chat-window.json` (a group's window, with its menu shown once), `chat-list-row.json` (a chat-list row with its menu) and `leave-sheet.json` (the sheet that confirms leaving), with every name and message text replaced. `src/chat-window.ts` states the reading rules and `chat-window.test.ts` runs them on the recordings; the helper applies the same rules to the live window, so the two change together.

The helper posts no keyboard or mouse event. Everything it does is an accessibility action on one element of KakaoTalk, found by its role and by an identifier or a recorded title, and it presses a button or a menu item only when it finds exactly one. So nothing it does can land in another application, and it works whichever application is in front.

What the checklist found:

1. **The message list.** The window's one top-level `AXScrollArea` with an `AXTable` holds one `AXRow` per item, for every loaded row, on screen or not (27 rows with 8 on screen, and the same 27 after scrolling away). A row's `AXCell` holds a date (one `AXButton`), a feed line such as an invitation (one `AXTextArea` with an identifier), or a message, whose text is the value of an `AXTextArea` with no identifier. A member's message that starts a run has the profile `AXButton`, the name in an `AXStaticText`, the text, then the time; the member's next messages in the run show the text alone, with no name; the account's own show the text alone too. Only where the text stands tells those two apart: a member's starts 60 points from the cell's left edge, the account's ends 18 points from its right edge. A text at neither edge, and a member's message with no name above it, get no sender, which matches no one.
2. **Where an opened window starts.** A window opened with one unread message ended with that message. Since the table holds every loaded row, the reading does not depend on where the window is scrolled; the helper still sets the vertical scroll bar to its end when it is elsewhere. Not checked: a room with many unread messages, which KakaoTalk may load only in part. The window then would not end with the room's newest messages, and nothing would be posted or left.
3. **What a message shows.** All 23 text messages of the test group equaled `NTChatMessage.message`, with mentions (`@name`) and links, and each member's label was the first `NTUser` name (`displayName`). Not recorded: a message with line breaks, a long message cut with 전체보기, a reply to a message, and pictures or emoticons between texts. A window that shows any of these otherwise than the database does not match. A member could use that to keep their own room's window from matching and copy the run into another room with the same label, so the relay also refuses to act when a second window might be the room's (its texts match and it gives no sender where the names would differ): then nothing is posted or left.
4. **The input field and sending.** The field is the one `AXTextArea` in a top-level `AXScrollArea` with no table (`AXDescription` "Enter a message"). The helper focuses it, sets its value, reads the value back and presses the window's **Send** button. A press made at once sent nothing, and one made later sent the text, so the helper waits half a second and presses up to three times until the field empties; **Send** does nothing on an empty field, and the helper does not press again once the window's newest message is the account's own with that text. If the field never empties the helper takes the text back and reports `unsure`. The window closes after a post, so the room's later messages are not marked read.
5. **The window's title.** The `AXTitle` equals the chat-list label, for a titled group and for an untitled one.
6. **An untitled group's label.** It lists the names of `NTChatRoom.displayMemberIds`, joined by `", "`, sorted by name, not in the database's order (the database held 조, 최, D, 이; the list showed D, 이, 조, 최). So `shownLabel` in `src/rooms.ts` looks in the chat list for the one label that lists exactly those names in any order, and the helper is given that label.
7. **Leaving.** The window's `AXButton` described "Menu" shows an `AXMenu` whose item "Leave chatroom" opens an `AXSheet` in the window ("Do you want to leave the chatroom?") with a "Leave Quietly" box, **Cancel** and **Leave**. The helper presses **Leave** and leaves the box as it is. A window just opened answers the press on "Menu" and shows nothing, so the helper presses again, up to four times, until the leave item is there.
8. **Opening a row.** Return on a selected row opened nothing, in an SSH session and in the Mac's own session. The helper shows the row's own menu (`AXShowMenu` on its cell) and presses the item whose identifier is `openChatRoom:`, which needs no key or click and works for a row that is off screen.

Walked by hand on 2026-11-30 with a test build of the helper and the relay's own delivery code (`sendToRoom`), in an SSH session, before the helper was rebuilt in place:

- two untitled test groups of the same members, so two rows with one label: `room-scan` read both windows, the room check picked a different window for each room, and a line answering a message in one landed only there (checked in the database);
- leaving one of the two: the room check picked its window, the helper opened the menu and the sheet, and after **Leave** only that room left the database. The press on **Leave** was made by hand in that run (the helper's own press is in the production pass below);
- a digest that no longer fits the window: `room-post` and `room-leave` answer `changed`, nothing is typed and no menu is opened.

Walked in production on 2026-11-30, after the helper was rebuilt in place and granted again (`"trusted": true`, `"roomCheck": true`, one daemon), in the untitled test group that was left:

- a member's call (`타임래빗, … 잡아줘`): the service answered it, and the reply landed in that room 20 seconds later, through the room check (`claim done`, `landed`);
- a member's `/kickout`: the goodbye landed and the account left, and only that room left the database (`left`). This was the helper's own press on **Leave**. The goodbye's first try ended `not_started` with `window unreadable`, and the retry five seconds later landed: a window read at once after it opens may not have its rows yet.

**A window read too soon.** Through 2026-12-13 a room's first reads often ended `not_started` with `window unreadable`, sometimes three or more tries in a row, and the service's retry delays (20 s, 1 min, 3 min, 10 min, 30 min) then held the room's lines for minutes. The helper now reads an opened window until two reads in a row give the same messages, for at most 6 seconds, in `room-scan`, `room-post` and `room-leave` alike, and only then reports it unreadable. Its detail says why the last read failed (`no message table`, `row N of M has no role`, `row N of M has no frame`, or `reads kept changing`), with no text or sender. When a room stays unreadable after that, quitting and reopening KakaoTalk cleared it on 2026-12-13.

Not walked: a message that arrives during the check (`relay.test.ts` covers it with the stand-in), and two titled groups with one title, which take the same path as two rows with one label.
