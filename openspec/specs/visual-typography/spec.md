# visual-typography Specification

## Purpose
Define the typeface and title hierarchy used throughout the Find Me a Time web interface.

## Requirements

### Requirement: Unified Geist Sans site typography
The web app SHALL render its visible prose, headings, navigation titles, menu and dialog titles, and calendar labels with Geist Sans, using a sans-serif fallback for glyphs absent from Geist. The live text service wordmark in site chrome and the landing footer SHALL use Manrope. Code and code-like values such as handles, numbers, and agent prompts MAY use Geist Mono.

#### Scenario: A visitor moves between site screens
- **WHEN** a visitor opens the landing, sign-in, workspace, guest, booking, consent, or legal screen
- **THEN** prose and headings use Geist Sans or its sans-serif glyph fallback, the service wordmark uses Manrope, and no heading uses the prior serif family

### Requirement: Prominent title treatment
Large page and section headings and menu/dialog titles SHALL use a Geist Sans treatment near weight 650 with approximately -3% letter spacing, sized in proportion to 17–19px body text. The header and footer wordmark SHALL use Manrope near weight 600 with tighter spacing. Smaller body and controls SHALL remain readable at their documented size and weight.

#### Scenario: A person reads a header and menu title
- **WHEN** the header and a menu or dialog are visible
- **THEN** the wordmark and title remain more prominent than body text without overwhelming adjacent content

#### Scenario: Mobile landing headline
- **WHEN** a visitor opens the English landing at a 320–428px mobile width
- **THEN** “The assistant that” stays on one line and the headline fits within the page

### Requirement: Footer wordmark fits its container
The decorative landing footer wordmark SHALL remain fully visible without horizontal clipping on phone, desktop and ultrawide layouts.

#### Scenario: A visitor reaches the footer
- **WHEN** the viewport width is 320px, 390px, 768px, 1440px or 2560px
- **THEN** every letter of “Find Me a Time” remains within the footer content box
