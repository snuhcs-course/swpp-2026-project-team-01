# Spec Delta

## MODIFIED Requirements

### Requirement: Handle format and reserved names

A handle SHALL be 3 to 30 characters of lowercase letters, digits and single hyphens, SHALL start with a letter and SHALL NOT end with a hyphen. A proposed handle and a requested path SHALL be lower-cased before validation and lookup. Reserved names SHALL be rejected as handles and SHALL be resolved as routes before any handle lookup. A handle already assigned to another host, including a released handle, SHALL show an explicit, accessible duplicate-name warning before saving and SHALL not be assigned.

#### Scenario: Invalid format
- **WHEN** a host proposes a handle with a dot, a leading digit, a double hyphen, a trailing hyphen or fewer than 3 characters
- **THEN** the handle is rejected with the format rule and nothing is assigned

#### Scenario: Mixed case
- **WHEN** a host proposes `Alice` or a visitor opens `/Alice`
- **THEN** the handle is treated as `alice`

#### Scenario: Route name requested as a handle
- **WHEN** a host proposes `agent`, `guest`, `host`, `app`, `booking`, `auth`, `connect`, `connections`, `api` or `eve`
- **THEN** the handle is rejected as reserved and the route keeps serving its own page

#### Scenario: Duplicate name
- **WHEN** a host proposes a handle currently or formerly assigned to another host
- **THEN** a visible alert says the handle is already in use and saving remains unavailable

#### Scenario: Released handle
- **WHEN** a host changes away from a handle and another host later proposes it
- **THEN** the proposal is rejected and the old handle returns the neutral unavailable result instead of resolving to anyone

### Requirement: Reserved handle list

The reserved handles SHALL be: about, account, accounts, admin, administrator, agent, agents, api, app, apple-icon, assets, auth, billing, blog, booking, bookings, calendar, calendars, cli, connect, connections, contact, dashboard, docs, email, eve, favicon, find-me-a-time, findmeatime, guest, guests, health, help, home, host, hosts, icon, inbox, ingest, imessage, internal, jobs, legal, llms, login, logout, mail, mcp, me, new, null, oauth, operator, pricing, privacy, privacy-policy, public, request, requests, robots, root, security, settings, sign-in, sign-out, sign-up, signin, signout, signup, sitemap, skill, static, status, support, system, team, terms, terms-of-service, thyme, undefined, webhooks, well-known and www. A new top-level route SHALL be added to the list before it ships.

#### Scenario: Impersonation name
- **WHEN** a host proposes `support` or `findmeatime`
- **THEN** setup rejects the handle as reserved without assigning it
