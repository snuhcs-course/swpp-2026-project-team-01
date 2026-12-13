## ADDED Requirements

### Requirement: Host booking changes remain private until shared
Opening or saving a host's web change editor for a confirmed future meeting SHALL NOT reopen the request or alter the confirmed meeting. A pending suggestion SHALL remain private. Explicit sharing SHALL atomically reopen the request, apply the draft and start the existing checked proposal flow while retaining the confirmed original meeting. A stale draft SHALL NOT overwrite intervening changes.

#### Scenario: Cancel an editor
- **WHEN** a host opens Change meeting and closes the editor without sharing
- **THEN** the request remains booked and the existing receipt appears without the editor or calendar

#### Scenario: Discard a saved draft
- **WHEN** a host saves a private suggestion and selects Keep current meeting, whose explanation says the unshared draft is discarded
- **THEN** only that pending draft is discarded and the original booking receipt appears without a provider mutation, guest notice or calendar editor

#### Scenario: Share the draft
- **WHEN** the host shares a current pending draft for a future booked meeting
- **THEN** the request reopens and its evaluation is published atomically, the revision advances once, and the original confirmed event remains until the normal new agreement, approval and booking complete

#### Scenario: A stale draft or started meeting
- **WHEN** the request or proposal has changed since drafting, or the confirmed meeting has started
- **THEN** sharing is refused without modifying the request, booking or provider event

#### Scenario: Legacy unshared opening
- **WHEN** a host discards an unshared draft from an earlier eager host reopening and no request revision or current proposal has changed since that opening
- **THEN** the request returns to booked with its original confirmed meeting

#### Scenario: Preserve intervening work
- **WHEN** a host discards a legacy pending draft after later request edits or proposal changes
- **THEN** the draft is discarded without restoring an older request state or overwriting that work

#### Scenario: Original meeting is cancelled while a draft exists
- **WHEN** the guest or host cancels the confirmed original meeting while a private host draft is pending
- **THEN** the pending draft is retired and the cancelled receipt is shown without a stale draft review
