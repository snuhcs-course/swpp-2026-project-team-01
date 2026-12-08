# Design

`readHostDashboard` already lists the conflict calendars for the period. With complete confirmed settings it also passes those events, with the host's live bookings as busy time, to `hostPreviewIntervals`, the function the setup preview and group meetings use, from the later of the period start and now. The answer carries the result as `openTimes`, a list of instants; it is absent or null when Google Calendar fails or the settings are incomplete, so no free time is inferred from missing data.

Travel time is left out. Host travel legs depend on the meeting's place and are estimated per request with Google Routes; estimating every gap on the Dashboard would multiply Routes calls, and a host who decides the place per meeting has no place to measure from. The owner chose not to explain this in the panel, to keep it uncluttered.

The client cuts each open time into the local days it covers and draws a striped green band behind the events of each day column. The weekly limit only orders candidates, so it does not remove open times.

The side panel becomes `position: sticky` under the header above the 1220px layout breakpoint, with the viewport's remaining height and its own scroll; `overscroll-behavior: contain` keeps the page still when the panel reaches its end. Below the breakpoint it stays under the calendar as before.
