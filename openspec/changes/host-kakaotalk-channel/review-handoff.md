# KakaoTalk setup review handoff

Follow-up: [#713](https://github.com/snuhcs-course/swpp-2026-project-team-01/issues/713), within this change's Q5. The observable contract is in [the host-setup delta](specs/host-setup/spec.md).

## Cause

The review card and its confirmation command existed, but `HostWorkspace` rendered setup cards only for ready hosts. Incomplete hosts saw a messenger handoff. `LinkStep` also kept returning linked hosts on its connected screen. KakaoTalk required web confirmation, so the two surfaces sent the host back to each other.

A second issue was the old web stepper: even if mounted, it would ask every unaccepted optional/default step again. Chat-stated mode, place and travel remain unaccepted until explicit confirmation, and the old review hid those values.

## Implementation

The server marks incomplete hosts with an active KakaoTalk binding for web review and supplies the remaining missing fields after accounting for stated answers. Their workspace mounts existing setup cards, opens the review directly after calendar prerequisites, and retains the existing editors. The review shows stated values, accepts exactly those shown on a button press, chains revision-checked commands and confirms the original proposal hash. It does not publish from model text.

The preview endpoint authenticates the host, checks the reviewed hash and uses the existing preview composer and PNG renderer. It returns private, uncached data and reports stale drafts or missing Calendar access without drawing free time.

Setup links use `/app?view=setup-review`. The sign-in card passes `return=setup-review` into the existing external-browser escape. The OAuth handler records this fixed destination in its HttpOnly return cookie in the external browser, preserving it through consent renewal and failure retries. The callback restores the review; no cookie or identity is copied from KakaoTalk. Existing plain `/app` links still reach an incomplete KakaoTalk host's review after sign-in.

## Relationship to earlier documents

This is the KakaoTalk exception to the messenger-only incomplete-host workspace described in the frontend architecture and host onboarding flow. Those documents describe the default path; Q5 and the host-setup delta here own this exception until the change is archived. Other messengers retain their existing setup path. No relay replacement, schema migration or new configuration is required.

## Validation

Component regressions cover review visibility, stated place display, missing-answer blocking, prerequisite precedence and revision-chained confirmation. Server unit tests cover private previews, stale hashes and Calendar failure. Sign-in tests cover the external-browser target and fixed return, including failures; the integration suite adds a real local Auth PKCE return case. Database and browser suites need Docker and a local Supabase stack; real iOS/Android external-browser acceptance remains a device check.

Reference: `vercel/eve` chat template at `8c55ea7c132f`, `home-chat-page.tsx`: render from controller state and preserve server-owned readiness; reuse this repository's setup cards and command pipeline rather than adopting template auth or local chat persistence.

Checks on 2026-12-12: Node 24.24.0, npm 11.12.1 and OpenSpec 1.14.0; all 2,045 unit tests, typecheck, lint (existing warnings), eve build, web production build and documentation links passed. OpenSpec validation passes without strict mode; strict mode reports nine pre-existing long-requirement warnings in the original KakaoTalk delta. Docker/Podman is unavailable, so the real Auth integration and browser regression were added but not executed here. The installed Supabase CLI is 2.118.0 rather than the required 3.2.0; no database command or migration was run.
