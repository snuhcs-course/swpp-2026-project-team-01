---
title: Find Me a Time — Visual Design
date: 2026-11-29
status: Geist Sans ink design with a Plus Jakarta Sans wordmark and the landing's first screen from "G"; awaiting review by the design owner
colors:
  canvas: "#F6F7F9"
  surface: "#FFFFFF"
  ink: "#1E2430"
  body-ink: "color-mix(in srgb, #1E2430 85%, #F6F7F9)"
  muted-ink: "#586172"
  primary: "#2C3E63"
  primary-hover: "#243453"
  primary-pressed: "#1C2A44"
  on-primary: "#FFFFFF"
  soft-surface: "#E7EAF0"
  botanical: "#7B8BA8"
  hairline: "#D4D9E2"
  input-border: "#7B8BA8"
  focus: "#2C3E63"
  logo: "#4A5E85"
  destructive: "#9B3F35"
  warning: "#77591F"
  success: "#3F6142"
  panel: "#2C3E63"
  panel-bubble: "#3A4D74"
  panel-me: "#DCE3F1"
  panel-mist: "#C3CEE4"
  night: "#1E2430"
  night-raise: "#283041"
  night-muted: "#A9B3C5"
  night-accent: "#93A9D6"
typography:
  display: "Geist Sans 650, -0.03em tracking; Korean sans fallback"
  wordmark: "Plus Jakarta Sans 700, -0.045em tracking; live English text"
  body: "Geist Sans, Korean sans fallback, system-ui"
  mono: "Geist Mono, ui-monospace, monospace (code and code-like values)"
  scale: { small: 13px, ui: 15px, body: 17px, lead: 19px, h3: 22px }
rounded:
  small: 6px
  field: 10px
  menu-item: 10px
  card: 16px
  bubble: 22px
  bubble-tail: 6px
  board: 24px
  button: 9999px
spacing: [4, 8, 12, 16, 24, 32, 48, 64, 96]
material:
  background: flat cool paper
  texture: none
  resting-shadow: none
---

# Find Me a Time — Visual Design

## Scope and ownership

This document defines the look of every screen: the landing, the iMessage and WhatsApp start and link step, the `/app` host workspace and setup, the host's requests, the settings dialog, the guest's booking-link landing (`/[handle]`) and booking page (`/booking/…`), sign-in, the legal pages and the unavailable page. It describes the direction called "D", a Geist Sans spread with a live conversation, which replaced the condensed Big Shoulders landing in November 2026. On 2026-11-04 the landing's first screen moved from the spread to "G": the headline centred over a faint week of calendar, with glass cards of what Thyme does in two columns around it. Sign-in keeps the spread.

The 2026-10-12 kickoff gave the design system and UX flow to 은우, who chose on 2026-10-29 to make the ink palette the direction for every screen. D and G keep that palette and change everything else: type, shapes, surfaces and the landing's layout. **This change needs 은우's review as design owner before it is treated as settled.**

**Find Me a Time** is the product; **Thyme** is its scheduling assistant. The [design principles](documentations/03_design_principles.md) own interaction direction. The [one-pager](documentations/01_one_pager.md), [PRD](documentations/02_product_requirements.md), and [capability specifications](openspec/specs/) own product scope and behavior. Visual styling must preserve their consent, privacy, and booking rules.

