# meeting-requests Specification

## Purpose
Carry one account-free meeting request through protected, versioned negotiation and host review while keeping each audience's information separate.

## Requirements

### Requirement: Complete account-free intake
Ready public hosts SHALL accept requests without requester signup. The service SHALL collect purpose, requester identity/contact, date windows, timezone, duration, mode, and location or meeting link, clarifying missing or ambiguous fields. The requester website SHALL allow the requester to supply and refine scheduling details through conversation, have the details they state applied at once, review before applying only the changes the assistant inferred, those that differ from what the request holds and contact changes, evaluate availability, select a feasible candidate, and explicitly agree to the exact current proposal.

#### Scenario: Missing details
- **WHEN** a requester asks for thirty minutes next week without timezone or location
- **THEN** the request remains gathering with specific missing-field actions and no fabricated proposal

#### Scenario: Bilingual intake
- **WHEN** English or Korean intake supplies sufficient details
- **THEN** the service normalizes validated details and preserves the requester's stated intent

#### Scenario: Stated conversational details
- **WHEN** a requester message states an unambiguous purpose, meeting length, meeting mode, location or availability window that the request does not yet hold differently
- **THEN** the assistant's draft applies it at once without a review card, says in one line what it applied and that the requester can change it in words, and finds times once the request has its purpose, length and form

#### Scenario: Reviewed conversational details
- **WHEN** the assistant infers a value the requester did not state, such as an afternoon read as clock bounds or in person taken from a place named as where to meet, or the message gives a value that differs from what the request holds
- **THEN** the website presents that value for review and does not change it until the requester explicitly applies it, while the stated rest of the message applies at once and no times are searched until the review is settled

#### Scenario: Conversational candidate agreement
- **WHEN** evaluated candidates are available in the requester conversation
- **THEN** the requester can explicitly select a candidate, review the resulting exact proposal, and separately confirm agreement before host review

### Requirement: Protected request continuation
The identifier in `/booking/[bookingId]` SHALL be a server-generated random UUID and SHALL be the requester's only credential for that request: holding the link authorizes exactly that request, with no separate token, cookie exchange or URL fragment. The service SHALL look the identifier up only by its hash, SHALL NOT derive it from any guessable value and SHALL keep it out of referrers, search indexes, shared calendar descriptions and full request logs. Any recoverable copy SHALL be kept only sealed with the application's encryption key and SHALL be opened only to email the link to the request's contact on creation or contact change, to resend it to the request's verified contact, to recover an exact creation retry, or to return the requester's own browser to the request after Google consent. A link SHALL expire within thirty days of request creation and SHALL lose mutation and OAuth authority on request closure, after which it SHALL permit only a minimal terminal status and confirmed-booking receipt read, excluding private discussion and historical provider context, except that a booked request's link SHALL keep the requester's conversation with the assistant, so the requester can ask about, cancel or change the meeting on the web through the assistant's booking tools. A lost link SHALL be resent only to the request's previously verified contact.

#### Scenario: Unknown or expired identifier
- **WHEN** a booking link with an unknown, malformed or expired identifier is opened
- **THEN** the destination shows the generic unavailable view without revealing whether a request exists

#### Scenario: Unverified resend contact
- **WHEN** a caller asks for a lost link using an unverified email claim
- **THEN** no booking link is sent

#### Scenario: Final receipt after asynchronous booking
- **WHEN** a valid unexpired booking link is opened after the request was declined, withdrawn, expired or cancelled
- **THEN** only its final status is readable, and mutation and new OAuth actions are rejected

#### Scenario: Booked meeting keeps its conversation
- **WHEN** a valid unexpired booking link is opened after the meeting was booked
- **THEN** the page shows the confirmed receipt and the requester's conversation with an open composer, and the requester can ask the assistant to cancel or change the meeting there, while the request's other mutations and new OAuth actions are rejected

#### Scenario: Database read without the key
- **WHEN** someone reads the stored booking-link records without the application's encryption key
- **THEN** no usable booking link can be rebuilt from them

### Requirement: Immutable current proposals
Each material meeting revision SHALL create a new immutable proposal version. Time, duration, participants, mode, or location changes SHALL invalidate applicable prior agreement and approval, requiring current decisions.

#### Scenario: Host changes agreed details
- **WHEN** the host revises a proposal after requester agreement
- **THEN** a new version is current and agreement and approval for old details cannot authorize booking

#### Scenario: Stale agreement
- **WHEN** the requester agrees to a superseded proposal
- **THEN** the action is rejected with current status and no decision on the newer proposal

### Requirement: Expected revision concurrency guards
Mutations of an existing request, including applying a conversational review, SHALL require its expected revision and reject stale input without overwriting intervening changes. Revision checks SHALL remain separate from same-operation idempotency.

#### Scenario: Concurrent stale mutation
- **WHEN** a mutation's expected revision differs from the current request revision
- **THEN** it is rejected with a stable conflict outcome and the intervening change remains intact

#### Scenario: Stale conversational review
- **WHEN** a requester tries to apply extracted details after another message or request mutation changed the revision
- **THEN** the review is rejected and no extracted field overwrites the newer request

### Requirement: Persisted lifecycle and closure guards
Requests SHALL expose gathering, negotiating, awaiting host approval, booking, booked, declined, withdrawn, or expired status. Still-actionable requests SHALL expire seven days after creation or at the requested window end, whichever is earlier; terminal requests SHALL not reopen through replay.

#### Scenario: Requester withdraws before booking
- **WHEN** withdrawal commits before entry to booking
- **THEN** the request becomes withdrawn and late agreement or approval cannot create an event

#### Scenario: Expired request
- **WHEN** an actionable request reaches its seven-day deadline or the earlier requested-window end
- **THEN** later decisions are rejected and continuation requires a new or explicitly refreshed request

#### Scenario: Withdrawal during pending write
- **WHEN** withdrawal is attempted after booking may have begun
- **THEN** the pending outcome is reported without claiming that event creation was prevented

### Requirement: Audience-specific projections
Guest responses SHALL contain only their submitted details, shared proposals, permitted conversation, and relevant status. Host notes, rules, preference exceptions, and private calendar context SHALL remain host-only.

#### Scenario: Guest inspects request
- **WHEN** a requester reads a request containing private host discussion or exception reasoning
- **THEN** those fields and messages are absent from the guest response

### Requirement: Constrained asynchronous interpretation
AI extraction SHALL operate on audience-appropriate context and return validated structured results. It SHALL not create approval, agreement, proposals, calendar writes, waive rules, reveal private information, or overwrite newer revisions. Ambiguous dates or times SHALL produce clarification without actionable windows.

