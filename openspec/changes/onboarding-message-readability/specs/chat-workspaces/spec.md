## MODIFIED Requirements

### Requirement: Guided host setup in the linked chat
Host setup in a linked iMessage, WhatsApp or Telegram conversation SHALL show its progress: the first setup message SHALL say in one line what setup covers and roughly how long it takes; each step's question SHALL start with a line naming the step and where it stands among the four steps, Calendar, Meeting hours, Where you meet and Open times; and the first successful save SHALL say plainly that setup is done, with the booking link. The web setup SHALL use the same step names for the same steps. When the service saves the primary calendar as the default calendar roles, its message SHALL name the other calendars it would recommend checking for conflicts and ask once whether they should count too; without an answer, the primary calendar SHALL remain the only conflict calendar. Each message SHALL ask at most one question. Linked messenger setup messages SHALL use `❓` when the host needs to answer or approve, `🔔` for progress that needs no reply, and `✅` after settings are saved. The step number and name SHALL remain visible after the marker. Fixed setup messages SHALL present one concise idea per line and keep the calendar permission explanation, proposed hours, preview details, booking link, and tutorial choice. The assistant SHALL use answers already given across turns for place, meeting mode and travel mode, and SHALL NOT ask for a value again after the host has supplied it. A preview message SHALL ask once whether to open the times; the assistant SHALL NOT repeat that question immediately after delivery.

The first-save reply SHALL label the booking link and tell the host to share it to receive bookings. This reply SHALL include the link regardless of whether the host later starts or skips the optional tutorial.

The optional sample tutorial SHALL use `❓` on the offer and practice request and `🔔` if the host skips it. The web sample request SHALL offer only approval and decline. Either action SHALL close the sample, display a clear completion receipt on the web, and send the same completion message to the host's linked messenger: in Korean, `튜토리얼이 끝났어요. 이제 예약 링크로 Thyme와 함께 일정을 잡아보세요!`. No real booking or guest notification is created.

The Korean open-times preview SHALL describe the week as times guests can book, separate any recorded-preference summary from the week with a blank line, and identify the image when explaining shaded ranges. When fewer than three feasible starts remain this week, its next-week explanation SHALL say availability is insufficient without claiming that no time remains. A summary of the host's meeting mode, area and travel SHALL state their preferences and usual travel, rather than treating them as requirements of every meeting.

#### Scenario: Progress through setup
- **WHEN** a host who linked their chat goes through setup
- **THEN** the first message says what setup covers and how long it takes
- **AND** the calendar, hours, place and open-times questions begin with `❓` followed by their step number and name
- **AND** the first save replies with `✅` and the booking link

#### Scenario: Korean open-times preview follows the place answer
- **WHEN** the host prefers meeting near Gangnam Station in person or online, usually travels by transit, and the preview falls back to next week
- **THEN** the preference summary describes those choices as preferences, followed by a blank line and a heading for next week's bookable times
- **AND** the fallback says this week's availability is insufficient and the shading explanation names the image

#### Scenario: Other calendars are offered once
- **WHEN** the service saves the primary calendar as the default and Google lists a work calendar the host can read
- **THEN** the message names the work calendar and asks whether it should also be checked for busy times
- **AND** a later message about the saved roles does not ask again

#### Scenario: No answer keeps the primary
- **WHEN** the host does not answer the other-calendars question
- **THEN** the primary calendar stays the only calendar checked for conflicts and setup continues

#### Scenario: The host adds a calendar
- **WHEN** the host answers yes or names one of the listed calendars
- **THEN** the named calendars are added to the conflict calendars through the same calendar role checks as the web

#### Scenario: Changing weeks
- **WHEN** the host moves to the next week and back in the Week view
- **THEN** the grid stays visible throughout, the next week's events usually show without waiting, and the week returned to shows its events at once

#### Scenario: Answers arrive out of order
- **WHEN** the host moves through several weeks quickly and an earlier week's answer arrives last
- **THEN** the Dashboard shows the selected week's events, not the earlier week's

#### Scenario: Host supplies place and travel over several turns
- **WHEN** the host names an in-person meeting area, says online meetings also work, and later says they travel by bus
- **THEN** the assistant records both meeting modes and transit travel without asking for either again
- **AND** moves to the open-times preview when no other required value is missing

#### Scenario: Setup finishes and tutorial is offered
- **WHEN** the host confirms the open-times preview
- **THEN** the reply starts with a completion marker, shows the booking link on its own line, and presents the optional tutorial as one separate question

#### Scenario: Tutorial is skipped
- **WHEN** the host declines the optional tutorial after saving settings
- **THEN** the earlier setup-completion reply has already shown the labeled booking link and sharing instruction

#### Scenario: Sample tutorial finishes
- **WHEN** the host approves or declines the sample request in the web workspace
- **THEN** the sample closes, the web displays a completion receipt, and the linked messenger receives the completion message
- **AND** the sample card has no request changes or end tutorial button
