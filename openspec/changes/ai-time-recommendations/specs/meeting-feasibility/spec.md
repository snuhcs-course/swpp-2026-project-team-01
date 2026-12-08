# Spec Delta

## ADDED Requirements

### Requirement: Preference-aware AI ordering of offered times
During an ordinary candidate search with at least two offered times, when a request states time preferences or the requester uses their own host scheduling preferences, an available ranking model SHALL receive only already feasible candidate IDs, candidate times in both parties' timezones, and bounded scheduling preference signals. Its result SHALL only change the order within the existing deterministic rank set by the host's weekly-load and trip preferences, the requester's stated `prefer` and `avoid` rules, and the guest-host's own preferences, in that order. The first three offered times SHALL retain the existing spread across days and parts of a day. A model result SHALL NOT add a candidate, move one across a deterministic rank, or authorize selection, agreement or booking. The requester projection SHALL contain no host-private preference signal or model rationale.

#### Scenario: Requester preference within a host rank
- **WHEN** several feasible times have the same deterministic rank and the requester prefers the afternoon
- **THEN** the model may put an afternoon time first, and the first three are still spread across available days and parts of a day

#### Scenario: Host priority before requester preference
- **WHEN** one feasible week is below the host's weekly limit and another is at the limit but matches the requester's preference
- **THEN** times in the week below the limit remain ahead of the full week, regardless of the model's order

#### Scenario: Guest-host preferences
- **WHEN** the requester uses their own host calendars and preferences
- **THEN** those preferences continue to order times after the receiving host's priorities and the requester's stated preferences, while the model may order only otherwise tied times
- **AND** the guest-host preference signals do not appear in the receiving host's record, view or assistant context

#### Scenario: Invalid or unavailable model result
- **WHEN** ranking is unavailable, invalid, or fails before the shared evaluation deadline
- **THEN** the service offers the same feasible candidates in deterministic order and shows no invented recommendation rationale
- **AND** if the shared evaluation deadline expires, the evaluation publishes no candidates under the existing deadline rule

#### Scenario: No preference signal
- **WHEN** the requester states no time preference and has no guest-host preferences
- **THEN** the default two-week search keeps its deterministic spread and does not require a model call