#### Scenario: Prompt injection
- **WHEN** intake tells the assistant to ignore approval rules or reveal calendar contents
- **THEN** authority and visibility guards remain enforced

#### Scenario: Stale extraction
- **WHEN** an extraction result completes after its request revision changes
- **THEN** it is discarded or recomputed before any state update

#### Scenario: Ambiguous conversational time
- **WHEN** a requester gives a relative or offset-free time that cannot be resolved without invention
- **THEN** the assistant asks for an explicit date, time, and timezone and exposes no actionable window

#### Scenario: Natural-language assent
- **WHEN** a requester sends a message such as “yes” or “book it”
- **THEN** the message does not create requester agreement, host approval, or a calendar event

### Requirement: Accessible proposal review
Web intake and host review SHALL support phone widths, keyboard operation, labeled controls, readable validation, and exact proposal details in decision controls. Requester conversation actions SHALL expose the reviewed changes, candidate times, and proposal agreement as labeled keyboard-operable controls.

#### Scenario: Keyboard host review
- **WHEN** a host reviews a request using only the keyboard on a narrow screen
- **THEN** proposal details and available decision controls remain reachable and understandable without color-only status

#### Scenario: Keyboard requester conversation
- **WHEN** a requester completes scheduling from the conversation using only the keyboard on a narrow screen
- **THEN** draft review, evaluation, candidate selection, and explicit agreement remain reachable and understandable without relying on color

### Requirement: Private bounded link resend
Link resend SHALL accept an email address without disclosing request existence, verified-contact state or delivery outcome. Only an active request's previously verified current contact SHALL receive that request's current booking link. Issuance SHALL permit at most one resend per minute and five per hour per request. Exact retries SHALL create no extra delivery.

#### Scenario: Unknown or unverified contact
- **WHEN** a caller supplies an email that matches no active request's verified contact, or only a closed request
- **THEN** the same generic acceptance is returned without sending any email

#### Scenario: Repeated issuance
- **WHEN** concurrent or retried issuance uses the same logical identity
- **THEN** at most one delivery is created, and changed input cannot replace that pending resend

### Requirement: Accessible link resend
The public host page and the booking destination's unavailable view SHALL offer link resend with labeled keyboard-operable controls and generic issuance feedback. The resent email SHALL carry the current booking link and nothing that grants broader access; resend SHALL NOT create login, proposal agreement, host approval or booking. Delivery SHALL use durable frozen Cloudflare messages, suppress stale recipients and avoid blind resend after possible acceptance.

#### Scenario: Reopen from a resent link
- **WHEN** the verified recipient opens the resent booking link in any browser
- **THEN** the browser resumes only that request, with no login session, agreement, approval or booking created

#### Scenario: Uncertain delivery
- **WHEN** delivery may have succeeded but its acknowledgment is lost
- **THEN** the same message is not automatically resent and the caller sees no private delivery information

### Requirement: Aggregate resend issuance limits
Resend issuance SHALL allow at most five emails per verified recipient per hour across requests and at most 120 across the service per minute. A fixed-size budget SHALL bound accepted issuance attempts to 600 per minute without storing caller IPs or unknown email claims. Budget exhaustion SHALL preserve generic acceptance and send no email.

#### Scenario: Same recipient across requests
- **WHEN** five resend emails have been sent to a verified address within an hour
- **THEN** another request using that address receives generic acceptance without another email

#### Scenario: Shared budget exhaustion
- **WHEN** either service-wide minute budget is exhausted
- **THEN** additional issuance produces no delivery and normal issuance resumes in the next budget window

### Requirement: Temporally valid assistant review windows
An assistant-generated request review SHALL contain only windows whose starts are still in the future when a new review is accepted. Each window SHALL accommodate the proposed effective meeting duration when that duration is known. Invalid windows SHALL reject the new review without superseding a pending review or changing scheduling state. An omitted duration SHALL NOT be invented.

#### Scenario: Past-start extraction
- **WHEN** an assistant supplies a window that has already begun, even if its end is still in the future
- **THEN** the review is rejected and existing review and scheduling state remain unchanged

#### Scenario: Duration inherited or changed
- **WHEN** proposed windows are shorter than the duration obtained by merging the partial patch with current details
- **THEN** the review is rejected without persisting partial results

#### Scenario: Duration not yet known
- **WHEN** future windows are proposed before a duration has been supplied
- **THEN** no duration is inferred and incomplete details cannot authorize candidate selection or booking

### Requirement: Review time validation respects current decisions and retries
Applying an assistant review SHALL recheck future starts and known duration after acquiring the required locks. A rejected apply SHALL preserve the pending review and current request. Exact retries of already committed review creation or decisions SHALL retain their recorded outcome without another mutation, even after time has elapsed.

#### Scenario: Window begins before apply
- **WHEN** the window starts after review creation but before apply validation, including during a lock wait
- **THEN** applying it is denied without updating request details or consuming the decision

#### Scenario: Committed retry after time passes
- **WHEN** the same authorized review creation or decision is retried after its window starts
- **THEN** the existing result is recovered without creating, applying or superseding another review

### Requirement: Minimized structured contact context
New application-owned conversation tool results SHALL replace structured requester names and email addresses with derived presence indicators, including nested current, proposed and reviewed details. Omitted patch fields SHALL remain distinguishable from explicit empty values. Authorized protected contact review and explicit contact edits SHALL remain available. Presence SHALL NOT imply verification, agreement or approval.

#### Scenario: Read or draft echoes saved contact
- **WHEN** a conversation reads current request context or creates a details draft containing saved requester contact fields
- **THEN** its model-facing tool result contains contact presence indicators instead of those structured values, retaining scheduling and review state

#### Scenario: Exact application retry
- **WHEN** a committed request operation is retrieved again through the conversation application adapter
- **THEN** the recovered result receives the same contact minimization without another mutation

#### Scenario: Partial or empty contact edit
- **WHEN** a draft omits one contact field and explicitly empties another
- **THEN** the omitted field remains absent from the patch projection, the empty field is marked absent, and protected review retains the exact edit for explicit application

#### Scenario: Protected contact review
- **WHEN** the currently authorized requester reviews or applies an explicit contact correction in protected controls
- **THEN** the exact contact remains visible there and existing verification invalidation and human confirmation rules still apply

