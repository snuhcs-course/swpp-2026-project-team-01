# Design

The user accepted this change in scope on 2026-11-26 and asked the same day for the simplest flow. It is built on `group-scheduling`, merged in #504 and archived on 2026-11-29. The repository owner settled its open questions on 2026-11-30, which replaced the product-held scheduling calendar with a claim link (§3a), and later the same day, after trying it in a real room, replaced the claim link with starting a meeting with no host (§12). No teammate has reviewed it yet. The [proposal](proposal.md#answers-from-the-user-2026-11-30) lists the answers; choices the answers left open are marked **proposed** there and here.

## Context

`group-scheduling` (contract: [`group-scheduling` spec](../../specs/group-scheduling/spec.md); record: [archived change](../archive/2026-11-29-group-scheduling/design.md)) adds group meetings:

- A `group_meetings` row holds the host (`host_account_id`, not null), the terms (purpose, length, date range, number of people), a shared link token stored by hash and a state (`collecting`, `closed`, `booking`, `booked`, `cancelled`).
- Opening `/g/<token>` gives each person their own participant request in the group, a `requests` row of the meeting's host, which reuses the booking link, request-bound Google grants and guest thread. The link admits someone only while the host can take requests (`hostAcceptsRequests`: active, accepting requests and ready).
- A participant connects Google with Calendar (required), answers one question about commitments their calendar does not show and where they usually are, confirms the times they cannot meet, and is done. Nobody picks a time.
- The group closes when the set number are done, or when the host closes it in words. The close reads the host's confirmed settings (conflict calendars, hours, places, booking destination; `hostContext` in `lib/server/group-close.ts` finds nothing without them) and sends up to three time-and-place or online options to the host's linked messenger, with the names of who cannot make each when none fits everyone.
- The host names an option, the host's calendars are rechecked, and one event is booked in the host's booking destination with every done participant as an attendee.
- It has no cancel: the `cancelled` state is reached only when the host's account goes.

Its D7 lets a host create a group meeting only in their linked messenger, and its D1 leaves KakaoTalk rooms for later.

The KakaoTalk for Mac relay (`host-kakaotalk-mac-relay`) reads KakaoTalk for Mac's database on an always-on Mac mini. For every message it reports the room's `chatId` and the author's user ID (`senderUserId`). For a group it also reports the member IDs and the active member count. It sends through `kakaocli` by chat-list name, with a check before and after each send, and it can leave a group (`leave_room`). A 1:1 room with a friend carries that friend's user ID as `directChatMemberUserId`.

`kakaotalk-group-conversations` gives every group a `kakaotalk_group` principal and one `group_chat` conversation owned by no host. A message that names the account (`KAKAOTALK_GROUP_NAMES`, by default `타임래빗` and `TimeRabbit`) calls it, with up to 30 earlier messages as context. The session has no tools, and replies reach only titled groups that the name rule can address.

A new host signs in with Google, which creates an active account through open sign-up (`host-admission`), links a messenger on `/app` and sets up in that conversation in about two minutes ([host onboarding flow](../../../documentations/user_experience/05_host_onboarding_flow.md)). Scheduling reads only confirmed settings (`host-setup`, "Drafts are not policy").

## Goals / Non-Goals

**Goals**

- Anyone in a KakaoTalk group, with or without an account, starts a group meeting with one message and confirms an option with another. The organizer's whole job is to invite the account, call it, claim the meeting on a link if the service does not know them yet, and confirm.
- Every room meeting is an ordinary `group-scheduling` meeting of one host account, booked in that host's calendar with that host's settings. *Superseded on 2026-11-30 (§12): a caller who is not a recognized host who can take requests gets a meeting with no host.*
- Members get the link where they already talk, and see the options and the result there.
- The room learns nothing private about the host or any participant.
- Only the organizer can close, cancel or confirm from the room.

**Non-Goals**

- A second poll page, participant table, search or booking: `group-scheduling` owns them. This change only shortens the participant flow for room meetings (§4).
- A calendar, account or default hours held by the service for people with no account (owner, 2026-11-30).
- Answers in the room, remembered grants across groups and private notes, which the earlier drafts had.
- Open chats (오픈채팅): nothing in this change applies to them (§10). Telegram, iMessage and WhatsApp groups.
- The group conversation itself: its context, limits, cost and retention. `kakaotalk-group-conversations` owns them.
- A new setup flow. A new host sets up as every new host does.

## Decisions

### 1. A layer on group-scheduling

Everything about the meeting is `group-scheduling`'s: its row, its host, its link, its participant requests, its close, its option search, its notice to the host, and its booking. This change adds, and stores:

- **KakaoTalk user identities**: a keyed hash of a KakaoTalk user ID mapped to one host account, linked or claimed (§2).
- A **room start**: what a room has before its meeting exists. It holds the room, the caller's user ID hash, the terms given so far, and, once a claim link is posted, the claim token's hash and sealed copy, its expiry, and the account that claimed it (§3, §3a).
- A **room binding** that ties one `group_meetings` row to one `kakaotalk_groups` row, with the times it started and ended.
- An **organizer ID** on the meeting: the caller's user ID hash, copied from the start (§2).
- **Painted answers**, as participant requests of the meeting with no grant and no email (§4).
- The room's **last known member count** on its `kakaotalk_groups` row (§2).

It also adds what the room needs around these: the claim page, the posts and the commands.

A room has at most one start or meeting that is not booked, cancelled, lapsed or expired, whether its binding is live or detached. A meeting has at most one room. As built (task 2.1), a start and its room binding are one row of `kakaotalk_room_meetings`: the start becomes the binding when its meeting is created, so one partial unique index on the room holds this rule, where two tables would need a check across them. The organizer ID moves to the meeting then, and the start's terms, the caller's name and the sealed claim link are cleared. The binding is detached when someone stops the bot (§8) or the account leaves (§9), and ends when the meeting is booked or cancelled. A detached meeting stays open on its link and goes on in the host's chat exactly as `group-scheduling` describes, and the organizer can re-attach the room by calling the account there.

### 2. Recognizing the organizer and the host

**The organizer** is whoever calls. The start, and then the meeting, keeps a keyed hash of the caller's user ID (`senderUserId` from the relay event, in a `kakaotalk-user:` namespace) as its **organizer ID**. It is the only thing that can fill missing terms, close early, cancel, re-attach or confirm in the room. No other member's user ID is stored by this change. A profile name never counts: two members can show the same name, and anyone can rename themselves.

**The host** is the account the meeting belongs to. A user ID hash maps to at most one host account, in one of two ways:

| | Linked | Claimed |
|---|---|---|
| Comes from | The host's own KakaoTalk binding (`host-kakaotalk-channel`). On the Mac relay, the bound 1:1 room's `directChatMemberUserId`, which is also the `senderUserId` of every message the host writes there, is hashed when the link code arrives through the Mac relay, or with the host's next 1:1 message through it | A claim of a room start (§3a): the start's caller hash, recorded for the account that claimed it, unless that account has a linked identity of its own |
| Proves | That the KakaoTalk user sent the host's link code from their own 1:1 chat | Only that this account signed in first on a link posted in a room where that user called |
| Gives | The host's linked conversation (notices, host tools, approvals) and recognition in rooms | Recognition in rooms only: a later call from that ID starts a meeting for this account with no claim link. No conversation: a 1:1 message from that ID is not the host's, and nothing is sent to it because of the claim |
| Ends | With the binding (unlinking, `stop`, another link) | When a linked identity for the same ID is made on any account (the link is the stronger proof and replaces it), when the organizer cancels in a room (§8), when the account claims another ID (an account holds one claimed ID), or with the account |

A host bound while the phone was active is recognized after they write once in their 1:1 chat while the Mac relay is active. A group message's sender is a host exactly when the hash of its `senderUserId` matches an identity.

**The room's member count.** The Mac relay's membership event (`room_members`, with `activeMembersCount`) is off unless `FMAT_RELAY_GROUP_EVENTS=1`, fires only when a group's member list changes, and is stored nowhere today (`host-kakaotalk-mac-relay` design 4). This change asks for three things: the Mac relay adds `activeMembersCount` to each `group_message` event, as it already reads `NTChatRoom` for the room; the service keeps the latest count on the room's `kakaotalk_groups` row, from either event; and the membership event is turned on for the active Mac relay. When no count is known for a room, the number of people has no default and is asked for like a missing term (§3).

As built (task 2.3): the setting is the relay's `config.json` key `groupEvents`, not an environment variable, and it is now on unless set `false`; the event is sent for every group feed message (type 0), which is how a member list changes. The count, which includes the account, and the open-chat flag of §10 (`isOpenChat`) are stored as `member_count` (with `member_count_at`) and `open_chat` on the group's row. The webhook stores them before the message's receipt, so the job that reads a call sees its count, and a member's message creates the group row as its receipt would; a membership event updates only a group already known. A missing or unusable value is unknown and never refuses the event, so the relay build on the Mac mini keeps working until it is redeployed.

### 3. Starting from the room

> **Superseded in part on 2026-11-30 by §12.** A call no longer asks for missing terms (defaults fill them), no start waits for a recognized host's setup, and no call posts a claim link; a caller who is not a recognized host who can take requests gets a meeting with no host. The rest of this section (the calling-message rule, the refusals, the locks, a room that already has a meeting) stands. It is kept as the record of what was built.

A member calls the account and asks for a meeting:

> 타임래빗, 다음 주 금요일 저녁 2시간 잡아줘

The call reaches the group conversation, whose model has the `start_group_meeting(purpose?, length?, dateRange?, number?)` tool in every group (§7). The tool acts for the sender of the current message, taken from the relay event.

**The calling message must ask.** A call's context holds up to 30 earlier messages, and any of them can say "타임래빗한테 잡으라고 해". So before anything is created, the service reads the terms again from the calling message's text alone, with a separate structured extraction that sees no earlier messages and no room context. It goes on only when that extraction finds a request for a meeting and its terms agree with the tool's arguments. Otherwise the tool returns a refusal and the bot posts nothing about a meeting.

`group-scheduling` needs a purpose, a length, a date range and a number of people, and leaves mode and place open. Here:

