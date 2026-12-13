## MODIFIED Requirements

### Requirement: Durable signed receipt
The iMessage receiver SHALL accept a delivery only from the configured Photon webhook, after verifying its signature over the raw body with a timestamp no more than five minutes from the server's time, before parsing the payload. A received direct or group message SHALL be stored as one receipt with one processing job in a single transaction before the delivery is acknowledged. The receipt SHALL hold provider locators, keyed hashes of the sender and conversation, the payload's SHA-256, and the message text and reply locators only sealed: a direct message's until the receipt is deleted, and a group message's only until the receipt is processed. A repeated delivery with the same message identity and payload SHALL be acknowledged without new work; the same identity with a different payload SHALL be refused and change nothing.

#### Scenario: Restart after acknowledgment
- **WHEN** the service restarts right after acknowledging a verified message
- **THEN** the stored receipt's job processes the message once

#### Scenario: Stale or foreign delivery
- **WHEN** a delivery carries a signature older than five minutes or names another webhook
- **THEN** it is refused with no receipt or job

#### Scenario: Changed payload under the same message
- **WHEN** a second delivery reuses a stored message identity with different content
- **THEN** it is refused and the stored receipt is unchanged

### Requirement: iMessage record retention
A direct message's sealed receipt text, sender and conversation SHALL be kept until the receipt is deleted 30 days after receipt; a group message's SHALL be cleared when its receipt is processed. Outbound text SHALL be cleared when its message reaches a final state. Link attempts and ended bindings SHALL be deleted 30 days after they end. While the operator's public key is configured, the text of a direct text message from a sender with no active, usable binding and no guest binding, on any channel the receipt job handles, SHALL be kept apart from the receipt, sealed to that key and without the sender, conversation or host, and deleted 7 days after it arrived; a group conversation's text, a linked host's or a guest's SHALL NOT be kept this way, and no key the service holds SHALL open it.

#### Scenario: Cleanup
- **WHEN** the cleanup runs
- **THEN** receipts, outbound rows, link attempts and ended bindings past their period are deleted and active bindings remain

#### Scenario: Unlinked sender's text
- **WHEN** a sender whose messenger is not linked writes in a direct conversation while the operator's public key is configured
- **THEN** the receipt keeps its own sealed text as any direct message's, and one sealed copy of the text is kept for 7 days that only the operator's private key opens

#### Scenario: No operator key
- **WHEN** the operator's public key is unset or malformed
- **THEN** no text is kept and the message is answered as before

#### Scenario: Direct message kept for replay
- **WHEN** a direct message's receipt is processed, whatever its outcome
- **THEN** its sealed text, sender and conversation remain until cleanup deletes the receipt 30 days after it arrived

#### Scenario: Group message cleared
- **WHEN** a group conversation's receipt is processed
- **THEN** its sealed text, sender and conversation are cleared
