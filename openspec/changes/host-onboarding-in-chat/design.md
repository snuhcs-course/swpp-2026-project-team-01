# Design

## Context

A host links iMessage or WhatsApp from the landing (`/?flow=imessage`, `/?flow=whatsapp`): number, code, Thyme's sign-in link, Google sign-in, **Confirm and link** ([`host-imessage-channel`](../archive/2026-11-24-host-imessage-channel/proposal.md) D15, D19; [`imessage-number-registration`](../archive/2026-11-24-imessage-number-registration/proposal.md)). Google sign-in already requests the Calendar scopes with identity (`lib/server/google-sign-in.ts`), so most hosts have a usable grant when the link is confirmed. The welcome then asks for Calendar or the first setup question (`LINK_TEXTS`, `lib/server/imessage-links.ts`). Superseded by [`link-on-code`](../link-on-code/proposal.md) D5: the sign-in now binds the recorded sender, with no **Confirm and link**.

Two steps block finishing in the chat: calendar roles (only `setup.save_calendar_roles` from the web saves them) and the host-answer fields (meeting mode, location, travel mode), which `missingFields` counts only when `accepted` (`lib/server/setup.ts`), set only by the web's `setup.update_draft`.

## 1. The path

1. Web: number, code, Thyme's sign-in link, Google sign-in with Calendar, **Confirm and link**. The browser then shows the post-link page owned by the web UI work. Superseded by [`link-on-code`](../link-on-code/proposal.md) D5: the sign-in now binds the recorded sender, with no **Confirm and link**.
2. Chat: the welcome. With a usable grant, the service saves the default roles (design 2), publishes the analysis and says so; without one, Thyme sends the Calendar link as today, and the same happens on the return from Google.
3. When the analysis settles (done or failed), the service sends the hours question (design 3) once.
4. Thyme records the host's answer and asks the place question (design 4).
5. Thyme sends the slot image and asks whether to open the slots (design 5). On yes it saves and sends the booking link.

The web setup cards keep working on the same draft.

## 2. Default calendar roles

When a linked host has a usable grant and no saved roles, at link confirmation or on the return from Google, the service runs `saveCalendarRolesCommand` as that host with the live calendar list: the primary calendar as the only conflict calendar and as the booking destination, under the existing checks (present in the list, writable). It publishes the analysis as saving roles does today. A host whose primary calendar is not writable gets no default and is asked in words.

A new setup tool, `set_calendar_roles`, works only for a turn from the linked conversation. It takes calendars by the quoted names `read_setup_state` lists (with their index, since names can repeat), and runs the same command, so the destination must be writable and every calendar must be in the live list. Changing roles publishes a new analysis as today.

## 3. The hours suggestion

Counted events, over the analysis scan of the four weeks before and the four weeks after: busy, timed events that either have another attendee who did not decline (as now) or have a location and no conference link. Note-like entries (no attendee, location or link) and all-day events are not counted.

- Fewer than 5 counted events: Monday to Friday 10:00–20:00, labeled starter default. This replaces the 10:00–17:00 starter windows everywhere.
- Otherwise, group weekday events together, Saturday separately and Sunday separately. A group with at least three events uses the second-earliest start of day and the second-latest end, so a single early or late event does not move the range. A group with exactly two events uses the earliest start and latest end. In both cases, round the start down and the end up to the hour.
- Monday to Friday get the weekday group's one window. With fewer than two weekday events, use Monday to Friday 10:00–20:00. Saturday or Sunday gets a window only when that day has at least two events.
- The whole suggestion is labeled inferred when any group has at least two events, including weekend-only evidence with the weekday default. If no group has at least two events, the whole suggestion is the starter default.
- An end past midnight keeps the existing next-day handling of `windowsFromSpans`.

Once analysis settles, the service sends the hours question once, including when weekday evidence is insufficient; it does not leave the question pending for that case.

For a scan with at least five counted meetings, that same message starts with a compact seven-day, three-part heatmap of counted meeting activity (morning, afternoon, evening). Darker cells mean more counted meeting hours. Sparse or failed scans omit the heatmap rather than claiming a pattern. This adds no question or extra message and gives the host an early, private signal that Thyme read the calendar.

The service sends the question as fixed text in the conversation's language, for example: "캘린더를 보니 평일엔 9시부터 저녁 10시까지 보통 약속이 있으시네요. 미팅 가능 시간을 평일 9시~22시로 잡아둘까요?" With the starter default it says it used 10시~20시 because there were few events. Thyme's instructions name this question, so a plain reply ("응", "8시까지만") is the hours answer, recorded with `draft_settings` as stated.

## 4. The place question

`read_setup_state` gains `placeCandidates`: up to five distinct location strings from the scanned events (busy, timed, a location and no conference link), each with its count, encoded as quoted data like calendar names. Thyme turns them into area suggestions at the level of a neighborhood or a station ("역삼동", "강남역 근처"), and says the host can answer that loosely.

