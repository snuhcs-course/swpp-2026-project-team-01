# Proposal

Tracking issue: [#781](https://github.com/snuhcs-course/swpp-2026-project-team-01/issues/781)

## Why

A guest who starts by messenger ([`guest-imessage-first`](../guest-imessage-first/proposal.md), [`guest-kakaotalk-start`](../guest-kakaotalk-start/proposal.md)) goes through fixed steps for name, email and Calendar, and they took only exact input. On 2026-12-13 a real guest answered the name step with "내 이름은 조유진", which would have been stored as the name "내 이름은 조유진". The email step needed the whole message to be the address, and the Calendar step answered everything but `건너뛰기` or `완료` with the same fixed reply again and again, a trap for "캘린더 없어요", "그냥 진행할게요" and "어떻게 연결해요?". The owner decided that everything except truly dangerous actions works in natural language (see [`channel-actions-in-words`](../channel-actions-in-words/proposal.md)).

## What Changes

- **Name.** The name step takes the name out of "내 이름은 X", "제 이름은 X(이에요/예요/입니다)", "저는 X(입니다/이에요)", "X입니다", "X이에요/예요", "I'm X", "I am X", "My name is X" and "This is X", after an optional greeting. A bare name stays as sent. A recognized Korean ending is stripped only when two or more characters of the name remain, so 김예요 stays 김예요. A message that is only a greeting, or an intro whose rest does not read as a name ("저는 내일 오후에 시간 있어요"), asks for the name again. The length (1 to 200) and no-`@` checks stay.
- **Email.** The email step uses the one address found anywhere in the message. With none or with two different addresses it asks again, as before.
- **Calendar.** The exact skip and done replies stay as fast paths. Any other message at the Calendar step goes to the requester conversation. Thyme explains how to connect when asked, and has a new tool, `skip_calendar`, that settles the step without Google (the step's own skip) when the guest says in their own words that they want to go on without connecting. `read_request` reports `calendarStep` so Thyme knows where the step stands.

## Decisions

Taken on 2026-12-13 from the owner's instruction on the issue. They have had no teammate review yet.

| # | Decision | Choice |
|---|---|---|
| D1 | Name extraction | Rules in `lib/server/guest-intake-text.ts`, not a model turn: a fixed step must stay free, instant and deterministic. Rejected: a model call per name, which costs a turn and can be talked into storing anything |
| D2 | Weak intros | "저는", "전", "I'm", "This is" also start ordinary sentences, so their rest must read as a name: a Korean name of two to five syllables or one ending in 입니다/이에요/예요, or up to four Latin words. Otherwise the guest is asked for the name again rather than storing a sentence |
| D3 | Several addresses | Two different addresses ask again instead of choosing one, because the private link goes to the address |
| D4 | Calendar words | The step stops answering with a fixed reply for anything but an exact skip or done. Such a message is forwarded without the request lock, as every forwarded message is, and the requester conversation answers. Rejected: a longer list of skip phrases, which keeps the trap for every phrase not on it |
| D5 | The tool | `skip_calendar` calls `settleCalendarStep`, so it changes nothing when Calendar is connected, already settled, or the request is a group's, and a replayed call changes nothing. It does not need the receipt channel: on the web the step is settled before the assistant speaks |

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `guest-imessage-entry` (open in [`guest-imessage-first`](../guest-imessage-first/proposal.md); the KakaoTalk start runs the same steps): the intake steps understand words.

## Impact

- `lib/server/guest-intake-text.ts` (new), `lib/server/imessage-receipts.ts`, `lib/server/request-tools.ts`, `lib/server/request-start.ts`.
- `agent/tools/request.ts`, `agent/instructions/requester.ts`.
- `documentations/user_experience/06_guest_booking_flow.md` and `documentations/technical_specification/04_agent_configuration.md`, with their `ko/` mirrors to regenerate.
- No schema change. The KakaoTalk relay is untouched.
