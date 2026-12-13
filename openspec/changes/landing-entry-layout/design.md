# Design

Keep the existing landing composition and routing. Make the reason on the shared `GoogleStart` optional, defaulting to visible; only the default landing opts out. Let `FloatHero` render the KakaoTalk and agent links in one flex row below the primary start. Use a decorative separator on wide screens and stack full links with 44px touch targets at the existing phone container breakpoint.

Use the current ink palette and typography. The existing components at `f7f6d9d1` supply this layout; no new module, dependency or upstream implementation is introduced.

The hero introduction reads **Your calendar. Your rules. Thyme handles the rest.**, matching the poster's tone while emphasizing the user's calendar and preferences. This is a copy change; the existing agreement and host-approval requirements remain unchanged.

The requested landing exception replaces the earlier requirement to explain Google directly on the public hero. Permission copy stays in the messaging handoff, Calendar connection card and linked conversation.

## Consolidated feature overview

Append privacy and guest-access conversations to the existing rotating blue demo, so they use its current height and existing selection, keyboard and reduced-motion behavior. Keep its first four examples in order: the illustrated hero and feature rows reference the fourth example's people and proposal. Remove the duplicate privacy and guest-access feature rows and their unused illustrations/styles. Keep the remaining negotiation, travel and approval boards at their existing sizes.

Leave 32–64px of responsive, canvas-colored space below the last feature illustration before the gray setup band begins, so the two gray surfaces do not touch.

Show the account-free guest example from the guest's perspective: Thyme welcomes them from a host's booking link with no sign-up, the guest asks for a meeting, and Thyme offers a local time and asks whether to request host approval. Label this example **Guest view**, rather than presenting a host asking whether guests need accounts. Other examples retain their existing channel label. This changes the demonstration only, not guest intake or booking rules.

The AI/MCP entry remains a full, visible section with its prompt, copy action and `/SKILL.md` link. The top link continues to scroll to `#agent`; inline expansion was considered and declined by the user to preserve MCP's prominence. The three setup steps retain their existing layout inside a full-width `soft-surface` (`#E7EAF0`) band, slightly darker than the feature section's `canvas` (`#F6F7F9`), so the sections are distinct even on screens wider than the content cap. The footer layout stays as it is.
