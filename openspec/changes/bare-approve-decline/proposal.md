# Proposal

Tracking issue: #590

## Why

The awaiting-approval notice asks the host to "include its ref: "approve 6DVB2C" or "decline 6DVB2C"", which names a typed command although [`channel-actions-in-words`](../channel-actions-in-words/proposal.md) D3 says no reply asks for one. A plain "approve" goes to Thyme, which by [Notices do not change account focus](../../specs/host-imessage-channel/spec.md) decides nothing without a pending question. The user asked on 2026-11-30 that a plain "approve" work too, decided only when one request is waiting, and that it stay in words rather than become a command.

## What Changes

- **A decision word alone decides the one waiting request, in words.** When the host's message names no request, Thyme's `decide_requests` may still approve or decline the one received request awaiting approval, with no ledger question. Thyme reads "approve", "aprove", "승인", "거절할게" or "decline it" itself, typos included. The service checks that this request is the only one awaiting approval (an open sample counts) and that the message is not a bare yes. With two or more waiting, nothing is decided and Thyme asks which, so a notice arriving just before the reply cannot change the target.
- **A bare yes is unchanged.** "yes", "네", "ok" and the like answer only the pending question.
- **The notice asks for words.** "To decide by message, just say "approve" or "decline". If another request is waiting too, add its ref 6DVB2C or the requester's name." Its Korean counterpart matches.
- **No command changes.** The exact commands and buttons keep working as before, unadvertised.

## Decisions

| # | Decision | Choice |
|---|---|---|
| D1 | Target of an untargeted decision word | The only request awaiting approval, read when the decision runs; an open sample counts, so "approve the sample" never falls through to a real request. Rejected: the request of the latest notice, which a second notice could change just before the host replies |
| D2 | Where it runs | Thyme reads the words; the server guard in the account decision command checks the single waiting request. Rejected: a typed `approve` command in the parser, which channel-actions-in-words D2 and D3 retired from the host's vocabulary and which would not read typos |

## Impact

- `lib/server/account-assistant-tools.ts`, `lib/server/channel-texts.ts`, `agent/instructions/host-imessage.ts`, `agent/lib/account-tools.ts`.
- Spec: `host-imessage-channel` (Approval in the host's own words).
