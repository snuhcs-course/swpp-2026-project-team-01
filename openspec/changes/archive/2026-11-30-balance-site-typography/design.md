# Design

Load Manrope Latin once through `next/font/google`, expose its CSS variable on the root, and use a dedicated `--font-wordmark` token for the existing live text wordmark selectors. Weight 600 with modest negative tracking keeps the name legible beside the small clock mark; the visual specimen was compared with Plus Jakarta Sans and DM Sans at header size. The app's body and display headings remain Geist Sans.

The footer is a decorative repetition of the live text name. Its current `250px` cap and `white-space: nowrap` exceed the 1440px footer container and `overflow: hidden` clips letters. Scale it using a smaller fluid size and cap chosen from measured Manrope text width, then check no clipping at 320, 390, 768, 1440 and ultrawide widths.

Apply a coherent title scale: hero around 72–80px at desktop, page headings around 44–48px, sections around 44–48px, feature titles around 34px, dialog titles around 30px. Keep body at 17px and lead at 19px. Reduce mobile sizes only where the current title no longer balances the body or exceeds its container. Preserve the landing's two-line phrase and existing accessible names.

Build, lint, typecheck, unit tests and OpenSpec validation. Inspect representative landing, sign-in, handoff, legal, workspace and footer screens in Chromium at phone, desktop and ultrawide widths; verify the header/footer wordmark and that headings do not overflow.