- **Purpose** defaults to the room's title, or to "모임" for a room with no title.
- **Number of people** defaults to the room's last known member count (§2) less the account and the organizer. The organizer becomes the meeting's host, whose own calendars count, so they are not one of the participants who answer on the link. The caller can give another number in the message ("5명이서"). With no known count, or a count that leaves no one (a room of the caller and the account alone), there is no default (**proposed**: such a room is asked for the number, not refused, since the caller may mean people outside the room).
- **Length and date range** have no default.

**A start with missing terms.** When the message leaves out the length, the date range, or a number with no default, the service keeps the room's start with the terms given so far. The tool returns what is missing, and the bot asks for it once in the room with a fixed line. Only the same caller's next call in the room fills it. A start with missing terms lapses after one hour. It holds no message text.

**When the terms are complete**, the service, not the model, decides:

- **The caller maps to a host who can take requests** (active, set up, accepting requests: the check the shared link makes before admitting anyone). The meeting is created for that host at once through `group-scheduling`'s creation path, with the start's terms, and the room is bound to it. The bot posts the introduction (§8). The host is also told in their linked conversation, if they have one, that the meeting was created from the room, with the same link, so `group-scheduling`'s chat tools work there as usual. This one message at creation is an exception to `group-scheduling`'s rule that the host hears nothing before the close; the delta to "Host follows the group's progress" carries it.
- **The caller maps to a host who cannot take requests yet** (setup unfinished, intake paused). The start waits for that host as a claimed start does (§3a), with no claim link: the room gets one line that the meeting starts when its host is ready, and a linked host is told in their chat. A host whose account is suspended starts nothing, and the room gets one neutral line, which does not say why (`host-admission`).
- **The caller maps to no host.** The start gets a claim link (§3a).
- **The caller already organizes three live starts or meetings.** Nothing more is created, and the bot says so in one fixed line. This bounds what one person can open across groups.
- **The room already has a start or a meeting** that is not booked, cancelled, lapsed or expired. Nothing new is created. When a meeting is bound, the bot reposts its link and names its host. When a start waits for its claim, the caller's own call reposts the claim link, and anyone else's call gets one line that the meeting waits for {caller}. When a meeting is detached, the bot says in one fixed line that a meeting is already open in this room; when the caller is its organizer, the call re-attaches it instead (§8).
- **The phone is the active relay, or the room is an open chat.** Nothing is created (§10).

In each case the model's own reply text for that call is dropped, and only the fixed message is posted. The terms cannot change after the start has them all, and so cannot change after the link is sent, as `group-scheduling` requires.

As built (task 3.2, `lib/server/kakaotalk-room-tools.ts` and `startFromCall` in `kakaotalk-room-meetings.ts`), with these departures:

- **Where the calling message is read from.** The receipt that carried the call may hold no sealed value once processed (`imessage_receipts_processed_cleared`), and the conversation input holds the earlier messages. So the receipt job keeps the call's own facts (the message's text, its sender's KakaoTalk name, the keyed hash of the relay event's `senderUserId`, and the room's title) sealed beside the group's context in `kakaotalk_group_messages`, keyed by the call's receipt and starting with a mark no context line can start with, so they are never read as context. They are written before the input is delivered, so the turn's tools find them, and they go when the turn's reply is sent, or with the group's context after 24 hours. The webhook now seals a group message's sender hash with its receipt, as it does for a 1:1 message; the receipt drops it when processed.
- **The extraction** is one small model call (`FMAT_RANKING_MODEL`) with the calling message, redacted as any input is, and today's date in Asia/Seoul, and nothing else; it is reserved as a `ranking_check` work item of the group's principal, so the group's allowances bound it (a work kind of its own needs a migration). "Its terms agree with the tool's arguments" is read as "they do not contradict them": the length and the number must be equal and the ranges must overlap when both give them. The terms used are the extraction's alone, so a term only the model gave (from an earlier message, say) is not used and is asked for. A failed reading posts a line that nothing started.
- **Refusals the room must not or cannot hear post nothing:** the phone as the active relay (posts wait anyway), an open chat or a room whose open-chat flag is unknown (§10), and a call with no facts kept. The model's own reply then goes, and the tool tells it to say in one sentence that nothing can be started here.
- **Lines beyond the text above**: the ask for missing terms names what is missing and gives an example; another member's call while the caller's start misses terms gets one line that the caller is setting it up; a call to a room bound to a closed meeting gets its options again, and one being booked gets that it is being booked. A start with missing terms lapses with no line.
- **The number of people** has no default either when the count leaves more than 20, the most a meeting takes.
- **The creation notice** (the delta to "Host follows the group's progress") is sent wherever the meeting is created: at a call, at a claim and by the job after setup confirmation, so a claimer who links a messenger first hears of it too.
- **Locks**: the caller's advisory lock, then the room's row, so the three-start limit holds across rooms and the one-per-room rule across callers.

### 3a. Claiming the meeting

> **Superseded for new starts on 2026-11-30 by §12.** No call issues a claim link any more. Links posted before then keep working as described here until they lapse, or close when a new call replaces their start; §12 lists what is left to remove after the last one lapses. This section is kept as the record.

The owner's answer of 2026-11-30: no product-held scheduling calendar and no default hours; instead "give a link with a random UUID, and whoever opens it and signs in becomes the host, since connecting Google Calendar needs a sign-in anyway". So a caller with no account does not stay account-less. The meeting they start is claimed on a link, and from then on it is an ordinary host-owned group meeting, booked in that host's own calendar with that host's settings.

**Where the link goes: in the room.** It cannot go to the caller alone: the account never starts a 1:1 chat (D13). It cannot be reached from the shared link either, because there is no shared link yet: a `group_meetings` row and its participants' `requests` rows both need a host account (`host_account_id` is not null on both), and the shared link admits no one until that host can take requests. So the bot posts one fixed line in the room, addressed to the caller by their KakaoTalk name:

> {caller}님, 아래 링크에서 구글로 로그인하면 '{purpose}' 모임의 주최자가 돼요. 주최자 캘린더로 시간을 찾고 초대도 주최자 캘린더에서 보내요. {caller}님만 열어 주세요: {claim link}

**The link.** The same rules the repository uses for its other bearer links:

- **Token.** 32 random bytes in base64url, the form of the `/g/` shared link: the owner's "random UUID" read as an unguessable random identifier, with the group link's 256 bits instead of a UUID's 122, so one token format and one check serve both. It is stored by its SHA-256 hash, with a sealed copy (as `group_meetings.link_ciphertext`) only so the bot can post it again to the caller.
- **Route.** `/g/claim/<token>`, under the group links' own path, so no top-level route is added and the reserved handle list (`host-admission`) is unchanged.
- **No referrer, no indexing.** `referrer: same-origin` and `robots: { index: false, follow: false }`, as on `/g/[token]` and `/connect/link/[token]`. The token crosses Google sign-in only as the sign-in route's recorded return, in the short-lived `HttpOnly` return cookie scoped to `/auth`, after the route checks that the claim is live, as it does for `/connect/link/[token]` (`return=link`). The callback never reads a destination the caller supplies.
- **Single use.** The first claim spends the token.
- **Expiry.** 24 hours after it is posted, or when the start's date range has passed, whichever is first (**proposed**).
- **Unknown, expired or spent.** The page says the link is no longer open and names no one. The account that claimed it is the exception: it sees where its meeting stands (waiting for setup, open, or the link to the room's meeting).

**The page and the claim.** The page names the meeting's purpose, length and range and the caller's KakaoTalk name, and says that whoever continues becomes the host, that the room will be told the name of the Google account that claims, and that the caller can cancel in the room. Its button is **구글로 계속하기**: the ordinary host sign-in, with identity and Calendar on one consent screen. A person already signed in sees **이 계정으로 주최하기** instead; one tap stands in for the sign-in, so merely opening the link never claims. The claim locks the start, checks that it is still unclaimed and unexpired, and records the account as its host. When no account holds the caller's user ID hash, it is recorded as the account's claimed identity (§2), replacing the account's earlier claimed one; when another account claimed it meanwhile (two of the caller's starts claimed by two accounts), the mapping stays with the first and this claim still makes its claimer the host.

**What signing in means for a person with no account.** Completing sign-in creates one active host account through open sign-up (`host-admission` "Open host sign-up"), counted as a sign-up attempt under the configured bounds like any first sign-in. A sign-in refused at a bound claims nothing, and the page shows the temporary-limit message the sign-in route already shows. A suspended account claims nothing.

**Which settings the new host has when options are computed.** Only confirmed ones. The close reads the host's confirmed conflict calendars, hours, places and booking destination, and `host-setup` lets scheduling read nothing else; a draft or a starter default is not policy until the host confirms it. So after the claim a new host goes on from the page to `/app`, where the ordinary onboarding runs unchanged: link a messenger, then four steps in that conversation (calendar, hours, place, open times). The values it offers are the ones it offers any new host, such as the primary calendar as conflict calendar and destination, and weekdays 10:00 to 20:00 when the scan finds fewer than five events; they become the host's settings only through the host's own confirmation. The claim page says that the room's meeting starts when setup is done. This change invents no hours or places of its own.

**When members can answer.** Only once the meeting exists, and it is created only when its host can take requests (**proposed**): at the claim, for a host who already can, or when the host's setup confirmation succeeds. Setup confirmation itself is unchanged; a job published after a host becomes ready creates their waiting room meetings through `group-scheduling`'s creation, with each start's terms, and posts their introductions. Until then the room has nothing to answer. The rejected alternative, posting the shared link at the claim and letting members answer while the host sets up, would need participant requests for a host who cannot take requests, and a close that waits on settings that may never be confirmed.

**What the room is told.**

1. At the call: the claim line above.
2. At the claim, one line: "{name}님이 주최자가 됐어요. 준비가 끝나면 모두가 답할 링크를 올릴게요. {caller}님, 본인이 아니면 '타임래빗 취소'를 보내 주세요." The name is the one Google gives for the claiming account at sign-in, which setup also proposes as the display name (**proposed**). With no name from Google, the line says that an account with no name claimed it. When the claimer can already take requests, this line and the introduction are one post.
3. When the meeting is created: the introduction (§8), naming the host by their confirmed display name, which the shared link's page also shows. Every member sees who will get their answers before giving them.
4. When the start lapses: one line, and the room is free for a new start.

