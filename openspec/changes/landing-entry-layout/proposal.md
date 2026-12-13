# Proposal

Tracking issue: #743

## Why

The main landing's Google explanation and two separate “Or” lines make the entry choices unnecessarily tall. The user requested a simpler hero with the two alternatives together.

## What Changes

- Remove the Google permission explanation from the default landing hero only, superseding that placement in the [onboarding flow](../../../documentations/user_experience/05_host_onboarding_flow.md#why-each-ask).
- Group KakaoTalk and AI-agent links on one row where space permits, with short labels and a tidy stacked layout on phones.
- Preserve Google and KakaoTalk destinations, the AI instructions anchor and permission explanations on messaging handoffs.
- Remove the footer tagline and clarify the existing account-free guest path: **No account needed for your guests.** and **Guests can request a time through the link without an account.** These are copy changes only; guest behavior is unchanged.
- Move the privacy and account-free guest explanations into two selectable examples in the existing blue conversation demo. Keep three illustrated feature rows (negotiation, travel context and booking approval) at their current size, removing the two repeated rows to shorten the page.
- Keep the full MCP/AI-agent section and the top `#agent` link. The user chose to preserve this prominent entry rather than collapse it below Google sign-in.

## Capabilities

### Modified Capabilities

- `chat-workspaces`: simplify public host entry choices, alongside the existing [host login contract](../../specs/chat-workspaces/spec.md).

## Impact

Landing components, local styles, existing permission-copy coverage and onboarding/testing documentation. No API, provider, redirect, database or relay changes. This is separate from #515's broader setup guidance work. No unresolved product decisions.
