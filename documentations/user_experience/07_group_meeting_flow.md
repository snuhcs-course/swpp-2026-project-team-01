# Group Meeting Flow

Status: implemented with [`group-scheduling`](../../openspec/changes/archive/2026-11-29-group-scheduling/proposal.md) (#486), archived on 2026-11-29; follow-ups in [`group-scheduling-follow-ups`](../../openspec/changes/group-scheduling-follow-ups/proposal.md) (#527)\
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

## Options

Options come from the [feasibility rules](../../openspec/specs/meeting-feasibility/spec.md) run for the host and each participant, with everyone's travel legs from and to their adjacent events. In person, places are tried in order: the host's venue and areas, then the participants' usual places, then a station between them (Google Geocoding and Places, #487), a later tier only while fewer than three options fit everyone. Online options join when the in-person ones are still fewer than three. Options are ordered by any hours participants volunteered as suiting them and spread across the range, one place per time.
