# Tasks

## 1. Name and email

- [x] 1.1 Extract the name and the single email address from a message (`guest-intake-text.ts`) with unit tests for Korean and English phrasings, bare names and names that end like an ending.
- [x] 1.2 Use them in the draft's name and email steps of `guestMessage`.

## 2. Calendar step

- [x] 2.1 Answer only an exact skip or done at the Calendar step; forward every other message without taking the request lock.
- [x] 2.2 Add `skip_calendar` and `calendarStep` in `read_request`, and teach the requester instructions to explain connecting and to skip on the guest's words.
- [ ] 2.3 Run the messenger guest integration tests (`requester-imessage-links`, `sms-guests`, `kakaotalk-mac-relay`, `guest-conversations`) against the local stack and with the free-form name, email and Calendar messages added to `requester-imessage-links`. Not run where the change was written: no Docker.

## 3. Documentation

- [x] 3.1 Update the guest booking flow and the agent configuration.
- [ ] 3.2 Regenerate the `ko/` mirrors of those two documents.
- [ ] 3.3 **Teammate review** of the decisions above.
