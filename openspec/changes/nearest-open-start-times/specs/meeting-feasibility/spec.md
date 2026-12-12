## MODIFIED Requirements

### Requirement: Nearest open times around the requester's windows
When a requester evaluation over the requester's own windows offers no candidate, feasibility SHALL also look for the nearest offered start before the earliest requested start and the nearest after the latest start that could fit the requested windows, each within seven days of its boundary, with the same deterministic checks and without the requester's preferences, and below the host's weekly limit when one is set. For each window the latest start SHALL be its end minus the meeting duration, clamped to its start when the window is shorter than that duration. Alternatives MAY overlap the unsuccessful requested intervals but SHALL still pass full-duration feasibility checks. The requester projection SHALL carry them only when no candidate is shown. The search SHALL stop early, keeping what it found, rather than let the evaluation miss its deadline. Requester-facing output about them SHALL NOT give a reason why the windows did not work, nor any host event, rule, buffer or travel detail.

#### Scenario: Nothing fits the requested morning
- **WHEN** the requester asks for Monday 10:00 to 11:00, the host is busy then and free on the Friday before until 17:00 and on Monday from 12:00
- **THEN** the evaluation offers no candidate and gives Friday 16:30 as the nearest time before and Monday 12:00 as the nearest after, with no reason

#### Scenario: A time fits
- **WHEN** at least one candidate is offered in the requested windows
- **THEN** no nearest times are given

#### Scenario: Nothing open within a week
- **WHEN** the host is busy for more than seven days on each side of the requested windows
- **THEN** no nearest times are given and the requester gets the no-match message

#### Scenario: Picking a nearest time
- **WHEN** the requester picks one of the nearest times
- **THEN** it becomes a time to choose only after it is drafted as the requester's availability and found again

#### Scenario: Shift past a lunch conflict
- **WHEN** a one-hour request for 12:30–13:30 has no candidate, host hours are 10:00–17:00, busy time is 12:00–13:00, and there are no buffers or other constraints
- **THEN** the nearest alternatives start at 11:00 and 13:00, even though the latter overlaps the unsuccessful requested interval

#### Scenario: Shift earlier across the request boundary
- **WHEN** a one-hour request for 12:30–13:30 conflicts with busy time starting at 13:00, and 12:00–13:00 passes all checks
- **THEN** the nearest earlier alternative starts at 12:00

#### Scenario: Host buffers still apply
- **WHEN** busy time ends at 13:00 and the host requires 15 minutes before a one-hour meeting requested at 12:30
- **THEN** the later alternative starts no earlier than 13:15

#### Scenario: No lunch conflict for a different host
- **WHEN** the requested 12:30 meeting fits another host's confirmed hours and all calendar and other checks
- **THEN** 12:30 is offered normally and no nearest alternatives are projected
