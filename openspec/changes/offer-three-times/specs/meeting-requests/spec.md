## MODIFIED Requirements

### Requirement: Offered times as a calendar
The requester's **Choose a time** card SHALL show at most three of the offered times at once, the first three in the evaluation's order, as blocks on a week grid, and on a phone as one day with a day switcher. Details shared by every time shown (time zone, length, place) SHALL be stated once above the grid, and a detail that differs SHALL be stated on the time it applies to. Each time shown SHALL be a keyboard-operable control whose accessible name gives its date and time. Trip-dependent times SHALL be visually distinct and named as depending on the requester's trip, SHALL count among the three, and choosing one SHALL open its trip estimate. **Find other times** and **Edit details** SHALL remain below the grid; **Find other times** SHALL show the next three times of the same evaluation and SHALL search again only when none are left. The requester SHALL still be able to tick up to the maximum number of times to offer together among the times shown, each listed with any note about it, and send them at once. When the requester connected a calendar to the request, their own busy times SHALL be drawn under the offered times without titles or other event details.

#### Scenario: Several days at a glance
- **WHEN** a requester is offered times on Tuesday, Wednesday and Friday of one week, all 30 minutes in person at one place
- **THEN** the card shows that week with the times in their day columns, and the time zone, "30 minutes" and the place appear once above the grid

#### Scenario: Three times of a whole week
- **WHEN** an evaluation for any weekday next week offers nine times whose order starts with Monday's, Tuesday's and Wednesday's first times
- **THEN** the card shows those three times and no others

#### Scenario: Other times
- **WHEN** the requester presses **Find other times** while the evaluation holds times not yet shown
- **THEN** the card shows the next three of that evaluation without a new search, and a new search starts only when every time has been shown

#### Scenario: Phone
- **WHEN** the same card is shown at phone width
- **THEN** one day is shown with a switcher for the week's days, each day marked when it has times and its accessible name saying how many

#### Scenario: Connected calendar
- **WHEN** a requester who connected Google Calendar to this request opens the times card
- **THEN** their busy times for the shown week are drawn as busy blocks under the offered times, with no event titles
