## MODIFIED Requirements

### Requirement: Disclosed automatic first scan
Saving calendar roles SHALL start one scan of the saved conflict calendars over the four weeks before and after the scan, without another opt-in question. The analysis card SHALL name the calendars and range read. A failed or partial read SHALL be disclosed with **Analyze again** and **Set up manually**, and SHALL never be treated as free time. Only **Analyze again**, or the host asking Thyme in words to analyze their calendar again (issue #675), starts a new scan. Asking in words SHALL work on the web and in the linked conversation, before and after setup is saved, SHALL start no second scan while one is still running, and SHALL change no setting: a ready host's saved hours stay until the host agrees to a new suggestion.

#### Scenario: Partial failure
- **WHEN** one of two saved conflict calendars cannot be read during the scan
- **THEN** the card names the failed calendar, offers **Analyze again** and **Set up manually**, and suggests nothing from the missing calendar

#### Scenario: Lost scan
- **WHEN** a scan's job exhausts its attempts, or the scan is still pending 15 minutes after it started
- **THEN** the card reports the scan as failed and offers **Analyze again** and **Set up manually**

#### Scenario: Reload does not rescan
- **WHEN** a host reloads `/app` after a completed scan
- **THEN** no new scan starts and the existing evidence is shown

#### Scenario: Analysis asked for in words
- **WHEN** a host whose setup is saved asks Thyme in their linked conversation to analyze their calendar again
- **THEN** a fresh scan of the saved conflict calendars starts, Thyme says it is reading them instead of saying it cannot, and the saved settings do not change

#### Scenario: Asking while a scan runs
- **WHEN** the host asks again while a scan started less than 15 minutes ago is still pending
- **THEN** no second scan starts and Thyme says the calendars are still being read
