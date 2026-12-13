# Proposal

## Why

The Dashboard's five source filters wrap onto a second row on wide screens because their labels and duplicate checkbox and color marks take too much room. Shorter labels and one combined control will make the calendar easier to scan while retaining all five filters.

The Dashboard behavior is defined in the [chat workspace specification](../../../specs/chat-workspaces/spec.md), and its placement in the host workspace is described in the [page list](../../../../documentations/user_experience/04_page_list.md). [Issue #746](https://github.com/snuhcs-course/swpp-2026-project-team-01/issues/746) tracks this change.

## What Changes

- Keep **Google Calendar** and **Sent requests**. Rename the other filter labels to **Bookings**, **To decide**, and **Open times**; use **Open times** in the selected-day details too.
- Remove the redundant **Show** prefix and combine each filter's checkbox and source mark into one visible colored checkbox.
- Keep all five filters directly visible, with their current defaults and behavior.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `chat-workspaces`: Update the visible Dashboard filter labels and combined checkbox presentation without changing what each filter shows.

## Impact

The Dashboard component and styles, its focused UI test, and the chat workspace capability spec are affected. No API, schema, or provider behavior changes.
