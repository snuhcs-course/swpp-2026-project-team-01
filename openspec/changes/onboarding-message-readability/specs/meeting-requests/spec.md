## MODIFIED Requirements

### Requirement: Optional sample request after host onboarding

The service SHALL offer a newly onboarded host one optional request-review tutorial after the first successful setup save. The offer SHALL explain that a pretend guest sends a sample request and no real person is messaged. The host SHALL be able to accept or skip it on the web or in their linked messenger. The web sample request SHALL offer only approval and decline. Either web action SHALL finish the tutorial, remove the sample from the inbox, show a completion receipt, and send the host's linked messenger a completion message. No booking, calendar event, guest notification, request creation quota, or meeting quota SHALL be used.

#### Scenario: The offer explains the tutorial

- **WHEN** the first setup save offers the tutorial
- **THEN** the offer explains that a pretend guest sends a sample request, nobody real gets a message, and asks whether to try it

#### Scenario: Practice reviewing a request

- **WHEN** the host accepts the tutorial
- **THEN** a marked sample request appears with approval, decline and details on the web
- **AND** the host can ask Thyme about its requester, details or example times in the linked messenger

#### Scenario: Finish practice

- **WHEN** the host approves or declines the sample on the web, or finishes it in the linked messenger
- **THEN** the tutorial ends and the sample disappears from the inbox
- **AND** it creates no booking, sends no guest notification, and uses no request creation or meeting quota

#### Scenario: Practice reviewing a request on the web

- **WHEN** the host accepts the tutorial
- **THEN** a marked sample request appears with approval and decline actions and its details
- **AND** no request changes or end tutorial action appears on the web sample card

#### Scenario: Finish practice on the web

- **WHEN** the host approves or declines the sample
- **THEN** the tutorial ends, its sample disappears from the inbox, and the web and linked messenger clearly say it is complete
- **AND** no booking, calendar event or guest notification is created
