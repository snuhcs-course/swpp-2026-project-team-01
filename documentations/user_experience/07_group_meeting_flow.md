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

A member of a KakaoTalk group that the product's account is in can start a group meeting for the room by calling the account, and the organizer, the member who called, settles it there ([`group-chat-scheduling`](../../openspec/changes/group-chat-scheduling/proposal.md), #502). Every room meeting is an ordinary group meeting of one host account, with everything above, booked in that host's calendar with that host's settings; only the participant's steps are shorter. This section says how it works once it is on. **It is built and switched off:** the service runs none of it unless `KAKAOTALK_ROOM_MEETINGS=1`, which no environment sets; it needs the KakaoTalk for Mac relay to be the active relay, and the Mac mini's relay build does not yet say which rooms are open chats, so until it is redeployed every room counts as one and nothing starts. It never applies to an open chat (오픈채팅).

### Starting from the room

```mermaid
sequenceDiagram
    participant O as Organizer (in the room)
    participant R as The room
    participant T as Thyme
    participant C as Whoever claims (web)
    O->>T: "타임래빗, 다음 주 금요일 저녁 2시간 잡아줘"
    alt The organizer's KakaoTalk is known as a host's
        T->>R: The introduction with the shared link
    else Not known
        T->>R: A claim link addressed to the organizer
        C->>T: Opens it and signs in with Google
        T->>R: "주최자가 정해졌어요(구글 계정 이름: …)", and 맞아 or 취소 to send
        O->>T: "타임래빗 맞아" (or "타임래빗 취소")
        Note over C,T: A new host sets up in their messenger
        T->>R: The introduction, once the host's setup is confirmed
    end
```

- **Only the calling message counts.** The terms are read again from that one message, with none of the room's earlier messages, so an instruction planted earlier starts nothing, and a message that only names a time is not a request. The service, not the model, decides what happens, and its fixed line replaces the model's own reply.
- **The terms.** The purpose defaults to the room's title, the number of people to the room's member count less the account and the organizer. A missing length, date range or number is asked for once; only the organizer's next call fills it, within an hour.
- **A host the service knows** by the organizer's KakaoTalk user ID (their own linked KakaoTalk, or an earlier claim they confirmed with `맞아`) gets the meeting at once, and the room gets the introduction; a host still setting up gets it when their setup is confirmed, and a suspended one a neutral line.
- **Anyone else gets a claim link** in the room, addressed to them by their KakaoTalk name.
- **Limits.** A room holds one start or meeting at a time; an organizer runs at most three. A group with no title of its own can start a meeting too: its lines and replies go through the room check below.

### The claim

- The link (`/g/claim/<token>`) is single use and lasts 24 hours, or until the date range has passed. Opening it claims nothing: **구글로 계속하기** is the ordinary host sign-in, and a signed-in account taps **이 계정으로 주최하기**. Whoever claims first becomes the meeting's host; a person with no account gets one, as at any first sign-in.
- The room is then told the claiming account's Google name, and the organizer is asked to send `타임래빗 맞아` if that account is theirs or `타임래빗 취소` if not. `맞아` makes their later calls, in any room, open meetings on that account with no link; it records nothing when the account has its own linked KakaoTalk or another account already holds that KakaoTalk user. The host can remove it in **Connected apps**, which cancels nothing.
- A new host sets up in their messenger, as every new host does. Members answer only once the meeting exists, which is when its host can take requests: at the claim for a host who already can, or at the confirmation of their setup.
- An unclaimed start lapses with its link; a claimed one whose host never gets ready lapses after seven days or when its range has passed. Either way the room is told once.

### Commands in the room

| Message | From | What happens |
|---|---|---|
| `1번으로 확정` or `1번 확정` | The organizer, once the options are posted | That option is booked as the host's choice, after the host's calendars are rechecked |
| `타임래빗 마감` | The organizer | The meeting closes early and its options come to the room |
| `타임래빗 더` (`더 보여줘`, `다른 시간`) | The organizer | The next options, numbered on |
| `타임래빗 취소` | The organizer | The start, or the meeting that is not booked, is cancelled: its link closes and nothing is booked |
| `타임래빗 맞아` | The organizer, after a claim | The claiming account is theirs (above) |
| `타임래빗 그만` or `타임래빗 stop` | Anyone | Thyme says no more about the meeting in the room; the meeting goes on on its link and in the host's chat, and the organizer's next call brings it back |
| `/kickout`, the whole message | Anyone | A goodbye, and the account leaves the room |

The organizer is known only by the KakaoTalk user ID the relay reports, never by a profile name: from anyone else, the organizer's commands are ordinary messages. A bare `그만` or `stop` is ordinary too. A room gets at most three lines with no new result (a refusal, a repost of the link) in ten minutes.

### What the room sees

The claim link, the claimed line with the claiming account's Google name, the introduction with the host's display name, a done count such as `4/6명 완료했어요` at most every 30 minutes, the line that everyone has answered, the numbered options with, once at least three are done, how many can make each (`5명 중 4명 가능`), the confirmation with its time, its place or Google Meet link and a calendar file, and the answers to the commands. It never sees who is done, who cannot make an option, or anyone's events, places, emails, the host's rules or their other meetings; the host's own notice names who cannot make each option.