**Lapse.** An unclaimed start lapses when its claim link expires. A claimed start whose host cannot take requests lapses seven days after the claim or when its date range has passed, whichever is first (**proposed**). The caller can end either sooner with `타임래빗 취소` (§8).

**After the meeting exists.** Its host is the account that claimed it. `group-scheduling` applies as to any host: the close notice in the host's linked conversation, progress on request, the choice in their chat, and booking into their destination after their calendars are rechecked. The organizer ID stays the caller's: room commands for this meeting (`마감`, `<n>번으로 확정`, `취소`, re-attaching) are accepted only from it and act as the host's own close, choice or cancel. When the claimer was the caller, as intended, the two are one person.

**Trust.** A web sign-in cannot prove that it is the KakaoTalk user who called: the relay reports a user ID, and Google reports a Google account. The owner chose that the first sign-in claims. What that means:

- Any member of the room who opens the link before the caller and signs in becomes the host. So can anyone the link reaches outside the room within its 24 hours.
- Before members answer, a wrong claimer learns only the terms and the caller's KakaoTalk name, which the room already saw. Once the meeting opens, the host learns what any `group-scheduling` host learns: the names of done participants, who cannot make each option, and the attendees' emails on the booked event. They never see a participant's events or places.
- Seeing it: the room is told the claiming account's Google name at the claim, the introduction and the link's page name the host, and the invitation shows the host as organizer.
- Undoing it: the caller's `타임래빗 취소` cancels the start or the meeting, and removes the claimed identity when the caller's ID maps to that account only by the claim (§8), so the next call posts a fresh claim link. The wrong account's other meetings and data are untouched. The claiming host can also remove the claimed identity in Connected apps (task 2.6, below), which cancels nothing.
- What is not closed: a member who keeps claiming every new link in the room; a caller who never reads the claim line, whose later calls then start meetings for the wrong account until they cancel one (each introduction names that account's host); and anything a holder of the relay secrets can forge, as for D7.
- The fix that would close it, if wrong claims are seen in practice: a short code that the claimer sends back in the room from the caller's KakaoTalk, checked against the organizer ID. It is the earlier draft's rejected step, and adds a step the owner's answer does not have.

As built (task 2.4), with these departures from the text above:

- **A sign-in claims only when this token's claim page started it.** The text above trusts the recorded return as `return=link` does, but a link return only shows a page, while a claim return acts: a link to `/auth/sign-in?return=claim&token=…`, on another site or on this one (a link shown on `/app` is same-origin), could make a signed-in Google user claim a start without seeing the page, and give the caller's user ID to their account. So the sign-in route records `claim:<token>` only for a same-origin navigation (`Sec-Fetch-Site: same-origin`, or no fetch metadata at all) whose referrer is `/g/claim/<token>` on this origin, which the page's `same-origin` referrer policy sends. Any other sign-in completes and returns to `/app`, claiming nothing; the person can open the link again and tap once. The security review chose this over claiming only by the page's POST after the sign-in returns, which would add a second tap for a new person; a browser or extension that strips the referrer falls back to that tap.
- **Every claim return comes back to the claim page.** The callback claims once the account exists, so a sign-in refused at a sign-up bound claims nothing, and then redirects to `/g/claim/<token>`, which shows where the meeting stands; its waiting state's **설정 계속하기** is the hand-off to `/app`. A returning Google account that goes on to the renewed Calendar consent has claimed at the first callback and ends on `/app`, since the second sign-in is a redirect through Google and not a same-origin navigation.
- **The lapse sweep is a delayed job, not a schedule.** A schedule needs a pg_cron entry, and so a migration. Each start publishes `kakaotalk_room_lapse` to run at its expiry (again at the claim, for the new expiry), and each run deletes every start that is due, so a lost job is covered by the next one. The ready job, `kakaotalk_room_ready`, is published by every setup confirmation of a host who has a start waiting; a host who resumes paused intake publishes none, so that start lapses on schedule.
- **The start's range is read in Asia/Seoul until it has a host.** A start has no host's zone, so its expiry at the range's end is the end of `range_end` in Korean time; the meeting then uses its host's zone, as any group meeting does.
- **Room lines are outbox notices with a `group-room:` key.** The relay claim hands them, like a group reply, only to the Mac relay for a room it may post in, with no hour limit, and keeps them waiting while the phone is active (§10). The claimed line names the account's display name, which every sign-in sets from the Google profile; the one-tap claim uses the name from the account's last sign-in.
- **Not built in 2.4:** the creation notice in a linked host's conversation (the delta to "Host follows the group's progress"), which the start from a call (task 3.2) needs and tests. Built in task 3.2, for every way a room meeting is created.

**What a claim records, after the security review of task 2.4.** A claim makes its account the start's host, and the claimed identity then lets every later call from the caller's KakaoTalk user ID open meetings on that account, with its calendars, settings and name, until the identity is removed. That is standing organizer power over the claimer's account, given to whoever called, on the strength of one sign-in that cannot prove the claimer is the caller (Trust, above). Where the code can tell the two apart, it gives nothing: an account that has a linked identity has its own KakaoTalk user known, and it is someone else's user ID than the caller's, so a claim by that account records no claimed identity, and the start is still claimed and created as usual. Where it cannot tell, the claim page says it, in one sentence before either way of claiming: from now on a call from that member in a room opens meetings on the claiming account. The host needs a way to undo it that does not depend on the caller cancelling in the room: Settings showing the claimed KakaoTalk identity and removing it is task 2.6, required before task 3.2 reads claimed identities.

**As built (task 2.6): the claimed identity in Connected apps.** The row is in Connected apps on `/app`, under the messaging app, rather than in the settings dialog: Connected apps is where the host reviews their linked messenger and ends an agent's access, and this is access to the account. It shows only while the account holds a claimed identity, and says that a KakaoTalk member can open group meetings on the account by calling Thyme in a group, and when the claim recorded it. It names the member only while a start that member called and this account claimed still waits, by the KakaoTalk name sealed on that start, cleaned as the claim page shows it: that is the name the claim page showed, and the only one stored, since a start's name is cleared when it becomes its meeting. Otherwise it says "A KakaoTalk member". The hash never leaves the server. **Remove** asks once, saying that the member's next call in a group posts a new claim link instead of opening a meeting on the account and that meetings already started stay, then runs `kakaotalk.claimed_identity.remove` through the messaging card's command route, so it has Unlink's authorization (a suspended host keeps it, as Unlink), cross-site refusal, retry key and command record. It deletes the account's claimed identity and never a linked one, which ends only with its binding.

The design does not say whether removing the identity also ends the account's waiting claimed starts, so they are left as they are: a start already claimed stays this account's, becomes its meeting when setup is confirmed or lapses on schedule, and the caller's `타임래빗 취소` still ends it. Removing changes only what the member's later calls do. Thyme's conversation has no tool for it yet (design principle 1); the host removes it in Connected apps. A host whose account a claim created sees only the messaging link step on `/app` until they link a messenger, so they reach the row once they have linked one, which their setup needs anyway.

**What a claim records, after the security review of tasks 3.1 to 4.2: nothing until the caller confirms.** Task 3.2 made the claimed identity live, and the review found it too strong for one sign-in: a member who claims a caller's first link keeps opening that caller's later meetings on their own account. So a claim now makes its account the host of that one start and records no identity. The claimed line asks the caller to say whether the account is theirs, from their own KakaoTalk: "주최자가 정해졌어요(구글 계정 이름: {name}). 준비가 끝나면 모두가 답할 링크를 올릴게요. {caller}님, 이 구글 계정이 본인 것이면 '타임래빗 맞아'를, 아니면 '타임래빗 취소'를 보내 주세요." (with no Google name, "이름이 없는 구글 계정"; with no caller name, "부른 분,"), which replaces item 2 of "What the room is told". `타임래빗 맞아` is a fixed command like the others (§7): handled before the model, from the organizer's user ID hash only, in a room whose start or binding was claimed. It alone records the claimed identity, by the same rules a claim used to apply: nothing when an account already holds the user ID, or when the claiming account has a linked identity of its own, and otherwise replacing the account's earlier claimed identity. The room gets "확인했어요. 다음부터 이 방이나 다른 방에서 부르면 링크 없이 이 주최자 계정으로 모임을 열어요." when it was recorded and "확인했어요." when it was not. The claim page's standing sentence says that claiming opens only this meeting on the account, and that the caller's later calls open meetings on it once the caller confirms in the room; the Connected apps row says the identity was added when the member confirmed in their group. This is the Trust section's rejected short code, in the form the room already speaks: one fixed reply from the caller's own user ID, with nothing to copy.

**Names and the purpose in room posts (security review of task 2.4).** Every room post speaks in the account's own voice, and the caller's KakaoTalk name, the claimer's Google name, the host's display name and the purpose are chosen by people. `ROOM_LINES` cleans each at the boundary: NFKC, control, format (bidi overrides, zero-width marks) and line and paragraph separator characters taken out, whitespace collapsed; a name is cut to 30 characters with an ellipsis, and a name that is empty or reads as a link (a scheme, `www.` or a dotted host with an ASCII or punycode top-level label, Hangul after it included) takes the no-name wording, or "주최자" for the host. A start refuses a purpose that reads as a link (`invalid_terms`) and keeps it cleaned; a posted purpose that still reads as one becomes "모임". The claim page shows the same cleaned values.

**A start with a host is not claimable.** A recognized caller's start waits for its host with no claim link; the schema does not stop such a row from also carrying a claim hash. The claim, the claim page and the sign-in route treat a row whose host is set while it is unclaimed as closed.

### 4. Participants

The link has to be as easy as when2meet (user, 2026-11-26): open it from the room and be done in one or two taps, with no account, profile, handle or onboarding, and no question before availability is in. For meetings started from a room, the participant flow on `group-scheduling`'s link is therefore shortened:

1. **Google.** One tap on **구글로 계속하기**. One consent screen gives identity and read-only Calendar access. Name and email come from the Google account.
2. **Check and send.** The page shows the date range as a grid, with the member's busy times already filled in, no titles, and the meeting's done count ("6명 중 4명 완료"). One tap on **이대로 보내기** makes them done. Before that tap they may paint extra times they cannot make, such as a class missing from the calendar. The grid is `group-scheduling`'s review, and the sent grid is what it stores as their confirmed unavailable times.

`group-scheduling`'s one question (fixed commitments, usual place, travel mode) and messenger step are left out of this flow. The grid covers commitments, and place comes from the places of a member's events, where there are any. A member with no known place is checked for travel only between their known events.

**Painting by hand.** Below the Google button, a second choice, **구글 없이 직접 칠하기**, opens the same grid empty. The member types a name and paints the times they can meet, as on when2meet. There is no sign-in. One tap on **보내기** makes them done. Unpainted times count as times they cannot meet.

- **Where it lives.** A painted answer is a participant request of the meeting, like any other, with no Google grant and no email. It holds the typed name, a hash of a device-bound edit token, and the unpainted times as confirmed unavailable intervals, so the option search reads it exactly as it reads a signed-in answer (`group-scheduling` D11 stores unavailable intervals).
- **One per device.** The edit token is set in a cookie on the first send. A device that already holds a token for the meeting changes its earlier answer instead of adding one. Only that device can change it.
- **It does not close the meeting.** A painted answer counts in the done count and in the options, but not toward the number that closes the meeting on its own. So answers with no sign-in cannot fill and close a meeting. When the done count reaches the number with painted answers among them, the room gets one fixed line ("모두 답했어요. {organizer}님이 '타임래빗 마감'을 보내면 후보를 올릴게요"), and the organizer, or the host in their chat, closes it (§6).
- **No invitation.** A painted member gets no Google invitation, only the room's confirmation and its calendar file.

**Opening the link again.** The link keeps working. A member who comes back sees their own grid and the done count, and can change their stored answer until the meeting closes. A signed-in member's calendar is not read again (`group-scheduling` D11); the change edits only their stored intervals. After the close the page shows the options, and after booking the confirmation with its calendar file. The page never shows who else is done or what anyone answered.

**Done count in the room.** When members finish, the room gets one short line, at most once every 30 minutes: "4/6명 완료했어요. 아직이면 링크에서 해 주세요: {link}". It never names anyone.

A host in the room who would rather not open the page can send the link in their own messenger, as `group-scheduling`'s "A host joins another host's group from their own chat" already allows.

As built (task 2.5), in `lib/server/group-room-answers.ts`, `apps/web/app/_components/guest/room-meeting.tsx` and `room-grid.tsx`. A meeting is a room meeting while a `kakaotalk_room_meetings` row names it, live, detached or ended; every other group meeting keeps `group-scheduling`'s link unchanged. Where the text above left a choice open, or the build differs from it:

- **Where each grid lives.** The Google member's grid is on their own link (`/booking/{bookingId}`), where `group-scheduling`'s consent already returns, and its one send is the command `request.group.room_answer`, which reads the calendar again and must find the busy times shown (their fingerprint), as the review's confirmation does. The painted grid stays on the shared link and posts to `/g/{token}/answer`. A Google member who comes back continues with Google again on the shared link: when the consent proves the same verified address as their participation's confirmed contact, the return leads to their own answer instead of the "already joined" notice; the tab that started may also come back through its stored start nonce, and the emailed link works as for any participant. Their calendar is not read again either way, and a change replaces only the times they painted.
- **Only the primary calendar** is read on the two-tap path; there is no calendar choice, which would be a third step.
- **The grid's hours.** 30-minute slots from 08:00 to midnight in the meeting's time zone, the same for everyone, so the page shows nothing of the host's hours. A painted answer counts every unpainted time of the range as unavailable, the hours before 08:00 included, and must paint at least one slot.
- **Changing a painted answer from another device.** The edit token is 32 random bytes in an HttpOnly, `SameSite=Lax` cookie (`fmat_paint`) scoped to `/g/{token}` for 60 days, stored as its SHA-256 in `requests.edit_token_hash`. The device's next send changes the answer its token holds. A send that names an answer (the page names the device's own) is refused, and changes nothing, unless the cookie's token hashes to that answer's stored hash, compared in constant time. A device with no token for the meeting adds a new answer, as the risks below accept. A refusal of a typed name another device already used was rejected: it would tell anyone with the link that a member of that name answered.
- **Bounds on painted answers**, not in the text above (the security review of 2.5): a meeting takes as many open painted answers as it has people, so the link cannot be filled with names nobody signed for; each new one counts toward the request creation bounds, and one network starts at most 60 painted answers a day for one host (`PAINTED_PER_SOURCE_HOST_DAY`, three meetings of the largest size, loose because people on one campus or office share an address, as `NETWORK_CREATION_LIMITS` records).
- **One browser, one answer, where the browser says so.** A Google return for a room meeting sets `fmat_room_google` on `/g/{token}`: the link then offers that browser no painting and the paint route refuses it. A new painted answer sets a marker named for the meeting on `/connections/google`: that browser's next Google return for the meeting adds no participation and goes back to the link. Neither proves who is at the keyboard. Another browser or profile, a private window, cleared cookies, or a client that sends none looks like another person and can add one answer each way; the host sees the done count against the room's size, and painted names marked.
- **Short writes under the meeting's lock.** Painted spans must lie inside the drawn hours, so a real answer has at most 16 runs a day, 496 over the longest range (`MAX_ROOM_SPANS`), and stores at most one more gap; the spans are checked and their gaps found before any lock and written in one statement (`unnest`), as are a Google member's calendar times. The writes that take the meeting's row, and the service-wide creation lock a new painted answer takes, wait at most two seconds (`lock_timeout`) and otherwise answer busy (503, or `rate_limited` with reason `answer_busy` on the Google path), which the page lets the member send again. One answer changes at most once every two seconds; the page waits and sends once more.
- **What the host reads of a painted answer.** The typed name is cleaned as room text (`roomText`) and refused when empty, over 60 characters or link-like (`linkLike`). Wherever the host or the host's agent reads names (the close notice's "can't make it" lists and the options, `group_progress`), a painted participant is marked "(painted, not signed in)" / "(직접 칠함, 로그인 안 함)" (`PAINTED_NAME`), the close notice says how many of those who answered painted and that they get no invitation, and the booking reply says the same with the painted count. A booking where every participant painted has no attendee.
- **A room meeting's member is never asked the question.** `request.group.answer` refuses a room meeting's participant, so no stated commitment is stored as a calendar time; each stored time keeps its own source as well.
- **Replay and autocapture.** The board that holds the grid carries `ph-no-capture`, which the installed `posthog-js` (1.447.6) blocks from session replay (its recorder's default `blockClass`, which the app does not override) and leaves out of autocapture, heatmaps and dead clicks, so the slots' states never reach the analytics processor. A painted answer's outcome (created, changed, refused with its reason) is a server event under a hash of the meeting's ID, with no token, name or times.
- **The places a painted answer takes.** `seatedCount` counts done participants with no edit token, and every check of whether the meeting is full uses it: admission, the Google send's close, the account join from a host's chat and the shared link's page. Counts shown and "nobody done" keep counting every done participant.
- **A painted answer's request** is written through the ordinary participant start, so it also holds a sealed booking link and a requester discussion that are never shown; the request lock reads its link.
- **Not built in 2.5:** the room's done-count line (D16) and its "everyone has answered" line (task 4.1), and the options and confirmation on the page after the close and the booking (with tasks 4.1 and 4.2); until then the page says the meeting takes no more answers. Task 4.1 built the two lines; the page's options and confirmation are still not built, so the page still says that after the close.

As built (task 4.1, `lib/server/kakaotalk-room-progress.ts`): **the done count is a trailing window.** A finish (a Google member's first send, a new painted answer, or a host's join from their chat) schedules one line 30 minutes later, unless one is already scheduled since the last line, and the line gives the count at that moment. So a burst of finishes gives one line with the count it reached ("three finish within ten minutes", one line "4/6명"), and lines are at least 30 minutes apart. A line the room cannot get (detached, closed) is recorded suppressed, so the next finish schedules the next one. When the done count reaches the number with painted answers among them, the "everyone has answered" line goes at once, once per binding. Both lines say "모임을 부른 분" instead of the organizer's name, which the binding no longer holds (2.1's checks clear it).

