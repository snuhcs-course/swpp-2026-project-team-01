# Tasks

## 1. Decisions in words

- [x] 1.1 Let the account decision command act on an untargeted decision word for the one waiting request (an open sample counts), never on a bare yes
- [x] 1.2 Tell Thyme in its instructions and the `decide_requests` description
- [x] 1.3 Reword the awaiting-approval notice in English and Korean, naming no command

## 2. Tests

- [x] 2.1 Integration: "aprove" approves the one waiting request, "거절" declines it, "yes" and two waiting requests decide nothing, the sample case still decides only the sample

## 3. Targets the assistant resolves (#623, #625)

- [x] 3.1 Hold only a bare answer to the pending question or the one waiting request; drop the exact ref-or-name check for a message that says more, for received and sent requests, keeping the SMS reference rule
- [x] 3.2 Unit tests of bare answers and of messages that say more (`account-assistant-tools.test.ts`); the sample case in `channel-actions.test.ts`
- [x] 3.3 Record the rule in this change's delta, proposal and decisions before archiving
- [x] 3.4 Fix the review of the delta (2026-12-03): assent in several words with no decision word ("yes please", "네 좋아요") is a bare yes and no longer decides the one waiting request (`holdsDecisionWord`); integration cases added