The same message asks whether online also works and, in the agreed tone, how the host usually travels: "주로 어떻게 이동하시는지도 말해주시면 미팅 시간 잡는 데 참고할게요". Thyme maps the answer to `meetingMode`, `location` (`places` with areas, or a venue) and `travelMode`, all as stated. If the answer leaves the mode or the travel mode out, Thyme asks only for that, once. The travel buffer and the other fields take their inferred values or starter defaults without a question.

A candidate is never recorded by itself: it becomes a value only when the host names or accepts it in a turn from the linked conversation.

## 5. The slot image and saving

`preview_next_week` (setup tool, linked-conversation turns only) computes open slots in the host's timezone from the current proposal: weekly windows, duration, buffers and the busy time of the conflict calendars, with the feasibility engine's host rules and no requester. It queues one preview to the linked conversation and returns the open ranges per day and the review reference. Thyme can pass a short statement of what the host just changed. The service includes it in the preview message and suppresses the ordinary turn reply for that input ([#289](https://github.com/snuhcs-course/swpp-2026-project-team-01/issues/289)).

For a new host, the preview now tries the remaining part of this week. If it has fewer than three meeting-length starts, it checks next week and names the fallback in the message. It chooses at most three starts on separate days before adding a second time on one day, preferring room within each open interval. Each pick is contained in a host-feasible range; it is a recommendation, not the only time available for booking and not a claim about an unknown requester's availability or travel. Existing ready hosts can still request either week explicitly. A new host with possible note-like entries reaches the preview without waiting on the note-review page; those entries remain busy until separately confirmed free. An already-sent note-review link retains its existing continuation behavior.

The image is drawn in the landing's style (user, 2026-11-12): a two-line serif headline, a week grid (days across, hours down) with open time shaded on a white card over a soft board, and the place, the meeting mode, the travel mode and the duration as plain text under it. Its text is English in every conversation; only the place is shown as the host wrote it, and the message that follows uses the host's language. It is rendered at send time from the stored preview data with `next/og` `ImageResponse` in the job worker (a Node route handler), with bundled Geist, Instrument Serif and a Noto Sans KR subset for a Korean place. Without the fonts, `next/og` fetches glyphs from Google Fonts at render time, which a send must not depend on. The image is followed by one message with the open times. It ends with the booking question before setup is saved and the booking status when the preview is already open to guests. If rendering fails, the message still carries the open times and the preview is not accepted for saving. A rendering scratch test on 2026-11-09 (Next 16.3.8, Node) produced a 22 KB PNG with Hangul in about 1.4 seconds.

The open ranges remain pale blue; recommended meeting-length starts use the design system's ink blue (`#2C3E63`) with white text, numbered 1 to 3, and the image has a small legend. The localized message lists those starts with short, computed reasons and one final confirmation question. It does not expose event titles or attendees. The ranking is deterministic from open ranges for this draft; any later guest-facing ranking must still consider the actual guest's constraints.

For a first setup, the same scan additionally reduces the titles of past counted meetings to two broad types: casual conversation (coffee chat, coffee, tea time, catch-up and Korean equivalents) and meeting (meeting, sync, 1:1, consultation, interview, call and Korean equivalents). A counted event must have ended before the scan's clock. The retained evidence contains only the type, counts, distinct weeks and weekday/half-hour start buckets, never a title, attendee or event identity; the setup model does not receive these counts. A type is usable only with at least three past events in at least two weeks, and a particular weekday/start bucket must hold at least two events in different weeks. In the first preview, a feasible start matching that bucket ranks before the open-range room score, then the existing different-day spread applies. The localized reason names the broad type. A sparse scan, an unavailable matching start or a changed timezone falls back to the open-range ranking. This ranking does not affect guest-facing candidate evaluation.

Saving: `confirm_settings` keeps its reference check and drops the rule that Thyme listed every setting. It now requires that the latest preview sent to this conversation is for the current review, and it accepts the stated host-answer fields of that review before the confirmation command runs. So the host's yes to the image is the acceptance, in place of a card press. A changed draft after the preview needs a new preview. The reply carries the booking link as today.

## 6. Sending an image

The outbox's `image` content holds the preview data and its summary. The transport renders and sends the bare PNG, then sends the summary as one text message. iMessage and WhatsApp use Spectrum's `attachment` and send the text separately (`@spectrum-ts` 12.14.0). The loopback stand-in accepts the preview as JSON. Telegram uses `sendPhoto` and `sendMessage` ([`host-telegram-channel` design 9](../archive/2026-11-24-host-telegram-channel/design.md#9-transport-and-outbox)). If the photo is accepted but the text does not go through, the outbox marks the result uncertain to avoid resending the photo.

## Risks

- Delivery of an image through Photon's shared line on a real phone is not yet verified; the release task checks it.
- Location strings are written by other people. They reach the model only as quoted data, and no value is saved without the host's turn and the final yes.
- The hours rule is new and untested on real calendars; the release task checks it on the team's calendars.
- The image reflects one review. If the host changes something after it, Thyme sends a new one before saving.
