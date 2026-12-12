# Proposal

## Why

The [guest booking flow](../../../documentations/user_experience/06_guest_booking_flow.md) begins in web chat and offers iMessage only after agreement. A guest should be able to open the host's shared page, connect iMessage there, and continue the same ordered guest conversation in Messages from the identity questions onward. Tracking issue: [#639](https://github.com/snuhcs-course/swpp-2026-project-team-01/issues/639).

## What Changes

- A ready host's public page offers **Start in iMessage**. It creates a private draft and shows a request-owned one-time code before asking for the guest's name or email.
- Once the guest sends the code from Messages, Thyme asks for their name and email in that conversation. The creation email carries the private booking link after the guest supplies an address.
- The Calendar step follows identity and comes before the meeting-purpose question, as on the web. Google consent uses the private booking page; skipping Calendar can be said in iMessage.
- The subsequent details, times, proposal and decision conversation uses the existing request and assistant tools. The web remains available for consent, status and recovery.
- **Start in Messages** (2026-12-12) combines iMessage and SMS; the handoff offers iMessage / Android · SMS flags while SMS is configured and its gateway is healthy. The public landing and messenger handoff no longer offer web-onboarding buttons; AI agent instructions remain folded and secondary. It shows the SMS consent, then the code to text, and the same name, email and Calendar steps follow by text. A KakaoTalk start comes in a later change.

## Capabilities

### New Capabilities

- `guest-imessage-entry`: Starting and identifying a guest request in a linked iMessage conversation, in the same step order as web intake.

### Modified Capabilities

None. The existing `meeting-requests` contract permits messenger conversation; this change adds its entry and handoff contract.

## Impact

The public guest landing, draft linking, fixed identity and Calendar prompts in the iMessage receiver, requester instructions, integration coverage and [guest booking flow](../../../documentations/user_experience/06_guest_booking_flow.md) change. Photon transport and host binding remain as they are. Reconcile the pending `guest-flow-completion` guest iMessage delta before archive.
