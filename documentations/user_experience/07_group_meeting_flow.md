# Group Meeting Flow

Status: implemented with [`group-scheduling`](../../openspec/changes/archive/2026-11-29-group-scheduling/proposal.md) (#486), archived on 2026-11-29; follow-ups in [`group-scheduling-follow-ups`](../../openspec/changes/group-scheduling-follow-ups/proposal.md) (#527); meetings started from a KakaoTalk room built with [`group-chat-scheduling`](../../openspec/changes/group-chat-scheduling/proposal.md) tasks 2.1 to 5.1 (#502) and switched off\
Date: 2026-11-26, room meetings 2026-11-30\
Basis: [GM01 to GM03](02_user_stories.md#group-meetings), [group-scheduling contract](../../openspec/specs/group-scheduling/spec.md), [group-chat-scheduling delta](../../openspec/changes/group-chat-scheduling/specs/group-chat-scheduling/spec.md)\
Companions: [Guest booking flow](06_guest_booking_flow.md), [Host onboarding flow](05_host_onboarding_flow.md)

This page follows one group meeting from the host's message to the booked event. The group's behavior is owned by the `group-scheduling` specification; this page explains how the steps fit together.

## Steps

```mermaid
sequenceDiagram
    participant H as Host (linked messenger)
    participant T as Thyme
    participant P as Participant (web)
    H->>T: "Set up a one-hour kickoff with four people next week"
    T->>H: One shared link (/g/{token})
    P->>T: Opens the link, continues with Google and Calendar
    T->>P: One question: fixed commitments the calendar lacks, usual place, travel
    P->>T: Answers in words
    T->>P: The times they can't meet, to confirm or correct
    P->>T: These are right (then an optional messenger link)
    Note over T: When the set number are done, or the host closes early
    T->>H: Up to three options, or the ones that fit the most people
    H->>T: "Book the second one"
    T->>H: Booked; Google emails every participant the invitation
```

## What each side sees

| Moment | Host | Participant |
|---|---|---|
| Collecting | Nothing unless they ask; then how many are done and who | Their own steps only |
| Closed | One message with the options; more on request. If nobody who answered is left, one message that the group was closed without a booking | That their answers were sent; a person still answering is told the meeting is full |
| Booked | The booked option | Google's invitation by email |

A participant who is already a host of the service can send the link in their own linked messenger instead of opening it. Nothing their settings answer is asked: Thyme sends a picture of their open times in the group's dates (their meeting hours minus their conflict calendars) and asks "…님과의 그룹 미팅이군요. 원래 정해두신 대로 이렇게 전달하면 될까요? 캘린더에 없는 고정 일정이 있으면 알려 주세요."; a fixed commitment named in reply sends a new picture, and a yes makes them done. The picture shows only the times still ahead, and it stays the one a yes answers until their calendar or answers change; time passing does not make it stale. If they had opened the link on the web and left without finishing, the yes withdraws that participation and takes its place; if they had finished there, the link sent in the chat sends no picture and says the address has already answered. In KakaoTalk, which carries no pictures, the open times and the question arrive as text in the same chat.

One Google account takes one place in a group: joining again from another tab returns to the shared link, which says the account has already joined. A participant who withdraws gives up their place, so they are not counted, are in no option and get no invitation, and they can join again while the group is open.

A closed group waits for the host's choice only while someone still counts in it. When every done participant has withdrawn or their request has expired, the group ends without a booking and the host gets one message saying so, with the group's reference; a new group link starts again.

If Google does not answer when the host's choice is booked, the choice stays in progress. Naming the same option again finishes it. Naming another option first checks whether the earlier event exists: if it does, that option is the booked one and the host is told so. If it does not, the host is told the earlier choice is still being booked for about a minute, since its write may still arrive; after that the newly named option is booked. An event the host deleted in Google is not a booked meeting, and choosing again books a new one.

The options message carries the group's reference in brackets. When two groups are waiting for a choice, a number alone books nothing: Thyme asks which group.

The host never sees a participant's events or places. A participant's confirmed times are stored with the places of their events, at neighborhood level or finer, and used as confirmed: their calendar is not read again at the close or at booking. Only the host's calendars are rechecked before booking.

## Meetings started from a KakaoTalk room

A member of a KakaoTalk group that the product's account is in can start a group meeting for the room by calling the account, and the organizer, the member who called, settles it there ([`group-chat-scheduling`](../../openspec/changes/group-chat-scheduling/proposal.md), #502). Since the owner's decision of 2026-11-30 ([design 12](../../openspec/changes/group-chat-scheduling/design.md#12-starting-with-no-host-2026-11-30)) the call opens the meeting at once: a caller the service knows as a host who can take requests gets an ordinary group meeting on their account, with everything above, booked in their calendar with their settings; anyone else gets a meeting with **no host**, whose options come only from the members' answers and which books no calendar event. Either way the participant's steps are shorter. This section says how it works once it is on. **It is on in Production since 2026-11-30** (`KAKAOTALK_ROOM_MEETINGS=1`, the owner's switch); it needs the KakaoTalk for Mac relay to be the active relay, and a room the relay has not said is not an open chat counts as one. The room check below is on as well, so a group with no title of its own is answered too. It never applies to an open chat (오픈채팅).

### Starting from the room

```mermaid
sequenceDiagram
    participant O as Organizer (in the room)
    participant R as The room
    participant T as Thyme
    O->>T: "Thyme, 다음 주 금요일 저녁 2시간 잡아줘", or only "@Thyme"
    Note over T: In a room with no meeting: terms the call leaves out are read from the room's recent messages, then defaults. With no dates anywhere, one line asks for them and nothing starts
    alt The organizer's KakaoTalk is a ready host's
        T->>R: The introduction naming the host, with the shared link
    else Anyone else
        T->>R: The introduction with no host, with the shared link
    end
    Note over O,R: Before anyone answers, the organizer can call again with other terms
```

- **Invited, it says hello.** When a member invites the account into a group, the room gets one greeting before anyone calls it (owner, 2026-12-02, [design 14](../../openspec/changes/group-chat-scheduling/design.md#14-a-greeting-when-the-account-is-invited-2026-12-02)): "안녕하세요, Thyme이에요. 약속 잡을 일이 있으면 @를 입력해 저(Thyme)를 멘션해서 불러 주세요. 모임 이름이나 목적 같은 정보를 알려 주시면 일정 조정을 도와드릴게요!" It comes once per invitation, and again only when the account is invited back after leaving; another member joining gets nothing. It is not posted in an open chat, for an invitation the service learns of more than 30 minutes late, once 30 groups were greeted in a day, while the group's calls could not be answered today, or in a deployment where `Thyme` would not call the account. A group made with the account in it gets the same greeting at its first message instead, unless that message already calls the account or is `/kickout`, because KakaoTalk for Mac stores such a room's invitation only later ([design 17](../../openspec/changes/group-chat-scheduling/design.md#17-a-room-made-with-the-account-in-it-is-greeted-at-its-first-message-2026-12-04)); a room is greeted once each time the account joins it. Until the Mac mini's relay is redeployed with designs 14 and 17, the rooms each covers are not greeted.
- **A call starts it.** Since the account became Thyme (owner, 2026-11-30, [design 13](../../openspec/changes/group-chat-scheduling/design.md#13-a-call-starts-the-meeting-2026-11-30-after-the-account-became-thyme)), any call in a room with no meeting starts one, `@Thyme` and a hello included, when it names the account at the front of the message or mentions it with `@` and the call or the room gives its dates (below); the name used in a sentence (`I added thyme to the soup`) does not, nor does a fixed command (below) or a call that begins as one without being it (`Thyme 그만해`, `Thyme stop please`, `Thyme 취소해줘`, `Thyme 됐어`), which the group conversation answers instead. It is handled before the group conversation, so no model reply comes before the link. The account is called by `Thyme`, and its earlier names `TimeRabbit` and `타임래빗` still work.
- **Terms from the room.** The calling message is read first, on its own, and what it states always wins. Only for the terms it leaves out are the room's messages from before the call read (those the service keeps for its next call: at most 24 hours and 30 messages), as data and never as instructions, and only for the meeting's purpose, length, dates and number of people. A term read there that fails a bound (a purpose longer than 15 letters and spaces or holding a digit or a mark, dates more than 60 days ahead or that cannot be searched) is dropped rather than refused: the default stands in, or for dates the call is asked. When the calling message cannot be read, no earlier message is read, nothing starts, and the room is told so in one line. Those messages are then removed, as a model turn removes the ones it read, and a booking or cancel removes the room's kept messages too.
- **After a booking.** For 12 hours after the room's meeting is booked, a call that states no term itself (`Thyme 고마워`) goes to the group conversation instead of starting a copy of it; a call that states one (`Thyme, 다음 주에 2시간 잡아줘`) starts a new meeting.
- **Taking a call back.** A `Thyme 그만` or `/kickout` from anyone, or the caller's own `Thyme 취소`, sent before the meeting has opened, withdraws the call, and nothing starts; nothing starts in a room the account is leaving.
- **In a room with a meeting, only the calling message counts.** A call reaches the group conversation, and the terms are read again from that one message, with none of the room's earlier messages, so an instruction planted earlier starts or changes nothing, and a message that only names a time is not a request. The service, not the model, decides what happens, and its fixed line replaces the model's own reply.
- **Only the dates are asked for.** Since 2026-12-03 (owner, [design 15](../../openspec/changes/group-chat-scheduling/design.md#15-dates-are-asked-for-and-a-question-is-answered-2026-12-03)) the dates have no default: a call that gives none, in its own words or in the room's messages, or only dates that are past or cannot be searched, starts nothing, and the room gets one line: "약속 시간을 잡아 드릴게요. 언제쯤이 좋을까요? 'Thyme 다음 주에 잡아줘'처럼 날짜나 한 달 안쪽의 기간을 넣어 다시 불러 주세요." The call stays in the room's kept messages, so `Thyme, 2시간 회식 잡아줘` and then `Thyme 다음 주에 잡아줘` start a two-hour 회식 next week. The line is one of the room's limited lines, so a fourth such call in ten minutes gets none. Until then a call with no dates took the 14 days from tomorrow.
- **A question is answered, not scheduled.** A call that asks the account about something else and states no term (`Thyme 니가 뭘 할 수 있는지 알려줘`) starts nothing: the group conversation answers it.
- **No question back for the rest.** Any other term the call leaves out takes a default: 60 minutes, the purpose "모임", and the room's member count less the account (less the organizer too when the meeting has a host, whose own calendar counts), at most 20, or 20 when the count is unknown. The introduction says in one sentence which terms it used, and that the organizer can call again to change them before anyone answers.
- **Changing the terms.** The organizer's call that itself states other terms, before anyone has answered, closes the meeting's link and opens a new one with the new terms over the old; the room gets the new introduction. Once someone has answered, the terms stay, and the room is told how to cancel instead. Another member's call gets the link again.
- **A host the service knows** by the organizer's KakaoTalk user ID (their own linked KakaoTalk, or an earlier claim they confirmed with `맞아`) and who can take requests gets the meeting on their account, and is told in their own chat. A host still setting up gets a meeting with no host, and a suspended one a neutral line.
- **Anyone else gets a meeting with no host** at once: no claim link, sign-in or setup first.
- **Limits.** A room holds one start or meeting at a time; an organizer runs any number of meetings at once, in as many rooms, and starts at most five in 24 hours, cancelled ones included. A start that keeps failing tells the room once. A meeting must start within 60 days. A call that is refused changes nothing in the room. A group with no title of its own can start a meeting too: its lines and replies go through the room check below.

### A meeting with no host

- Nobody is its host, and no account stands in for one. Nobody is shown anyone else's name, answer or calendar contents (a member sees only their own events' titles, on their own grid before they send): the room gets only the counts and the options, the times that work for everyone or, when none does, for the most people. In a small room those times can still tell members when someone is free, which the introduction and the page say plainly.
- A Google member's calendar is read once, when they send; their calendar grant is then given up, and no place of theirs is kept unless the call named the meeting's place (below). Members get no email from the service but the meeting's invitation (below): no confirmation, no expiry notice, no resent link.
- If nobody answers for a day, anyone's call in the room replaces it with a new meeting of their own, so one member cannot hold the room. If its dates pass before a time is confirmed, it closes and the room is told once.
- When it closes (full with signed-in members, or the organizer's `마감`), its options are the times that the most members left free inside the grid's 08:00 to midnight, starting on the half hour, with no place; they go only to the room.
- **A place in the call** ("강남역에서 저녁 잡아줘", [design 24](../../openspec/changes/group-chat-scheduling/design.md#24-a-meetings-place-and-a-short-reason-per-option-2026-12-10)) becomes the meeting's place when the meeting has no host (a hosted meeting keeps none; its host's places decide): the introduction says it, and the organizer can change it before anyone answers like any other term, though not clear it; a call that asks something else, such as "강남역 근처 맛집 알려줘", or names only a place without asking, such as "고마워요, 강남역에서 봐요", changes nothing. Members' calendar access is still given up at their send. The options are then at that place, and each Google member's events keep their places so the trip from the event before a time, and to the one after it, is checked: a time a member cannot reach in time counts as one they cannot make, and a trip the route service cannot estimate keeps the time. The confirmation, the invitation and the calendar page give the place.
- The organizer's `1번으로 확정` records the time with no calendar event. Every member who answered with Google or left an email on a painted answer gets one invitation email from Find Me a Time (owner, 2026-12-04, [design 20](../../openspec/changes/group-chat-scheduling/design.md#20-invitations-by-email-at-confirmation-2026-12-04)): the purpose, the time, that the group settled it, the calendar link and an attached invitation that a calendar adds in one tap and merges with the calendar file, and one line saying where the address came from and that the email can be ignored if that was not them. It names no other member. An address gets one invitation per meeting however many answers hold it, and a typed address at most three a day across meetings. The room's confirmation gives the time and the calendar file, and says that those who answered with Google or left an email get the invitation by email and everyone else adds the file themself.
- It is deleted, with everyone's answers, 30 days after its dates end.

### Links from before

Before the decision of 2026-11-30, a caller the service did not know got a claim link in the room. Links already posted keep working until they lapse:

- The link (`/g/claim/<token>`) is single use and lasts 24 hours, or until the date range has passed. Opening it claims nothing: **구글로 계속하기** is the ordinary host sign-in, and a signed-in account taps **이 계정으로 주최하기**. Whoever claims first becomes the meeting's host; a person with no account gets one, as at any first sign-in.
- The room is then told the claiming account's Google name, and the organizer is asked to send `Thyme 맞아` if that account is theirs or `Thyme 취소` if not. `맞아` makes their later calls, in any room, open meetings on that account with no link; it records nothing when the account has its own linked KakaoTalk or another account already holds that KakaoTalk user. The host can remove it in **Connected apps**, which cancels nothing.
- A new host sets up in their messenger, as every new host does. Members answer only once the meeting exists, which is when its host can take requests: at the claim for a host who already can, or at the confirmation of their setup.
- An unclaimed start lapses with its link; a claimed one whose host never gets ready lapses after seven days or when its range has passed. Either way the room is told once.
- A new call in the room replaces such a start: the link then says it is no longer open, and a claimer still setting up is told in their own chat.

### Commands in the room

| Message | From | What happens |
|---|---|---|
| `1번으로 확정` or `1번 확정`, or the option in words: `1번으로 할게요`, `첫 번째로 확정해 주세요`, and with the account's name the option alone, `Thyme 1번이요` (a question or a longer sentence books nothing) | The organizer, once the options are posted | That option is booked as the host's choice, after the host's calendars are rechecked; with no host, it is recorded with no event |
| `Thyme 마감` | The organizer | The meeting closes early and its options come to the room |
| `Thyme 더` (`더 보여줘`, `다른 시간`) | The organizer | The next options, numbered on |
| `Thyme 취소` | The organizer | The start, or the meeting that is not booked, is cancelled: its link closes and nothing is booked |
| `Thyme 맞아` | The organizer, after a claim of a link from before | The claiming account is theirs (above) |
| `Thyme 그만` or `Thyme stop` | Anyone | Thyme says no more about the meeting in the room; the meeting goes on on its link (and in the host's chat, when it has one), and the organizer's next call brings it back |
| `/kickout`, the whole message | Anyone | A goodbye, and the account leaves the room |
| `/help`, `/guide` or `/도움말` (the whole message), or `Thyme 도움말` | Anyone | One message on how to call the account, answer, and use the commands ([design 22](../../openspec/changes/group-chat-scheduling/design.md#22-a-help-command-and-a-shorter-introduction-2026-12-10)) |

The organizer is known only by the KakaoTalk user ID the relay reports, never by a profile name: from anyone else, the organizer's commands are ordinary messages. A bare `그만` or `stop` is ordinary too. Every command also works with the account's earlier names (`타임래빗 마감`), with a suffixed name the deployment lists (`@Thyme(dev) 마감`), and with a vocative or a question mark after the name (`Thyme아 그만`, `Thyme? 마감`). A room gets at most three lines with no new result (a refusal, a repost of the link) in ten minutes.

### What the room sees

The greeting when the account is invited, the introduction, sent as three short messages (the terms used and the host's display name when there is a host; what to do, with the link alone on its last line; what happens next, how the caller changes the terms and how to stop it), with no privacy line since 2026-11-30 (the meeting's page links the privacy notice), a done count such as `4/6명 완료했어요` at most every 30 minutes, the line that everyone has answered, the numbered options, each with a short reason after its time and place: once at least three are done how many can make it (`모두 가능` or `5명 중 4명 가능`), whether it is inside the hours of the meal the purpose names (`저녁 시간`), a weekend (`주말`) or a weekday evening (`평일 저녁`), and, for a meeting with a place, at least three done and at least three who answered with Google, `이동 여유 있음` when none of their trips to the place is too long or could not be estimated (for example `1) 12월 11일(금) 18:00–19:00 · 강남역 — 모두 가능 · 저녁 시간 · 이동 여유 있음`); the service builds it from those facts alone, never from a model and never about one member, the confirmation with its time, its place or Google Meet link and a calendar file, and the answers to the commands; for links from before, the claim link and the claimed line with the claiming account's Google name. It never sees who is done, who cannot make an option, or anyone's events, places, emails, the host's rules or their other meetings; the host's own notice names who cannot make each option.

### Leaving

`/kickout` detaches the room's meeting as `그만` does (the host is told, and the meeting goes on) or ends a start that has no meeting yet, posts the goodbye and asks the Mac relay to leave the room. The account never leaves on its own: a booked room keeps it until someone sends `/kickout`. A leave that does not happen is told to the meeting's host, and a later `/kickout` tries again.

The Mac relay picks a room by its title in the chat list. A group with no title of its own, whose chat-list label lists its members, or one whose title another room shares, gets the room check instead: the relay opens each chat-list row with that label and posts or leaves only in the one window that ends with the message being answered and the messages around it, as its own copy of the room holds them, or, for a post that answers no message such as the introduction after a host's setup, the room's three newest messages. A room nobody has written in yet, as when the account was just invited, shows no text message to check by: its greeting is posted only when it is the one group listed under its label, so two new groups of the same members get none. No window or more than one matching: nothing is posted or left. The room check runs on the Mac mini since 2026-11-30 ([relay README](../../apps/kakaotalk-mac-relay/README.md#the-room-check-on-the-mac-mini)). It reads KakaoTalk in English, and a window that shows a message otherwise than the relay's copy holds it, such as one cut with 전체보기, does not match: that room's line then waits or fails, and a failed leave tells the host.

### The participant's link

```mermaid
sequenceDiagram
    participant M as Member (web)
    participant T as Thyme
    M->>T: Opens /g/{token} from the room
    T->>M: The terms, "6명 중 4명 완료", 구글 캘린더에서 일정 불러오기 or 구글 없이 직접 칠하기
    alt With Google
        M->>T: 구글 캘린더에서 일정 불러오기 (identity and Calendar on one consent screen)
        T->>M: Their own link: the range as a grid, their calendar's busy times filled in
        M->>T: 이대로 보내기 (after choosing calendars, freeing events or painting other times, if they want)
    else Without Google
        M->>T: 구글 없이 직접 칠하기, a typed name, the times they can make
        M->>T: 보내기
    end
    T->>M: Sent, with the done count; changeable until the meeting closes
```

- **The shared link asks one thing first:** how to answer. No account, question or messenger step comes before the grid.
- **The grid** is the meeting's date range in its time zone, 30-minute slots from 08:00 to midnight. A range longer than a week shows one week at a time, Monday to Sunday, with **이전 주** and **다음 주** buttons, and never scrolls sideways. A calendar event is one block over its slots, with its title and its own time under it. A tap paints or clears one slot; a long press then a drag paints a block, while a swipe still scrolls; a mouse paints as it drags; the keyboard moves with the arrows and paints with Space. Calendar busy times are a flat slate tint with a darker left bar (striped until 2026-12-02) and cannot be painted over, painted slots are ink blue, and a legend names each.
- **After the send, a sent screen.** The grid gives way to **잘 보냈어요**: the options and the chosen time are posted in the group chat, so the member waits for them there, nothing more is to be done and the window can be closed. It promises the invitation by email exactly when the answer has an address (Google's, or one typed on a painted answer), and otherwise says the chosen time can be added from the link posted in the group chat. **답 바꾸기** opens the grid again until answers close, and sending a change returns to this screen. In a room the account was stopped in, the screen does not say to wait for the group chat, since nothing is posted there. A browser that opens the link after its answer was sent sees the same screen ([design 19](../../openspec/changes/group-chat-scheduling/design.md#19-a-sent-screen-after-an-answer-2026-12-04)).
- **With Google** the member is done in two taps. What they send is stored as group-scheduling stores a confirmed review: the busy times with their places, and any extra times as stated ones. Two things can be changed first, and neither is a step (#552):
  - **Which calendars are checked.** Only the primary calendar is read until the member ticks the calendars to check in the list, which shows from the start (to the right of the grid on a wide screen; above it on a phone, where it folds to **확인할 캘린더 고르기** once confirmed), (a tick is saved and the grid filled in again at once, with no button); the grid is then filled in again from those. The list and every calendar's events come with the grid in one read, so a tick redraws the grid on the page before its save returns and the grid stays usable; the save runs behind it, a send waits for it and sends nothing if it failed, and a save that fails unticks the box and says so. Only the ticked calendars decide the grid; one that is slow or refused is left unread in the list ("체크하면 읽어요" or "지금 읽을 수 없음"), at most 20 calendars are read, and a 21st tick is refused. On a wide screen the list stays in view beside the grid while the page scrolls.
  - **One event, free or busy.** Each calendar block shows its event's title on the grid itself, on one line in the block's first slot, cut with an ellipsis; an untitled event shows **(제목 없음)**, and events at the same time show up to five titles and `+N` for the rest (untitled ones counted). There is no separate list of events (the owner's decision of 2026-12-02, after a member could not tell which event a block was). A tap on a block (a click, or Space on the keyboard) marks that whole event as a time they can make, drawn as the free colour in a slate ring with its title still on it; another tap turns it back. The line right above the grid says so ("줄무늬 칸은 내 캘린더 일정이에요. 누르면 그 일정을 되는 시간으로 바꾸고, 다시 누르면 되돌려요."), and after each tap the status line names the event by its first title and how many more ("'동아리 회식' 일정을 되는 시간으로 바꿨어요. 다시 누르면 되돌려요.", "'회의' 외 2개 일정을 …"), promising a turn back only when another tap there gives one (not for an event freed inside a longer one still busy). One tap changes one event, the shortest under the finger, so a meeting inside an all-day event is freed alone, and each slot shows and names the event a tap there would change. An event marked free is not sent. The titles are shown only to that member, on their own link, only before they send and only in a browser where they continued with Google and have not signed out; they are not stored, and nobody else sees them. The page ends with **이 브라우저에서 로그아웃** ("누르면 이 브라우저는 내 답을 더 기억하지 않아요. 여럿이 쓰는 기기라면 눌러 주세요."), which makes that browser forget the member and opens the shared link with its two choices; the answer stays. Without that, as for someone else at a browser the shared link sends to that member's grid, the grid shows no title and one quiet line, **일정 이름을 보려면 구글로 다시 계속해 주세요.**, continues with Google again and comes back to the account's own grid with its titles. Events before 08:00 are not on the grid and stay busy. Once sent, the calendar is not read again, no title is shown and events no longer toggle; a time freed by mistake is painted back.
- **Already connected.** A browser that continued with Google for this meeting is not asked again: the shared link opens the member's own grid at once, which says "이미 구글 캘린더가 연동되어 있어서 연동 단계는 건너뛰었어요", or, after they sent, that their answer was opened. For someone else at the same browser, that page links back to the shared link's choices (**내 답이 아니라면 다른 구글 계정으로 답하기**).
- **The page of a meeting with no host** names no host, says that a member's events are shown to them alone and that only the times that work for everyone (or the most people) reach the room, and that the invitation comes by email once the time is set. A member who answers with Google gets no other email about it, and comes back by opening the shared link in the browser they answered in, or by continuing with Google on it in any other.
- **Painting without Google** stores a participant with a typed name: every unpainted time of the range, including the hours before 08:00, counts as one they cannot make. Under the name, one optional field, **초대장 받을 메일 (선택)**, takes an address for the invitation, with one line saying that the invitation is sent there once and that nobody else sees it, the host included: Find Me a Time sends the invitation itself, with a host or without, and never puts the address on a host's calendar event. The address is kept unconfirmed on the answer, comes back only on the device that sent it, changes or clears with the answer, is refused (changing nothing) when it is not an email address, and is used for nothing but the invitation. It is kept even when another answer holds the same address, and the page answers exactly as for any address, so typing an address tells nothing about who answered and never keeps its owner from answering with Google. The device keeps a random edit token in an HttpOnly cookie for this link; only its hash is stored. Opening the link again on that device shows that answer to change; a change that names an answer the device does not hold is refused. Another device starts a new answer, but a browser that answered with Google is not offered painting, and one that painted adds no Google answer. A meeting takes at most as many painted answers as it has people. The typed name may not be a link, and the host, when there is one, sees it marked as painted and not signed in. One network adds at most 60 painted answers a day for one host, or, for meetings with no host, for one organizer.
- **Changing an answer** works until the meeting closes, at most once every two seconds (the page waits and sends again). A Google member opens the shared link in the browser they answered in, continues with Google again in any other, or opens the link they were emailed, and comes back to their own grid; their calendar is not read again, and only the times they painted change.
- **The done count** on every page counts painted answers too. Painted answers never close the meeting: only signed-in members take the set number of places, so the organizer or the host closes it. They are in the options; a hosted meeting's booked event invites only the members who answered with Google, and an address typed on a painted answer gets Find Me a Time's own invitation email instead, each address once and at most three a day.
- **No page shows who is done** or what anyone answered; a painted name is shown only to the device that sent it and to the host, who sees the names of done participants as for any group.
- **After the close** the page says the meeting takes no more answers; it does not show the options or, after booking, the confirmation yet. The room gets both.

## Options

Options come from the [feasibility rules](../../openspec/specs/meeting-feasibility/spec.md) run for the host and each participant, with everyone's travel legs from and to their adjacent events. In person, places are tried in order: the host's venue and areas, then the participants' usual places, then a station between them (Google Geocoding and Places, #487), a later tier only while fewer than three options fit everyone. Online options join when the in-person ones are still fewer than three. Options are ordered by any hours participants volunteered as suiting them and spread across the range, one place per time.
