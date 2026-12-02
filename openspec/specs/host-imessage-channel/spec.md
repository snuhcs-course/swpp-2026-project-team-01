# host-imessage-channel Specification

## Purpose
Let a host link their iMessage to Find Me a Time and handle setup, request review and decisions there, with signed and ordered receipts, exact commands before any model turn, and delivery outcomes reported truthfully.

## Requirements

### Requirement: Durable signed receipt
The iMessage receiver SHALL accept a delivery only from the configured Photon webhook, after verifying its signature over the raw body with a timestamp no more than five minutes from the server's time, before parsing the payload. A received direct or group message SHALL be stored as one receipt with one processing job in a single transaction before the delivery is acknowledged. The receipt SHALL hold provider locators, keyed hashes of the sender and conversation, the payload's SHA-256, and the message text and reply locators only sealed and only until the receipt is processed. A repeated delivery with the same message identity and payload SHALL be acknowledged without new work; the same identity with a different payload SHALL be refused and change nothing.

#### Scenario: Restart after acknowledgment
- **WHEN** the service restarts right after acknowledging a verified message
- **THEN** the stored receipt's job processes the message once

#### Scenario: Stale or foreign delivery
- **WHEN** a delivery carries a signature older than five minutes or names another webhook
- **THEN** it is refused with no receipt or job

#### Scenario: Changed payload under the same message
- **WHEN** a second delivery reuses a stored message identity with different content
- **THEN** it is refused and the stored receipt is unchanged

### Requirement: Linking by a host-sent code
An authenticated active host SHALL be able to create a one-time link code that the service shows with its iMessage line number and the exact message to send. **Connect iMessage** SHALL create the code and then open the Messages app addressed to the line with that message in the input where the platform supports it (`sms:<number>&body=<text>` on iOS and iPadOS, `sms:<number>?body=<text>` on Android); elsewhere it SHALL show the number, the code, a copy action and a QR code that opens the same deep link on a phone. Opening Messages SHALL NOT change linking state. A message carrying a pending, unexpired code from a direct conversation SHALL bind its sender to the host as soon as it arrives and receive the linked reply in that conversation, with no confirmation in the browser; the page that showed the code SHALL show **Linked** with the sender's last four digits or Apple ID and **Not my number — unlink** (`link-on-code` D1, D2). A code SHALL be single-use. A linking message SHALL never reach the model or the transcript.

#### Scenario: Link by code
- **WHEN** the host taps **Connect iMessage** and sends the prefilled message
- **THEN** that sender is bound to the host, the line's first message to the host is a reply in the conversation the host started, and the page moves to **Linked** by itself

#### Scenario: Desktop without Messages
- **WHEN** the host taps **Connect iMessage** on a desktop browser
- **THEN** no navigation happens and the card shows the number, the code, **Copy** and a QR code of the deep link

#### Scenario: Wrong number unlinked
- **WHEN** the page shows a sender that is not the host's and the host presses **Not my number — unlink**
- **THEN** the binding ends, the sender has no host authority, and the host can make a new code

#### Scenario: Wrong, expired or replayed code
- **WHEN** a code that is unknown, expired, already used or sent from a group conversation arrives
- **THEN** nothing is bound, a pending attempt it names is voided, and the sender receives at most a fixed reply

#### Scenario: Sender bound to another host
- **WHEN** a sender already bound to one host sends another host's code
- **THEN** the attempt is voided and the existing binding is unchanged

### Requirement: Link step after sign-in
Right after Google sign-in, before the conversation, `/app` SHALL show the link step to an active host with an open link attempt, or with no binding who is not ready and has not chosen to set up in web chat in that browser. The step SHALL open with a link code already made, show the message, the line and how long the code works, open Messages from a tap on a phone, and on a computer show a QR code of the deep link, **Copy**, and on a Mac **Open Messages**. A code that ran out SHALL be replaced only when the host asks. Choosing **Set up here in web chat** SHALL open the conversation and be remembered in that browser.

#### Scenario: Link right after sign-in
- **WHEN** a new host signs in and sends the shown message from their iMessage
- **THEN** the sender is bound, the step shows **Linked**, and setup continues in iMessage or the conversation

#### Scenario: Skip to the web chat
- **WHEN** the host chooses **Set up here in web chat**
- **THEN** the conversation opens, nothing is bound, and the step does not open again in that browser

