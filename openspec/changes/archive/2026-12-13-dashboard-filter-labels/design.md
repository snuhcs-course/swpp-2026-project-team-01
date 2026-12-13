# Design

## Context

The Dashboard renders five inline labels with a native checkbox and a separate source swatch in each. The source marks already have distinct fill or border patterns, including the dashed received-request and striped open-time treatments.

## Goals / Non-Goals

**Goals:** Keep one visible control per source with the existing filter state, keyboard behavior, and source identity.

**Non-Goals:** Change event kinds, filter defaults, or move a filter into a menu.

## Decisions

- Keep the existing checkbox input inside each label, visually hide that input, and make its adjacent source mark the visible checkbox. This retains native label activation and accessible checked state. Use the existing source-specific fills and borders, adding a checkmark for the checked state and a visible keyboard focus outline.
- Shorten the three agreed labels in the inline row. Keep `Google Calendar` and `Sent requests` verbatim. Use `Open times` in selected-day details so the same overlay has one name.
- Keep the existing wrapping layout on narrow screens; the compact row should fit more widths without assuming a particular viewport.

## Risks / Trade-offs

- The source patterns have different contrast levels. Use dark or light checkmark colors to keep each checked state legible, and retain the text labels so color alone does not convey the source.
