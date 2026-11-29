# Group Meeting Flow

Status: implemented with [`group-scheduling`](../../openspec/changes/archive/2026-11-29-group-scheduling/proposal.md) (#486), archived on 2026-11-29; follow-ups in [`group-scheduling-follow-ups`](../../openspec/changes/group-scheduling-follow-ups/proposal.md) (#527); the room meeting's link in [`group-chat-scheduling`](../../openspec/changes/group-chat-scheduling/proposal.md) task 2.5 (#502)\
Date: 2026-11-26\
Basis: [GM01 and GM02](02_user_stories.md#group-meetings), [group-scheduling contract](../../openspec/specs/group-scheduling/spec.md)\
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

A group meeting started from a KakaoTalk group ([`group-chat-scheduling`](../../openspec/changes/group-chat-scheduling/proposal.md), #502, D4 and D15) keeps everything above except the participant's steps, which are shortened to when2meet's bar. A member's call in the room starts it (tasks 3.1 to 4.2), and the room gets its fixed posts: the claim link or the introduction, a done-count line at most every 30 minutes, the options, the confirmation with a calendar file, and the organizer's commands' answers; the meeting's page still shows no options or confirmation after the close.

```mermaid
sequenceDiagram
    participant M as Member (web)
    participant T as Thyme
    M->>T: Opens /g/{token} from the room
    T->>M: The terms, "6명 중 4명 완료", 구글로 계속하기 or 구글 없이 직접 칠하기
    alt With Google
        M->>T: 구글로 계속하기 (identity and Calendar on one consent screen)
        T->>M: Their own link: the range as a grid, their calendar's busy times filled in
        M->>T: 이대로 보내기 (after painting any other times they can't make)
    else Without Google
        M->>T: 구글 없이 직접 칠하기, a typed name, the times they can make
        M->>T: 보내기
    end
    T->>M: Sent, with the done count; changeable until the meeting closes
```

- **The shared link asks one thing first:** how to answer. No account, question or messenger step comes before the grid.
- **The grid** is the meeting's date range in its time zone, 30-minute slots from 08:00 to midnight. A tap paints or clears one slot; a long press then a drag paints a block, while a swipe still scrolls; a mouse paints as it drags; the keyboard moves with the arrows and paints with Space. Calendar busy times are striped and cannot be painted over, painted slots are ink blue, and a legend names each.
- **With Google** the member is done in two taps. Only their primary calendar is read, with no calendar choice. What they send is stored as group-scheduling stores a confirmed review: the busy times with their places, and any extra times as stated ones.
- **Painting without Google** stores a participant with a typed name and no email: every unpainted time of the range, including the hours before 08:00, counts as one they cannot make. The device keeps a random edit token in an HttpOnly cookie for this link; only its hash is stored. Opening the link again on that device shows that answer to change; a change that names an answer the device does not hold is refused. Another device starts a new answer, but a browser that answered with Google is not offered painting, and one that painted adds no Google answer. A meeting takes at most as many painted answers as it has people. The typed name may not be a link, and the host sees it marked as painted and not signed in.
- **Changing an answer** works until the meeting closes, at most once every two seconds (the page waits and sends again). A Google member continues with Google again on the shared link, or opens the link they were emailed, and comes back to their own grid; their calendar is not read again, and only the times they painted change.
- **The done count** on every page counts painted answers too. Painted answers never close the meeting: only signed-in members take the set number of places, so the organizer or the host closes it. They are in the options, and the booked event invites only the members with an email.
- **No page shows who is done** or what anyone answered; a painted name is shown only to the device that sent it and to the host, who sees the names of done participants as for any group.

## Options

Options come from the [feasibility rules](../../openspec/specs/meeting-feasibility/spec.md) run for the host and each participant, with everyone's travel legs from and to their adjacent events. In person, places are tried in order: the host's venue and areas, then the participants' usual places, then a station between them (Google Geocoding and Places, #487), a later tier only while fewer than three options fit everyone. Online options join when the in-person ones are still fewer than three. Options are ordered by any hours participants volunteered as suiting them and spread across the range, one place per time.
