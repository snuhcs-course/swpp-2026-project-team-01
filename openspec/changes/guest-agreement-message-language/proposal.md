# Proposal

Tracking issue: #773

## Why

A guest writing in Korean receives an English fixed agreement summary followed by a Korean assistant reply in the same linked chat. The owner asked for the initial-agreement reply to say that a proposal was sent to the host and booking follows approval.

## What Changes

- Render the fixed agreement summary in the guest conversation's language (Korean or English), using the request language when the guest has not written yet, including its date, duration and place labels, on SMS, iMessage and WhatsApp.
- For an initial agreement in a Korean guest conversation, have Thyme acknowledge it with the owner's requested sentence: “호스트에게 일정 제안을 보냈어요. 호스트가 승인하면 예약을 완료할게요.”
- Keep the existing approval and booking workflow. A change to an already booked meeting still says that booking remains in place while the change awaits approval.
- Record this narrow exception to the earlier English-only fixed-copy decision in the [product requirements](../../../documentations/02_product_requirements.md) and [decision log](../../../documentations/technical_specification/08_decision_log.md#product-language). Issue #200 remains owned separately.
- Align the pending [`sms-channel`](../sms-channel/specs/meeting-requests/spec.md) delta with the shared notice behavior so its later archive does not restore English-only SMS notices.

## Capabilities

### Modified Capabilities

- `meeting-requests`: the linked guest's agreement notice follows the request language, and the initial Korean acknowledgment uses the requested wording.

## Impact

The agreement notice renderer, requester instructions, related unit and integration tests, product-language documents and pending SMS delta change. The relay, delivery routing, email copy, database schema and booking state machine do not change.
