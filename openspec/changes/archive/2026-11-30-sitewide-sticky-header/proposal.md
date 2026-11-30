## Why

The host dashboard header scrolls away and has no boundary, so its logo and controls do not read as navigation. The same site chrome should behave consistently across public, host, and guest pages. The host's two destinations and two utilities are also split between a gear and a hamburger menu despite their small number.

## What Changes

- Make every existing site header a canvas-coloured, hairline-separated bar that remains visible while its page content scrolls, with space before page titles.
- Replace the host hamburger menu with directly visible dashboard/requests, settings, and sign-out icons with hover and keyboard labels.
- Put the booking link at the top of the settings modal, where it copies when clicked. Organize the controls beneath it into Availability, Preferences, and Connected apps sections, with a persistent section navigation on wide screens and a compact section switch on phones.
- Keep the dashboard calendar's own sticky controls below the site header.
- Use the existing Thyme cat for the browser favicon, shortcut icon, and Apple touch icon.

## Capabilities

### New Capabilities

- `site-header`: shared header presentation, responsive host navigation and settings organization.

## Impact

Web app components and styles for landing, sign-in, legal, host and guest routes; no API or database change.

Tracking issue: [#548](https://github.com/snuhcs-course/swpp-2026-project-team-01/issues/548).