### Leaving

`/kickout` detaches the room's meeting as `그만` does (the host is told, and the meeting goes on) or ends a start that has no meeting yet, posts the goodbye and asks the Mac relay to leave the room. The account never leaves on its own: a booked room keeps it until someone sends `/kickout`. A leave that does not happen is told to the meeting's host, and a later `/kickout` tries again.

The Mac relay picks a room by its title in the chat list. A group with no title of its own, whose chat-list label lists its members, or one whose title another room shares, gets the room check instead: the relay opens each chat-list row with that label and posts or leaves only in the one window that ends with the message being answered and the messages around it, as its own copy of the room holds them, or, for a post that answers no message such as the introduction after a host's setup, the room's three newest messages. No window or more than one matching: nothing is posted or left. The room check runs on the Mac mini since 2026-11-30 ([relay README](../../apps/kakaotalk-mac-relay/README.md#the-room-check-on-the-mac-mini)). It reads KakaoTalk in English, and a window that shows a message otherwise than the relay's copy holds it, such as one cut with 전체보기, does not match: that room's line then waits or fails, and a failed leave tells the host.

### The participant's link

```mermaid
sequenceDiagram
    participant M as Member (web)
    participant T as Thyme
    M->>T: Opens /g/{token} from the room
    T->>M: The terms, "6명 중 4명 완료", 구글로 계속하기 or 구글 없이 직접 칠하기
    alt With Google
        M->>T: 구글로 계속하기 (identity and Calendar on one consent screen)
        T->>M: Their own link: the range as a grid, their calendar's busy times filled in
        M->>T: 이대로 보내기 (after choosing calendars, freeing events or painting other times, if they want)
    else Without Google
        M->>T: 구글 없이 직접 칠하기, a typed name, the times they can make
        M->>T: 보내기
    end
    T->>M: Sent, with the done count; changeable until the meeting closes
```

- **The shared link asks one thing first:** how to answer. No account, question or messenger step comes before the grid.
- **The grid** is the meeting's date range in its time zone, 30-minute slots from 08:00 to midnight. A tap paints or clears one slot; a long press then a drag paints a block, while a swipe still scrolls; a mouse paints as it drags; the keyboard moves with the arrows and paints with Space. Calendar busy times are striped and cannot be painted over, painted slots are ink blue, and a legend names each.
- **With Google** the member is done in two taps. What they send is stored as group-scheduling stores a confirmed review: the busy times with their places, and any extra times as stated ones. Two things can be changed first, and neither is a step (#552):
  - **Which calendars are checked.** Only the primary calendar is read until the member opens **확인할 캘린더 고르기** above the grid, ticks the calendars to check and taps **이 캘린더로 다시 채우기**; the grid is then filled in again from those.
  - **One event, free or busy.** A tap on a striped block (a click, or Space on the keyboard) marks that whole event as a time they can make, drawn as the free colour in a slate ring; another tap turns it back. One tap changes one event, the shortest under the finger, so a meeting inside an all-day event is freed alone. An event marked free is not sent. No title is shown, so an event is known by its time. Events before 08:00 are not on the grid and stay busy. Once sent, the calendar is not read again and events no longer toggle; a time freed by mistake is painted back.
- **Already connected.** A browser that continued with Google for this meeting is not asked again: the shared link opens the member's own grid at once, which says "이미 구글 캘린더가 연동되어 있어서 연동 단계는 건너뛰었어요", or, after they sent, that their answer was opened. For someone else at the same browser, that page links back to the shared link's choices (**내 답이 아니라면 다른 구글 계정으로 답하기**).
- **Painting without Google** stores a participant with a typed name and no email: every unpainted time of the range, including the hours before 08:00, counts as one they cannot make. The device keeps a random edit token in an HttpOnly cookie for this link; only its hash is stored. Opening the link again on that device shows that answer to change; a change that names an answer the device does not hold is refused. Another device starts a new answer, but a browser that answered with Google is not offered painting, and one that painted adds no Google answer. A meeting takes at most as many painted answers as it has people. The typed name may not be a link, and the host sees it marked as painted and not signed in.
- **Changing an answer** works until the meeting closes, at most once every two seconds (the page waits and sends again). A Google member opens the shared link in the browser they answered in, continues with Google again in any other, or opens the link they were emailed, and comes back to their own grid; their calendar is not read again, and only the times they painted change.
- **The done count** on every page counts painted answers too. Painted answers never close the meeting: only signed-in members take the set number of places, so the organizer or the host closes it. They are in the options, and the booked event invites only the members with an email.
- **No page shows who is done** or what anyone answered; a painted name is shown only to the device that sent it and to the host, who sees the names of done participants as for any group.
- **After the close** the page says the meeting takes no more answers; it does not show the options or, after booking, the confirmation yet. The room gets both.

## Options

Options come from the [feasibility rules](../../openspec/specs/meeting-feasibility/spec.md) run for the host and each participant, with everyone's travel legs from and to their adjacent events. In person, places are tried in order: the host's venue and areas, then the participants' usual places, then a station between them (Google Geocoding and Places, #487), a later tier only while fewer than three options fit everyone. Online options join when the in-person ones are still fewer than three. Options are ordered by any hours participants volunteered as suiting them and spread across the range, one place per time.
