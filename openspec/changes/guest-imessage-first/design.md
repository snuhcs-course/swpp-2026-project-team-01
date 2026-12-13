# Design

## Context

The public web start can create a private draft under a tab nonce. A request-owned iMessage code currently requires an identified request, and the receipt path refuses draft conversation input. The [proposal](proposal.md) moves the fixed identity and Calendar steps into the linked iMessage conversation. The existing request-owned binding, Photon receiver and [eve chat template](https://github.com/vercel/eve/tree/main/apps/templates/eve-chat-template) discussion structure remain the references.

## Goals / Non-Goals

**Goals:** Preserve the web guest flow order: introduction, identity (name then email), Calendar, meeting purpose, details, times and agreement. Link iMessage on the host's shared page before identity and keep one request throughout.

**Non-Goals:** Treat the phone number as a verified email, expose the booking link in iMessage, change host messaging or add a guest account.

## Decisions

1. **Private draft first.** The public page calls the existing bounded `request.start` with a tab nonce, then offers its request-owned iMessage code. It holds the draft's booking identifier in the tab; no name or email is collected on the web. Allow that draft to create an iMessage attempt while preserving the existing 15-minute code, direct-message and channel checks. The request ID identifies the host without adding a public host token to a message.
2. **Fixed identity steps before model input.** On code arrival, the draft's binding sends the name question. The receipt handler records the next valid name only on that draft and asks for email. A valid email calls the existing `identifyDraft`, which issues the private booking-link email and enters gathering. These fixed turns do not enter the model context, and draft message limits remain intact.
3. **Calendar before meeting purpose.** After identity, a fixed message offers the emailed private page for Google Calendar or an explicit skip in iMessage. Skip settles `calendar_settled_at` as the existing web action does; choosing calendars on the private page sends the purpose question to the linked conversation. Only after this step does a guest message enter the requester discussion and assistant tools. The browser remains a recovery route.
4. **Reuse the current conversation.** The binding routes subsequent iMessage text to `guestMessage`, which applies the same request revision, candidate and agreement rules as web and email. The outbox keys fixed replies by receipt and Calendar continuation by request to avoid duplicate messages.

5. **Start by text (2026-12-11).** The Messages handoff offers an **Android · SMS** flag beside **iMessage** only while SMS is configured and its gateway is healthy (sms-channel D16); the page reads that on the server. It opens the same private draft and shows the SMS consent first (guest-sms-channel), then the code to text. A draft accepts an iMessage or SMS code and nothing else (`GUEST_START_CHANNELS`). The binding's opening, the fixed name, email and Calendar replies, and the meeting question after Calendar selection apply to SMS as to iMessage. WhatsApp stays a waiting-card channel.
6. **The intake lock only for intake answers (2026-12-11).** The receipt took the request's row lock for every message on a gathering request, then forwarded the meeting-purpose answer while still holding it. Accepting that message can write the request's discussion on another connection (it creates the discussion where none exists yet), and that write waits on the lock for good, so the purpose answer never arrived. The integration tests, whose requests start without a discussion, hung on it. The lock is now taken only when a fixed step answers the message: every message on a draft, and on a gathering request without a purpose, any message while Calendar is unsettled or "done" once it is settled. The steps read the request again under the lock.

## Risks / Trade-offs

- SMS replies count against the gateway's per-recipient and per-phone caps (sms-channel D12) → the intake adds about five short texts per guest, well inside them.

- A draft without email has no recovery email → keep it private, bound to the tab and sender, and delete it at the existing 24-hour deadline.
- A forwarded code links its sender, as with existing guest links → the page describes this and supports unlink after identification.
- Google consent opens a browser → the private link email takes the guest to that one request; the iMessage conversation resumes after Calendar selection.

## Migration Plan

Deploy the application change without a schema migration. Existing identified requests and bindings continue to use their current paths. Rolling back stops new draft linking but does not remove existing requests.

## Compact entry refinement (2026-12-12)

Reuse the guest composer flag shape for iMessage / Android · SMS above one white handoff card. Start in Messages combines iMessage and SMS, optional KakaoTalk sits alongside it with the same button treatment, and the agent instructions use a disclosure link in the existing action flow. Give the disclosure the messenger buttons' 24px horizontal inset to move its text slightly right, rather than pushing it to the far edge. On narrow screens the messenger buttons stack and the disclosure stays at the start beneath them with that inset. An existing request's Continue action keeps priority, with both messenger starts using the same secondary style in that case. Remove both public web-onboarding buttons while keeping existing Google returns and private booking continuation. Before switching, cancel only a pending code through the existing unlink command, then remount the channel card to reset number and consent UI. Keep the draft and retry keys in the parent. Disable switching while a command runs or after linking; pending-only cancellation also protects a link arriving concurrently. Reference: eve chat template at 8c55ea7c132f, home-chat-page.tsx (centred narrow entry, explicit busy state), restyled with our existing guest flags.

For the guest SMS entry only, `SmsConsent` uses a compact presentation: a short unticked agreement, visible Privacy Policy and Terms links, STOP opt-out and the encryption/rates notice. An initially closed native details disclosure contains the complete original `SMS_CONSENT_TEXT`; its version and the server consent gate are unchanged. Other SMS surfaces keep their existing presentation.

## Direct iMessage number entry (2026-12-13)

Initialize the guest handoff's iMessage card at number entry, including after remounting it when switching back from SMS. Do not require a separate Connect iMessage click before showing the form. Keep the existing number validation, optional unticked consent and explicit Next submission. The number form accepts a cancel action so Cancel and Next share one right-aligned row, in that order, with intrinsic button widths even on phones. Other number forms retain their existing action layout unless they supply cancellation.

## Remove guest handoff Cancel (2026-12-13)

The owner asked to remove Cancel from both iMessage and Android · SMS onboarding tabs. Hide it in the initial number or consent step and in the code-waiting step of this public handoff; keep the other request-link surfaces' Cancel actions. Back and the channel flags remain available. Switching flags still cancels only a pending code before showing the new channel. Keep the iMessage Next and Android code actions right-aligned without relying on a Cancel button for layout.