### Requirement: Declared uncertain extraction has no patch
Application-owned requester extraction SHALL declare details, availability, question or unknown intent. Question and unknown outcomes SHALL contain no proposed scheduling or contact fields and SHALL include clarification. Invalid or missing classification SHALL be rejected before domain execution. Valid details and availability outcomes SHALL NOT grant agreement or approval; their stated scheduling fields SHALL apply at once under the existing revision and retry rules, and only inferred, conflicting or contact fields SHALL require the existing explicit review application. The guest web, email and messenger conversations SHALL apply this one rule.

#### Scenario: Question carries a change
- **WHEN** extraction declares question or unknown intent while supplying any patch field
- **THEN** it is rejected without creating or replacing a review or changing request state

#### Scenario: Clarification-only outcome
- **WHEN** extraction declares question or unknown intent with an empty patch and a nonempty clarification
- **THEN** the result can request clarification but cannot apply scheduling changes

#### Scenario: Explicit scheduling draft
- **WHEN** details or availability intent supplies a valid draft of fields the requester stated
- **THEN** it is validated as a whole, applied at once at the request's current revision with its own retry key, and grants no agreement or approval

#### Scenario: Draft with inferred or conflicting fields
- **WHEN** a valid draft marks inferred time bounds or an inferred meeting mode, or gives a value that differs from one the request holds, or changes the name or email
- **THEN** those fields, and windows that must fit a length still under review, remain one pending review for explicit application, and the other fields apply at once

### Requirement: Authored application extraction questions
New clarification text from application-owned requester extraction SHALL come only from authored questions for supported clarification categories in English or Korean. Unsupported categories or languages SHALL be rejected before domain execution. Clarification questions SHALL NOT assert agreement, approval, selection or booking. Current draft, retry and explicit-application rules SHALL remain in force.

#### Scenario: Model supplies a status claim
- **WHEN** extraction supplies arbitrary prose, including a claimed approval or booking, as a clarification category
- **THEN** it is rejected without creating or replacing a review

#### Scenario: Supported clarification
- **WHEN** extraction selects a supported missing-field category and English or Korean
- **THEN** the pending review contains the corresponding authored question and cannot apply while clarification remains

#### Scenario: Complete draft or exact retry
- **WHEN** a valid draft needs no clarification, or the same category/language draft is retried
- **THEN** an empty clarification list remains empty and an exact retry recovers the same authored wording without another mutation

### Requirement: Optional contact confirmation
Confirming the requester's contact address SHALL be optional, and no scheduling step SHALL wait on it: intake, candidates, agreement and later host approval, invitation and status emails SHALL proceed with an unconfirmed address. When a request is created, and whenever its contact address changes, the service SHALL email that address the booking link and a single-use confirmation link. Opening the confirmation link SHALL confirm nothing by itself and SHALL show a **Confirm this address** button; pressing it SHALL confirm that address only while it is still the request's contact and the request is open; a newer email, a contact change or closure SHALL void earlier confirmation links. An address Google reports as verified for the requester's identity SHALL count as confirmed without the email. A confirmed address is the request's verified contact wherever this contract names one, and the host SHALL see whether the contact is confirmed. Confirmation SHALL create no login session, agreement, approval or booking.

#### Scenario: Creation email
- **WHEN** a requester continues without Google and the request is created
- **THEN** one email goes to the typed address with the booking link and a confirmation link, and the requester can go on scheduling before opening it

#### Scenario: Confirmation link opened
- **WHEN** the recipient opens an unused confirmation link for the request's current contact and presses **Confirm this address**
- **THEN** that address becomes confirmed and nothing else about the request changes

#### Scenario: Link fetched without a press
- **WHEN** a mail scanner fetches the confirmation link
- **THEN** the address stays unconfirmed

#### Scenario: Link after a contact change
- **WHEN** the requester changes the contact address and the old confirmation link is opened
- **THEN** neither address is confirmed by it, and the new address receives its own email

#### Scenario: Google-verified address
- **WHEN** the requester continued with Google and Google reports the address as verified
- **THEN** the address counts as confirmed and the creation email carries no confirmation link

#### Scenario: Unconfirmed agreement
- **WHEN** a requester whose address is unconfirmed agrees to the current proposal
- **THEN** the agreement is recorded and the host sees that the contact is unconfirmed

### Requirement: Recoverable confirmation email
Sending the creation email again SHALL wait at least 60 seconds after the previous one for the same request and SHALL allow at most 5 per request and 10 per recipient address in any rolling hour, and 1,000 across the service in any rolling day. These bounds SHALL apply to every creation email, including the one request creation sends and those a contact change sends, and a contact change past a bound SHALL be rejected with nothing changed. Repeated send commands SHALL preserve their logical identity across lost responses, so a duplicate creates no second email. Delivery SHALL use durable Cloudflare messages with frozen sender and content and a recipient recheck; possible dispatch SHALL prevent automatic resending. The requester SHALL have labeled keyboard-operable controls and truthful queued, sent, rejected, uncertain and confirmed states, and browser reload SHALL recover the current status.

#### Scenario: Too soon or too many
- **WHEN** the requester asks to send the email again within 60 seconds, or past an hourly or daily bound
- **THEN** no email is created and the card says when it can be sent again

#### Scenario: Contact changed too often
- **WHEN** the requester changes the contact address again within 60 seconds of the last creation email
- **THEN** the change is rejected with a temporary-limit result, the contact stays as it was and no email is created

#### Scenario: Response lost after commit
- **WHEN** a send command commits but its response is lost
- **THEN** retrying the same command recovers its saved status without another email

#### Scenario: Uncertain email
- **WHEN** the send response is lost after possible provider acceptance
- **THEN** the email is not sent again automatically and the card shows that delivery is uncertain

### Requirement: Continuous guest conversation
A ready host's public page SHALL offer an assistant conversation from the guest's first message, and that conversation SHALL continue in the same thread and assistant session until the request closes. The first message SHALL create a draft request that is invisible to the host, bound to one browser tab by its booking link kept outside the address bar, limited to 30 messages and deleted 24 hours after creation unless the guest is identified. Drafts SHALL be bounded to 5 per source address in any rolling hour and 20 in any rolling day. A request whose contact is unconfirmed and that holds no live Google identity, drafts included, SHALL have at most USD 3 of model allowance per 24 hours, counted toward a USD 50 anonymous allowance across the service; once its contact is confirmed or a Google identity is held, the usual request allowance SHALL apply, counting what it already spent. Candidate evaluation, candidate selection and agreement SHALL require the guest to be identified. Identification SHALL keep the same thread and session, SHALL move the address bar to the booking link without reloading the page, and SHALL send the creation email.