The earlier serif spread followed [orchid.ai](https://orchid.ai), [gradient-labs.ai](https://gradient-labs.ai) and editorial pages collected on A1 Gallery; the landing's floating cards followed Daisy AI and Superpower on [supahero.io](https://supahero.io). For component structure, message and composer interactions, study the Vercel chatbot and the eve chat template listed in the [reference repositories](documentations/technical_specification/02_frontend_architecture.md#reference-repositories) and adapt their shapes to this document.

**Where it is implemented.** The tokens live on `:root` in `apps/web/app/globals.css`, mapped onto the shadcn roles, so every Tailwind screen takes them. The shared recipes (pill buttons, chat bubbles, dialogs, menus, the wordmark lockup and the switch) are in the same file and in `apps/web/components/ui/`. The ink screens' own parts (link step, send panel, guest booking-link landing and web chat frame) are in `apps/web/app/_components/ink/ink.css` under `.ink`; the landing and the sign-in spread are in `landing.css`, and the landing's first screen in `landing-float.css`.

## Mood

Calm editorial paper with confident ink-blue and ink-night surfaces. The conversation is the hero: Thyme's messages are shown, not described. A bold Geist Sans headline sets the tone at a size balanced with its supporting copy; smaller text stays at comfortable sizes. The page should feel quiet, assured and easy to act on.

## Logo

The blue Thyme cat (`apps/web/public/thyme/blue-128.png`) sits next to the live wordmark "Find Me a Time" in `primary` ink blue, Plus Jakarta Sans at weight 700 and 28px (24px on phones), with -0.045em tracking. The cat's box is 36px (32px on phones), giving its face room to read beside the text. `.wordmark-lockup` in `globals.css` draws the same lockup for Tailwind screens from one text node, so a heading or link keeps "Find Me a Time" as its accessible name. The ink screens use the same asset and face. The landing footer uses the same face, colour and tracking at a responsive size that fits the available content width.

The browser favicon, shortcut icon, and Apple touch icon use the same blue cat PNG. The previous Eve glyph icons are no longer part of the site chrome.

Thyme's profile picture is a hand-drawn cat (2026-11-26 meeting): the same character beside Thyme's replies in the web conversations, on the landing's example conversation, in the email signature and as the messenger profile photos. `THYME_AVATAR` in `lib/contracts/thyme-avatar.ts` picks it (blue now, pink also drawn); the files are in `apps/web/public/thyme/`. Show the cat on its own at 40–44px, with no circle, backdrop or crop behind it (the messengers crop their profile photos round themselves). It is decorative where the name "Thyme" sits beside it.

Two more drawings of the same cat close some of Thyme's messages on the guest's web conversation, like the mark at the end of a magazine piece ([`thyme-mood-cats`](openspec/changes/thyme-mood-cats/proposal.md)): the happy cat after a recorded decision, the sorry cat after Thyme's own mistake. Each sits as a 48px sticker on the bubble's bottom-right corner, tilted 8°, with a faint 1px drop shadow, at most one per message. Never draw them smaller than 36px: below that the two faces read the same. They are decorative.

For the service lockup:

- Keep the mark and the wordmark as separate elements. The wordmark is live text.
- Do not stretch, rotate, add shadows, enclose the mark in a badge, or animate it as a loading indicator.
- When the logo is the only content of a home link, give the link an accessible product-name label. When nearby text already identifies it, treat the image as decorative.

## Colors

| Role | Token | Value | Usage |
| --- | --- | --- | --- |
| Paper | `canvas` | `#F6F7F9` | Page background |
| Clean surface | `surface` | `#FFFFFF` | Cards, Thyme's bubbles on paper, inputs, menus |
| Ink | `ink` | `#1E2430` | Headings, labels, important details |
| Running text | `body-ink` | ink 85% over canvas (`#3E444E`) | Paragraphs and ledes, a step lighter than headings |
| Secondary ink | `muted-ink` | `#586172` | Supporting copy, metadata, captions |
| Action ink blue | `primary` | `#2C3E63` | Primary buttons, links, the emphasised headline line, selected controls |
| Hover / pressed | `primary-hover`, `primary-pressed` | `#243453`, `#1C2A44` | Primary states |
| Light action text | `on-primary` | `#FFFFFF` | Text and icons on primary fills |
| Soft surface | `soft-surface` | `#E7EAF0` | Boards behind cards, tonal buttons, rows inside cards |
| Slate line | `botanical` | `#7B8BA8` | Field and composer boundaries |
| Decorative line | `hairline` | `#D4D9E2` | Outline of the language pill; never a list divider |
| Field boundary | `input-border` | `#7B8BA8` | Input, select and unselected control outlines |
| Focus | `focus` | `#2C3E63` | Keyboard focus outlines |
| Logo | `logo` | `#4A5E85` | Kept for printed and single-colour uses; the screen lockup uses the blue cat image |
| Error / attention / success | `destructive`, `warning`, `success` | `#9B3F35`, `#77591F`, `#3F6142` | Status text and tinted notices |
| Ink-blue page | `panel` | `#2C3E63` | The landing's conversation band and sign-in's conversation page |
| On the page | `panel-bubble`, `panel-me`, `panel-mist` | `#3A4D74`, `#DCE3F1`, `#C3CEE4` | Thyme's bubble, the person's bubble, quiet text |
| Ink night | `night` | `#1E2430` | The agent section and every agent prompt |
| On the night | `night-raise`, `night-muted`, `night-accent` | `#283041`, `#A9B3C5`, `#93A9D6` | Raised block, quiet text, links |

The token name `botanical` is kept from the earlier palette so code and this document keep matching. Its value is a muted slate.

The person's own message uses `panel-me` everywhere, on the ink-blue page and on paper, so "me" looks the same in every conversation.

**Contrast.** Ink on canvas 14.51:1, running text on canvas 9.15:1, muted-ink on canvas 5.82:1 and on soft-surface 5.17:1, on-primary on primary 10.63:1, primary on soft-surface 8.82:1, the legacy `logo` token on canvas 6.06:1. On the ink-blue page: canvas 9.91:1, panel-mist 6.71:1, canvas on panel-bubble 7.86:1, ink on panel-me 12.07:1 (muted-ink on panel-me 4.84:1). On the night: canvas 14.51:1, night-muted 7.36:1, night-accent 6.58:1, canvas on night-raise 12.33:1. Error, warning and success text each exceed 6:1 on the canvas. Slate line is 3.21:1 on the canvas, enough for essential control boundaries but not for small text; the hairline is 1.32:1 and is never the only boundary of a control. `apps/web/app/theme.test.ts` checks these pairs against the shipped stylesheet.

**Exceptions:** the Google sign-in button follows Google's dark button specification (fill `#131314`, stroke `#8E918F`, label `#E3E3E3`, coloured G), shaped as a pill like every other button. The link step shows Messages' and WhatsApp's own colours where it depicts them: the green glyphs and the blue (or WhatsApp green) bubble of the message preview.

## Paper and surfaces

The site header stays visible while the page scrolls. It uses the white `surface` and a one-pixel `hairline` bottom border so the brand and navigation are distinct from the cool paper. Page titles begin with generous space below the header. Viewport-height workspaces keep the header outside their internal scroll pane. On the host Dashboard and Requests screens, the other destination, Settings, and Sign out are visible as icon controls with labels on hover and keyboard focus. Beneath the Dashboard title, **Your booking link**, the host's `/{handle}` URL, its copy icon and its handle-edit icon share one white row; the full URL copies on click or touch even when its text is truncated, and a check icon confirms success. Settings contains Availability, Preferences, and Connected apps without repeating the link; on desktop the menu appears in a left rail, and on phones in a compact row. A host agent shares `/agent/{handle}`, which opens the same public booking page. The dashboard calendar's sticky controls sit below the site header.

The paper is flat. There is no grain or texture layer, and nothing at rest casts a shadow. Surfaces separate by tone:

- **Paper** (`canvas`) is the page.
- **White cards** (`surface`, 16px) sit on paper or on a soft board. A conversation card is a white 24px board in the thread.
- **Soft boards** (`soft-surface`, 20–24px) hold white cards: the landing's feature pictures, the send panel, the settings dialog.
- **Rows inside a white card** take `soft-surface`, separated by gaps or 2px white dividers instead of hairlines.
- **The ink-blue page** (`panel`) carries a live conversation; **the ink night** (`night`) carries agent prompts and the agent section.

Floating menus, the popup and dialogs are the only surfaces with a shadow (`--float-shadow`, `0 24px 60px rgb(30 36 48 / 0.18)`). The one exception is the landing's first screen: its cards are glass over the calendar week, blurring and tinting what passes under them (`backdrop-filter: blur(18px) saturate(180%)`, a white gradient fill, a bright inner top edge) with a soft `0 12px 36px` shadow, and solid white where `backdrop-filter` is not supported.

## Typography

| Role | Face | Size | Weight | Line height | Usage |
| --- | --- | --- | --- | --- | --- |
| Display | Geist Sans | Landing `clamp(40px, 5cqi, 80px)`; sign-in up to 80px; 10–11cqi on phones | 650 | 0.96–0.98 | Landing headline, sign-in title |
| Display, Korean | Geist Sans with Korean sans fallback | `clamp(34px, 4.2cqi, 72px)` (landing `clamp(36px, 4.4cqi, 72px)`); 8.2–8.6cqi on phones | 650 | 1.2 | Same, in Korean |
| Page heading | Geist Sans | Usually 32–48px responsive; legal up to 56px and unavailable up to 72px | 650 | 1.02–1.08 | Link step, handoffs, booking, legal and unavailable pages |
| Section heading (h2) | Geist Sans | Usually 30–48px responsive | 650 | 1.04–1.1 | Landing and legal sections; dialog titles at 30px |
| Card question | Geist Sans | 24px | 650 | 1.15 | The one question on a conversation card |
| h3 | Geist | 22px | 600 | 1.3 | Step titles; feature titles use bold Geist Sans up to 34px |
| Lead | Geist | 19px (17px on phones) | 400 | 1.55–1.6 | Text under a headline, feature descriptions |
| Body and conversation | Geist | 17px | 400 | 1.45 in bubbles, 1.6 in paragraphs | Paragraphs and messages |
| UI | Geist | 15px | 500–600 | 1.45 | Buttons, navigation, labels, menu items |
| Small | Geist | 13px | 400–600 | 1.5 | Timestamps, captions, badges, fine print |
| Code | Geist Mono | 13–17px | 400 | 1.5–1.6 | Code and code-like values: agent prompts, link messages, handles |

Tailwind's `text-xs`, `text-sm`, `text-base`, `text-lg` and `text-xl` are mapped to 13, 15, 17, 19 and 22px in `globals.css`, so the shared components follow this scale. `font-display` is Geist Sans at weight 650 with -0.03em tracking. `font-wordmark` is Plus Jakarta Sans at weight 700 with -0.045em tracking. Korean glyphs use the sans fallback and headings keep `word-break: keep-all`.

The emphasised line of a display heading (the landing's second headline line, an `<em>` in a `font-display` heading) is upright in `primary`. Display tracking is -0.03em; body text uses normal tracking. Inputs use at least 16px text so iOS does not zoom. Use tabular numerals for times, codes, phone numbers and step numbers. Avoid display weight in dense controls and Geist Mono outside code-like values.

## Layout and spacing

Use a 4px spacing foundation with the frontmatter scale. Gutters are `clamp(20px, 4.4cqi, 64px)` on the landing and `clamp(20px, 5cqi, 56px)` on the ink screens, at least 16px on a phone. Content centres within 1440px on the landing and 1120px elsewhere; the chat column is 720px, handoff screens about 520px, ledes about 40 characters per line.

Layout responds to the width of the page container (container queries) on the ink screens and to the viewport on Tailwind screens:

- **Above 1180px:** the landing's first screen holds the headline in the middle and its cards in two 272px columns at the sides.
- **1180px and below:** the landing's cards gather in a centred row under the way in.
- **Above 900px:** sign-in is a spread, paper 3fr and the ink-blue page 2fr. Feature rows alternate text and picture.
- **900px and below:** the spread stacks: the pitch, then the ink-blue page. Feature rows, the steps and the agent section become one column.
- **600px and below:** phone sizes: the Google button and handoff buttons are full width, the headline wraps, controls are at least 44px. The landing's first screen is pinned for 360px of scrolling: the cards lie in a heap on one day's calendar, scatter as the page scrolls, and the headline rises into their place.

The host web has no conversation with Thyme; the guest's booking conversation keeps the current exchange and composer easy to reach. Give scheduling proposals a clear order: meeting context, proposed date and timezone, duration, location, current state, and permitted next actions. Styling does not change which details or actions each actor may access.

## Shapes and elevation

- **Buttons are pills** (9999px): primary ink blue, tonal secondary (`soft-surface`), the Google dark button, the language pill (hairline outline), copy buttons and tabs.
- **Fields** (inputs, selects, textareas) are 10px with the slate boundary; the composer is 16px.
- **Cards** are 16px; **conversation cards and dialogs** are 24px boards; **soft boards** are 20–24px.
- **Chat bubbles** are 22px with a 6px tail corner on the speaker's side (bottom left for Thyme, bottom right for the person).
- **Menus** are 16px with 10px, 44px-high rows.
- Avatars, badges and counters are round; Thyme's cat is the exception and stands without a circle.

Do not add hairline lists, glossy highlights, glass effects, simulated paper, or resting shadows; the landing's glass cards are the one exception.

## Component recipes

| Component | Treatment |
| --- | --- |
| Primary action | Ink-blue pill, white 15px/600 label, 44px in the app and 52px on landing and handoff screens, darker hover and press |
| Secondary action | `soft-surface` pill, ink 15px/600 label, no border; hover tints toward ink blue |
| Google sign-in | Google's dark spec as a pill, 52px, the coloured G 12px before the label; full width on phones |
| Text link | Ink blue with a 1px underline at a 4px offset; a muted variant for low-priority exits such as "Go to your workspace" |
| Input | White, slate boundary, 10px radius, persistent label, 16px+ text, inline help that turns into the error |
| Composer | White, slate boundary, 16px radius, 44px round ink-blue send button with a disabled state |
| Thyme's message | White bubble on paper (`panel-bubble` on the ink-blue page), 22px with the bottom-left tail, "Thyme" above |
| Person's message | `panel-me` bubble with ink text, aligned right, bottom-right tail |
| Conversation card | One open at a time, after the latest message: a white 24px board, an optional 13px label, one question in bold Geist Sans 24px, the proposed value with its source badge, one short reason, then pill actions. Once answered it becomes a one-line receipt that stays in the history (on the guest pages, the guest's own `panel-me` bubble with **Change**, [`guest-flow-completion` U12](openspec/changes/guest-flow-completion/proposal.md#decisions)). Long editors scroll inside the card with their actions kept in view ([one thing at a time](documentations/03_design_principles.md#4-one-thing-to-think-about-at-once)) |
| Agent prompt | The ink night: a 20px block, mono 15–17px in canvas, a white pill **Copy** button; scrolls past eight lines |
| Send panel and popup | A soft 24px board: the bold Geist Sans heading, the Messages-style preview, then one white card per route (Open Messages, the QR code, **Copy**); a popup on a computer, the full screen on a phone |
| Language menu, account menu | A pill or icon button opens a 16px white menu with 44px items |
| Settings dialog | A soft 24px board with a bold Geist Sans title; each setting a white 16px card |
| Request list item | A white 16px card on paper; received requests expand in place to show meeting details and the current decision controls |
| Notice | A 16px tinted block (`destructive` or `warning` at 8–10% over white) with text in the same colour role; never colour alone |
| Status badge | Round, 13px/600, tinted fill with ink-blue or status text |

The signed-in **Requests** list combines directions in the existing 720px paper column. Above the white cards, a soft pill track filters **All**, **Received**, and **Sent**, each with its count. A received card names the requester and uses a filled ink-blue **Received request** tag with a left arrow. A sent card names the receiving person and uses an outlined ink-blue **Sent request** tag on white with a right arrow. Direction remains explicit in text, including when color is unavailable. The card's right side carries status: **Needs your decision** uses clear red `#C62828`, **Awaiting approval** replaces role-specific wording for a sent request, and **Booked** uses success green. Purpose and proposed time follow the name; an unknown time says **Time not set yet**. A sent card with an expired private link keeps its summary and says **Private request link expired** without an action.

Prefer the shared variants (`Button`, `Bubble`'s `me` variant, `SetupCard`, `GuestCard`, `.wordmark-lockup`) over scattering colour and type overrides at call sites.

## Screens

- **Landing (`/`, `/?flow=imessage`, `/?flow=whatsapp`).** The wordmark, the language pill and **Sign in** over a faint week of calendar (day columns, hour rows, pale meeting blocks and the "now" line, at 55% and faded out behind the headline). Centred on it, the headline "The assistant that / *negotiates your meetings.*" (ko "미팅 시간을 / 대신 협상하는 비서."), a one-sentence lede, the Google start with no Calendar box (or the messaging start) and the link down to the agent section. Glass cards stand in two columns at the sides: on the left a guest's question, Thyme's reply, a meeting with its travel time and the host's OK; on the right the times the guest sees, a proposal awaiting approval and "No account". Below, on an ink-blue band, Thyme's six example conversations play one line at a time under a bold Geist Sans caption naming the feature each shows, with selectable progress ticks below. Privacy (guests see offered times, not private events or rules) and account-free guest access (a labeled guest-side conversation from a booking link, local times and a question about seeking host approval) each have an example in this same band. Then "Thyme handles the back-and-forth": three feature rows (negotiation, travel context, approval), each retaining its full-size made-up picture built from the product's own parts on a soft board; three steps beside large bold numerals; the full, visible agent section on the ink night, reached by the top `#agent` link, with its prompt, copy action and `/SKILL.md` link; and a footer under a large Plus Jakarta Sans wordmark that fits within the content gutters. All names in the pictures are made up.
- **Sign-in (`/app` signed out).** The same spread: "Your workspace", the bold Geist Sans title, one line, any notice, and **Continue with Google**, beside the live conversation.
- **Link step and messaging start.** A centred handoff column on paper: bold Geist Sans heading, lede, two pill choices (iMessage, WhatsApp) or the send panel, the status mark while waiting, the received code in bold Geist Sans numerals.
- **Host workspace (`/app`).** The wordmark lockup, a link to `/app` on every signed-in host page, and icon buttons in a quiet top bar, no conversation and no composer: one card at a time in a 720px column (the share links and the sample request offer for a ready host, or "Finish setup with Thyme in your messaging app" and the messaging card for an incomplete one). Requests combines received and matched sent cards with direction tags and filters. A received card expands in place to show meeting details and authorized actions without a host request chat; a sent card with a live private link opens the existing guest workspace. The calendar Dashboard shows timed sent requests with their state and an outlined blue source treatment. On wide screens its Week view shows at least 08:00–19:00, extending for earlier or later open hours and events so a short week does not leave the page half empty. Below the side-by-side layout breakpoint, the grid uses only the hours needed for that week, so a narrow window or phone stays compact. The times still open to guests lie behind the events as a faint green diagonal stripe (`#8FC3A3` at low opacity, with a 2px solid left rule), filtered by **Open to guests**; the side panel lists the selected day's open times in a soft green box (`#F3FAF6`) under the event count. Above the breakpoint the side panel stays under the header while the page scrolls, and scrolls on its own under the pointer. A received request that needs the host's decision appears at its proposed time as a soft blue block (`panel-me` fill, `botanical` dashed left rule, `primary` text) labeled "From {requester} · To decide", filtered by **Requests to decide**; its details list Proposed time · From · Purpose with **Open request**, and say it is not booked until approved. Changing periods keeps the grid and shows **Loading events…** in a white pill over the event area until that period's events arrive. A booked Find Me a Time meeting names its guest next to the time in its week block (on one line for a short block), and its details list When · Length · Mode · Place or Meeting link · With in small muted labels over 12px values, then an underlined ink-blue **Open request** link. While an expanded received request shows a proposal, a suggestion, a private search's open times or **Request changes**, the host's week sits beside the card (under it on a narrow screen, one day with a day switcher on a phone) in the Dashboard's Week colours, with the request's times as white blocks outlined in ink blue and tagged **Proposed**, **Your suggestion** or **New time**, inset beside any event they cover; open times are filled ink blue. The Requests column widens to 1152px while a request is open. When received requests need the host's decision, a round `#C62828` count with white 11px/600 text sits on the menu button's corner and at the end of the **Requests** item, capped at **9+**. While `/app` or `/app/notes` reads the session, the page shows only its background, with a muted 14px "Loading your workspace…" that appears after 600ms.
- **Guest booking link (`/[handle]`) and booking page (`/booking/…`).** The booking-link landing is a handoff screen with the host's name in bold Geist Sans, two pill choices and the agent prompt on the night. The web chat uses the host workspace's conversation parts; the request details open as a soft panel over the right side. **Choose a time** is the same week grid on a white 16px board: the time zone, length and place said once above it, each offered time a filled ink-blue block with its 24-hour time, trip-dependent times dashed in `warning` and tagged **Trip?**, and the guest's own busy times, when a calendar is connected, as striped slate blocks titled only **Busy**. Under the grid, a soft **Several times work?** row opens checkboxes to tick up to three times, each with any note about it, and **Offer these N times**; a ticked time is tagged **✓ Also works** on the grid.
- **Guest booking link (`/[handle]`) and booking page (`/booking/…`).** The booking-link landing is a handoff screen with the host's name in bold Geist Sans, two pill choices and the agent prompt on the night. The web chat uses the host workspace's conversation parts; the request details open as a soft panel over the right side.
- **Legal and unavailable pages.** Paper, the wordmark lockup, a large bold Geist Sans title and section headings over 17px running text.


The reference captures below show layout and colour from the earlier iteration; the typography above governs the current site.

![The landing at 1440px](documentations/assets/design/landing-1440.jpg)

The other screens at 1440px (landing, sign-in, link step, request review, settings, booking link, booking page, Korean privacy), [768px](documentations/assets/design/screens-768.jpg) and [390px](documentations/assets/design/screens-390.jpg):

![Screens at 1440px](documentations/assets/design/screens-1440.jpg)

## Voice and motion

Use direct, warm copy: "Send Thyme one message," "Go to your workspace," or "Your calendar is connected." Show Thyme as the assistant identity and Find Me a Time as the product identity. Describe pending, proposed, approved and booked states accurately; only report success once the service confirms it.

Use 150ms colour transitions on controls. On a phone the landing's cards scatter with scroll position, not on a timer. On the ink-blue page bubbles pop in over 320ms after a typing mark and captions fade in over 400ms; cards rise 4px over 160ms; the received code slides in over 320ms and the status mark draws once. The live conversation holds still while hovered, focused or off screen. Under `prefers-reduced-motion` every thread shows whole, transitions and animations stop, and the phone landing shows the card heap and then the headline, nothing pinned or scattered.

## Responsive and accessible behavior

- Use at least 44px touch targets for primary controls, menu items and icon actions on phones. Give icon-only buttons accessible names.
- Keep a visible 2px solid focus outline with a 3px offset (canvas on the ink-blue page, `night-accent` on the night).
- Target 4.5:1 contrast for normal text and 3:1 for large text and essential control boundaries.
- Allow text to wrap, labels to expand, and long names and links to break. Avoid horizontal page scrolling at 320px and at 200% zoom.
- Korean headings keep words whole (`word-break: keep-all`).
- Stack proposal details and actions on small screens; keep timezone labels visible. Account for the mobile keyboard and safe-area inset around the composer.
- Pair status colour with text, preserve semantic headings and field labels, and announce pending and error states without interrupting reading.

## Do's and don'ts

**Do:** set headings in bold Geist Sans, keep running text in Geist at 17px, let the conversation carry the page, separate surfaces by tone, use pill buttons, and state scheduling status explicitly.

**Don't:** bring back Big Shoulders or paper grain, draw hairline lists, add resting shadows outside the landing's glass cards, set dense controls or long paragraphs at display weight, use the slate line for small text, or substitute visual calm for clear confirmation.

## Implementation mapping

`globals.css` declares the tokens on `:root` and maps canvas/ink to background/foreground, surface to card/popover, primary/on-primary to primary/primary-foreground, soft surface to secondary/muted/accent, muted ink to muted-foreground, hairline to border, the slate field boundary to input and focus to ring; `logo`, `body-ink`, `panel-*` and `night-*` are Tailwind colours too (`text-body`, `bg-panel-me`, `bg-night`). The radius scale is sm 6px, md 10px, lg 12px, xl 16px, 2xl 22px and 3xl 24px. `font-display` and `font-sans` both use Geist Sans; `font-wordmark` uses Plus Jakarta Sans. `layout.tsx` loads Geist Sans, Geist Mono and Plus Jakarta Sans. Korean text falls back to a system sans face.

## Iteration guide

Review a landing page, a conversation with long messages, a proposal awaiting host approval, validation errors and a keyboard-focused dialog, in English and Korean. Check 390px, 768px and 1440px widths, 200% zoom, reduced motion and forced colours. Run the app checks relevant to changed code; documentation validation alone cannot verify a rendered theme.

## Known gaps

- 은우 has not yet reviewed D or the landing's G first screen as design owner.
- The blue cat is shown in a 32–36px box beside the service name, with no simplified smaller version of that drawing.
- Host and guest app screens are English only; their Korean headings are styled but untranslated.
- `warning` and `success` are carried over from the olive palette; recheck them when status badges are built out.
- There is no dark theme. It needs its own contrast and visual review; do not invert the palette automatically.
