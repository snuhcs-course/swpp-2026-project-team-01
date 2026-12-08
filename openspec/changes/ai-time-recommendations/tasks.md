# Tasks

## 1. Constrained preference ranking

- [x] 1.1 Return ephemeral candidate preference ranks from the feasibility engine and constrain `applyRanking` to reorder only tied offered candidates; verify unit tests cover host priority, requester and guest-host preference ranks, invalid IDs, and spread.
- [x] 1.2 Pass bounded structured host and requester time-preference context to the ID-only ranking model, without event or assistant-note text; verify unit tests inspect the model input and output validation.

## 2. Evaluation and delivery

- [ ] 2.1 Enable ranking for explicit requester time preferences and guest-host preferences while retaining the unranked default search, deadline and deterministic fallback; verify evaluation unit and integration tests, including the first three projected times.
- [x] 2.2 Reconcile the delta with the implemented behavior, validate the OpenSpec change, and verify the PRD's existing FR-13 needs no product-direction edit.

## 3. Integration check

- [x] 3.1 Run the relevant build, lint, typecheck and test commands and record any environment-dependent checks that cannot run.
