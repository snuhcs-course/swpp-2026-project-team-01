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

## 6. Direct iMessage number entry (2026-12-13)

- [x] 6.1 Show the iMessage number form immediately on the guest Messages handoff and on returning to its flag; place Cancel and Next together at the right after the consent.
- [x] 6.2 Verify immediate entry, channel switching, number validation and responsive action alignment; run relevant lint, type and component checks.

Direct entry validation: the 15 existing number-form, guest-start and SMS-consent component tests passed; typecheck, lint (existing warnings only), local documentation links and strict OpenSpec 1.14.0 validation passed. A local Next.js/Playwright check with mocked request APIs passed at 320px, 390px and 1440px: number entry without a Connect click, Cancel/Next on one right-aligned row, no overflow, invalid-number rejection, unticked consent after SMS switching, immediate iMessage entry on return and one normalized-number submission. Node 24 typecheck passed; lint and component/browser checks used Node 22 because the installed native modules have a code-signature mismatch under Node 24. No real delivery or database-backed end-to-end suite was run for this UI change.

The production build was attempted under Node 24 but stopped at `eve build` because the installed native bundler binding could not load. Node 22 cannot run `eve build`, which requires Node 24; the local Next.js browser check used Webpack successfully.

## 7. Guest landing action alignment (2026-12-13)

- [x] 7.1 Match the KakaoTalk start's button colors to Messages and give the agent disclosure the same horizontal inset as the messenger buttons, preserving its existing flow.
- [x] 7.2 Check the landing with and without KakaoTalk at phone and desktop widths, including disclosure expansion; run the existing guest landing tests and relevant static checks.

Landing alignment validation: all 8 existing guest landing tests passed; lint passed with existing warnings. Local Next.js/Playwright checks passed all 9 combinations of 320px/390px/1440px and Messages-only/KakaoTalk/existing-request landings: matching messenger colors, 24px disclosure inset, disclosure expansion and no horizontal overflow. The agent disclosure uses the same 24px horizontal padding as the primary messenger buttons. The change refines the pending design's action presentation; product, setup and API behavior do not change, so no other owning documents require updates.

## 8. Messenger handoff controls (2026-12-13)

- [x] 8.1 Give Back and Cancel visible blue outlines, add a left arrow to Back, remove the top rule from both messenger cards, and align the Android actions to the right.
- [x] 8.2 Verify the two entry tabs at phone and desktop widths and run relevant static and component checks.

Handoff control validation: local Chromium checks at 390px and 1440px confirmed outlined Back and Cancel buttons, the Back arrow, no card-top rule, same-row right-aligned actions in both tabs and no horizontal overflow. The 15 guest-start, number-form and SMS-consent component tests passed; lint passed with existing warnings, typecheck, documentation links and strict OpenSpec 1.14.0 validation passed. The browser check used mocked request APIs and did not attempt message delivery.

## 9. Remove guest handoff Cancel (2026-12-13)

- [x] 9.1 Remove Cancel from the iMessage and Android · SMS onboarding tabs, including their code-waiting steps, while preserving right-aligned primary actions and other link surfaces' cancellation.
- [x] 9.2 Verify both tabs and their code-waiting steps, then run relevant component, lint and OpenSpec checks.

Validation: reviewed the entry and code-waiting render paths for both flags. The 15 guest-start, number-form and SMS-consent component tests passed; lint passed with existing warnings, typecheck, documentation links, strict OpenSpec validation and `git diff --check` passed. Browser delivery and the database-backed end-to-end suite were not run for this UI-only change.
