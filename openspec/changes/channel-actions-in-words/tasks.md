# Tasks

## 1. Tools

- [x] 1.1 Add `channelOfTurn` and accept Telegram turns in `switch_conversation`.
- [x] 1.2 Add `decline_request`, `share_changes` and `dismiss_changes` to the host-review tools, and the suggestion's id to `read_request`. Verify integration tests for a channel message, a web message, a stale version or suggestion, a closed request and a repeated call.
- [x] 1.3 Add `list_host_requests` and `confirm_settings` to the setup tools, and `reviewRef` to `read_setup_state`. Verify integration tests for a channel message, a web message, a stale review and a repeated call, and the list on the web.
- [x] 1.4 Tell the assistant to act on clear words with these tools and to answer reviews, changes and request lists in words.
- [x] 1.5 Add `read_settings` and `change_settings` to the host-review tools, so a saved setting such as the preferred place changes in words while the linked conversation is about a request (issue #367). Verify a unit test for the tool set and instructions, and an integration test for a place change saved from a request's conversation and refused for a web message.

- [x] 1.6 Add `analyze_calendar_again` to the setup tools, so a host who asks in words, on the web or in the linked conversation and before or after setup is saved, gets a fresh scan instead of a refusal (issue #675). It runs the **Analyze again** command, starts no second scan while one is still running, and changes no setting. Verify a unit test for the tool set, an integration test for the running-scan rule, and the HS-07 eval case.

## 2. Replies

- [x] 2.1 Move the fixed replies to an English and Korean catalog that names no command, and choose the language per message. Verify a unit test that no reply asks for a typed command.
- [x] 2.2 Route a sender with several conversations by the words of the message, and ask in words otherwise. Verify integration tests for a host who is also a guest (#137), a guest who names a host, and a Korean question.
- [x] 2.3 Update the integration tests that asserted the old command texts.

## 3. Documents

- [x] 3.1 Update the PRD, the host UX documents, the agent configuration and the decision log, and regenerate their `ko/` mirrors.

## 4. Release

- [ ] 4.1 Teammate review.
- [ ] 4.2 With a linked phone, decline, share and confirm settings in Korean and English words, and record the replies.

  Open: needs a person with a linked phone; kept unarchived on 2026-11-23.
- [ ] 4.3 After `host-imessage-channel` and `guest-flow-completion` are archived, archive this change so its MODIFIED requirements apply to the archived specs.

  Open: `host-imessage-channel` and `guest-flow-completion` are not archived yet.
