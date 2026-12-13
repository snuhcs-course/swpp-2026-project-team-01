## Implementation
- [x] 1. Restrict shared commands and remove guest web and agent reopening actions.
- [x] 2. Align guest guidance and document the new authority boundary.
- [ ] 3. Verify authority regressions, typecheck, lint and OpenSpec validation.

## Validation record
- All 232 unit test files passed (2,075 tests) with the installed Node 22 runtime; typecheck, lint (existing warnings only), and strict OpenSpec validation passed.
- Node 24 from the desktop app could not load the installed rolldown native binding, so the supported-runtime test run is blocked by the local dependency installation.
- Targeted integration tests cannot connect to the stopped local database at 127.0.0.1:54322. Host event replacement and legacy open-change recovery remain unverified; task 3 remains open.
- The Playwright assertion was updated; the browser suite was not run because its local stack is unavailable.
- Production build also stops at the missing Node 24 native binding during eve bundling. No deployment was attempted.
