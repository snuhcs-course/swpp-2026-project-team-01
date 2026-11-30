# Keep the Dashboard day visible

Tracking issue: [#542](https://github.com/snuhcs-course/swpp-2026-project-team-01/issues/542). Follow-up to [#482](https://github.com/snuhcs-course/swpp-2026-project-team-01/issues/482).

## Why

When a host's weekly windows and events end early, the Week grid can stop near 14:00 and leave a large empty area below the calendar on a full-screen desktop. The pending received-request source is amber even though the Dashboard's other source treatments follow the product's ink-blue palette.

## What changes

- Keep at least 08:00–19:00 visible on wide screens, extending earlier or later for open hours and timed events; keep the activity-based compact range on narrow windows and phones.
- Give **Requests to decide** a soft blue, dashed treatment across its filter key, week and month blocks, agenda item and detail badge. Keep its text and dashed shape distinct from other sources.
- Update the [Dashboard capability](../../../specs/chat-workspaces/spec.md) and [visual design](../../../../DESIGN.md).

No booking or scheduling rules change.
