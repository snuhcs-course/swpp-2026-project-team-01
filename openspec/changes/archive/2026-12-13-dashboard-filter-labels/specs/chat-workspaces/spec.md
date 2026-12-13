# Chat workspaces delta

## MODIFIED Requirements

### Requirement: Host calendar Dashboard
The Dashboard SHALL show confirmed Find Me a Time bookings received by the signed-in account, timed requests the account sent as a verified guest, and events from selected Google calendars in the account's saved timezone. The sources SHALL have distinct colors and text labels. The five visible source filters SHALL be labeled **Google Calendar**, **Bookings**, **Sent requests**, **To decide**, and **Open times**, with one colored checkbox per filter and no separate **Show** heading. A confirmed booking also present in Google Calendar SHALL appear only once. The Dashboard SHALL provide week and month views, previous and next period navigation, a return to today, source filters, and details for a selected day and event. Calendar details SHALL be available only to the authenticated account. A Google Calendar access error SHALL leave Find Me a Time bookings and sent requests visible with an explanation. Period navigation SHALL keep the date and time grid visible, showing loading feedback in the event area while the period's events are fetched; a period loaded earlier in the visit SHALL show its events at once, the adjacent periods SHALL be fetched ahead, and the events shown SHALL always be those of the selected period. On wide screens, the Week view SHALL show at least 08:00 to 19:00, widening earlier or later to include the host's weekly open hours and every timed event of the week. When the layout narrows, it SHALL show the hours from the earliest opening to the latest closing, widened for timed events, and use 08:00 to 19:00 if there are neither. The period title, period navigation, view switch, source filters, timezone and the Week view's day headers SHALL stay at the top of the screen while the host scrolls the calendar; on a narrow screen the source filters and timezone MAY scroll away. The Week view SHALL shade the times still open to guests behind the events: the host's weekly hours, with any week overrides, minus busy time on the conflict calendars and the host's live bookings widened by the buffers, minus gaps shorter than the meeting length and time already past. Travel time SHALL NOT be counted, since it depends on each request's place. An **Open times** source filter SHALL show or hide them, and the selected day's details SHALL list them. When Google Calendar cannot be read or the host has no confirmed settings, the Dashboard SHALL show no time as open. On wide screens the selected day and event details SHALL stay in view while the page scrolls, and SHALL scroll on their own only under the pointer.

#### Scenario: Compare sources
- **WHEN** a host opens a week containing a Google event and a confirmed Find Me a Time booking
- **THEN** both appear with distinct colors and labels, and selecting either reveals its time and available location

#### Scenario: Booking also appears in Google Calendar
- **WHEN** a confirmed booking's event is returned from a selected Google calendar
- **THEN** the Dashboard shows one Find Me a Time meeting for it, not a second Google event

#### Scenario: Google Calendar access fails
- **WHEN** Google Calendar cannot be read for the host
- **THEN** confirmed Find Me a Time bookings remain visible and a status message explains the Google Calendar problem

#### Scenario: Week covers the open hours
- **WHEN** a host whose weekly hours are 10:00 to 20:00 opens the Week view on a wide screen
- **THEN** the grid runs from 08:00 to 20:00, so the 19:00 hour and its meetings are shown

#### Scenario: No weekly hours yet
- **WHEN** a host with no weekly hours and no timed events that week opens the Week view
- **THEN** the grid runs from 08:00 to 19:00

#### Scenario: Controls stay in view
- **WHEN** the host scrolls down the Week view to the evening hours on a wide screen
- **THEN** the period title, navigation, view switch, source filters and day headers remain visible at the top of the screen

#### Scenario: Changing weeks
- **WHEN** the host moves to the next week and back in the Week view
- **THEN** the grid stays visible throughout, the next week's events usually show without waiting, and the week returned to shows its events at once

#### Scenario: Answers arrive out of order
- **WHEN** the host moves through several weeks quickly and an earlier week's answer arrives last
- **THEN** the Dashboard shows the selected week's events, not the earlier week's

#### Scenario: Sent booking and Google invitation
- **WHEN** a signed-in account has a confirmed booking made as a guest and Google Calendar returns its invitation
- **THEN** the Dashboard shows one labeled sent meeting at its confirmed time, not a second Google event

#### Scenario: Sent request waiting for approval
- **WHEN** a matched guest request has an agreed proposal awaiting approval
- **THEN** the Dashboard shows its proposed time and **Awaiting approval**, without calling it booked

#### Scenario: Guest without a verified account match
- **WHEN** a guest neither signs in with Google for a request nor has an existing signed-in account session
- **THEN** that request is absent from the account's sent view

#### Scenario: Short week still shows the day
- **WHEN** a host whose open hours and events end by 14:00 opens the Week view on a wide screen
- **THEN** the grid still shows 08:00 to 19:00 rather than ending near 14:00

#### Scenario: Narrow week stays compact
- **WHEN** the same host narrows the window below the side-by-side layout breakpoint or opens it on a phone
- **THEN** the grid uses the earliest opening through latest closing or timed event instead of forcing 08:00 to 19:00

#### Scenario: Event outside the default day
- **WHEN** a timed event starts before 08:00 or after 19:00 in the displayed week
- **THEN** the grid extends to include it

#### Scenario: Times open to guests
- **WHEN** a host with hours 09:00 to 18:00, 15-minute buffers and 30-minute meetings has a Google event from 10:00 to 11:00 later today
- **THEN** the Week view shades 09:00 to 09:45 and 11:15 to 18:00 as open to guests, less any part already past, and the day's details list the same times

#### Scenario: Open times unknown
- **WHEN** Google Calendar cannot be read for the host
- **THEN** no time is shaded or listed as open to guests

#### Scenario: Details stay in view
- **WHEN** the host scrolls the page down to the evening hours on a wide screen
- **THEN** the selected day and event details stay beside the calendar, and scrolling over them moves only the details

#### Scenario: Compact source filters
- **WHEN** a host opens the Dashboard
- **THEN** all five source filters appear together with their specified labels and one colored checkbox each, and each still toggles its corresponding events or open-time shading


### Requirement: Received requests awaiting a decision on the Dashboard
The Dashboard SHALL show each received request that needs the host's decision (awaiting approval, or with a pending suggestion), except sample requests, at the time of its current proposal when that time falls in the period shown. It SHALL have its own soft blue treatment with a dashed edge, text label and source filter, distinct from Google events, Find Me a Time meetings and sent requests, and SHALL never be shown as booked. Selecting it SHALL show the proposed time, the requester and the purpose, say that it is not booked until the host approves it, and offer **Open request**, which opens that request in the host's Requests view. A received request without a proposal SHALL not appear on the calendar.

#### Scenario: A request awaits approval this week
- **WHEN** a host opens a week in which a received request awaiting approval proposes Wednesday 14:00
- **THEN** the Dashboard shows a "From {requester} · To decide" block at Wednesday 14:00, and selecting it shows Proposed time, From and Purpose, a note that it is not booked until approved, and **Open request**

#### Scenario: Filter requests to decide
- **WHEN** the host turns off **To decide**
- **THEN** received requests are hidden and Google events, Find Me a Time meetings and sent requests stay

#### Scenario: Request decided or only a sample
- **WHEN** the request is booked, declined or closed, or the only request is the tutorial sample
- **THEN** no received-request block appears for it; a booked request appears as a Find Me a Time meeting

#### Scenario: Pending request source treatment
- **WHEN** a host sees a received request needing a decision in the Week or Month view or its selected-day details
- **THEN** its filter key, event block and details use a consistent soft blue treatment and a dashed edge, with text that identifies it as needing a decision
