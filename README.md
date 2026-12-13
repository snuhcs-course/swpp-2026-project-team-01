# Find Me a Time

**Just give Thyme your calendar. Thyme handles the rest.**

Find Me a Time is an AI scheduling assistant for one-to-one and group meetings. Connect Google Calendar once, then talk with **Thyme** in the apps you already use, including KakaoTalk and iMessage. Thyme uses calendar context, meeting details, and travel time to find workable options and coordinate with everyone. For one-to-one requests, the host approves the booking; for group meetings, participants settle on a time together.

[Try Find Me a Time](https://findmeatime.com) · SNU SWPP 2026 Project Team 01

## Product screens

### Get started and book one-to-one

A host sets up Thyme in a messenger and gets a booking link. A guest can request a meeting through that link without creating an account. Thyme proposes a time, and the host can approve, revise, or decline it.

![Find Me a Time landing page showing a calendar, scheduling conversation, and meeting proposal](documentations/assets/readme/landing.png)

| Host setup in chat | Calendar and booking link | Guest booking conversation | Host approval |
|:---:|:---:|:---:|:---:|
| ![Thyme helping a host set meeting preferences in chat](documentations/assets/readme/host-onboarding.png) | ![Host calendar dashboard with booking link](documentations/assets/readme/dashboard.png) | ![Guest discussing a booking with Thyme](documentations/assets/readme/guest-booking.png) | ![Host reviewing a meeting request in KakaoTalk](documentations/assets/readme/host-approval.png) |

### Find a time together

Invite Thyme into a group chat to gather availability and settle on a meeting time where the conversation is already happening. Group scheduling works in KakaoTalk and iMessage.

| KakaoTalk room | iMessage group |
|:---:|:---:|
| ![Thyme coordinating a group meeting in a KakaoTalk room](documentations/assets/readme/kakaotalk-room.png) | ![Thyme helping an iMessage group choose a meeting time](documentations/assets/readme/imessage-group.png) |

The messenger screen images are from the team's final project poster; the landing page image shows the live site.

## Explore the project

- [Product overview](documentations/01_one_pager.md) and [requirements](documentations/02_product_requirements.md)
- [Documentation index](documentations/README.md) and [capability specifications](openspec/specs/)
- [Developer setup](documentations/technical_specification/03_provider_setup.md) and [repository guidance](AGENTS.md)

The application lives in `apps/web/`, Thyme in `agent/`, shared contracts and server code in `lib/`, and tests in `tests/`. Use Node.js 24 and `npm ci` to install dependencies. See the developer setup before running the local services.

## Checks

Run `npm run check`, `npm run build`, `npm run lint`, `npm run typecheck`, and `npm test` after installing dependencies and configuring the local environment.
