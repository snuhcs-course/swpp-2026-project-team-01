# Design

## Context

See [proposal.md](proposal.md). The notice job already reads the agreed proposal and sends one outbox message to the active guest binding. Other guest notices use `app.requests.details.language`, but `agreementNoticeText` builds only English text and date labels. The assistant's separate post-tool reply follows the guest's language and currently paraphrases the English `agree_to_proposal` result.

## Goals / Non-Goals

**Goals:** Use the guest conversation's `ko` or `en` language for the fixed agreement notice, and give the assistant an explicit Korean acknowledgment for a newly agreed proposal.

**Non-Goals:** Change when agreements, host approval, or bookings are recorded; localize agreement email or all other fixed product copy.

## Decisions

1. Read the request language with the agreement summary, defaulting unknown values to English as other guest notices do. For the linked-chat notice, prefer the guest's latest conversation input when it identifies English or Korean; fall back to the request language when it does not. The same renderer is shared by SMS, iMessage and WhatsApp, so one decision covers all three. Preserve the English output for English conversations. This avoids inferring language from a phone number, name or timezone.
2. Render the Korean summary's labels, date and time, duration, location and status in Korean. Keep the IANA timezone in the time line and the agreed version's facts intact. A change to a booked meeting gets its own status that says the existing booking remains.
3. Specify the owner's Korean acknowledgment in the requester assistant instructions for a successful initial `agree_to_proposal` result. The tool result remains a state report; changes to a booked meeting continue to use their own response. A fixed automatic reply in the notice job was rejected because it would duplicate the notice and would bypass the assistant's conversational turn.
4. Treat this as a scoped exception to the 2026-11-16 English-only fixed-copy decision. Update the owning product-language statement, leaving issue #200's broader work to its assignee.

## Risks / Trade-offs

- A short latest reply may change the detected language even when an earlier conversation used another language. The notice follows that latest identifiable guest message, matching the assistant's reply where possible; it falls back to the request language for a link code, button action or no message. Tests cover a Korean conversation on an English request and the fallback.
- The assistant's exact wording depends on model instruction following. The instruction names the exact sentence and applies only after a recorded initial agreement; the fixed notice independently carries the authoritative state.

## Migration Plan

No schema or relay migration is needed. Newly created outbox notices use the new renderer after deployment; already sealed outbox text keeps its earlier language. Reverting the code restores the previous English renderer.
