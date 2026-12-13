## Implementation
- [x] 1. Tie host-change acceptance to verified exact-share authority, reserve automatically, and guard pending scheduling edits.
- [x] 2. Add version-bound account guest decisions and truthful tool guidance.
- [x] 3. Correct host waiting status/actions and expose guest accept/decline in meeting details.
- [x] 4. Cover authority, retries, decline, initial-request preservation and pending controls; update owning documentation.
- [x] 5. Run relevant checks and record unavailable verification.

Verification: unit suite, typecheck, lint, documentation links and strict change validation are recorded in the PR. SQL predicates were also exercised against an isolated PGlite PostgreSQL engine, including exact host/evaluation authority, stale revisions, checking and rejection recovery. Full Supabase integration and browser flows require the unavailable local Docker stack; they remain unverified locally and must pass CI before merge. Build also remains blocked by the existing missing native binding under Node 24. An isolated npm ci attempt exposed a pre-existing lockfile mismatch (undici 8.13.1 versus 7.29.0); dependency manifests and the shared node_modules were left unchanged. No production data or deployment was changed.