### Requirement: iMessage start before sign-in
The landing's iMessage start SHALL create a link attempt owned only by the browser that started it, through an HttpOnly cookie whose secret the service stores only as a keyed hash; starts SHALL be bounded per source address and across the service. The attempt SHALL record an arriving sender and SHALL bind nothing before sign-in, since it has no host. Google sign-in in the same browser SHALL give the attempt to the signed-in active host and bind the recorded sender to that host with no further step. Thyme's reply to the arriving code SHALL carry a sign-in link bound to the attempt and the sender, usable in any browser only while the attempt awaits sign-in; Google sign-in from it SHALL give the attempt to that host and bind the sender unless another host holds it. A start whose code has not arrived yet SHALL become the host's pending attempt and bind on arrival (`link-on-code` D5).

#### Scenario: Start, then sign in
- **WHEN** a visitor starts from iMessage, sends the message and signs in with Google
- **THEN** the sender is bound to that host

#### Scenario: Another browser
- **WHEN** a different browser reads the iMessage start or signs in without the reply's sign-in link
- **THEN** it sees and claims nothing of the first browser's attempt

#### Scenario: Sign in from Thyme's reply
- **WHEN** the sender opens the sign-in link from Thyme's reply and signs in with Google
- **THEN** the sender is bound to that host, and the link no longer works
- **AND** a tampered, expired, cancelled or used link, or one another host holds, claims nothing and leads back to the iMessage start

### Requirement: Fallback code
The browser SHALL NOT offer the fallback while the line cannot open a conversation with a number that has not written first (D16); an attempt the service already holds SHALL stay usable. When offered, it SHALL be a six-digit code sent by the line to a number the host enters, typed back into a protected field in the same browser together with **Confirm and link**. The browser SHALL never receive a sent code. Codes SHALL expire, resends SHALL be spaced and limited per attempt, per host and per line, and repeated wrong entries SHALL void the code. Each fallback send SHALL be counted as a new outbound conversation.

#### Scenario: Fallback within limits
- **WHEN** the host requests a code, receives it and types it before it expires
- **THEN** the number is bound to the host after **Confirm and link**

#### Scenario: Too many wrong entries
- **WHEN** the host enters a wrong code five times
- **THEN** the code is void and a new code must be requested within the limits

### Requirement: One binding per host and sender
A host SHALL have at most one active iMessage binding and a sender SHALL be bound to at most one host. Linking a new sender SHALL end the host's earlier binding. **Unlink** SHALL end the binding immediately without contacting the provider, suppress undispatched host-private messages for it, and leave the sender with no host authority.

#### Scenario: Unlink during a provider outage
- **WHEN** the host unlinks while Photon is unreachable
- **THEN** the binding ends at once and later messages from that sender expose nothing private and act on nothing

### Requirement: No session for unlinked or group senders
Only a direct message from the sender of an active binding whose host may host SHALL reach a discussion or a command. A direct message from any other sender SHALL receive at most one fixed reply per sender per day that points to the authenticated web workspace and reveals no host state. Group conversations, outbound echoes, reactions and messages from any platform other than iMessage SHALL receive nothing.

#### Scenario: Unlinked sender asks for details
- **WHEN** an unlinked sender asks for a host's requests
- **THEN** no session is created, no private data is returned and at most one fixed reply is sent that day

#### Scenario: Group conversation
- **WHEN** a linked host's sender writes in a group conversation that includes the line
- **THEN** nothing is processed and nothing is sent

#### Scenario: Message from another platform
- **WHEN** a message arrives through another platform enabled on the same Photon project, such as WhatsApp Business, even from a linked host's number
- **THEN** it is acknowledged, nothing is stored or processed and nothing is sent

### Requirement: Ordered receipts under backpressure
Receipts from one conversation SHALL be processed in arrival order. A receipt refused by an admission budget SHALL stay unprocessed and retry no earlier than one minute later, and no later receipt in that conversation SHALL overtake it. A retried receipt whose binding ended or whose host was suspended meanwhile SHALL reach the unlinked outcome without model work.

#### Scenario: Admission limit reached
- **WHEN** a linked host's message exceeds the host's admission budget
- **THEN** it creates no runtime input now, is retried later, and the host's next message waits behind it

### Requirement: Exact commands before any model turn
A linked host's whole-message commands SHALL be parsed and executed by the application before any model turn: listing requests, reading a named request, entering setup within the account conversation, reviewing, showing suggested changes, sharing or dismissing a suggestion, approving or declining a proposal, and confirming settings. They SHALL keep working for reply buttons and for hosts who type them, but no reply SHALL ask the host to type one. Decisions SHALL name the exact current reference and run through the application command pipeline as the linked host with a retry identity derived from the receipt. A stale or unknown reference SHALL change nothing and return the current reference or a web link. Free text SHALL decide only through the assistant, as the requirements on approval and on host decisions in the host's own words allow. Legacy `setup` and `request <ref>` commands SHALL NOT select another discussion or runtime.