### 5. What the room sees

Every post to the room, and the group conversation's context, is built from the **room projection**. It holds only:

- Before the claim, the caller's KakaoTalk name; at the claim, the name Google gives for the claiming account; from the introduction on, the host's display name.
- The meeting's purpose, length and date range.
- The claim link, until it is spent or expires, and then the shared link.
- The number of done participants against the set number.
- The numbered options, each with its time, its place or "online", and, when at least three participants are done, how many of them can make it. Below three, a count such as "2명 중 1명 가능" would tell the room who cannot come, so the options show no counts.
- The confirmation: the time, the place or Meet link, and a calendar file link.

It never holds:

- Who is done, or who has opened either link.
- Who cannot make an option. The host's notice from `group-scheduling` names them, and the room does not.
- Any participant's events, confirmed unavailable times, usual place or travel mode.
- The host's rules, hours, notes, exceptions or other requests.
- Any email, booking link or account-specific `/app` link.

### 6. Options and confirmation

**Options.** When the meeting closes, because it is full or the organizer or host closed it, `group-scheduling` sends the host its notice. `group-scheduling` numbers the options in that notice, and the room gets the same options with the same numbers, as one fixed message. A host with no linked conversation gets no notice (`group-scheduling` sends one only to a bound messenger), so the room is the only place the options go:

> {purpose} 후보예요. 1) 12월 5일(금) 19:00 신촌역 — 5명 중 5명 가능 2) … {organizer}님이 번호로 확정하면 초대장이 가요.

When the host asks for more options in their chat, or the organizer by calling the account, the new options go to both places and continue the numbering. A meeting that closes while detached posts its options to the room when the organizer re-attaches it.

**Closing early** is a fixed command, not a tool: the organizer sends `타임래빗 마감`. It is handled before the model (§7), and closes the meeting, as `group-scheduling`'s "Host closes the group early" does, only when the message's `senderUserId` hashes to the meeting's organizer ID. A call that only asks in words ("지금 있는 사람들로 정하자") gets a fixed line naming the command. A fixed command keeps an instruction planted in earlier room messages from closing a meeting through the model.

**Confirmation.** The meeting is booked in one of two ways:

