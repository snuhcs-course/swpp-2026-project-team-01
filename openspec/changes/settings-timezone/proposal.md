# Proposal

## Why

A host's meeting time zone is proposed during setup from their primary Google Calendar's zone, or the browser's zone when the calendar has none. Once the host confirms setup, Settings → Availability shows the zone read-only, so a wrong confirmed zone (a host who appears in UTC, say) can only be corrected by an operator editing the shared database. The [`host-settings-dashboard`](../host-settings-dashboard/proposal.md) proposal already listed the time zone as a follow-up setting. [Issue #677](https://github.com/snuhcs-course/swpp-2026-project-team-01/issues/677) tracks this change.

## What Changes

- Add **Change** beside "Meeting time zone" in Settings → Availability. It opens the same searchable time zone list that setup uses, in place, opened on the current zone.
- Save the chosen zone through the setup draft command (`setup.update_draft`, `adjust` on `timezone`), as Settings already saves weekly windows. For a ready host the change becomes the confirmed setting at once, with the same notice of whether guests now see it; otherwise it waits in the draft with the reason.
- Only one editor is open at a time: while the time zone or the weekly windows are being edited, the other's button is hidden, and closing Settings with either editor open asks before discarding.
- Weekly windows keep their local times: 09:00–17:00 stays 09:00–17:00 in the new zone.

## Capabilities

### Modified Capabilities

- `host-settings`: settings lets the host change their meeting time zone, saved the same way as weekly windows.

## Impact

Only the web settings dialog changes. No schema, migration, API or agent change: the server already accepts a `timezone` adjustment in the draft and saves a ready host's change. Guests keep using their browser's detected zone.
