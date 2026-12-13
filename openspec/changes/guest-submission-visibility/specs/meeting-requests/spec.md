## ADDED Requirements

### Requirement: Receiving host sees submitted requests only
A real guest request SHALL become visible and actionable to its receiving host only after the guest explicitly agrees to a proposal. Identification, detail entry, feasibility searches and candidate selection alone SHALL NOT submit it. Receiving-host lists, details, tools, dashboard request blocks and request-specific notices SHALL omit unsubmitted requests. Direct host commands against unsubmitted requests SHALL refuse. A guest's own request access SHALL remain available.

#### Scenario: Guest is still choosing
- **WHEN** a guest supplies details and searches or selects candidates without agreeing
- **THEN** the receiving host sees no request, count, calendar request block or request-specific notice and cannot inspect or mutate it by ID

#### Scenario: Guest submits
- **WHEN** the guest explicitly agrees to the current proposal
- **THEN** the request appears in the host's approval queue and the normal approval notice may be sent

#### Scenario: Changes after submission
- **WHEN** a submitted request is reopened or a confirmed meeting is being changed
- **THEN** its previous agreement keeps it visible to the host while current agreement and approval requirements still apply

#### Scenario: No selectable time before submission
- **WHEN** a feasibility search has no selectable times, including a full-week limit before the first agreement
- **THEN** the unfinished request is not automatically exposed or sent to the host for an exception and the guest may give other dates

#### Scenario: Tutorial
- **WHEN** the host starts a sample request tutorial
- **THEN** its existing host visibility and decision flow remain available
