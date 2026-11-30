# Balance site typography after the Geist rollout

Tracking issue: [#539](https://github.com/snuhcs-course/swpp-2026-project-team-01/issues/539). Follow-up to [#512](https://github.com/snuhcs-course/swpp-2026-project-team-01/issues/512) and PR #513.

## Why

Live screenshots show the landing footer wordmark clipped, the Geist header wordmark too wide for the mark, and major titles disproportionately large against 17–19px body text. The previous visual-typography change kept serif-era sizes when it changed the face to Geist Sans.

## What changes

- Use Manrope 600 for the live text service wordmark in the header and footer. Keep Geist Sans for all other prose and headings, and Geist Mono for code-like values. Manrope's geometric, softer forms fit the timepiece mark and make the name more compact.
- Make the footer wordmark scale with the available width and remain fully visible on phones, desktop, and ultrawide screens.
- Reduce the page, section, dialog and feature heading sizes across public and workspace screens, preserving the existing 17–19px body scale and the visual hierarchy.
- Update [DESIGN.md](../../../../DESIGN.md) and the visual typography capability spec. No scheduling, auth, or interaction behavior changes.

## References

- [Manrope by Google Fonts](https://github.com/googlefonts/manrope) (OFL 1.1)
- [Visual typography capability](../../../specs/visual-typography/spec.md)