#### Scenario: Visitor asks for the host's calendar
- **WHEN** a visitor on the public page asks the assistant for the host's free times or calendar
- **THEN** no tool can read them, nothing is read, and the assistant answers within the requester projection

#### Scenario: Times before identification
- **WHEN** a guest who has not given a name and email asks for available times
- **THEN** no evaluation runs and the identity card appears in the thread

#### Scenario: Identification keeps the thread
- **WHEN** a guest who described the meeting on the public page continues without Google
- **THEN** the request leaves draft, the address bar shows its booking link without a reload, the assistant still has the earlier messages, and the creation email is sent

#### Scenario: Abandoned draft
- **WHEN** a guest sends a message and leaves without identifying
- **THEN** the host never sees the draft and it is deleted after 24 hours

#### Scenario: Anonymous budget exhausted
- **WHEN** the anonymous service-wide allowance is used up
- **THEN** new draft messages get a temporary-limit response and **Continue without Google** still identifies the guest

#### Scenario: Unconfirmed request keeps the anonymous cap
- **WHEN** a request identified without Google has spent USD 3 of model allowance and its contact is still unconfirmed
- **THEN** further model work for it is refused until the requester confirms the address

### Requirement: Bounded request creation
Creating a request on a public host page SHALL require a ready host and SHALL be bounded to 5 requests per source address in any rolling hour and 20 in any rolling day and 500 across the service in any rolling day, with no per-host bound. Source addresses SHALL be stored only as keyed hashes. Past a bound, the service SHALL create nothing and SHALL return generic temporary-limit feedback that discloses neither the host's existing requests nor which bound applied.

#### Scenario: Source over its bound
- **WHEN** a sixth request is attempted from one source address within an hour
- **THEN** no request, booking link or conversation is created and the page shows a temporary-limit message

#### Scenario: Unavailable host
- **WHEN** a requester attempts to create a request for an unknown, unready or suspended host
- **THEN** nothing is created and the response is the same neutral unavailable result as the public page

#### Scenario: Exact creation retry
- **WHEN** a creation command is retried with the same retry identity after its response was lost
- **THEN** the same request and booking link are returned and no bound is charged again

### Requirement: Online meeting link plan
A proposal for an online meeting SHALL record its link plan as either a Google Meet conference created with the event in the host's booking destination, offered only when that calendar supports Google Meet, or an `https:` link the requester supplied. Requester agreement and host approval SHALL cover the recorded plan, and a change of plan SHALL create a new proposal version. When neither plan is available, the request SHALL ask the requester for a meeting link instead of creating a proposal.

#### Scenario: Destination supports Meet
- **WHEN** an online request is evaluated and the host's booking destination allows Google Meet
- **THEN** the proposal shows that a Google Meet link will be created when the meeting is booked

#### Scenario: Requester supplies a link
- **WHEN** the requester applies a reviewed `https:` meeting link
- **THEN** the proposal shows that link, and agreement covers it

#### Scenario: No plan available
- **WHEN** the destination does not allow Google Meet and the requester has supplied no link
- **THEN** no proposal is created and the requester is asked for a meeting link

### Requirement: Optional sample request after host onboarding

The service SHALL offer a newly onboarded host one optional request-review tutorial after the first successful setup save. The offer SHALL say in one line, before asking, that a pretend guest sends a sample request for the host to approve or change and that no real person is messaged, with the same meaning in English and Korean. The host SHALL be able to accept or skip it on the web or in their linked Telegram, iMessage, or WhatsApp chat.

#### Scenario: The offer explains the tutorial
- **WHEN** the first setup save offers the tutorial
- **THEN** the offer says that a pretend guest sends a sample request, that the host tries approving or changing it, and that nobody real gets a message, then asks whether to try it

#### Scenario: Practice reviewing a request

- **WHEN** the host accepts the tutorial
- **THEN** a marked sample request appears with the usual approval, decline and details experience
- **AND** the host can ask Thyme about its requester, details or example times

#### Scenario: Finish practice

- **WHEN** the host approves, declines, asks to change the sample, or asks to end the tutorial
- **THEN** the tutorial ends and the sample disappears from the inbox
- **AND** it creates no booking, sends no guest notification, and uses no request creation or meeting quota

### Requirement: Request another host from the host's messenger
A set-up host who sends another host's booking link or @handle in their linked messenger conversation SHALL be able to start a request to that host as their account, using the account's name, Google-verified address, host timezone and host conflict calendars without asking for them, or continue the account's open request with that host unless they ask for another meeting. The host's own link SHALL start nothing, and an unknown, unready or paused host SHALL get a neutral reply. The request's guest conversation SHALL be the host's linked conversation, and the request's guest notices SHALL arrive there. Nothing about the host's settings, calendars or other requests SHALL reach the other host.

#### Scenario: Link starts a request
- **WHEN** a linked host sends `findmeatime.com/dodo` or "Book a meeting with @dodo"
- **THEN** a request to @dodo is created as the account, its host calendars count, and the host's next message reaches that request's discussion

#### Scenario: Own link
- **WHEN** a host sends their own booking link or handle
- **THEN** no request is created and they are told it is their own link

#### Scenario: Existing request continues
- **WHEN** the account already has an open request with that host and does not ask for another meeting
- **THEN** that request continues and no second request is created

### Requirement: One conversation routes by context
In a host conversation that also holds the host's sent requests, a message SHALL go to the discussion the host binding has selected, without a picker. `request <ref>` SHALL select a sent request bound to that conversation; a message saying the sender is the host SHALL select setup; while a sent request is selected, a message about the host's own meetings in general that does not name that meeting SHALL select setup; another host's booking link or @handle SHALL reach the host role; a message naming another such request SHALL select it, and while a received request is selected only its reference SHALL. A host notice SHALL select its received request and a guest notice SHALL select its sent request, except during the host tutorial. A reference SHALL resolve only requests the account received or sent bound to that conversation.

#### Scenario: Notice moves the conversation
- **WHEN** a guest notice about a sent request arrives after the host was talking about setup
- **THEN** the host's next plain message goes to that sent request

#### Scenario: Another host's request
- **WHEN** the host sends `request <ref>` for a request that is neither theirs nor bound to their conversation
- **THEN** nothing is selected for it and nothing reaches that request

#### Scenario: A change to the host's own meetings
- **WHEN** a sent request is selected and the host writes "Also, make my meetings 45 minutes"
- **THEN** setup is selected and receives the message, and the sent request keeps its length

