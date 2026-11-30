# Design

Use the existing `next/font/google` Geist variable font in `app/layout.tsx`. Make `--font-display` and the scoped ink display token resolve to the same Geist Sans stack, with system sans fallbacks for Korean glyphs. Keep Geist Mono for code samples only. Remove the three unused font loaders so pages do not download them.

Use `font-weight: 650` and `letter-spacing: -0.03em` for large page/section headings, menu/dialog titles and live text wordmarks, matching the supplied specimen's weight and spacing. Since Geist is a variable font, the intermediate weight is available. Keep body, button and metadata weights as they are. Preserve `word-break: keep-all` on Korean headings; do not use an italic serif accent. Update any component-specific family override, including the host dashboard calendar and request heading.

At mobile widths, size the landing headline at 10cqi and keep its first phrase on one line so the wider Sans face does not strand “that”. Check rendered desktop and mobile landing, sign-in and workspace heading fit, Korean heading wrapping, and build/lint/typecheck.
