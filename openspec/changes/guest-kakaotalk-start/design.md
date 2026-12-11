# Design

## Context

KakaoTalk reaches the service only through the relay ([`host-kakaotalk-channel`](../host-kakaotalk-channel/design.md), [`host-kakaotalk-mac-relay`](../host-kakaotalk-mac-relay/design.md)). Thyme's account never writes first. A chat is sendable once its person has written in it, and on the Mac only while its chat-list name is unique. The guest messenger start ([`guest-imessage-first`](../guest-imessage-first/design.md)) links a private draft by a code and runs fixed name, email and Calendar steps in that conversation.

## Goals / Non-Goals

**Goals:** A guest can start from the host's page in KakaoTalk and continue the same intake and request conversation there. A guest's chat gets only that guest's request content.

**Non-Goals:**
- KakaoTalk on the waiting card or the agent's connect link.
- Nudges for guests on the Android relay.
- Recording guests as KakaoTalk identities.

## Decisions

1. **Same draft, bare code.** **Start in KakaoTalk** opens the private draft as the other starts do. `request.imessage_link.create` takes `{ channel: "kakaotalk" }` with nothing else, and only on a draft. The card shows Thyme's ID with Copy, the friend guide the host screens use (`kakaotalk-friend-guide.tsx`), and the bare code with Copy, as the host's KakaoTalk code is shown (`attemptMessage`).
2. **Binding.** The code's arrival from a 1:1 chat binds that room ID to the draft (`requester_imessage_bindings.channel = 'kakaotalk'`). The profile name is sealed with the binding, as for a host, and the card shows that name instead of a masked number. Group chats still only void a code. A guest is not written to `kakaotalk_identities`, because group room commands treat that table as hosts.
3. **Intake and conversation.** KakaoTalk joins `GUEST_START_CHANNELS`. The opening, the fixed name, email and Calendar replies, the meeting question after Calendar selection and forwarding (marked `[KakaoTalk]`) follow the guest-imessage-first rules. The language is the draft's browser language.
4. **Stop.** `stop` from a guest's chat ends that guest's KakaoTalk binding and replies that updates continue by email. A host's `stop` also ends their guest KakaoTalk bindings, as on the other channels.
5. **Delivery.** Guest rows are ordinary KakaoTalk outbox rows addressed to the bound room. When a guest row is claimed, it is suppressed as `unlinked` if its binding is no longer active, as a host row is. Private content still goes only to rooms the relay lists as replyable.

## Risks / Trade-offs

- Every guest adds a 1:1 room. A guest whose profile name is contained in a host's, or the reverse, makes both rooms unsendable on the Mac until the names differ. Messages wait, and none goes to the wrong room. Watch the operator snapshot for queued rows held this way.
- On the Android relay, a guest gets notices only after they write again, since nudges need a host binding.
- Guest traffic shares the relay's claim loop with hosts, which may add a few seconds of latency at busy times.

## Migration Plan

One migration widens the binding channel check. Roll back by hiding the button, which leaves existing bindings working. The constraint can stay.