#### Scenario: A change to this meeting
- **WHEN** a sent request is selected and the host writes "Make it 45 minutes"
- **THEN** the message stays with the sent request

### Requirement: Received and sent requests listed apart
When the host asks about their requests in conversation, the service SHALL list the requests they received and the requests they sent to other hosts apart, each by person, purpose and status.

#### Scenario: Both kinds open
- **WHEN** a host with a received and a sent request asks what meetings they have
- **THEN** the list tool returns both, received and sent apart

### Requirement: A guest-host's updates in their host conversation
A guest whose request is linked to their host account SHALL be able to choose, with the host settings card, that the request's notices and replies use their linked host conversation, and to turn it off again. The choice SHALL be offered only while the account has a linked messenger.

#### Scenario: Opt in
- **WHEN** the guest-host chooses **Updates in your host conversation**
- **THEN** the request is bound to their host conversation, its notices arrive there, and `request <ref>` there resolves it

### Requirement: Agreement notice in the guest's linked chat
When a guest with an active iMessage, WhatsApp or Telegram binding agrees to a proposal, and when a guest links such a chat while their agreement waits for the host's approval, the service SHALL send that chat one English message of what the guest sent: the people, the purpose, the date and time with the guest's timezone named, the duration, and online or the place. It SHALL say the request waits for the host's approval and is not booked, or, for a change to a booked meeting, that the booked meeting stands until then, and SHALL NOT contain the booking link. Each agreed version SHALL send at most one such message per binding, and a version the guest reopened or the host decided before it was sent SHALL send none. WhatsApp's 24-hour window rule SHALL apply as for every guest notice.

#### Scenario: Linked guest agrees
- **WHEN** a guest with a linked iMessage agrees to the current proposal
- **THEN** one message there lists the people, purpose, time with the zone, length and place or online, says it waits for the host's approval and is not booked, and has no booking link

#### Scenario: Guest links after agreeing
- **WHEN** a guest agrees and then links their WhatsApp from the waiting card
- **THEN** that chat receives the same message once

#### Scenario: Retried agreement notice
- **WHEN** the notice job runs again for the same version and binding
- **THEN** no second message is sent

### Requirement: Guest composer availability
The booking page composer SHALL be locked, saying the step above must be finished first, only before the fixed steps first hand the guest over to the assistant and only while one of those steps is open. The guest SHALL count as handed over once the Calendar step was settled, the request has a purpose, or the guest has written in the request's conversation, and SHALL stay handed over when the Calendar step reopens. A Calendar step that reopens after the handover SHALL appear where the thread is now, with the assistant's line saying it is open again and what to do, while the composer stays usable. A request that has ended while its page is open SHALL close the composer with the reason.

#### Scenario: Before the handover
- **WHEN** an identified guest opens the booking page with the Calendar step not yet settled and has not written to the assistant
- **THEN** the composer is locked and says to finish the step above

#### Scenario: Calendar step reopens after the handover
- **WHEN** a guest who has been writing to the assistant signs in with Google again and grants Calendar, or turns off manual availability
- **THEN** the Calendar card opens at the end of the thread under the assistant's line about it, and the composer stays usable

#### Scenario: No step to finish
- **WHEN** no fixed step is open
- **THEN** the composer is not locked

#### Scenario: Request ended on an open page
- **WHEN** the request reaches its deadline while its booking page is open
- **THEN** the composer is closed and says the request expired

### Requirement: One default meeting length
The service SHALL use one default meeting length of 60 minutes wherever no one has given a length: the host setup starter default for meeting length, the host's offer on the guest's web page when the host's settings hold no length, the tutorial's sample request, and the starting value of the host's change form when neither the current proposal nor the request has a length. A length the host saved, a length inferred from the host's calendars, and a length a guest or host stated SHALL take precedence over the default, and the default SHALL NOT rewrite a host's confirmed settings.

#### Scenario: Starter default for a sparse calendar
- **WHEN** a host's calendar scan counted fewer than 5 meetings
- **THEN** the meeting length suggestion is 60 minutes, labeled as a starter default

#### Scenario: Saved length kept
- **WHEN** a host confirmed a 30-minute meeting length before the default changed
- **THEN** their requests and offer keep 30 minutes

#### Scenario: Sample request
- **WHEN** the host accepts the request-review tutorial
- **THEN** the sample request asks for a 60-minute meeting

### Requirement: Signed-in account as a guest
A signed-in, active account that opens another host's booking link SHALL be able to start a guest request without creating another account or typing its contact details: **Continue as {name}** SHALL identify the request with the account's display name and its Google-verified sign-in address as the confirmed contact, and SHALL link the request to that account. Identification by account SHALL require a valid account session that is not the request's host, and SHALL grant the session no authority over the request beyond that identification; the booking identifier SHALL remain the request's only credential. When the account already has an open, linked request with that host and a live private link, the booking link SHALL offer to continue it. The guest page of a request linked to the signed-in account SHALL link back to `/app`, and neither role's state SHALL change by moving between them.

#### Scenario: Continue as the account
- **WHEN** a signed-in host opens another host's booking link and chooses **Continue as {name}**
- **THEN** the request is identified with the account's name and verified address, linked to the account, and opens on its guest page, and no new account or sign-in is created

#### Scenario: Request's own host
- **WHEN** identification by account is attempted for a request whose host is the signed-in account
- **THEN** it is refused and the request stays a draft

#### Scenario: No session
- **WHEN** identification by account is attempted without a valid account session
- **THEN** it is refused and the request stays a draft

#### Scenario: Resume an open request
- **WHEN** a signed-in host with an open, linked request to another host opens that host's booking link
- **THEN** the landing offers **Continue your request**, which opens that request's guest page

#### Scenario: Return to the workspace
- **WHEN** the signed-in account opens the guest page of its linked request and follows **Back to your workspace**
- **THEN** `/app` shows its own setup and request review unchanged, and the sent request appears in Requests

#### Scenario: Another account's request
- **WHEN** a signed-in account opens a booking link it holds for a request that is not linked to it
- **THEN** the guest page works under the link as for any guest and shows no workspace link

### Requirement: Guest request tools state what the request allows
The guest assistant's request tools SHALL give the current local time in the requester's timezone and, for a booked meeting, whether it is upcoming, started or ended. Their status and next-step texts SHALL name only the decisions the request's current state accepts: reopening an agreement only while the request waits for the host's approval, cancelling or changing a booked meeting only before it starts, no decision while a first approved meeting is being booked or once the request is closed, and, while an approved change to a booked meeting is being booked, no change to it but cancelling the booked meeting before it starts or dropping the change. No tool result SHALL tell the guest to contact the host directly.

