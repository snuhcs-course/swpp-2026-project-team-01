# Find Me a Time — Iteration 5 Demo

Find Me a Time is an AI scheduling assistant for one-to-one and group meetings. Its assistant, Thyme, finds times that fit everyone's calendar, and a one-to-one booking is made only after the host approves it.

## Iteration 5 demo video

[Watch / download the Iteration 5 demo](demos/iteration-5-demo.mp4) (MP4, 1920×1080, 5 min 33 s, 14 MB).

The video has two parts: a phone recording of the messenger flows, then a screen recording of the web app on findmeatime.com.

## How to run the demo

### Hosted demo

The release runs at [findmeatime.com](https://findmeatime.com) (Vercel, deployed from `main` at `23b3836b`, the commit this branch is based on).

**One-to-one meeting**

1. Sign in with Google at findmeatime.com and connect a messaging app: iMessage on an iPhone, or SMS (tick the consent box, then text Thyme the prepared code). KakaoTalk can be linked with "Use KakaoTalk instead".
2. Finish setup in that chat: confirm the calendar, answer the meeting-hours and place questions, and review next week's open times. Over SMS, saving needs the exact reference Thyme gives (for example `confirm AB12CD34`).
3. Open the booking link (`findmeatime.com/{handle}`) in a separate guest browser. Describe the meeting, pick up to three offered times, and send the request.
4. Approve it in the host's chat in plain words ("approve"; over SMS, the exact reference such as `approve K7Q2MX-1`) or on the web Requests page. The meeting is added to Google Calendar, and the guest can change or cancel it until it starts.

**Group meeting from a KakaoTalk group chat**

1. Invite Thyme's KakaoTalk account into an ordinary group chat that has its own title.
2. Call it with the dates, for example `Thyme, 다음 주 금요일 저녁 2시간 회식 잡아줘`. Thyme posts one link (`findmeatime.com/g/{token}`).
3. Each member opens the link and either continues with Google (busy times are filled in from their calendar) or paints the times that work without signing in.
4. The organizer sends `Thyme 마감` to see up to three options and `1번으로 확정` to confirm. Only the times that work for everyone are posted in the room, never anyone's calendar details.

A group meeting can also be started from the web with one shared link, and a personal agent can connect through [MCP](documentations/technical_specification/09_agent_clients.md) to set up a host or request a meeting. See the [group meeting flow](documentations/user_experience/07_group_meeting_flow.md) for details.

### Local development

The project uses Node.js 24, npm, Next.js, Eve and Supabase. Install Docker and Supabase CLI 3.2.0, then:

```sh
git clone --branch iteration-5-demo https://github.com/snuhcs-course/swpp-2026-project-team-01.git
cd swpp-2026-project-team-01
npm ci
cp .env.example .env
```

Set the required Google, model and application values in `.env` as described in [provider setup](documentations/technical_specification/03_provider_setup.md). Start the local Supabase stack, take its connection values from `supabase status -o env`, and put local overrides in `.env.local`:

```sh
supabase start
supabase status -o env
npm run dev
```

`npm run dev` starts the web app on `http://localhost:3000` and the agent on port 2000. In another terminal, run `npm run jobs:dev` to process locally created background jobs. The messenger channels (iMessage, SMS through the SMS Gate gateway phone, KakaoTalk through the Mac relay) need the hosted demo or their own provider setup.

## Checks

Run `npm run check:docs`, `npm run lint`, `npm run typecheck` and `npm test`. Integration and browser tests also need the local Supabase stack; see [agent guidance](AGENTS.md#tooling-prerequisites).

## What the demo demonstrates

### Features newly implemented in Iteration 5

- **Group meetings:** one shared link collects everyone's availability, from Google Calendar or painted by hand, and Thyme proposes the times that work for the most people.
- **KakaoTalk group chats:** calling Thyme in a group chat starts a meeting there; the organizer closes it and confirms an option in the room.
- **New messengers:** hosts can link SMS (with explicit consent) or KakaoTalk as well as iMessage. Telegram was dropped from the product on 2026-12-04.
- **One assistant per account:** a host's chat handles received and sent requests, settings and schedule questions in one conversation, and hosts decide in their own words.
- **A better booking flow:** guests can offer up to three times, keep the conversation after booking, and change or cancel a booked meeting.
- **Redesigned web app:** Geist type, Thyme's cat persona, a week dashboard, and Settings with Availability, Preferences, Connected apps and Account.
- **Release readiness:** PostHog telemetry for the beta, a refreshed test suite, and alpha-testing fixes ahead of beta testing (December 7–11).
