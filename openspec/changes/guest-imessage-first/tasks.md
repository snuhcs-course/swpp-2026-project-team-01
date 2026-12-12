# Tasks

## 1. iMessage entry and identity

- [ ] 1.1 Start one private draft from the host's shared page and show its iMessage link code before any name or email form; verify an exact retry recovers that draft.
- [ ] 1.2 Bind a valid direct iMessage code to that draft and ask for name; verify expired, other-channel and group codes bind nothing.
- [ ] 1.3 Record name then valid email through fixed iMessage replies, identify the request and issue its private-link email; verify duplicate receipts do not create another request or email.

## 2. Calendar and scheduling

- [ ] 2.1 Offer Calendar after email, accept explicit skip in iMessage or Calendar selection on the private page, and ask meeting purpose afterward; verify the same step order as the web guest flow.
- [ ] 2.2 Forward subsequent details, time selection and agreement to the shared requester discussion; verify current revision and host approval rules still apply.
- [ ] 2.3 Update the PRD, guest flow and requester instructions for the linked start and browser-only Calendar step; validate OpenSpec and document local device limits.

## 3. Local review

- [ ] 3.1 Run relevant lint, type and integration/browser checks; record any unavailable infrastructure before local review.

## 4. Start by text (2026-12-11)

- [x] 4.1 Offer Start by text on the host's page while SMS is healthy, with the consent first; accept an SMS code on a draft and run the fixed intake by text.
- [x] 4.2 Take the intake's request lock only for messages a fixed step answers, so the meeting-purpose answer reaches the conversation.
- [ ] 4.3 Try Start by text on a real phone against the production gateway.

## 5. Compact guest entry (2026-12-12)

- [x] 5.1 Remove web-onboarding buttons from the public landing and messenger handoff; combine iMessage and SMS under Start in Messages, with channel flags and folded agent instructions.
- [x] 5.2 Verify channel switching keeps one draft, cancels the previous pending code, preserves SMS consent and cannot unlink an already connected messenger; run relevant UI, lint and type checks.

Validation: guest landing tests (8 passed), lint (pre-existing warnings only), typecheck and strict OpenSpec validation passed. A local Playwright UI check with mocked request APIs at 390px and 1440px verified one draft nonce across channel changes, pending-only code cancellation, unticked SMS consent on return, no removed buttons, no horizontal overflow and the linked-channel lock. No real SMS/iMessage delivery was attempted. Node 24 Turbopack could not load the installed native SWC binding due to a code-signature mismatch; UI checks used the installed Node 22 runtime.

- [x] 5.3 Shorten the guest SMS consent presentation for mobile with an initially closed full-text disclosure; preserve visible policy links, STOP, encryption/rate notice and the unticked consent gate.

Compact consent validation: component and consent-version tests passed; local mobile browser confirmed the full-text disclosure opens and closes, the checkbox starts unticked and code creation remains gated.