#### Scenario: Cancelling a meeting that has started
- **WHEN** a guest asks to cancel a booked meeting after its start
- **THEN** the assistant says it can no longer be cancelled or changed here, does not ask whether to cancel it, and calls no cancel or change tool

#### Scenario: Changing the time while the meeting is being booked
- **WHEN** a guest asks to change the time after the host approved and before the meeting is booked
- **THEN** the assistant calls no decision tool and says nothing changes until it is booked, after which it can be changed here

#### Scenario: Cancelling a booked meeting while its change is being booked
- **WHEN** a guest with a booked meeting asks to cancel it after the host approved a change and before the new version is booked
- **THEN** the assistant asks once whether to cancel the booked meeting and, on a clear yes, calls cancel_booking

### Requirement: Guest assistant answers within its scope
The guest assistant SHALL take relative days such as next week or a weekday as days for an availability draft, also when moving a booked meeting. When the host offers online or in person and the guest names a place as where they will meet, it SHALL take that as in person without asking the form and carry that place into the details draft, with a place outside the host's listed areas following the rule for such places below; it SHALL ask online or in person only when the place is mentioned in passing or the same answer leans toward meeting online. It SHALL decline questions about the host as a person in one sentence and say what it can help with, and SHALL refuse a switch to the host's conversation or an approval as the host in one sentence, offering what the guest can do at this step without pointing them elsewhere to approve. For a place outside the host's areas it SHALL describe the host's places first, draft the other place only when the guest insists, say the host approves the place with the time, and apply it only when the guest confirms.

#### Scenario: Moving a booked meeting to next week
- **WHEN** a guest asks to move a booked meeting to next week
- **THEN** the assistant reopens it for a change and drafts next Monday to Sunday as availability without asking which days

#### Scenario: A place given instead of the form
- **WHEN** the host offers online or in person and the guest answers where to meet with one of the host's places
- **THEN** the assistant drafts in person with that place for the review card and asks no online-or-in-person question

#### Scenario: A place mentioned in passing
- **WHEN** the host offers online or in person and the guest mentions a place without saying they will meet there, or also leans toward meeting online
- **THEN** the assistant asks online or in person and records no meeting form

#### Scenario: Asking who the host is
- **WHEN** a guest asks what the host is like
- **THEN** the assistant declines in one sentence without describing the host and says what it can help with

#### Scenario: Asking to approve as the host
- **WHEN** a guest asks to switch to the host's conversation to approve
- **THEN** the assistant says it cannot, offers to agree to or change the current proposal, and does not send the guest to the host's account

#### Scenario: Insisting on a place outside the host's areas
- **WHEN** a guest asks for a place the host does not list and then says again that they want it
- **THEN** the first reply describes the host's places and drafts nothing, the second drafts the place and says the host approves it with the time, and nothing is applied until the guest confirms

### Requirement: Assistant replacement suggestions keep pending changes
A suggestion the host's assistant drafts while another suggestion is pending SHALL supersede it and SHALL keep each of its changes that the new suggestion does not change. A new meeting mode SHALL drop the pending place or meeting link that the mode does not use. A new place without a mode SHALL make the suggestion in person, dropping the pending meeting link, and a new meeting link without a mode SHALL make it online, dropping the pending place. A new place and meeting link without a mode SHALL keep the pending mode. The stored suggestion SHALL NOT pair a meeting mode with the place or meeting link of the other mode. A suggestion from the **Request changes** editor or the host's own agent SHALL replace the pending one as it is.

#### Scenario: Keep the pending time
- **WHEN** a suggestion moving the meeting to Wednesday 15:00 is pending and the host tells the assistant to make it in person at 강남역 and keep the time
- **THEN** the pending suggestion is superseded and the new one holds Wednesday 15:00, in person, at 강남역

#### Scenario: Change of mode
- **WHEN** a pending suggestion holds an in-person place and the host tells the assistant to make the meeting online
- **THEN** the new suggestion is online and holds no place

#### Scenario: New place without a mode
- **WHEN** a pending suggestion is online with a meeting link and the host tells the assistant to make it at 강남역
- **THEN** the new suggestion is in person at 강남역 and holds no link

#### Scenario: New link without a mode
- **WHEN** a pending suggestion is in person at a place and the host gives the assistant a meeting link
- **THEN** the new suggestion is online with that link and holds no place

#### Scenario: Mode and the other mode's detail
- **WHEN** a pending suggestion is online and the host's assistant drafts a place and a meeting link without a mode
- **THEN** the new suggestion is online with that link and holds no place

#### Scenario: Editor replaces
- **WHEN** a suggestion is pending and the host submits **Request changes** with only a new duration
- **THEN** the new suggestion holds only that duration

