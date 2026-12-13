# Design

## Context

See [proposal](proposal.md). The Dashboard already renders the booking link in a width-limited row under its title, and the app has a Radix-backed dialog component. Room meetings require `KAKAOTALK_ROOM_MEETINGS=1`, the Mac relay, and a configured KakaoTalk account. The room start remains in KakaoTalk, as [`group-chat-scheduling`](../../group-chat-scheduling/proposal.md) defines.

## Goals / Non-Goals

**Goals:** Keep the entry point adjacent to the booking link, use the approved short copy, and make the ID copy and dialog accessible on phones and desktops.

**Non-Goals:** Starting a meeting from the browser, changing the KakaoTalk relay, or changing room commands.

## Decisions

- Render the row from the Dashboard's server-provided KakaoTalk ID only when the room switch is on and the active relay is Mac. This keeps the CTA in sync with the available feature and avoids a client API call or hard-coded ID.
- Use a dedicated client component with the existing dialog primitives. Its layout matches the booking link's maximum width; the action is a compact rounded rectangle rather than a large pill. On narrow screens the label gets its own line so the message and button remain readable.
- Use the existing blue Thyme cat asset without a new image. Copy the actual configured ID with `navigator.clipboard`; show success or failure in an accessible status region. The two steps contain no fixed date example so any preferred date range fits.

## Risks / Trade-offs

- A relay outage after page load may leave the guide visible although room processing is temporarily unavailable. The guide follows the deployment switches, while existing relay health and room replies handle transient outages.
- Clipboard permissions may deny copying. The dialog keeps the ID selectable and reports failure so it can be copied manually.
