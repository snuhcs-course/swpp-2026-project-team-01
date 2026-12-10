## ADDED Requirements

### Requirement: Meeting time zone in settings
The settings dialog SHALL show the host's meeting time zone with a **Change** control that opens a searchable list of time zones, opened on the current zone. Saving a zone SHALL record it in the host's setup draft and, for a host whose settings are already confirmed, save it as the confirmed time zone at once under the same rules and notices as a weekly-window change. Weekly windows SHALL keep their local start and end times in the new zone. Only one of the time zone and weekly-window editors SHALL be open at a time, and closing settings with either open SHALL ask before discarding it.

#### Scenario: Ready host corrects a wrong time zone
- **WHEN** a ready host whose confirmed time zone is UTC chooses Asia/Seoul under Change in settings and saves
- **THEN** Asia/Seoul becomes the confirmed time zone without a separate confirmation, settings says guests now see the new settings, and the time zone line shows Asia/Seoul after a reload

#### Scenario: Cancel leaves the zone unchanged
- **WHEN** a host opens Change, picks another zone and presses Cancel
- **THEN** nothing is saved and the time zone line still shows the earlier zone

#### Scenario: One editor at a time
- **WHEN** the host is editing the time zone
- **THEN** **Edit times** is not offered until the time zone editor is saved or cancelled, and closing settings asks before discarding the edit