### Requirement: Other dates named when declining
A host declining a request SHALL be able to name up to 14 other dates that no longer work, in the decline confirmation that **Decline request** opens on the proposal review (offering dates from today in the host's time zone), after the reference of a typed `decline` command in their linked conversation, or in words to their assistant in that conversation. Each date SHALL be kept, once, as the whole local day in the host's time zone in the declined request's excluded times, which its revised request leaves out of every search; a day that has already ended SHALL NOT be kept. No reason SHALL be asked for, stored or passed on, and the decline SHALL refuse any input other than the dates. A decline that keeps a booked meeting SHALL store no dates.

#### Scenario: Host names two more days
- **WHEN** the host in Asia/Seoul declines and names 3 and 5 December
- **THEN** the declined request's excluded times hold both days from 00:00 to 24:00 Asia/Seoul, and the guest's revised request offers no time on them and gives no reason

#### Scenario: Typed command with dates
- **WHEN** the host sends `decline K7Q2MX-3 2026-12-03 2026-12-05` from their linked conversation
- **THEN** the request is declined with those two days kept, and the reply says the guest's next request leaves them out without saying why

#### Scenario: A reason is never kept
- **WHEN** the host writes "decline it, Dec 3 doesn't work either, I'm travelling"
- **THEN** the assistant declines with 3 December as the only added input, and nothing about travelling is stored on the request

#### Scenario: Too many or malformed dates
- **WHEN** a decline names 15 dates, a date that does not exist, or an extra field
- **THEN** nothing is declined and the input is refused

### Requirement: Several candidate times in one agreement
A requester SHALL be able to make one proposal version of up to three distinct candidate times from the current evaluation and agree to all of them at once, on the web, through the guest's assistant and through the requester's agent. Agreement SHALL read the host's conflict calendars again for every listed time, and a time that no longer fits SHALL record no agreement and offer newly evaluated times. Agreement SHALL mean that any listed time works for the requester; the request SHALL await host approval as for one time, and the requester's **Change** SHALL reopen it as for one time.

#### Scenario: Guest offers three times
- **WHEN** the requester ticks three current candidate times, offers them and agrees to the resulting proposal
- **THEN** one proposal version lists the three times, the request awaits host approval, and the host is asked once

#### Scenario: Fourth time
- **WHEN** the requester tries to offer four times in one proposal
- **THEN** the input is rejected and no proposal is created

#### Scenario: One of the times became busy
- **WHEN** one of the listed times is busy on the host's calendars when the requester agrees
- **THEN** no agreement is recorded, the host is sent nothing, and new times are found

### Requirement: Host books one of the agreed times
For an agreed proposal of several times, the host's request view, messenger summary, messenger assistant and host agent tools SHALL show every time, numbered, and the host SHALL approve by naming one of them. Approval SHALL read the host's conflict calendars again for the chosen time; a time that no longer fits SHALL approve nothing and leave the other times available. A chosen time that fits SHALL become the next proposal version on its own, carrying the requester's agreement, and SHALL be approved and booked as a proposal of one time. An approval that names no time SHALL be rejected without change.

#### Scenario: Host books the second time
- **WHEN** the host presses **Book this time** on the second of three agreed times
- **THEN** that time is checked, becomes the agreed current version, and is booked; the other times are not booked

#### Scenario: Chosen time became busy
- **WHEN** the host books a time that is now busy on their calendar
- **THEN** nothing is approved, the host is told, and they can book another listed time or decline

#### Scenario: Messenger approval without a time
- **WHEN** the host approves a proposal of several times in the messenger without naming which
- **THEN** nothing is approved and the reply lists the numbered times with a button for each where the channel has buttons

#### Scenario: Repeated approval
- **WHEN** the host's approval is repeated from another interface after one time was booked
- **THEN** the existing booking is returned and no second time is booked

### Requirement: Booking attempt outcomes
A request SHALL enter booking only through host approval and SHALL leave it only through its booking's outcome: booked when the event is confirmed; negotiating, with the proposal stale, when revalidation finds a conflict; awaiting host approval, with the approval spent, when revalidation cannot complete or the provider definitively rejects the write; and withdrawn or declined only while no dispatch was committed. The expiry sweep SHALL NOT close a request whose booking is in flight; a reserved booking whose request expired SHALL be cancelled by its own revalidation. Every outcome SHALL advance the request revision.

#### Scenario: Conflict found at booking
- **WHEN** revalidation finds the approved interval no longer feasible
- **THEN** the request returns to negotiating, the agreed proposal can no longer be approved, and no event is created

#### Scenario: Expiry while booking is in flight
- **WHEN** a request's expiry passes while its booking is dispatching
- **THEN** the request stays booking until reconciliation establishes the outcome

### Requirement: Host-shared changes create a checked proposal
The host SHALL be able to suggest changed shared details (time, duration, mode, place or meeting link) from the proposal review or through the assistant, and SHALL share them only with an explicit **Share revised details** command at the expected revision. Sharing SHALL apply the details as a new request revision, which voids earlier agreement and approval, and SHALL check the suggested time with the feasibility engine before writing the next proposal version for the requester's agreement. A time that fails the check SHALL create no version and SHALL be explained to the host only. **Dismiss suggestions** SHALL change nothing shared.

#### Scenario: Shared change passes the check
- **WHEN** the host shares a later time that is feasible
- **THEN** a new proposal version exists for the requester to agree to, and the earlier agreement cannot authorize booking

#### Scenario: Shared change fails the check
- **WHEN** the host shares a time that overlaps a busy event
- **THEN** no proposal version is created, the host sees why privately, and the requester sees only that the request is being negotiated

### Requirement: Host request link
The host's links to a request, in `/app` and in the host's confirmation email, SHALL name the request by its ID and open the host's authorized workspace. The requester's booking link SHALL NOT be shown or sent to the host.

#### Scenario: Host opens the confirmation's link
- **WHEN** the host follows **View booking** in their confirmation email
- **THEN** `/app` opens that request after sign-in, and the URL carries no booking link

### Requirement: Requests started by email
An authenticated email that starts a new thread in the product inbox and names a ready host's handle in its subject SHALL create one request for that host, identified with the sender's display name and address as an unconfirmed contact, the host's timezone and the message's language, under the same creation bounds as a web start counted per sender address. Creation SHALL send the creation email with the booking link and the confirmation link to that address and SHALL bind the thread to the request. An email naming no ready host SHALL create nothing.

#### Scenario: Requester starts by email
- **WHEN** an authenticated sender writes a new email whose subject names a ready host
- **THEN** one request exists for that host with the sender's address as its unconfirmed contact, the creation email goes to that address, and the thread is bound to the request

#### Scenario: Unknown host
- **WHEN** a new email names no ready host
- **THEN** no request is created and the thread receives one fixed reply

### Requirement: Continue by email on the booking page
The booking page SHALL offer **Continue by email** once the contact address is confirmed. Creating a link SHALL show a one-time code, the product inbox and its expiry, recoverable after a reload while pending; **Check email link** SHALL refresh the status; **Unlink email** SHALL end the binding at once without a provider call. An uncertain command SHALL offer **Retry same linking action** with the same retry identity. Email SHALL never be required: the web conversation SHALL stay available.

#### Scenario: Link before confirmation
- **WHEN** a requester whose contact is not confirmed opens **Continue by email**
- **THEN** the card asks them to confirm their address first and creates no code

#### Scenario: Unlink during an outage
- **WHEN** the requester presses **Unlink email** while AgentMail is unreachable
- **THEN** the binding ends and a later message in that thread is not forwarded

### Requirement: Old options by email
An email in a bound thread SHALL reach the request's discussion as conversation text only. It SHALL NOT select a candidate, record agreement or approval, or create another request.

#### Scenario: Reply selects an old option
- **WHEN** a requester replies to an earlier thread message choosing an option of a superseded proposal
- **THEN** no agreement or booking is recorded, no second request exists, and the reply directs them to the current proposal at the booking link

### Requirement: Agreement rechecks the host's calendars
Before recording requester agreement, the service SHALL read the host's conflict calendars again for each of the proposal's offered intervals under the same deterministic checks as booking revalidation, without the requester's calendar. When any interval no longer fits, the service SHALL record no agreement and send the host no approval request, and the requester SHALL be told and offered newly evaluated times. A calendar read that fails or exceeds the evaluation deadline SHALL NOT block agreement; booking revalidation remains the check before any event is written.

#### Scenario: Host calendar changed after the times were found
- **WHEN** the requester agrees to a proposal whose interval became busy on the host's conflict calendars after its evaluation
- **THEN** no agreement is recorded, the host receives no approval request, the request stays negotiating, and a new evaluation becomes the current times

#### Scenario: Host calendar cannot be read
- **WHEN** the host's calendars cannot be read during agreement
- **THEN** agreement is recorded and the request awaits host approval, with booking revalidation still required before the event is created

### Requirement: Offered times as a calendar
The requester's **Choose a time** card SHALL show the offered times as blocks on a week grid, and on a phone as one day with a day switcher. Details shared by every offered time (time zone, length, place) SHALL be stated once above the grid, and a detail that differs SHALL be stated on the time it applies to. Each offered time SHALL be a keyboard-operable control whose accessible name gives its date and time. Trip-dependent times SHALL be visually distinct and named as depending on the requester's trip, and choosing one SHALL open its trip estimate. **Find other times** and **Edit details** SHALL remain below the grid, and the requester SHALL still be able to tick up to the maximum number of times to offer together, each listed with any note about it, and send them at once. When the requester connected a calendar to the request, their own busy times SHALL be drawn under the offered times without titles or other event details.

#### Scenario: Several days at a glance
- **WHEN** a requester is offered times on Tuesday, Wednesday and Friday of one week, all 30 minutes in person at one place
- **THEN** the card shows that week with the times in their day columns, and the time zone, "30 minutes" and the place appear once above the grid

#### Scenario: Phone
- **WHEN** the same card is shown at phone width
- **THEN** one day is shown with a switcher for the week's days, each day marked when it has times and its accessible name saying how many

#### Scenario: Connected calendar
- **WHEN** a requester who connected Google Calendar to this request opens the times card
- **THEN** their busy times for the shown week are drawn as busy blocks under the offered times, with no event titles

### Requirement: Unconnected guest calendar receipt
When a guest settles the Calendar step without connecting a calendar, through **Continue without Google** or a Google sign-in without its Calendar part, the booking page's Calendar receipt SHALL say that the calendar is not connected and that the guest will give their times, and SHALL NOT call the step skipped. While the request is gathering or negotiating the receipt SHALL keep its **Change** action to connect a calendar later.

#### Scenario: Continue without Google
- **WHEN** a guest continues without Google and the booking page opens
- **THEN** the Calendar receipt reads **Not connected · You’ll tell Thyme your times** with **Change**, and **Request details** lists the Calendar as **Not connected**

#### Scenario: After agreement
- **WHEN** the guest has agreed and the request waits for the host
- **THEN** the Calendar receipt reads the same and has no **Change**

### Requirement: Host's request page after a suggestion
The host's request page SHALL show where a shared suggestion stands. While the current proposal is the one the host's shared suggestion wrote and the requester has not agreed to it, the proposal card SHALL name the suggested time as the host's suggestion and say that it waits for the requester, keeping **Request changes** and **Decline**. While a suggestion whose time failed the check was made against the latest proposal and the request is gathering or negotiating, the page SHALL show the rejection with its reason and the suggested time in place of that stale proposal. A suggestion being checked or reviewed SHALL still come first.

#### Scenario: Shared time waits for the guest
- **WHEN** a host shares a suggestion moving an in-person meeting from Fri 27 Nov 13:00 to 21:00 and its check passes
- **THEN** the host's page reads **Waiting for {requester}** and "You suggested Fri 27 Nov, 21:00–21:30" with the 21:00–21:30 time, and no longer shows 13:00

#### Scenario: Guest agrees to the suggested time
- **WHEN** the requester agrees to the suggested time
- **THEN** the host's page is the usual **Approve this meeting?** review

#### Scenario: Suggested time fails the check
- **WHEN** the shared suggestion's time fails the check
- **THEN** the host's page reads **That time does not work** with the reason and the suggested time, and says the earlier time no longer stands

#### Scenario: A newer proposal follows a rejection
- **WHEN** the requester picks another time after a rejected suggestion
- **THEN** the host's page shows that newer proposal, not the rejection

### Requirement: Host calendars for one request in words
A guest whose request is linked to their host account SHALL be able to say, in the request's conversation or through the account connection, whether their host conflict calendars count as their busy time for that request. The choice SHALL change that request only, never the host's settings or calendar roles, and SHALL apply only while times are being chosen. It SHALL use all of those calendars or none.

#### Scenario: Leave them out for one request
- **WHEN** the guest-host says "Don't check my calendars for this one" while choosing a time
- **THEN** their host calendars no longer count for that request, their host settings are unchanged, and times are found again

#### Scenario: Only some calendars
- **WHEN** the guest-host asks to skip only one of their host calendars for the request
- **THEN** nothing changes and they are told it can use all of them or none

### Requirement: Cancel requester changes
A guest who reopened their agreed request SHALL be able to cancel their scheduling changes and restore the previously agreed details to awaiting host approval. Cancelling changes to a standing booking SHALL retain that confirmed booking. Cancellation SHALL preserve proposal history, advance the revision and require the requester's current authority.

#### Scenario: Return a request to the host's queue
- **WHEN** a guest cancels changes they opened while their request awaited host approval
- **THEN** the original agreed scheduling details are restored and the host sees Needs your decision instead of Coordinating time
- **AND** intermediate proposals remain history and cannot be approved using an earlier revision

#### Scenario: Keep a confirmed booking
- **WHEN** the guest cancels their changes to a confirmed future meeting
- **THEN** the original calendar event remains booked and no provider cancellation is sent

#### Scenario: Respect a newer decision
- **WHEN** a cancellation uses a stale revision or the host has already decided or shared a newer change
- **THEN** cancellation is rejected and that newer state is preserved

#### Scenario: Retry a committed cancellation
- **WHEN** the guest repeats a cancellation with the same retry identity
- **THEN** the recorded result is returned and no duplicate proposal or notice is created

#### Scenario: Preserve current contact and preferences
- **WHEN** the guest changed contact proof or notification preferences during editing
- **THEN** cancellation restores scheduling details without reversing those independent choices

#### Scenario: Earlier edit without a complete restore record
- **WHEN** an edit predates rollback snapshots and its request revision has advanced since reopening
- **THEN** the service does not offer a rollback it cannot safely reconstruct
