## Implementation
- [x] 1. Apply a shared first-agreement visibility rule to host reads, authority checks, dashboard and notices.
- [x] 2. Clarify guest waiting and make the decision calendar an explicit suggestion-editor action.
- [x] 3. Cover submission/legacy/tutorial boundaries and calendar behavior; update technical documentation.
- [x] 4. Run relevant validation and record any unavailable checks.

## Validation record
- Entire unit suite: 236 files, 2,094 tests passed with installed Node 22, including explicit-calendar and waiting-card regressions.
- Typecheck, lint (existing unrelated warnings), strict OpenSpec validation and diff whitespace checks passed.
- Read-only SQL using the exact visibility predicate against the two user-reported shared-project requests confirmed that the unagreed coffee request is hidden and the agreed booked meeting remains visible. No live data was changed.
- The two added integration scenarios were blocked by ECONNREFUSED at local Postgres 127.0.0.1:54322. They cover initial choice versus submission, host mutation refusal, post-submission changes, and suppression of new/frozen host notices and templates. Existing host authorization/exception fixtures now explicitly seed past submission history; new revised guest intake stays hidden.
- Node 24 production build stops at the existing missing native binding during eve bundling. Browser QA and the broader integration suite remain unverified without the local stack. No deployment or schema migration was performed.
