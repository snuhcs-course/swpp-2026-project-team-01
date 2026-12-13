# Design

Keep the existing landing composition and routing. Make the reason on the shared `GoogleStart` optional, defaulting to visible; only the default landing opts out. Let `FloatHero` render the KakaoTalk and agent links in one flex row below the primary start. Use a decorative separator on wide screens and stack full links with 44px touch targets at the existing phone container breakpoint.

Use the current ink palette and typography. The existing components at `f7f6d9d1` supply this layout; no new module, dependency or upstream implementation is introduced.

The requested landing exception replaces the earlier requirement to explain Google directly on the public hero. Permission copy stays in the messaging handoff, Calendar connection card and linked conversation.
