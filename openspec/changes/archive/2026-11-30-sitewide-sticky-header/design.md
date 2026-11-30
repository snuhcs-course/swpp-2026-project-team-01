## Context

Pages use two scrolling models: ordinary document scrolling and a viewport-height frame with an internal scroll pane. The landing hero also has a pinned mobile scene. Existing headers are placed at different levels, and the dashboard has a second sticky calendar toolbar.

## Decisions

- Use the opaque `canvas` colour for the header and the existing `hairline` border at rest. No shadow is needed. A shared `site-header` class provides the visual layer; document-scrolling pages use `position: sticky`, while internal-scroll frames keep their header outside the pane. Give the dashboard and Requests titles breathing room below the header.
- Keep the header as a sibling of the landing's pinned hero so it can persist through the whole page. The hero's mobile height and sticky top account for the header.
- Use a shared host navigation control instead of separate settings and hamburger controls. Icon buttons have accessible names and native `title` labels for mouse hover. The current page is represented by the other destination's icon.
- Reuse the existing settings and connected-app content inside one dialog. Place the canonical booking URL returned by setup state in a persistent top row, with click-to-copy feedback and no gap below the row. Divide the remaining controls into Availability (weekly windows and accepting requests), Preferences (meeting preferences, notes and account management), and Connected apps (Google Calendar, messaging and agents), each connected-app group on its own white card. Switching sections does not close the dialog; account deletion and weekly-limit deep links open Preferences.
- Give the dashboard calendar sticky toolbar and day row an offset equal to the header height, at both wide and narrow widths.

## Risks and verification

The mobile landing's pinned animation and the dashboard's nested sticky controls are the main layout risks. Verify both at desktop and phone widths with a real browser. Confirm icon buttons and settings section switch by keyboard, and run build, lint, typecheck, and unit tests.
