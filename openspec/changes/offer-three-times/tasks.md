## 1. Times card

- [x] 1.1 Add `timesPage` beside `TIMES_SHOWN` in `lib/contracts/feasibility.ts`: one page of three in the evaluation's order, and whether a later page holds any.
- [x] 1.2 Show one page on the guest's **Choose a time** card, grid and tick list alike; **Find other times** shows the next page and searches again when none are left; a new evaluation starts from the first page.

## 2. Tests and documents

- [x] 2.1 Unit tests for the limit, the paging and the spread of the three shown, each failing with the limit reverted.
- [x] 2.2 Update the page list, the guest booking flow and `DESIGN.md`.
- [x] 2.3 Run typecheck, lint, unit tests and strict OpenSpec validation.
- [ ] 2.4 Check the card in a browser on a phone and a computer, then archive this change.
