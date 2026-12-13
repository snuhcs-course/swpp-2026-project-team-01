# Tasks

## 1. Guest agreement notice

- [x] 1.1 Render Korean agreement summaries from the latest guest conversation language, falling back to the request language, while preserving English output and booked-change wording; verify with focused unit tests for both languages and the fallback.
- [ ] 1.2 Verify a Korean SMS agreement sends one localized notice without a booking link and an English conversation still sends English; run the relevant integration test.
- [x] 1.3 Record the scoped agreement-notice exception in the English product requirements and decision log, align the pending SMS delta, and run the documentation link check. The owner asked to leave the `ko/` review translations unchanged for this task.

## 2. Assistant acknowledgment

- [x] 2.1 Give the requester assistant the exact Korean initial-agreement acknowledgment while preserving the booked-change response; verify the instruction and successful tool-result paths in relevant tests.

## 3. Completion

- [ ] 3.1 Run lint, typecheck, focused tests and strict OpenSpec validation; review the resulting diff and archive this verified change into the main spec.
