# Show the times open to guests on the Dashboard

Tracking issue: [#645](https://github.com/snuhcs-course/swpp-2026-project-team-01/issues/645).

## Why

The Dashboard shows a host's Google Calendar and Find Me a Time meetings, but not which times a guest could still book. The host has to work that out from their hours, buffers and events, or ask Thyme for a preview. On a long week the side panel also scrolls away with the calendar, so the selected day's details leave the screen.

## What changes

- Shade the times still open to guests in the Week view, behind the events, with an **Open to guests** source filter, and list the selected day's open times in the side panel.
- Compute them on the server with the same host-only computation as the setup preview: the weekly hours with any week overrides, minus conflict-calendar busy time and live bookings widened by the buffers, gaps shorter than the meeting length and the past. Show none when Google Calendar cannot be read or the settings are not confirmed.
- On wide screens, keep the side panel below the header while the page scrolls, and let it scroll on its own under the pointer.
- Update the [Dashboard capability](../../../specs/chat-workspaces/spec.md) and [visual design](../../../../DESIGN.md).

No booking or scheduling rules change.
