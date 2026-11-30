# Proposal

Tracking issue: #590

## Why

The awaiting-approval notice asks the host to "include its ref: "approve 6DVB2C" or "decline 6DVB2C"". A plain "approve" goes to Thyme, which by [Notices do not change account focus](../../specs/host-imessage-channel/spec.md) decides nothing without a pending question, and "approve 6DVB2C" itself reaches the exact command with no proposal version, which answers "I don't recognize that reference". The user asked on 2026-11-30 that a plain "approve" work too, and chose that it decide only when one request is waiting.

## What Changes

- **A bare decision word is a command.** "approve", "decline", "/approve", "/decline", "승인" and "거절", alone, decide the one request in `awaiting_host_approval` at its current proposal version. With none waiting the reply says so; with two or more it lists them by ref and decides nothing, so a notice arriving just before the reply cannot change the target.
- **A request ref alone works.** "approve 6DVB2C", "decline 6DVB2C", "6DVB2C 승인" and "거절 6DVB2C" decide that request's current proposal. The full `<ref>-<version>` reference keeps working as before, as do the buttons.
- **The notice says so.** "Reply "approve" or "decline". If another request is waiting too, add its ref: "approve 6DVB2C"." and its Korean counterpart.
- A proposal with several times still asks which time to book; the bare word does not pick one.

## Decisions

| # | Decision | Choice |
|---|---|---|
| D1 | Target of a bare word | The only request awaiting approval, read when the reply arrives. Rejected: the request of the latest notice, which a second notice could change just before the host replies |
| D2 | Where it runs | The exact command parser, before any model turn, through the same `approveCommand` and `declineCommand` and revision checks. Rejected: teaching Thyme, whose bare-yes rule stays for "yes", "네" and "go ahead" |

## Impact

- `lib/server/imessage-commands.ts`, `lib/server/channel-texts.ts`, `lib/server/telegram.ts`.
- Spec: `host-imessage-channel` (Approval in the host's own words).