- **In the room**, with a fixed command: `2번으로 확정` or `2번 확정`, with or without the account's name. The service handles it before the model (§7). It books only when the message's `senderUserId` hashes to the meeting's organizer ID and the meeting is closed with that option offered. From anyone else it is not a command, and it passes on as an ordinary message.
- **In the host's own chat**, by naming the option, as `group-scheduling` already allows.

Either way, booking is `group-scheduling`'s "Host's choice books one group event": the host's calendars are rechecked, and one event is booked in the host's booking destination, with every done participant who signed in with Google as an attendee, so Google sends the invitations. Painted answers have no email and are not invited. When the recheck fails, nothing is booked, and the room is told that the option is no longer open, with no reason. A second confirmation books nothing more. The room gets one fixed confirmation, and the binding ends.

**The trust trade-off.** A confirmation in the room is believed because the relay reports its sender's user ID. A 1:1 approval is believed because the relay reports its room ID, and the room is bound to the host. Both rest on the relay secrets, and someone who held them could forge either. "Only from the Mac relay" is not a separate trust boundary: the Android and Mac relays sign with the same two secrets (`host-kakaotalk-mac-relay` design 1), and `"relay": "mac"` is a field inside the signed body, so a holder of the secrets can claim to be either. The Mac relay matters here only because it is the one that reports user IDs. A copy of the command from another user ID books nothing. The repository owner accepted this on 2026-11-30 (proposal Q1).

As built (tasks 4.1 and 4.2, `group-close.ts`), with these departures:

- **The options line** is one fixed message with the options shown so far, each with its time, its place (cleaned, "장소 미정" when it reads as a link) or "온라인", and from three done participants "<done>명 중 <n>명 가능"; it ends with how to confirm and, when more remain, how to ask for them. It says "모임을 부른 분" for the organizer (§4). A close with no option says so and that the organizer can cancel.
- **More options from the organizer** is the fixed command `<account name> 더` (also `더 보여줘` and `다른 시간`), handled before the model (§7), since the conversation has no tool for it. It and the host's request in their chat both post the next options to a live room and keep `notice_shown`, so the numbering goes on in both places; the organizer's also go to the host's chat.
- **The organizer's confirmation** is checked in the receipt job (a closed meeting, an option the room was shown) and booked by the job `kakaotalk_room_choice`, which calls `group-scheduling`'s `chooseGroupOption`, since the choice calls Google. A confirmation before the close gets one line that there are no options yet and how to close; a number the room was not shown gets one line; a busy option one line with no reason; a choice still being written one line that it is being booked.
- **Booking ends the binding wherever the choice was made**: `recordChoice` ends it and posts the confirmation in the booking's own transaction, so the host's choice in their chat confirms in the room too. A later confirmation finds no live binding and is an ordinary message. A closed meeting that lapses (everyone who answered left) ends its binding and tells a live room.
- **The calendar file** is `GET /g/<token>/calendar` (`lib/server/group-calendar-file.ts`), on the shared link's own token, so no top-level route is added: it is served only for a booked room meeting and holds the purpose, the time and the place or Meet link, with no organizer, attendee or email. The confirmation names a Meet link only when it is `https://meet.google.com/…`.
- The host of a room meeting confirmed in the room is told in their linked conversation that the organizer confirmed it, with the option.

### 7. The group conversation

**Commands before the model.** The service checks every group message from the Mac relay before the call rule runs, whether or not the message names the account:

| Message, after the account's name is taken off | When | What happens |
|---|---|---|
| `<n>번으로 확정` or `<n>번 확정` | The sender is the organizer of the room's closed meeting | Booking starts (§6) |
| `마감`, with the account's name | The sender is the organizer of the room's collecting meeting | The meeting closes (§6) |
| `취소`, with the account's name | The sender is the organizer of the room's start or of its meeting that is not booked | The start or meeting is cancelled (§8) |
| `stop` or `그만`, with the account's name and nothing else | The room has a live binding | The room is detached (§8) |
| `/kickout`, as the whole message | Always | The account leaves (§9) |

A handled message is not passed on as a call. A bare `stop` or `그만` without the account's name is an ordinary message: it is a common word in a chat, and treating it as a command would let any stray "그만" detach the bot. From anyone but the organizer, `마감`, `취소` and the confirmation are ordinary calls.

**Tools.** A call gets `start_group_meeting` in every group (§3). While the room has a live binding, it also gets:

- `group_meeting_status`: the room projection of §5.
- `group_meeting_link`: the shared link.

Every tool takes its sender from the relay event and has no sender argument. The conversation has no tool that claims, closes, books, cancels, or reads anyone's calendar, answers, rules or other requests. Only the start goes through the model, and the service checks it against the calling message alone (§3). The claim link is posted only by the service's fixed line, never by the model.

**What the model sees.** Only the room projection and the group's messages. It cannot repeat what it never had, however it is asked.

**Fixed messages stay fixed.** The claim lines, the introduction, the done-count line, the options, the confirmation, the lapse line and the goodbye are templates. Only replies to calls come from the model. The group instructions gain a short section on the tools.

As built (tasks 3.1 and 3.2, `lib/server/kakaotalk-room-commands.ts`, `agent/lib/group-chat-tools.ts`), with these departures:

- **The sender** of every command is the keyed hash of the relay event's `senderUserId` (§3, as built); a display name never counts. The account's name is taken off the front of a message (`@`, a particle such as `아`, and punctuation allowed); the rest must be exactly the command, so "타임래빗 마감해줘" is an ordinary call. Ordinary messages are read without the room's row lock.
- **A sixth command**, the organizer's `<account name> 더`, asks for more options (§6).
- **Re-attaching** happens in the same place: the organizer's call in a room whose meeting is detached re-attaches it and reposts the link, or the options that came in meanwhile, and is not passed to the model.
- **Nothing here runs** in an open chat, in a room whose open-chat flag is unknown (the relay build on the Mac mini sends none until it is redeployed), or while the phone is the active relay; such a message is an ordinary group message.
- **The tools** come and go with the binding: a group's session outlives its meetings, so the tool set is resolved at the session's start and again at every turn (`turn.started`). `group_meeting_status` holds the projection of §5 without any link, so the model never writes one; `group_meeting_link` posts the shared link as a fixed line that replaces the reply. A call that asks in words to close or book gets the command to send from the model, as the group instructions say, rather than a fixed line.
- **A fixed line replaces the reply** by naming the call's input: the send job of the group's reply suppresses it (`fixed_reply`) when a room line for that input exists.

### 8. Consent, stop and cancel

The introduction is fixed text, with the host's display name, the terms and the link filled in:

> 안녕하세요, 타임래빗(Find Me a Time)이에요. {host}님이 {range}에 {length} '{purpose}' 시간을 정하려고 해요. 아래 링크를 열고 구글로 계속하기만 누르면 끝이에요. 캘린더에서 바쁜 시간만 읽고, 답은 {host}님에게만 가요. 구글이 없으면 같은 링크에서 직접 칠해도 돼요: {link} 모두 되는 시간을 찾아 이 방에 올릴게요. 일정 내용은 방에 공유하지 않아요. 누구든 '타임래빗 그만'을 보내면 이 방에서는 더 말하지 않아요. 개인정보 안내: findmeatime.com/privacy

It says nothing about what the account reads in a group in general. `kakaotalk-group-conversations` states that, and this introduction must not contradict it.

- Nothing is collected about a member until they open the shared link. On the link, `group-scheduling`'s own consent and storage rules apply, with the shorter flow of §4. A painted answer stores only the typed name and the painted times, and is deleted with the meeting's other answers. The claim link collects nothing about anyone but the person who signs in on it.
- `타임래빗 stop` or `타임래빗 그만` from anyone detaches the room. The bot posts nothing more about the meeting in the room, and the tools of §7 other than `start_group_meeting` leave the conversation. **It never cancels the meeting.** The meeting stays open on its link, so a member's dislike of the bot does not cancel it for participants who are done, and nobody can clear the room for a new meeting of their own by stopping someone else's. The host is told in their linked conversation, and the meeting goes on there. The organizer can re-attach the room by calling the account in it; the bot then posts the link again, or the options if the meeting closed meanwhile. A start with no meeting yet has no binding; `stop` leaves it as it is.
- **Only the organizer cancels**, with `타임래빗 취소` in the room (**proposed**). It ends the room's start, or its meeting that is not booked: the meeting moves to `group-scheduling`'s `cancelled` state, its shared link shows that it is closed, its participant requests close, nothing is booked, the room gets one fixed line, and the host is told in their linked conversation. When the organizer's user ID maps to the host only by a claimed identity, the cancel also removes that identity, so a wrong claim does not outlive the meeting (§3a). `group-scheduling` has no cancel of its own; a host's cancel in words, from their chat, would be its to add, so this change adds only the room's command. A booked meeting is not cancelled this way: its event is the host's.
- The account never starts a 1:1 chat with a member.
- The room binding is deleted 30 days after it ends. It holds the two row IDs, the times it started, was detached and ended, and, for a claimed start, the spent claim's hash and the claiming account, which §3a needs so that the account that claimed the link still sees where its meeting stands. A start is deleted when it lapses or is cancelled; when it becomes a meeting it becomes the binding (§1), and its claim token's hash goes with the binding.

As built (task 3.1): `stop` posts one acknowledgement, "알겠어요. 이 방에서는 더 말하지 않을게요.", which names no meeting, and then nothing more about the meeting; with no live binding it is consumed and posts nothing. A cancel closes the meeting's open participant requests as expired, the closing state `group-scheduling` has, expires its drafts as the close does, ends the binding, and removes the organizer's identity only when it is claimed for that meeting's host. A meeting being booked is not cancelled; the room is told it is being booked.

### 9. Leaving the room

Any member may type `/kickout` in a group. An exact `/kickout` is handled before the model, in any group. The account then leaves:

1. If the room has a live binding, it is detached as for `stop`, and the host is told. The meeting stays open on its link. A start with no meeting lapses.
2. The bot posts a fixed goodbye: "타임래빗이 이 방에서 나갈게요. 다시 부르려면 초대한 뒤 이름을 불러 주세요."
3. The service queues a `leave_room` row for the room, and the Mac relay carries it out.