#### Scenario: Approve the current proposal
- **WHEN** the linked host sends `approve <ref>` naming the latest agreed proposal version
- **THEN** that version is approved once and the booking proceeds as from the web

#### Scenario: Reply to an outdated proposal
- **WHEN** the host sends `approve <ref>` naming a version that a newer proposal superseded
- **THEN** nothing is approved and the reply names the current reference

#### Scenario: Conditional yes
- **WHEN** the host replies "yes, but can we do 11?" to a summary
- **THEN** the text goes to the assistant as discussion and no decision is recorded

#### Scenario: Replay after restart during a web action
- **WHEN** the same approval receipt is processed again after a restart while the host also acts on the web
- **THEN** at most one approval and one booking exist and both channels show the same decision

### Requirement: Approval in the host's own words
In the host account conversation, the assistant SHALL be able to approve the current agreed proposal when the host clearly approves it in their own words in the linked iMessage, WhatsApp, Telegram or KakaoTalk conversation, through the same application command as the web button and with the exact current version. It SHALL NOT approve for a message typed on the web, for a version that is no longer current, for a closed request, or when the reply asks for a change, adds a condition or asks a question. The awaiting-approval summary SHALL say in words that saying "approve" or "decline" decides the request, and that its ref or the requester's name is added when another request is waiting, without selecting a request or replacing the assistant's pending question. A bare answer is a reply made only of assent, a decision word and fillers, such as "네", "그래", "go ahead", "approve it" or "응 승인할게" after any channel marker. A bare yes, which holds assent and fillers with no decision word ("yes", "네 좋아요", "go ahead please"), SHALL use only the pending question's target ref and still-current version; absent an unambiguous target it SHALL ask one clarification and approve nothing.

A bare answer that holds a decision word, such as "approve", "aprove", "승인" or "decline it", SHALL decide the pending question's target, or else the one received request awaiting the host's approval at its current proposal version, with no pending question, when no other request of the host's own (an open sample included; a group meeting's requests aside) awaits approval. With two or more waiting and no matching question it SHALL decide nothing and ask which one. No reply SHALL name a typed command for this.

A reply that says anything more, such as a ref, the requester's name with or without a typo, or "둘 다 거절해줘", SHALL be resolved by the assistant among the host's own requests, and the service SHALL NOT require the request's ref or the other person's exact name in the message. Each decision SHALL still run through the same command with the request's current revision and proposal version, so a target that changed since the assistant read it is decided not at all. By SMS a decision SHALL still carry the request's exact reference. An open sample request books nothing and a host has one at a time, so any of these replies MAY finish it without a pending question.

#### Scenario: Clear approval from iMessage
- **WHEN** a linked host replies "Looks good, book it" to the assistant's pending question about one still-current proposal
- **THEN** the current version is approved once and the booking proceeds as from the web

#### Scenario: Same words on the web
- **WHEN** a caller submits "Looks good, book it" as a web-typed host input
- **THEN** nothing is approved and the host is pointed to **Approve this proposal**

#### Scenario: Outdated version
- **WHEN** the assistant tries to approve a version that a newer proposal superseded
- **THEN** nothing is approved and the assistant names the current version

#### Scenario: Plain approve with one request waiting
- **WHEN** one request awaits the host's approval and the host replies "approve"
- **THEN** its current proposal is approved once, as by the button

#### Scenario: Plain approve with two requests waiting
- **WHEN** two requests await the host's approval and the host replies "approve"
- **THEN** nothing is approved and the assistant asks which one

#### Scenario: Typo with one request waiting
- **WHEN** one request awaits the host's approval and the host replies "aprove"
- **THEN** its current proposal is approved once

#### Scenario: Bare yes with one request waiting
- **WHEN** one request awaits the host's approval, no question is pending and the host replies "yes"
- **THEN** nothing is decided until the assistant clarifies

#### Scenario: Requester's name with a typo
- **WHEN** two requests await the host's approval and the host replies "dohyon 거 승인해줘", meaning the requester Dohyeon
- **THEN** the assistant resolves the request, and its current proposal is approved once with no pending question

#### Scenario: Both at once
- **WHEN** two requests await the host's approval and the host replies "둘 다 거절해줘"
- **THEN** each is declined once at its current revision

#### Scenario: Target changed since it was read
- **WHEN** the assistant decides a request it resolved from the host's words with a revision or proposal version that is no longer current
- **THEN** nothing is decided

