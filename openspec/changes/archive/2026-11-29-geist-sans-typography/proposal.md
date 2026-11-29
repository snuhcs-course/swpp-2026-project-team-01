# Use Geist Sans across the site

Tracking issue: [#512](https://github.com/snuhcs-course/swpp-2026-project-team-01/issues/512)

## Why

The current visual convention gives headlines, wordmarks, calendar headings and card questions an editorial serif. The team now wants Geist Sans as the main face throughout the site, with the weight and tight tracking in the supplied Vercel specimen for prominent titles.

## What Changes

- Load Geist Sans for all site text, retain Geist Mono for code, and use a Korean sans fallback for glyphs Geist lacks.
- Set prominent display and menu titles and the live text wordmark to roughly 785 weight and -0.03em tracking; keep smaller UI and body text at readable weights.
- Remove Instrument Serif, Hahmlet and Open Sans from the web font loader and style rules.
- Update [DESIGN.md](../../../../DESIGN.md) as the owning visual convention. Product behavior and copy do not change.

## Scope

The app's landing, sign-in, workspace, guest, booking, consent and legal screens. Existing layout, colors, sizes, and interaction behavior remain as specified except for any minimal fit adjustment caused by the new type metrics.
