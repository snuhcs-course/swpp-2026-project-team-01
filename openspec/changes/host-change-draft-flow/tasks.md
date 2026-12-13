## Implementation
- [x] 1. Keep booked suggestions private until atomic sharing and protect against stale drafts/start times.
- [x] 2. Repair discard and editor/calendar navigation, including conservative legacy recovery.
- [x] 3. Add regression coverage and update technical documentation.
- [x] 4. Run relevant validation and record unavailable checks.

## Validation record
- Entire unit suite: 239 files, 2,109 tests passed using installed Node 22. New command orchestration tests cover private save/discard, sharing once, stale revision/proposal refusal, started originals and bounded legacy recovery. Host card/calendar tests cover closing the editor and reviewing/discarding a private booked draft.
- Typecheck, lint (existing unrelated warnings), strict OpenSpec validation and whitespace checks passed.
- Five real-SQL integration scenarios were attempted but blocked by ECONNREFUSED at local Postgres 127.0.0.1:54322. The mobile/desktop host-review Playwright scenarios were expanded, but execution stopped because Docker/Podman and the local Supabase stack are unavailable.
- Node 24 production build stops at the existing missing native binding during eve bundling. No production data, schema, relay or deployment was changed. Keep the change open until full-stack acceptance is verified.
- Wording follow-up: the booked review uses Keep current meeting with an explicit draft-discard/return explanation; all 8 host request card tests and typecheck/lint/strict validation passed.