### Requirement: Shared discussions and replies
A linked host's free text SHALL become an accepted input of the one account assistant discussion, marked with its actual linked iMessage, WhatsApp, Telegram or KakaoTalk input channel, under the existing redaction, admission, session index and model limits; a retried receipt SHALL resolve to the same input. When that input's turn ends, the assistant's final text SHALL be sent to the linked conversation without any leading channel marker such as `[iMessage]`, which the send path SHALL drop whatever the model wrote (#410), and a turn that fails or yields no text SHALL send a fixed fallback pointing to the web.

#### Scenario: Private question
- **WHEN** the linked host names a request and asks a question in text
- **THEN** the question continues the account discussion without creating or selecting a per-request host session, and the answer arrives on the input channel

#### Scenario: Reply copies the marker
- **WHEN** the assistant's final text for a linked host's message starts with `[iMessage] ` or `[Telegram] `, once or more
- **THEN** the message sent to the linked conversation starts after the markers

### Requirement: Summaries and outcomes
A host with an active binding SHALL receive in the linked conversation one summary per event when a proposal awaits approval (saying the host may approve or decline in their own words, with decision buttons where the channel has them) and when a booking is confirmed or not confirmed. A booking still pending SHALL NOT be announced to the host: its confirmation or failure follows once the write resolves (#173). A request's arrival SHALL NOT be announced: the guest is offered times first, and the awaiting-approval summary, the host's first message about the request, SHALL name the requester, the purpose and any earlier request it follows. Each summary SHALL be recorded in the transaction of the change it reports and frozen from that event's own records; a summary for a proposal version that is no longer the latest SHALL NOT be sent.

#### Scenario: Guest starts a request
- **WHEN** a guest of a host with an active binding starts or revises a request
- **THEN** nothing is sent to the linked conversation until the guest agrees to a time

#### Scenario: Proposal awaits approval
- **WHEN** the requester agrees to a proposal of a host with an active binding
- **THEN** one summary with the time, mode and place, saying the host may approve or decline in their own words and naming no command, is queued for the linked conversation

#### Scenario: Booking still pending
- **WHEN** a linked host's booking is still unconfirmed 15 minutes after dispatch
- **THEN** the guest is told it is still in progress and nothing is sent to the host's linked conversation; the host's next summary is the booking's confirmation or failure once the write resolves

### Requirement: Truthful outbound delivery
Every outbound iMessage SHALL be a frozen record dispatched by a job behind the messaging-environment gate. A send whose result is lost SHALL be recorded uncertain and never repeated automatically; a refusal before sending MAY be retried within a bound. A delivery result SHALL NOT change request, proposal or booking state, and a delivery retry SHALL NOT create a booking. The latest failed or uncertain delivery SHALL be visible in the web workspace, where the host can continue.

#### Scenario: Simulated delivery failure
- **WHEN** a summary's send is refused or its result is lost
- **THEN** `/app` shows the failed or uncertain message and the request's state is unchanged

### Requirement: Setup over iMessage
A linked host SHALL be able to continue setup in the account assistant discussion, with or without `setup` and answer setup questions in plain text that update the same account setup draft. Sign-in, Google consent and protected fields SHALL stay browser steps; Thyme SHALL send a link for connecting Google Calendar that returns the host to the conversation. Linking SHALL send a welcome by where the host stands: a ready host is told what Thyme can do, a host without a usable Calendar gets the Calendar link, and any other host gets the first setup question. Initial settings SHALL be saved only through confirmation of the current settings review, using the existing command or natural-language tool under the same checks as web confirmation. Ready-host settings changes SHALL retain the existing save semantics.

#### Scenario: Welcome into setup
- **WHEN** a host who is not ready links a sender, after either entry
- **THEN** the welcome asks for Calendar or the first setup question, and a plain reply joins the shared setup discussion without `setup`

#### Scenario: Back from Google
- **WHEN** a linked host signs in with Google from Thyme's Calendar link
- **THEN** one message is queued to the linked conversation even if the sign-in is replayed, it does not claim Calendar was granted, and the browser returns to `/app`, which says Google Calendar is connected when the grant can use it

#### Scenario: Stale settings review
- **WHEN** the host sends `confirm <ref>` after the draft changed
- **THEN** nothing is saved and the reply names the current review's reference

### Requirement: Optional contact card
After an iMessage sender is linked, the service SHALL queue one native contact-card share in the linked conversation after the welcome, and the host SHALL be able to request another. The web SHALL show queued, accepted, failed or uncertain status, SHALL NOT report the card as delivered or saved, and SHALL offer no resend while uncertain. Saving the card SHALL grant nothing.

#### Scenario: Card after linking
- **WHEN** a host's iMessage conversation is linked
- **THEN** one contact-card share is queued to arrive after the welcome

#### Scenario: Contact card accepted
- **WHEN** the provider accepts the contact-card share
- **THEN** the card says to check iMessage and choose whether to save it

### Requirement: Read marks, typing and a tapback for thanks
For a linked host's text message on iMessage, the service SHALL mark the conversation read, and SHALL show typing while a reply that waits for a turn is prepared, as a best-effort signal that is never retried, never reported as a delivery, and that changes neither conversation routing nor delivery status. A message that is only thanks SHALL get a tapback instead of a reply and SHALL NOT start a turn; any other message, including "ok", "yes" and 👍, SHALL reach the conversation.

#### Scenario: Host writes a question
- **WHEN** a linked host sends a text message on iMessage that starts a turn
- **THEN** the conversation is marked read and shows typing while Thyme prepares the reply

#### Scenario: Host sends a command
- **WHEN** a linked host sends an exact command whose reply is immediate
- **THEN** the conversation is marked read, with no typing bubble

#### Scenario: Host says thanks
- **WHEN** a linked host sends only "thanks"
- **THEN** the message gets a tapback, and no turn starts and no text reply is sent

#### Scenario: Signal fails
- **WHEN** Photon refuses or loses the read mark or typing signal
- **THEN** the signal is final without retry, and the host's reply is sent as usual

### Requirement: iMessage record retention
Receipt text SHALL be cleared when its receipt is processed and receipts deleted 30 days after receipt. Outbound text SHALL be cleared when its message reaches a final state. Link attempts and ended bindings SHALL be deleted 30 days after they end.

#### Scenario: Cleanup
- **WHEN** the cleanup runs
- **THEN** receipts, outbound rows, link attempts and ended bindings past their period are deleted and active bindings remain

### Requirement: Ref-addressed account actions
At every point in the account conversation, the assistant SHALL read any owned received request by ref and offer the same host operations: propose/share/dismiss changes, ask its guest, and handle supported exceptions. Settings, setup and request actions SHALL reuse existing domain rules, explicit-intent checks and authorization. A request-specific action SHALL NOT change global settings or bypass feasibility, version, revision or booking guards.

#### Scenario: Read another request
- **WHEN** the host asks about received request B while discussing request A
- **THEN** B's host-projected details are returned by ref without moving the conversation

#### Scenario: Changes and guest question
- **WHEN** the host asks to propose and share changes or ask the guest of an owned request
- **THEN** each action uses that ref and its existing consent/version guards without a per-request host session

#### Scenario: Exceptions stay bounded
- **WHEN** the host explicitly allows a supported exception for one request
- **THEN** only that request's existing exception command runs; general policy and other requests are unchanged

### Requirement: Batch account decisions
One decision call SHALL accept several approve, decline or cancel items addressed by ref and return a result for each. Each item SHALL independently enforce ownership, explicit intent, current version/revision, idempotency and existing command guards. An ambiguous, inaccessible, stale or failed item SHALL NOT prevent clear valid siblings from completing. The reply SHALL distinguish approval from confirmed booking and ask only about the unclear item.

#### Scenario: Approve and decline together
- **WHEN** the host says "approve Eunwoo's and decline Dohyeon's" and both names identify one actionable request each
- **THEN** one call applies both decisions with per-item results and no repeated question for a completed decision

#### Scenario: Ambiguous beside clear
- **WHEN** Eunwoo resolves uniquely but two requests match Dohyeon
- **THEN** Eunwoo's decision completes and only Dohyeon's target is clarified

#### Scenario: One proposal changed
- **WHEN** one batch item has a stale proposal version while another is current
- **THEN** the stale item changes nothing and returns its stale result while the current item executes normally

#### Scenario: Replay and cancellation
- **WHEN** a batch containing an authorized cancellation is retried after its command committed
- **THEN** the saved per-item outcome is returned without repeating cancellation or any completed sibling action

### Requirement: Notices do not change account focus
Request summaries and weekly-limit-hold notices SHALL retain their existing event/version and delivery checks, but SHALL NOT select a request, change the account session or replace the assistant's latest pending question. An unqualified "yes" SHALL answer only that pending question's still-valid target; an absent, stale or unclear target SHALL produce a single clarification without a decision.

#### Scenario: Notice arrives while a question is pending
- **WHEN** the assistant has asked about request A and a notice for request B arrives before the host answers "yes"
- **THEN** B is not decided, routing stays in the account session, and only A's still-valid pending question is answered

#### Scenario: Unsolicited summary with no pending question
- **WHEN** a summary arrives with no pending assistant question and the host writes "yes"
- **THEN** nothing is decided until the assistant clarifies the intended request and action