The goodbye and the leave go through the room check of §10. The account never leaves on its own, booked or not. When the leave fails or its retries run out, the host, if there is one, is told, and a later `/kickout` tries again.

As built (task 3.1): `/kickout` detaches a live binding (the host is told), deletes a start with no meeting, posts the goodbye and queues `leave_room` for the Mac relay, recorded a millisecond after the goodbye so the room's queue hands the goodbye out first. The room check of §10 for groups the name rule cannot address, its relay stand-in tests, and the host's notice of a failed leave are still task 5.1's; until then such a group's goodbye waits and its leave is refused by the relay's name check.

As built (task 5.1): the goodbye and the leave both name the `/kickout` they answer (§10, as built), so the room check can find its window. **A leave that does not succeed** (reported `failed` or `uncertain`, `not_started` past its three retries, or a lease that ran out) tells the host of the room's meeting that is not over, live or detached, in their linked conversation (`ROOM_HOST_NOTICES.leaveFailed`: the account is still in the room, posts nothing more about the meeting there, and anyone there can send `/kickout` again), once per leave; a member's next `/kickout` queues a new one. A room with no such meeting has no host to tell: a claimer whose start the `/kickout` ended was already told it will not start, and a booked room's binding has ended. The notice needs the relay's result route to pass the service's keys, which it does; a direct call without them tells no one. Nothing of it runs while `KAKAOTALK_ROOM_MEETINGS` is off.

### 10. The Mac relay

Group meetings start from a room only while `KAKAOTALK_ACTIVE_RELAY` is `mac`. While the phone is active, nothing starts, and posts to bound rooms wait.

This change asks five things of the Mac relay beyond its own change and the group conversation change:

- A keyed hash of the host's user ID from their bound 1:1 room (§2).
- The room's `activeMembersCount` on each `group_message` event, and the membership event turned on (§2).
- Whether the room is an open chat (`linkId` not 0) on each `group_message` event. The Mac relay treats open chats as groups (`host-kakaotalk-mac-relay` design 2), and nothing in this change applies to them: no start, no command, no post and no leave.
- `/kickout` from any group (§9).
- Posting in, and leaving, a group that the name rule cannot address.

**Confirming the room.** `kakaocli` opens a chat by the name the chat list shows. A titled group whose name no other room contains is addressed as the Mac change already does. Any other group either has no name of its own, so its chat-list label lists its members, or has a name another room contains. For such a group the helper:

1. Reads the room's newest messages from the database and computes its chat-list label.
2. Opens each chat-list row with that label, one at a time, after closing other chat windows.
3. Reads the newest messages in the opened window. It goes on only in the window that shows the message being answered, such as the call, the confirmation or the `/kickout`, with the same sender name and text. A post that answers no message, such as the options when the last participant finishes, or the introduction when a host's setup is confirmed, needs the window to show the room's three newest messages from the database, in order.
4. Types the post, or runs the leave, in that window only.

When no window matches, or more than one does, nothing is sent or left, and the outcome is `failed`. The Mac change's landing check still runs after every send, and its leave check still requires that this room, and no other, disappears from the database.

As built (task 5.1: `apps/kakaotalk-mac-relay/src/room-check.ts` and `delivery.ts`, the helper's `room-scan`, `room-post` and `room-leave`, and `answersLogId` and `checkedRooms` in [`PROTOCOL.md`](../../../apps/kakaotalk-relay/PROTOCOL.md#the-room-check)), with these departures:

- **"The message being answered" is named by its log ID, and matched by its content.** A room line recorded while a member's message is handled (a command's answer, by the message's receipt; a tool's fixed line, by the call's input and so its receipt) keeps the `logId` of that message's `group_message` event sealed with its recipient, and the claim hands it to the Mac relay as `answersLogId`; so does the leave, with its `/kickout`. The relay reads that message's sender and text from its own database, in the claimed room only, so a log ID of another room checks nothing. The service keeps no message text for it.
- **What the window must show is stricter than "the message, with the same sender name and text".** A copy of one message in another room with the same label would pass that test, and if the room's own window had scrolled away from the message, the copy's window would be the only match. So the window must end with that message, the two text messages before it and every text message after it, as the database has them; a post that answers no message needs the room's three newest text messages at the window's end, as the text above says. Senders match by any of the member's `NTUser` names, and the account's own messages by showing none. A copy of the whole run makes two windows match, and nothing is posted or left.
- **Which posts answer a message.** The commands' answers (`마감` with nobody done, the cancel, the stop, `더` with none left, `맞아`, the confirmation's refusals and the choice job's answers, the re-attach), the goodbye and the leave, and every fixed line that replaces the model's reply to a call. Lines no member's message brings answer none: the claim's lines (the claim is on the web), the introduction after a host's setup is confirmed, the lapses, the done count and "everyone answered", the options of the close job and of `더` (one helper serves the host's chat too), and the confirmation of a booking.
- **The scan is checked twice.** The room's newest message must be the same before and after the scan, or the claim is `not_started` and tried again; and the helper posts or leaves only after reopening the chosen row and finding that its window still shows exactly what the scan read (a SHA-256 digest of it), or it presses nothing and the claim is `not_started`. A chat list or window that cannot be read now is `not_started` too; everything else that stops the check is `failed`.
- **A leave through the room check needs its `/kickout`.** Without `answersLogId` (from a service built before 5.1) a leave of a room the name rule cannot address is `failed`, as the old relay's name check makes it. Open chats are never checked.
- **The helper cannot read a chat window yet, so the room check is off on the Mac mini.** The recorded fixtures hold the chat list only, not a chat window's messages or its input field, so `windowMessages` and `inputField` in the helper read nothing and `roomCheckRecorded` is `false`: `kakao-ax probe` says so, the relay then lists no `checkedRooms`, the service hands out no line for such a room (it waits, as before), and the three room commands answer `unrecorded` before touching anything, which the relay reports `failed`. The README's [checklist](../../../apps/kakaotalk-mac-relay/README.md#before-the-room-check-runs) lists what to record on the Mac mini (the message list, where an opened window starts, the input field, the window's title, an untitled group's label, the leave menu) before the flag is set. The service hands a line to a `checkedRooms` room only while `KAKAOTALK_ROOM_MEETINGS` is on.
- **Untitled groups.** Their calls are still kept as context (`kakaotalk-group-conversations` design 4), so a meeting cannot start in one yet; the room check carries their `/kickout`'s goodbye and leave. A group's model reply still goes only to a room in `groupRooms`.
- **Compatible both ways.** The Mac mini's relay build sends no `checkedRooms` and ignores `answersLogId`, so the service treats it as before; a new relay against a service without 5.1 gets neither field and behaves as the old one.

### 11. After the security review of tasks 3.1 to 4.2

The review of the merge that built tasks 3.1 to 4.2 asked for these changes, built as follows.

- **One switch, off by default.** `KAKAOTALK_ROOM_MEETINGS=1` (`lib/server/kakaotalk-room-switch.ts`) turns room meetings on, for the web service and the agent alike. Every entry point reads it: the receipt job's fixed commands, the group conversation's three tools and its instructions about them (both resolved at each turn), the call's kept facts, every room line, the done count and the revival of a room the account left. Off, a group message is handled exactly as before this change: kept as context or answered by the group conversation with no tools and `kakaotalk-group-conversations`' instructions, which point a group that wants a meeting to findmeatime.com or a 1:1 chat. So a relay rebuilt for another reason, one that starts sending `isOpenChat`, cannot turn the feature on by itself. An unknown open-chat flag still counts as an open chat.
- **The claim's confirmation (§3a).** A claim records no identity; the caller's `타임래빗 맞아` does.
- **Repeated `/kickout` and an invitation back (§9).** `/kickout` takes the group's row first, and does nothing while a leave for the room is still waiting, queued or being sent, so two quick ones post one goodbye and queue one leave. When the Mac relay reports the leave done, everything else still waiting or queued for the room is suppressed (`room_left`) with its sealed values cleared, the group is marked left and its context deleted. A member's message posted more than a minute after the leave means the account was invited back (it cannot read a room it is not in), and the group is answered again; one posted within the minute is taken as one from before the leave, delivered late, since KakaoTalk's clock and the database's can differ by seconds. A host who claimed a start the leave ends, and is still setting up, is told in their linked conversation that it will not start (`startLeft`).
- **Rooms that could stay blocked (§3, §6).** A call in a room whose binding's meeting has a date range that passed unbooked ends that binding first, attached or detached, so `/kickout` and stop stay detach-only and the re-invited room is not held for ever. A choice stuck in `booking` past `CHOICE_IN_FLIGHT_MS` is settled by the organizer: confirming again queues the choice job, which resumes or settles it as `group-scheduling` does; `타임래빗 취소` queues the choice job in cancel mode, which reads the calendar first and records the booking if the event exists, or releases the choice and cancels the meeting if it does not, and tells the room it is still being settled otherwise. A choice still in flight is not cancelled.
- **Limits on lines.** A room gets at most three lines that carry no new result in ten minutes (`ROOM_LIMITED_LINES`, `ROOM_LIMITED_MINUTES`): refusals, waits, hints, reposts of the link or the options, and the stop acknowledgement. The claim link, the claimed line, the introduction, the options when they are new, the confirmation, the cancel line and the goodbye are not limited. A line over the limit is recorded suppressed (`room_budget`) and still replaces the model's reply, so the model's words never reach the room instead. The host hears of a stop at most once an hour for one binding, and a confirmation or cancel queues no choice job while one is in flight.
- **The tools, under the group's row.** `start_group_meeting` and `group_meeting_link` take the group's row lock and post nothing once the call has been answered by a fixed line, so a start and a link in one turn post one line. A calling message that only names a length, a date or a number of people is not asking (the extraction returns whether it asks to schedule and its terms apart); terms alone fill only the caller's own pending start in this room. A purpose is cut to 40 characters, quotes are removed from it and from names, and a purpose that reads as a link or holds seven or more digits in a run (a phone or account number) is refused, so the Google event's title, which is the meeting's purpose, carries none either. `group_meeting_status` gives each option's place cleaned as the room's lines show it ("장소 미정" for a link or a number) and a clamped count.
- **The choice job's lines.** It posts nothing into a room whose binding ended or was detached since it was queued, and nothing for a meeting no longer closed.
- **One lock order.** Every path that touches a room meeting takes the room's `kakaotalk_room_meetings` row before its `group_meetings` row: the close, the lapse and the recorded choice now take the room's row first, as the room's commands do. A test holds the meeting's row and lets a lapse and the organizer's cancel race behind it.
- **A host who joins from their own chat.** A room meeting computes its options without any participant's usual place (`participantPlaces: false`), so a host who joined it from their linked conversation, with a usual place, never has it posted or given to the group conversation; their name is never posted either.
- **The calendar file's join link** is kept only when it is a Google Meet link (`https://meet.google.com/xxx-xxxx-xxx`).

**Not done in this round.** The relay on the Mac mini is not redeployed, so no room has a known open-chat flag yet; the switch stays off in every environment until it is (§10). The real-model evaluation of the calling message's reading (`evals/group-chat/`) is written and not run, since it costs money.

### 12. Starting with no host (2026-11-30)

The repository owner tried the live flow in a real room on 2026-11-30 and found it too slow for a caller the service does not know: a question back for any missing term, then a claim link, a Google sign-in and host setup, and only then the shared link everyone answers on. The owner's decision: **start with no host.** A member's call that asks for a meeting gets the room's shared link `/g/<token>` in that one reply, with no claim link, no sign-in and no host setup first, and everyone answers on it by connecting Google Calendar or painting their times, as §4 already allows. This section supersedes, for every start from this change on, the missing-terms start of §3, the waiting start of §3 for a recognized host who cannot take requests, the claim link of §3a and D14, and the room's waiting lines; §3 and §3a are kept as the record of what was built and of what links posted before this change still do.

**What a call does now** (`startFromCall`, `kakaotalk-room-meetings.ts`). Everything before the start is as it was: the switch, the Mac relay, an open chat or an unknown flag, a room the account left, a call with no kept facts, the separate extraction of the calling message, which must ask for a meeting, a tool call that contradicts it, a purpose that reads as a link or holds a long run of digits, the caller's three live starts and meetings, and a suspended recognized host's neutral line all refuse as before. Then:

1. **No question back.** A term the calling message does not give takes a default, and the line says which terms it used:
   - length: 60 minutes;
   - dates: the 14 days that start tomorrow, read in Asia/Seoul (`ROOM_TIMEZONE`), as a start's dates are read before it has a host;
   - number of people, for a meeting with no host: the room's last known member count less the account, since the organizer answers on the link too; for a meeting with a host: that count less the account and the organizer, as before, since the host's own calendars count and the host does not answer on the link. Either is held to the meeting's bounds (1 to 20), and with no known count it is 20, the most a meeting takes. A number the message gives counts the people besides the writer (`kakaotalk-room-terms.ts`), so a meeting with no host takes one more, held to 20;
   - purpose: "모임". The room's title is no longer the default: the owner asked for a neutral one.
2. **Who hosts.** A caller whose user ID hash maps to an identity, linked or claimed as §2 describes, of an active host who can take requests (the check the shared link makes) gets today's hosted meeting: their calendars and rules, the creation notice in their linked conversation, and booking into their calendar with invitations. Anyone else gets a meeting with **no host**, a recognized host who cannot take requests yet included: no start waits for setup any more. A recognized host whose account is suspended still starts nothing, with the neutral line. A host whose own creation refuses the terms (a range already past in the host's zone, when it is ahead of Korea) gets a meeting with no host instead, so the call still opens one.
3. **A start from before this change** (a claim link, a claimed or recognized start waiting for setup, or a start missing terms) no longer holds the room against a call that asks: the call deletes it and starts afresh, its claim link then shows that it is no longer open, and a host it waited for is told in their linked conversation that it will not start (`ROOM_HOST_NOTICES.startReplaced`). Nothing anyone answered is lost, since no start has a link to answer.
4. **A room with a meeting** keeps §3's rules (the link, the options or "being booked" again; a detached meeting re-attached by its organizer or named to anyone else), with one addition: **the organizer can change the terms before anyone answers.** A call from the meeting's organizer, in a room whose bound meeting is still collecting and has no done participant, that gives at least one term different from the meeting's, ends that meeting and opens a new one with the terms given over the old meeting's (not over the defaults). The old meeting is cancelled as the organizer's `취소` cancels one, with no cancel line and no claimed identity removed: its link closes and its unfinished participations close. The room gets one post, the replacement line with the new introduction and its new link. A message from the organizer that only gives terms counts here, as one that only gave terms used to fill its caller's own pending start; from anyone else it starts nothing. Once a participant is done the meeting's terms stay, and the organizer's call that gives new terms gets one limited line saying so and how to cancel; the simplest safe rule, since changing terms under someone's answer would change what they answered. A replacement counts against no limit, since the old meeting ends in the same transaction.
5. **One post.** The call's fixed line is the introduction (or the replacement line), which states the terms used in one short sentence and says that the caller can call again to change them before anyone answers. It replaces the model's reply as every fixed line does.

