## Implementation
- [x] 1. Add account-authorized sent receipt and cancellation endpoints using shared lifecycle validation.
- [x] 2. Replace inactive sent chats with details and keep standing booked meetings in the accordion.
- [x] 3. Add regression coverage and update technical documentation.
- [x] 4. Run relevant unit tests, typecheck, lint and strict specification validation; record unavailable checks.

- [x] 5. Use the confirmed meeting title in both host and guest accordions, removing redundant labels and the What row.

## Validation record
- Entire unit suite: 235 files, 2,090 tests passed using installed Node 22. New focused coverage includes guest-only UI, account matching, stale cancellation, route authentication, same-origin refusal, and forbidden change operations.
- Typecheck, lint (existing unrelated warnings), strict OpenSpec validation and diff whitespace checks passed.
- The two added integration scenarios could not run because the local DB refused connections at 127.0.0.1:54322. Real SQL cancellation and provider cleanup remain unverified locally.
- Node 24 build attempt stops at the existing missing native binding during eve bundling. Browser QA was not run without the local stack. No schema or deployment changes.
- Heading follow-up: both host and guest confirmed accordion cards use the meeting title without an eyebrow or What row. Fourteen existing focused tests, typecheck and lint passed; Playwright selectors now follow the meeting title. Browser QA remains unavailable without the local stack.
