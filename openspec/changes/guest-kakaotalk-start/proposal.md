# Proposal

## Why

Guests in Korea use KakaoTalk far more than iMessage or texts. The host's shared page offered only **Start in iMessage** and **Start by text** ([`guest-imessage-first`](../guest-imessage-first/proposal.md)), and [`host-kakaotalk-channel`](../host-kakaotalk-channel/design.md) left requester messaging over KakaoTalk out of scope. The owner asked for a KakaoTalk start on that page (2026-12-11). Tracking issue: [#639](https://github.com/snuhcs-course/swpp-2026-project-team-01/issues/639).

## What Changes

- The host's shared page offers **Start in KakaoTalk** wherever KakaoTalk is configured. It opens the same private draft as the other messenger starts.
- The guest copies Thyme's KakaoTalk ID, adds Thyme as a friend with the same guide hosts use, and sends the bare code in a 1:1 chat. The code links that chat to the draft.
- Thyme then asks for the name, email and Calendar choice in that chat. The meeting purpose and later messages go to the requester conversation, as in iMessage and by text.
- `stop` in that chat ends the guest's KakaoTalk link, and the request continues by email.
- A KakaoTalk code is accepted only on a draft from that page. The waiting card does not offer KakaoTalk.

## Capabilities

### New Capabilities

- `guest-kakaotalk-entry`: Starting and identifying a guest request in a linked KakaoTalk 1:1 chat.

### Modified Capabilities

None. This reverses one non-goal of `host-kakaotalk-channel` (requester messaging over KakaoTalk) for the start from the shared page only.

## Impact

- A migration lets `requester_imessage_bindings.channel` be `kakaotalk`.
- Code changes:
  - The guest link command and status (Thyme's ID and the bare code).
  - The link-code receipt.
  - The guest and host STOP paths.
  - The KakaoTalk outbox claim, which checks the guest's binding.
  - The landing and the guest card.
- The Mac relay is unchanged: it already sends to any 1:1 room that wrote first and whose name is unique.
