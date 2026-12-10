# Tasks

## 1. Settings dialog

- [x] 1.1 Add **Change** beside the meeting time zone in Settings → Availability, opening the compact `TimezoneEditor`, and save through `setup.update_draft` with the saved-change notice; keep one editor open at a time and the discard confirmation. Verify with unit tests beside the dialog.
- [x] 1.2 Extend the settings browser test so a ready host changes the confirmed zone and sees it after a reload.

## 2. Documentation

- [x] 2.1 Update the testing baseline, the QA sheet and the user stories with the time zone change.

## 3. Acceptance

- [ ] 3.1 Run `npm run lint`, `npm run typecheck`, `npm test`, the browser test and `openspec validate settings-timezone --strict`, then archive this change with the `host-settings` capability.