**The data model: a nullable host.** A meeting with no host is a `group_meetings` row whose `host_account_id` is null; its `organizer_hash` is then required (`group_meetings_hostless_organizer`). Its participants are `requests` rows with a null `host_account_id` (allowed only for a group participant, `requests_host_or_group`), so the whole participant pipeline of §4 is reused as it is: the shared link's start, the booking link, the request-bound Google grants, the consent round trip (`requester_oauth_transactions.host_account_id` is null for such a request), the grid, the painted answers and the stored unavailable times. Every hostless branch tests a null host, so a meeting with a host, and every meeting a host creates in their own chat, takes exactly the code it took before. Rejected: **a service account as host** (the owner ruled out faking a host account, and Q3 already ruled out a product-held calendar); **a separate participant table for hostless meetings** (it would rebuild the consent, grants, booking link and grid beside the ones §4 uses).

**A meeting with no host, end to end.**

- **Its link admits** while it collects and its places are not all taken; there is no host standing to check. Its time zone is Asia/Seoul and its language Korean.
- **The page** names no host: it says what the meeting is, that only busy times are read, and that nobody is shown who answered or what (`room-copy.ts`, a null `hostName`). **A participant who identifies with Google gets no email from the service**, neither the creation email nor the notice when their request expires after a close nobody confirmed: both speak of "your host"; they come back by continuing with Google on the shared link, as §4 describes.
- **The close** (full, or the organizer's `마감`) finds the options from the done participants' stored times alone. The engine runs with the grid's hours as the "host's" rules (08:00 to midnight every day in the meeting's zone, no buffers, no weekly limit, no busy time, no places, no Meet) and keeps starts on the half hour, which is the grid's step. The options have a time and no place or link: a third option mode, `unplaced`, in `group_meeting_options`. They are ranked as `group-scheduling` ranks any (everyone first, then the most participants, spread across the range), posted to the room as for any room meeting, and sent nowhere else. A participant's travel is not checked: no option has a place.
- **The organizer's confirmation** (`<n>번으로 확정`) books with no Google call: the choice job records the meeting as booked with the option (no event, no calendar, no attendee), closes the counted participants' requests as booked, ends the binding and posts the one confirmation, which gives the time and the calendar file and says that no invitation goes out, so each person adds it themself. `group_meetings_booked` allows a booked meeting with no event only when it has no host; `group_meetings_hostless_event` keeps every event column null for one.
- **Cancel, stop, `/kickout`, the lapse of a closed meeting** behave as before and tell no host.
- **Who sees what.** Nobody sees a participant's name or answer: there is no host notice, no progress in anyone's chat and no "can't make it" list. The room sees what §5 allows, with no host name. A host who joins a hostless meeting from their own chat (`group-scheduling`'s join) counts like any Google participant.
- **Retention.** A meeting with no host has no account to be deleted with, so `app.cleanup_retained_records` deletes it, its participant requests with everything under them (`delete_request_records`) and its binding 30 days after its date range ends, whatever its state (rule `hostless_group_meetings`). The closed-requests rule still removes its closed requests 90 days after they close, if that comes first.

**Bounds re-keyed.** A meeting with no host has no host to charge a per-host bound to:

| Bound | With a host | With no host |
|---|---|---|
| New painted answers from one network a day | 60 per host (`PAINTED_PER_SOURCE_HOST_DAY`) | 60 per organizer user ID hash (`request_creations.organizer_hash`, set for every participation of a meeting with no host) |
| Painted answers per meeting | the meeting's number of people | the same |
| Live starts and meetings per caller | three per organizer hash | the same (`organizerLoad` already counts by organizer hash) |
| Live starts or meetings per room | one | the same |
| Request creations per network and service-wide | `NETWORK_CREATION_LIMITS` | the same |
| Lines a room gets with no new result | three in ten minutes | the same |
| Meeting size | at most 20 | the same; the default is clamped to it |

**Claim links retired.** No call issues a claim link any more. The links already posted keep working until they lapse (at most 24 hours unclaimed, then at most seven days while their claimer sets up), or close at once when a new call in their room replaces their start (point 3). So the claim page, the sign-in route's claim return, `claimRoomStart`, the ready job `kakaotalk_room_ready`, the claimed lines, `타임래빗 맞아` and the claimed identity in Connected apps stay, unchanged, for those links and for the claimed identities already recorded, which still recognize their caller as a host.

Removed, being unreachable: the lines `claimLink`, `waitingForClaim`, `waitingForHost`, `missingTerms` and `pendingForCaller`, with `RoomMissingTerm`; the host notice `waiting`; `PENDING_START_MINUTES` and the branches of `startFromCall` that kept a start missing terms, made a start wait for a recognized host, posted a claim link, reposted one or answered a waiting start; and `defaultParticipants`' "no default" outcomes.

Left to remove, once the last link posted before this change has lapsed (seven days and a day after it ships), each a larger diff than this change should carry: the claim page `/g/claim/[token]` and its confirm route, the sign-in route's `return=claim`, `claimRoomStart`, `readClaimView`, `claimIsLive` and `fromClaimPage`; `createClaimableStart`, which the claim suites use to make such a start; the ready job and its publisher in setup confirmation; the lines `claimed`, `claimedReady`, `lapsedUnclaimed` and `lapsedWaiting`; and the start columns of `kakaotalk_room_meetings` that only a claim fills (`claim_hash`, `claim_ciphertext`, `claimed_at`, `organizer_name_ciphertext`). Whether claimed identities, `타임래빗 맞아` and the Connected apps row go too is a product question: they still let a caller who confirmed a claim open hosted meetings, so they stay until the owner decides.

**Departures from the owner's product shape, and why.**

- The number of people for a meeting with a host stays "the count less the account and the organizer": the owner's "less the product's own account" is right for a meeting with no host, where the organizer answers on the link, but a host's own calendars already count.
- With no known member count the number is 20, the most a meeting takes, rather than a question; the line states it, and the organizer can call again with a number.
- A recognized host who cannot take requests yet gets a meeting with no host, as the owner's "not a recognized, ready host" reads, instead of a start that waits for their setup.
- Claimed identities still recognize a host, as §2 has them, so a caller who confirmed a claim keeps opening meetings on that account.
- Hostless participants get no email from the service (above): neither the creation email nor the expiry notice.
- The organizer's change of terms is a cancel and a new link rather than an edit in place: an open participation holds the old terms, and a fresh link leaves no answer under terms it was not given for.
- A message from the organizer that only gives terms changes their own open meeting, as one used to fill their own pending start; the calling-message rule otherwise stands.
- A start from before this change is replaced by any member's call, not only its caller's: no start holds anything anyone answered, and it would otherwise hold the room for up to a week.

## Risks / Trade-offs

- **Anyone can open a meeting with no host (§12).** Any member's call opens one, and nobody vets its terms or its answers. Mitigation: only the organizer's user ID closes, changes, cancels or confirms it, a caller holds at most three, a room one, it books no one's calendar and sends no invitation, and its answers are shown to nobody but as counts. The organizer can still be absent when the time is to be confirmed; then the meeting lapses with its range and is deleted 30 days later.
- **Counts swayed by painted answers (§12).** With no host reading names, nobody sees that a painted name is a joke. Mitigation: painted answers never close a meeting, are capped at its number of people and at 60 a day per network for one organizer, and the room sees only "of the done" counts.
- **A wrong claim.** The claim link sits in the room, and the first sign-in on it becomes the host (§3a, Trust). Mitigation: the line is addressed to the caller and the page says so, the link is single use and lives 24 hours, the room is told the claiming account's name and every member sees the host's name before answering, the caller's `취소` ends the meeting and the claim, and nothing opens the caller's later meetings on the claimer's account until the caller sends `맞아`. A persistent claimer in the room is not covered.
- **The room waits for a new host's setup.** A caller with no account signs in, links a messenger and sets up before anyone can answer. Mitigation: setup takes about two minutes in the chat, the claim page says the meeting starts when it is done, and the start lapses after seven days rather than holding the room.
- **The host's own hours decide the options.** A host whose confirmed hours are weekdays only gets no weekend options, whatever the room asked for; a new host with a sparse calendar starts from the onboarding's weekday starter hours unless they change them. This is `group-scheduling`'s behavior for every host.
- **Confirmation in the room.** A booking follows a group message, believed because of the relay's sender ID. Mitigation: only the organizer's hashed user ID confirms, the command is fixed and runs before the model, `group-scheduling` rechecks the host's calendars, and a forged ID needs the same relay secret a forged 1:1 approval would (proposal Q1, accepted).
- **A model in the room.** The model reads calls and their context and can be asked anything, and earlier messages can carry instructions. Mitigation: its context holds only the room projection, it has no tool that claims, closes, books, cancels or reads private data, those are fixed commands or the service's own lines, the start is checked against the calling message alone, and tools act only for the sender.
- **Counts reveal a little.** "5명 중 4명 가능" tells the room that someone cannot make a time. Mitigation: no names and no reasons, no counts below three done participants, and the host alone sees who.
- **Two places for one decision.** The meeting can be confirmed in the room or in the host's chat. Mitigation: one booking per meeting, and a second confirmation books nothing.
- **Anyone can open a meeting.** Mitigation: only the caller's user ID confirms, closes or cancels in the room, each caller has at most three live starts and meetings, an unclaimed start lapses in a day, every meeting is a signed-in host's, and the group conversation's own limits apply.
- **Painted answers have no sign-in.** Anyone with the link can add a painted name, and a fake answer can sway the counts. Mitigation: painted answers never close a meeting on their own, one device holds one answer, the link is posted only in the room, the organizer or host closes and books, the host's notice lists names, and the room's counts are always "of the done". Clearing cookies or using several devices still adds answers; the host sees the done count against the room's size.
- **A shorter flow than `group-scheduling`'s.** Leaving out its one question means no usual place or travel mode for room meetings, so travel is checked only between known events. The user's when2meet bar outweighs it.
- **Posting and leaving through the screen.** Leaving cannot be undone, and an untitled group is found by its members' names. Mitigation: the room check acts only in the window that shows the message being answered, and the Mac change checks the database after every send and leave.
- **One Mac for every group.** A locked, asleep or signed-out Mac delays every post. Mitigation: posts wait in the outbox, and the Mac change's heartbeat reports a locked Mac.
- **Everything the KakaoTalk change risks.** The terms-of-service risk, the single relay Mac and app updates all apply, and a suspended account fails every room at once.

## Open Questions

None. The owner's answers of 2026-11-30 settled Q1 to Q3, and the choices they left open are marked **proposed** in the [proposal](proposal.md#recorded-outcomes). The draft's two other questions are settled the same way: a room of the caller and the account alone is asked for the number of people (§3), and a member who wants their own KakaoTalk linked does it by `host-kakaotalk-channel`'s friend-add and code, which no room meeting needs.

**Follow-ups from the review of tasks 2.1 to 2.3, recorded and not built.**

- The user ID hash (`kakaotalkUserHash`) uses the repository's sender derivation with a `kakaotalk-user:` prefix on the value. A derivation label of its own would keep it apart by key rather than by value.
- The migration adds a unique key to `imessage_bindings` and checks to `requests`, which lock live tables while they build; a `lock_timeout` for migrations would make a busy deploy fail fast instead of queueing writes.
- `senderUserId` is not part of a 1:1 event's payload hash, so a second event with the same ID and another user ID counts as a duplicate, and the first event's hash stays on the receipt.
- `kakaotalk_identities` and `kakaotalk_room_meetings` have no full index on `host_account_id` (only the partial ones their reads use), so deleting a host account scans them for its cascade.

**Trust limits of the claim (task 2.4), recorded and not closed.**

- The claim link is a bearer credential in the room for 24 hours: any member, or anyone it reaches, who signs in first becomes the host (§3a, Trust).
- The token passes through `/auth/sign-in?return=claim&token=…` and the callback's redirect to `/g/claim/<token>`, so it can appear in the host's request logs, as the connect link's token does.
- The caller's KakaoTalk name and the claim token are sealed under the same context, as 2.1's schema names it, so one could be swapped for the other by someone who can write the row.
- The caller's `맞아` checks that no account holds the caller's user ID and then records it; a link of the same ID recorded between the two keeps the ID, and the claiming account loses its earlier claimed identity with nothing in its place.
- Since task 2.6 a host can remove a claimed identity in Connected apps, but nothing tells them it is there: a host who never opens Connected apps keeps it until the caller cancels in the room, a link of the same user ID replaces it, or the account claims another member.
- A CHECK on `kakaotalk_room_meetings` that a row with a host and a claim hash is claimed (`claim_hash IS NULL OR host_account_id IS NULL OR claimed_at IS NOT NULL`) would hold the rule the claim now checks in code; it needs a migration, so it is left for the next schema change.

**Follow-ups from the security review of task 2.5, recorded and not built.**

- A room meeting is told apart by its `kakaotalk_room_meetings` row, which retention deletes 30 days after the binding ends. A meeting still collecting then would fall back to `group-scheduling`'s link. Tasks 3.1 and 4.2 end a binding only at a cancel, a booking or a lapse, when the meeting no longer collects, so this cannot happen now; a flag on `group_meetings` would keep it for good, and needs a migration.
- A meeting answered mostly by painting never closes on its own, since painted answers take no place; the organizer's `마감` or the host closes it. Task 4.1 tells the room when everyone has answered, and task 3.1 adds the close command.

**Follow-ups from tasks 3.1 to 4.2, recorded and not built.**

- The CHECK of the trust limits above (an unclaimed start has no host) still needs a migration. A recognized host's waiting start has a host and no claim hash, so the CHECK holds for it, and the claim treats a start with a host as closed.
- The meeting's page shows no options after the close and no confirmation after the booking (§4).
- A call's facts sit among the group's 30 newest context rows; a room that writes 30 messages while one turn runs drops them, and that start is refused as unread.
- The privacy policy now says what room meetings keep (the call's facts while its turn runs, the organizer by the hash of their KakaoTalk user ID, the identity a caller confirms), and since task 5.2 what the room is told and what a painted answer keeps; it says the feature is built and not turned on.
- If the organizer leaves the room or KakaoTalk, only the host can close or choose, from their own chat; a host with no linked conversation then has no way to, until they link one.

**Follow-ups from task 5.1, recorded and not built.**

- The helper's reading of a chat window and its input field wait for a recording on the Mac mini (§10, as built; the relay README's checklist). Until then the room check is off there, and a `/kickout` in a group the name rule cannot address leaves nothing and tells the host.
- A member of another room with the same label who copies the room's whole run (the answered message, the two before it and everything after it, under members of the same names) makes both windows match, so nothing is posted or left there: the room check fails closed, and that member can keep a room's lines from going out. A room whose own window does not show its newest messages while a copy does would be posted in or left wrongly; the landing check (`wrong_room`) and the leave's database check would catch it after the fact, and a leave cannot be undone. Checklist item 2 (where an opened window starts) is what keeps the room's own window current.
- The options posted by the close job and by the organizer's `더` answer no message (one helper serves the host's chat too), so they are checked by the room's three newest messages, not by the `마감` or `더`.


**Directive for archiving.** `kakaotalk-group-conversations` and `host-kakaotalk-mac-relay` are open changes, so their requirements are not in the main specs and this change carries no deltas for them. Whichever of the three is archived last writes the deltas that remove the conflicts listed in the proposal (tools and commands in the group conversation, open chats, user ID hashes, member counts, `/kickout` and the room check).
