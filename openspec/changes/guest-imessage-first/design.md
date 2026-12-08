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

## Risks / Trade-offs

- A draft without email has no recovery email → keep it private, bound to the tab and sender, and delete it at the existing 24-hour deadline.
- A forwarded code links its sender, as with existing guest links → the page describes this and supports unlink after identification.
- Google consent opens a browser → the private link email takes the guest to that one request; the iMessage conversation resumes after Calendar selection.

## Migration Plan

Deploy the application change without a schema migration. Existing identified requests and bindings continue to use their current paths. Rolling back stops new draft linking but does not remove existing requests.
