# visual-typography Specification

## Purpose
Define the typeface and title hierarchy used throughout the Find Me a Time web interface.

## Requirements

### Requirement: Unified Geist Sans site typography
The web app SHALL render its visible prose, headings, navigation titles, menu and dialog titles, calendar labels, and live text wordmarks with Geist Sans, using a sans-serif fallback for glyphs absent from Geist. Code and code-like values such as handles, numbers, and agent prompts MAY use Geist Mono.

#### Scenario: A visitor moves between site screens
- **WHEN** a visitor opens the landing, sign-in, workspace, guest, booking, consent, or legal screen
- **THEN** visible text uses the Geist Sans family or its sans-serif glyph fallback, and no heading or wordmark uses the prior serif family

### Requirement: Prominent title treatment
Large page and section headings, menu/dialog titles, and the header wordmark SHALL use a bold Geist Sans treatment near weight 650 with approximately -3% letter spacing. Smaller body and controls SHALL remain readable at their documented size and weight.

#### Scenario: A person reads a header and menu title
- **WHEN** the header and a menu or dialog are visible
- **THEN** the wordmark and title appear visibly heavier than body text and follow the documented bold display treatment

#### Scenario: Mobile landing headline
- **WHEN** a visitor opens the English landing at a 320–428px mobile width
- **THEN** “The assistant that” stays on one line and the headline fits within the page
