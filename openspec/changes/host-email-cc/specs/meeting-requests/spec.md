# Spec Delta

## MODIFIED Requirements

### Requirement: Requests started by email
An authenticated email that starts a new thread in the product inbox and names a ready host's handle in its subject SHALL create one request for that host, identified with the sender's display name and address as an unconfirmed contact, the host's timezone and the message's language, under the same creation bounds as a web start counted per sender address. Creation SHALL send the creation email with the booking link and the confirmation link to that address and SHALL bind the thread to the request. An email naming no ready host SHALL create nothing. While `EMAIL_DELEGATION` is `on`, a new thread from a host's own Google sign-in address SHALL follow `host-email-delegation` instead and SHALL create no request, whatever its subject names.

#### Scenario: Requester starts by email
- **WHEN** an authenticated sender writes a new email whose subject names a ready host
- **THEN** one request exists for that host with the sender's address as its unconfirmed contact, the creation email goes to that address, and the thread is bound to the request

#### Scenario: Unknown host
- **WHEN** a new email names no ready host
- **THEN** no request is created and the thread receives one fixed reply

#### Scenario: Host copies the inbox on an email that names another host
- **WHEN** `EMAIL_DELEGATION` is `on` and a set-up host writes from their Google sign-in address to a colleague, with the inbox in Cc and another host's handle in the subject
- **THEN** no request is created and the thread follows `host-email-delegation`
