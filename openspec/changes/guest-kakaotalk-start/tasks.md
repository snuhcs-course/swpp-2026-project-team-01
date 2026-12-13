# Tasks

## 1. Start and link

- [x] 1.1 Let a draft create a KakaoTalk attempt and show Thyme's ID, the friend guide and the bare code; refuse it past the draft.
- [x] 1.2 Bind the code's 1:1 chat to the draft with its sealed profile name; widen the binding channel check by migration.

## 2. Conversation

- [x] 2.1 Run the fixed intake and forwarding for KakaoTalk; end the binding on `stop` from the guest or the host.
- [x] 2.2 Suppress a claimed guest row whose binding ended.
- [x] 2.3 Cover the start, intake, purpose and stop against the Mac relay stand-in.

## 3. Production

- [ ] 3.1 Try Start in KakaoTalk on a real phone against the production relay.
- [ ] 3.2 Watch the relay's held rows for name collisions between guests and hosts.

## 4. Direct KakaoTalk code screen (2026-12-13)

- [x] 4.1 Create the code automatically after **Start in KakaoTalk** opens its draft, and show a retry action only after a failed or cancelled attempt.
- [x] 4.2 Verify the direct start, retry and one-attempt behavior; update the browser test and validate the change.

Direct-code validation: local Chromium checks at 390px and 1440px created one KakaoTalk code from the landing action with no intermediate button. A failed first request showed a retry action, and cancelling a pending code did not create another attempt. Lint passed with existing warnings; typecheck, documentation-link checks and strict OpenSpec 1.14.0 validation passed. The database-backed Playwright test was updated but could not run locally because Docker and Podman are unavailable; the browser checks used mocked request APIs.
