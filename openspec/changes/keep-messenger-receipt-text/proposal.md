# Proposal

## Why

On 2026-12-13 a KakaoTalk guest linked with a code and then sent their name twice. Both messages were recorded as `ignored` because a stale host binding took them ([#764](https://github.com/snuhcs-course/swpp-2026-project-team-01/issues/764)). The receipt job had already cleared their sealed text, sender and conversation. Once the routing was fixed, nothing was left to read or process again, and the guest had to send the messages a second time.

A receipt row is already kept for 30 days. Keeping its sealed values for the same period lets the team read and replay a direct message that was handled wrongly.

## What Changes

- A direct-message receipt on any channel the receipt job handles (iMessage, WhatsApp, SMS, KakaoTalk) keeps its sealed text, sender and conversation after it is processed. They go when cleanup deletes the receipt, 30 days after it arrived.
- A group conversation's receipt still has them cleared when it is processed. `kakaotalk-group-conversations` keeps a group's member text only for its own short periods, and the privacy page promises the same.
- Outbound text is still cleared when its message reaches a final state.
- The operator's sealed copy of an unlinked sender's text (`link-on-code`) is unchanged.
- The privacy page says a linked person's messages are kept, encrypted, for 30 days.

## Capabilities

### Modified Capabilities

- `host-imessage-channel`: the durable receipt and record retention requirements keep direct-message text for the receipt's 30 days.

## Impact

- Code: `record` in `lib/server/imessage-receipts.ts`, and the comment on `supabase/schemas/app/tables/imessage_receipts.sql`. There is no schema or migration change: cleanup already deletes receipts after 30 days.
- Documentation: the privacy page (English and Korean), and decision D14 in the decision log.
- Order: `link-on-code` modifies the same retention requirement and is not archived yet. This delta carries its text, so whichever change is archived second must keep both.
- Tracking issue: [#767](https://github.com/snuhcs-course/swpp-2026-project-team-01/issues/767).
