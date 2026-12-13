# Host Onboarding Flow

Status: Google sign-in and required messaging link on the web; host setup and first booking link in the verified iMessage, WhatsApp or SMS conversation. The prior web setup steps below document the existing implementation and are superseded for new, incomplete hosts by [`message-first-web-onboarding`](../../openspec/changes/message-first-web-onboarding/proposal.md). Live provider/device acceptance remains pending.\
direct web path (H0, H1, H3–H10) implemented in Phase 2; agent-led path with H2 implemented in Phase 5; H11 and setup over iMessage implemented in Phase 6 against a Photon stand-in, with device acceptance pending; setup that ends in iMessage or WhatsApp with two questions and the slot image in progress in [`host-onboarding-in-chat`](../../openspec/changes/host-onboarding-in-chat/proposal.md); the note review and the weekly note check in progress in [`calendar-note-review`](../../openspec/changes/calendar-note-review/proposal.md)\
Date: 2026-10-19\
Basis: [J-01 host setup](01_user_journeys.md#j-01--host-setup), [PRD section 5](../02_product_requirements.md#5-main-user-journey), [host account contract](../../openspec/specs/host-admission/spec.md), [chat workspace contract](../../openspec/specs/chat-workspaces/spec.md), [analysis retention contract](../../openspec/specs/calendar-analysis-retention/spec.md)\
Companions: [Guest booking flow](06_guest_booking_flow.md), [Agent configuration](../technical_specification/04_agent_configuration.md)

This document breaks host onboarding into states, steps, server checks and recorded data. The journey explains the experience; this flow explains what must be true at each transition. It introduces no new behavior: where a step depends on a contract, the contract wins.

## Scope

Covered: from the first visit or pasted prompt to a **ready** host with a public booking link. New hosts sign in with Google, choose a messaging app on `/app` (iMessage, SMS or KakaoTalk where configured; KakaoTalk is recommended for a browser that asks for Korean first), verify its sender, and complete setup in that conversation. Browser Calendar consent may be opened from the conversation. Not covered: request handling after a requester arrives (see the [guest booking flow](06_guest_booking_flow.md)), proposal review (J-04 to J-06) and operator suspension (administrator CLI).

Three entry paths share every server check:

| Path | Entry | Who leads | Differences |
|---|---|---|---|
| Agent-led | Host pastes `Let me use findmeatime.com for my scheduling` into a personal agent | The agent reads `/SKILL.md`, checks capabilities, opens browser steps and resumes | Adds the personal-agent authorization (J-09); returns links in the agent chat |
| Direct web | Host opens `/` and chooses **Sign in with Google** | Thyme in the verified messaging conversation | `/app` first offers iMessage, WhatsApp and SMS linking; there is no web setup deferral for an incomplete host |
| Chat | Host opens the landing's iMessage, WhatsApp, SMS or KakaoTalk start (`/?flow=imessage`, `/?flow=whatsapp`, `/?flow=sms`, `/?flow=kakaotalk`) | Thyme in the verified messaging conversation | The web verifies the channel and completes Google sign-in; setup finishes in the linked conversation. KakaoTalk shows its account ID and one-time code for friend-add and messaging |

## Setup states

```mermaid
stateDiagram-v2
    [*] --> SignedOut
    SignedOut --> Active: Google sign-in completes (account created or reused)
    Active --> CalendarPending: Calendar scopes not granted
    Active --> CalendarsUnselected: Calendar scopes granted
    CalendarPending --> CalendarsUnselected: Connect Google Calendar succeeds
    CalendarsUnselected --> Analyzing: Calendar roles confirmed and saved
    Analyzing --> Drafting: Scan finished or skipped to manual setup
    Drafting --> Reviewing: All required values present
    Reviewing --> Drafting: Host edits or a newer turn invalidates the review
    Reviewing --> Ready: Confirm settings passes readiness checks
    Ready --> Drafting: Host changes calendars or rules later
    Ready --> CalendarPending: Calendar grant revoked or invalid
    Active --> Suspended: Operator suspends
    CalendarPending --> Suspended: Operator suspends
    Ready --> Suspended: Operator suspends
    Suspended --> Active: Operator restores (saved setup kept)
```

The server derives the state from durable records on every load; the browser never carries it. **Ready** is the only state with a public profile and `/{handle}/SKILL.md`. For an incomplete host, `/app` presents required messaging linking first; the linked conversation then resumes the server-derived next action.

In `/app`, the upper-right gear opens settings above the current conversation. Weekly availability edits update the setup draft; the previously confirmed windows stay public until the host confirms the review. The intake switch controls whether a ready host accepts new requests and is independent of setup readiness and operator suspension. It defaults on, can be paused and resumed, and leaves existing requests in place. Settings also offers sign-out.

## Steps

| Step | Surface | Host sees and does | Server check and record | Leaves the step when | If it fails or stops |
|---|---|---|---|---|---|
| H0 Entry | Agent chat, or `/` | Pastes the prompt, or chooses **Sign in with Google** | Agent path: the public page or `/SKILL.md` names the entry; the agent asks the service whether an active host account and a connection exist. No private state before sign-in | The host is sent to browser sign-in, or an existing active host resumes | A client that cannot read the document or connect is given the smallest supported step or the web URL; nothing is claimed as done |
| H1 Sign-in and Calendar consent | Google consent screen, `/auth/callback` | One Google screen asks for identity and Calendar access (read selected calendars, create events). The host may uncheck the Calendar part | PKCE bound to this browser; offline access requested. The callback records the Google identity, the scopes actually granted and the refresh token, then creates one active host account per Google identity or returns the existing one. Redirect only to an allowlisted relative destination | `/app` opens in **Active** | Cancelled, replayed or wrong-browser returns establish no session; the host restarts at `/app`. Unchecked Calendar scopes still create the account and lead to **CalendarPending** |
| H2 Agent authorization (agent path) | `/connect/authorize` | Reviews the client's requested application permissions and grants or denies | Resource-bound OAuth with PKCE and an exact registered callback; the grant is tied to this host and the listed operations. It grants no Calendar access and no meeting approval | The client holds a scoped token, or the host declined | Denial leaves messaging-led setup available after Google sign-in; the agent must not claim a connection |
| H3 Messaging handoff | `/app`, then linked iMessage, WhatsApp or SMS | Chooses a configured app, sends its proof, which links the sender at once; the page shows **Linked** with **Not my number — unlink**. Thyme resumes the server-derived setup action in that app | Active host account and verified channel binding required for message-led setup; existing draft is restored | The next incomplete step is sent in the linked conversation | Provider/status failure offers retry without exposing web setup |
| H4 Calendar roles | Calendar selection card | Sees the host's actual calendars with account and access labels and short reasons; the agent recommends conflict calendars and one writable booking destination; the host edits and saves | Requires granted Calendar scopes; otherwise **Connect Google Calendar** appears first. Consent opened from Thyme's Calendar link returns to `/app`, which says Google Calendar is connected and that setup continues in the linked app once the grant is usable. Validates that the destination accepts writes. Saving stores the confirmed roles and starts the first disclosed scan | Roles saved | Unreadable calendars produce a question or recovery action, never an assumption; **CalendarPending** returns here when the grant is missing |
| H5 Analysis | Analysis card | Sees which calendars and which range (past and next four weeks) are read, then evidence in five dimensions (preferred times, weekly meeting load split internal/external, note-like entries, frequent area and venue, and how many days held trips to one place away from the usual one that could have shared a day) or a bounded failure | Reads saved conflict calendars only and counts attendee email domains, never message bodies or contacts. Busy entries with no other attendee that have not ended, all-day included, go to a separate note classifier with no tools; its verdicts are recommendations only ([`calendar-note-review` design 3](../../openspec/changes/calendar-note-review/design.md#3-recommendations-and-decisions)). Temporary evidence has an expiry under the [retention contract](../../openspec/specs/calendar-analysis-retention/spec.md); it is never policy | Suggestions available, or the host chooses **Set up manually** | **Analyze again** is the explicit refresh; reload, dismissal or expiry does not trigger a new scan |
| H6 Preference suggestions | Suggestion cards and weekly preview | Timezone, weekly meeting windows ordered by observed frequency, a weekly meeting limit only if the host sets one (it is never suggested from the calendar and stays off by default), with what counts toward it (Find Me a Time bookings by default, or every meeting with guests), note-like entries on a week view like Google Calendar with the likely notes pre-ticked (the host confirms them, and each confirmed note is written back to Google Calendar as free), default duration and buffers, each labeled stated, inferred or starter default with its sample size, with **Use this**, **Adjust** or **Choose my own** | Writes draft values with a revision; a typed correction updates the draft and invalidates older reviews. Nothing is confirmed policy yet | Required values present | Model failure leaves structured editors and existing saved rules usable |
| H7 Mode, location and transport | Explicit question cards | Answers **Online**, **In person** or **Either**; for in-person or either, preferred areas or venues with the most frequent observed area and venue offered first, **Enter a place** or **Decide per meeting**; then usual travel mode or **Depends on the trip**, the extra travel buffer, and, unless the place is decided per meeting, **Group trips by day** (whether a meeting far from the preferred area goes first on days the host is already out that way), suggested on only when the scan shows such trips and otherwise off, with **Use this**, **Adjust** or **Choose my own** ([`same-day-trips`](../../openspec/changes/archive/2026-11-23-same-day-trips/design.md#6-the-setup-field)) | Explicit answers are required; a suggestion or preselection is not an answer. Trip grouping is a preference that orders times and never removes one; it is policy only once confirmed. Online-only skips location, transport and trip grouping. Home or work addresses are never inferred | Mode recorded and, where applicable, location and transport policy recorded | Unsupported regional routing stays unresolved or uses an explicit manual allowance |
| H8 Handle | Handle field in the review | Sees a proposed handle and can change it | Unique, not reserved, change rate bounded, and never reassigned from another host | Handle accepted | Collision or reserved name is rejected without changing either identity |
| H8a Notes for Thyme | Last, optional step card; a row on the setup review; a section in Settings; or in words to Thyme on the web or a linked messenger | Optionally writes meeting preferences for the guest's assistant ("investment advisory meetings are 30 minutes", "a first meeting is online"), chooses **No notes**, or **Skip for now** | Saved at once to the account, outside the draft and the confirmation; at most 1000 characters, cleaned of hidden characters. Feasibility never reads them; the guest's assistant uses them only to shape what it proposes and never shows them ([`host-preference-notes`](../../openspec/changes/archive/2026-11-23-host-preference-notes/proposal.md)) | Notes saved, or none | A skip lasts for this visit; notes over the limit are refused without saving |
| H9 Final review and confirmation | Setup review card | Reads the exact proposed settings, including windows, mode, location and transport, then chooses **Confirm and save proposed settings** | Rechecks inside one transaction: active account, current draft revision, valid calendar metadata, writable destination, unique handle, required values. Saves confirmed policy and sets readiness | **Ready**: public profile, `/{handle}` and `/{handle}/SKILL.md` exist | A newer web or iMessage turn invalidates the review; the host reviews the latest draft again |
| H10 Links | Agent chat or share-links card | Receives `findmeatime.com/{handle}` and the skill document link; the card shows one row with the booking link, Copy and, on touch devices, Share, and the skill document stays on the booking page's agent section | Links are issued only from server-confirmed readiness | Done | Before readiness, no booking link is shown or returned |
| H11 Required iMessage link | `/app` after Google sign-in, or the landing iMessage start | Chooses iMessage, enters the sending number, sends the one-time proof to Thyme via Messages and confirms the observed sender in the browser. A pending proof resumes here | The proof is consumed before any model turn; the binding is created only after authenticated browser confirmation | Thyme starts setup in iMessage | Expired or wrong-sender proof offers retry; no web setup bypass |
| H11 Required WhatsApp link | The same `/app` choice | Enters the WhatsApp number, sends the prefilled proof through `wa.me` and confirms the observed sender | Photon registration and sender verification follow the existing WhatsApp channel contract | Thyme starts setup in WhatsApp | Provider failure offers retry; no web setup bypass |
| H11 Required KakaoTalk link | The same `/app` choice, recommended first in a Korean browser, or the landing's KakaoTalk start (`/?flow=kakaotalk`) | Copies Thyme's KakaoTalk ID, follows the numbered steps, then the picture of KakaoTalk's Add Friends window (Add Friends → ID, search the ID, Add Friend on 티메 Thyme, then 1:1 Chat), then sends the code in that chat | The code's arrival in a 1:1 chat binds it at once ([`host-kakaotalk-channel`](../../openspec/changes/host-kakaotalk-channel/design.md#6-linking) design 6) | Thyme starts setup in KakaoTalk | KakaoTalk has no link that adds a friend by ID, so the host adds Thyme by hand |
| H11 Required SMS link | The same `/app` choice, offered first on devices other than iPhone, iPad and Mac, or the landing's SMS start (`/?flow=sms`) | Ticks the SMS consent box, chooses **Get my code** and sends the prefilled code to the gateway's number from Messages; no number is entered | The attempt needs the current consent version and records it with the time; the code's arrival by SMS binds the sender at once ([`host-sms-channel`](../../openspec/changes/sms-channel/specs/host-sms-channel/spec.md)) | Thyme starts setup by SMS; decisions there name the exact reference | A stale gateway phone removes SMS from the choice; no web setup bypass |

### Why each ask

When the product asks the host for access or data during setup, it says in one line why and how far it reaches ([issue #203](https://github.com/snuhcs-course/swpp-2026-project-team-01/issues/203)). The default public landing omits the Google reason to keep its entry choices compact ([landing-entry-layout](../../openspec/changes/landing-entry-layout/proposal.md), #743); messaging handoffs and setup retain it. The lines live in one module, [`lib/contracts/permission-reasons.ts`](../../lib/contracts/permission-reasons.ts), so the web and the linked chats cannot drift: the web shows the English line, and a chat sends it in the conversation's language on the message that makes the ask.

| Ask | Where it appears | Line (English) |
|---|---|---|
| Google sign-in and Calendar consent (H1, H4 grant) | Under **Continue with Google** on the messaging handoff (not the default public landing), on the **Connect Google Calendar** card, and in every chat message that sends the Google link (the sign-in link after a messaging-first proof, the Calendar link in the welcome, the setup next step and Thyme's own replies) | "Why Google: Thyme reads your calendars to find when you're busy and suggest your hours, and adds only the meetings you approve. Guests never see your events." |
| Calendar roles (H4) | On the **Choose your calendars** card, and under the chat message that saves the primary calendar or asks which calendars to use | "Why: Thyme reads only the calendars you choose, to find your busy times, and adds bookings only to the one you pick." |
| Note review | On the note review page under its title, and under the chat message that sends the review link | "Why: notes like birthdays or deadlines would block your open times. Only the entries you check are marked free in Google Calendar; nothing is deleted." |

For new incomplete hosts, H4 to H10 run in the linked conversation as described below. The earlier web cards remain in the codebase for existing workspaces but are not the onboarding entry. Google sign-in, channel verification and any required Google Calendar consent remain browser actions.

## What is recorded

| Record | Created at | Authoritative for | Notes |
|---|---|---|---|
| Host account | H1 | Identity, status (active or suspended), creation time | One per Google identity; repeated sign-in returns it |
| Google grant | H1 or H4 | Granted scopes and the encrypted refresh token | Recorded separately from identity even though one screen requested both; revocation returns the host to **CalendarPending** |
| Agent grant | H2 | Which client may call which host operations | Revocable in settings; separate from Google and from meeting approval |
| Calendar roles | H4 | Conflict calendars and the writable booking destination | Metadata is rechecked at H9 |
| Analysis evidence | H5 | Suggestions and their disclosed scope | Temporary and expiring; never policy |
| Settings draft | H6 to H8 | In-progress values with a revision | Replaced by edits; never used for scheduling |
| Confirmed policy | H9 | Rules, timezone, windows, duration, buffers, weekly meeting limit, note-like exclusions, mode, preferred area and default venue, transport policy, and trip grouping | The only source for feasibility checks |
| Note decisions | H6, the chat note step and the weekly check | The host's free or keep-busy answer per entry (series or one occurrence) and its Google writeback state | No titles; a free answer becomes `transparency: "transparent"` in Google, or a note exclusion for a calendar the host cannot change |
| Handle | H8, fixed at H9 | Public identity | Stable; changes are rate-bounded |
| Readiness | H9 | Whether the public profile exists | Derived from the shared eligibility-and-readiness guard, never set by the client |
| Channel binding | H11 | The verified iMessage, WhatsApp or SMS sender for this host, one at a time | Required for new-host setup; unlinking or `stop` revokes future channel access |

Any memory slot the conversation runtime keeps holds non-authoritative context only; scheduling policy is written through confirmed settings commands alone (see [agent configuration](../technical_specification/04_agent_configuration.md)).

## Agent-led sequence

```mermaid
sequenceDiagram
    participant H as Host
    participant A as Personal agent
    participant S as Find Me a Time
    participant G as Google
    H->>A: Paste the findmeatime.com prompt
    A->>S: Read the landing page or SKILL.md
    A->>S: Check for an active host account and a connection
    S-->>A: No account
    A-->>H: Open browser sign-in
    H->>S: Sign in with Google
    S->>G: Identity and Calendar scopes with PKCE and offline access
    G-->>S: Code, granted scopes and refresh token
    S-->>H: Active host account, app opens setup
    A->>S: Request client authorization per J-09
    H->>S: Review and grant client permissions
    S-->>A: Scoped token
    A->>S: Read setup state with next action and draft
    A-->>H: Recommend calendar roles
    H->>S: Save roles via web card or authorized tool
    S-->>A: Scan finished with suggestions
    A-->>H: Suggested windows, mode, location and transport
    H->>S: Adjust and confirm settings
    S->>S: Recheck account, revision, calendars and handle, then save policy and readiness
    S-->>A: Ready, links issued
    A-->>H: Booking link and skill link
```

The diagram shows authority, not transport details. Browser steps (sign-in, client consent, the iMessage code) never pass through the agent chat.

## Setup over iMessage

A new host finishes setup in the linked iMessage, WhatsApp or SMS conversation (H11): the web only links the phone, after browser Google sign-in, or from Thyme's sign-in link for a messaging-first entry ([`host-onboarding-in-chat`](../../openspec/changes/host-onboarding-in-chat/proposal.md#decisions) D1). The channel maps the verified sender to the host principal and to the same setup session that `/app` uses, so progress, the draft and the next action are shared: a question answered in the chat is not asked again on web, and the reverse. In the chat Thyme asks the minimum and lets the host answer in their own words (D2): two questions, hours and place, each with a suggestion drawn from the host's calendar. Every other setting keeps its inferred value or starter default without a question. Replies use English ([`channel-actions-in-words`](../../openspec/changes/channel-actions-in-words/proposal.md#decisions)).

The chat shows how far setup has come ([`setup-chat-guidance`](../../openspec/changes/archive/2026-11-23-setup-chat-guidance/proposal.md), issue #368). The first setup message says in one line what setup covers and how long it takes ("Setup takes 4 quick steps here, about 2 minutes: calendar, meeting hours, where you meet, then your open times."). Each step's question starts with a line saying where it stands: **1/4 · Calendar**, **2/4 · Meeting hours**, **3/4 · Where you meet** and **4/4 · Open times** (in Korean **캘린더**, **미팅 시간**, **미팅 장소**, **열어둘 시간**). The first save says plainly "Setup is done." with the booking link. The web setup cards name the same steps in their progress line ("2 of 9 · Meeting hours").

| Step | In the chat | Why |
|---|---|---|
| H1 sign-in, H2 client consent, H4 Calendar grant | A link opens the browser; the conversation resumes with the verified result | Google consent and OAuth are browser actions, and tokens never travel through chat |
| H4 calendar roles | With a usable grant and no saved roles, the service saves the primary calendar as the only conflict calendar and as the booking destination, starts the analysis and says so in one message. When Google lists other calendars worth checking (owner, writer and reader calendars, without holiday, birthday and free/busy-only ones), that message names up to three of them and asks once whether they should count for busy times too: "You also have "Work" and "Team". Should I check them for busy times too? If not, no need to reply." No answer keeps the primary only (issue #361). The host adds or changes calendars in words ("회사 캘린더도 같이 봐줘", "응, 같이 봐줘"), and the agent saves them with `set_calendar_roles` (D6) | The same checks as the web card: every calendar is in the live list and the destination is writable. A host whose primary calendar is read-only gets no default and is asked in words |
| H5 analysis, H6 hours | When analysis settles, the service sends one hours question. With at least five counted meetings, that message begins with a compact weekday-by-morning/afternoon/evening heatmap of meeting activity. A plain reply ("응", "8시까지만") answers the question | The suggestion follows the hours rule ([design 3](../../openspec/changes/host-onboarding-in-chat/design.md#3-the-hours-suggestion), D3). Sparse or failed analysis shows no heatmap or claimed personal pattern |
| H7 mode, location and transport | One message suggests areas from the host's calendar locations at the level of a neighborhood or a station ("역삼동", "강남역 근처"), says the host can answer that loosely, and asks whether online also works and how the host travels: "주로 어떻게 이동하시는지도 말해주시면 미팅 시간 잡는 데 참고할게요". Only a missing answer is asked again, once (D4, D5) | Locations reach the model only as quoted data, and a candidate becomes a value only when the host names or accepts it. The travel buffer is not asked |
| Note review | New hosts receive the first slot image without an intervening note-review page. Possible notes remain busy until explicitly confirmed free. If a review link was already sent, its existing confirmation or timeout continuation still applies; the host can also review notes later | The first useful result arrives sooner without treating an unreviewed entry as free |
| H6 other settings, H8 handle | Not asked: duration, buffers, limits and the handle keep their inferred values or starter defaults; a handle that is taken is asked about | Ask the minimum; the same validation as the web field |
| H9 slot image and saving | Thyme first checks this week's remaining time for three meeting-length starts, otherwise shows next week and explains why. The timetable shades every open range and numbers up to three ink-blue host-side recommendations spread across days. Repeated past coffee chats and similar conversations or meetings can move a matching open time ahead of a roomier one; its localized message gives a short category-level reason without quoting a calendar title. Sparse patterns use the existing ranking. The message asks whether to open the settings. The host's yes ("좋아요, 열어주세요") saves the current review and accepts the mode, place and travel mode shown. A changed draft needs a new image; `confirm <ref>` still works | The image gives concrete proof of the calendar read while retaining the current review and confirmation checks. Recommended times do not limit booking to three or establish that an unknown guest can make them |
| H10 links | Once the server confirms readiness, the conversation says "Setup is done." with the booking link to share, then offers the one-time tutorial in a line that says what it is: "A pretend guest sends you a sample request, and you try approving or changing it. Nobody real gets a message. Want to try?" (issue #377). The web shows the same line beside **Try it** and **Skip** | The same readiness check |

Answers given in the chat are draft changes, never confirmed policy, until the host's yes to the slot image. Later changes work the same way: the host writes what to change, the agent records it, and the host's words save it. The flow is specified in the [`host-onboarding-in-chat` design](../../openspec/changes/host-onboarding-in-chat/design.md); the earlier settings confirmation in words is in [`channel-actions-in-words` design 1](../../openspec/changes/channel-actions-in-words/design.md#1-tools-for-the-remaining-actions).

### Notes after setup

Entries added after setup stay busy until the weekly check, every Monday at 09:00 KST, asks about them ([`calendar-note-review` design 9 to 11](../../openspec/changes/calendar-note-review/design.md#9-the-weekly-check)). It lists new, changed or still unanswered candidates of the next four weeks: a numbered list of up to ten with the review link on iMessage, and on WhatsApp inside its 24-hour window; outside the window, a template notice with no event content and the link, and the list once the host writes. The host can answer by number ("1, 3번 비워줘"): Thyme reads the choice back ("1번 "엄마 생일", 3번 "과제 마감"을 비울까요?") and frees them only on a yes in a later message. "Keep busy" answers are stored and not asked again.

## Interruption, resume and failure

| Situation | Behavior |
|---|---|
| The host closes the browser or the agent session mid-setup | The next visit to `/app`, or the next agent turn, resumes from the saved draft and the server-derived next action without repeating answered questions |
| The host runs the onboarding prompt again | The existing account and draft are reused; no second host is created |
| Calendar scopes were unchecked at sign-in | The account exists; setup shows **Connect Google Calendar** before calendar roles and keeps unrelated settings editable |
| The Google grant is revoked or expires after setup | The host returns to **CalendarPending** for calendar-dependent actions; the public profile stays only while the destination is still writable, otherwise the host is not available for new requests until reconnected |
| A calendar read fails during analysis | The failure is disclosed; the host retries or sets preferences manually; free time is never assumed |
| The model is unavailable | Unsent text stays visible; structured editors, saved roles and confirmed rules remain usable; recovery of a stopped conversation is an explicit action |
| A stale review is confirmed | The confirmation is rejected and the current draft is shown; nothing is saved |
| The operator suspends the account | Hosting operations and the public profile stop; sign-out and grant revocation remain; restoration brings back the saved setup |
| Client consent is denied or the client lacks a capability | The agent explains the smallest next step or hands over to the web URL; it never reports setup as complete |

## Checks before calling the flow done

- First sign-in creates exactly one active account; repeated sign-in and a second onboarding run create none (AC-26).
- Setup resumes after interruption without duplicate host creation and without repeating supplied information (AC-25).
- Calendar recommendations come from actual calendars with reasons; the host can change them; failed reads become questions (AC-28).
- Links are returned only after server-confirmed readiness, and a suspended host sees a neutral unavailable result (FR-35, AC-26).
- Mode, location and transport answers are explicit; online-only skips transport; defaults are never described as observed patterns (FR-04).
- The iMessage code never appears in the transcript or model context (AC-17, proposed delta).

PRD references: FR-01 to FR-04, FR-18, FR-26, FR-31, FR-33, FR-35; AC-09, AC-17, AC-19, AC-23, AC-25, AC-26, AC-28.

## Open decisions

Settled on 2026-10-19 in the [`host-onboarding` design](../../openspec/changes/archive/2026-11-24-host-onboarding/design.md): handle assignment rules, the reserved list and the numeric sign-up and handle-change limits; starter default values for windows, duration and buffers; supported travel modes; a 24-hour retention period for analysis evidence.

Specified on 2026-10-23 in the [`host-imessage-channel` change](../../openspec/changes/archive/2026-11-24-host-imessage-channel/proposal.md#decisions): the host-sent link code with the one-tap deep link, the service-sent code fallback and setup over iMessage. Still open: their device acceptance on a controlled iPhone (Phase 6); CLI login for terminal-based agents (Phase 5).
