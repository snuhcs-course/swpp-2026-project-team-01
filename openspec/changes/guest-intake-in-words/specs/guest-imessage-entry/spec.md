# Spec Delta

## Purpose

Let a guest answer the fixed messenger intake steps in their own words.

## ADDED Requirements

### Requirement: Name and email in words
The name and email steps of a guest's messenger intake (iMessage, WhatsApp, SMS and KakaoTalk) SHALL take the name and the email address out of a sentence. A name stated as "내 이름은 X", "제 이름은 X", "저는 X", "X입니다", "X이에요", "I'm X", "I am X", "My name is X" or "This is X" SHALL be recorded as X, and a bare name as sent. A Korean ending SHALL be removed only when two or more characters of the name remain. The name SHALL still be 1 to 200 characters without `@`. A message holding exactly one email address SHALL be taken as that address; a message with none, or with two different ones, SHALL be asked again.

#### Scenario: Name in a sentence
- **WHEN** a guest at the name step sends "내 이름은 조유진" or "I'm Ada Lovelace"
- **THEN** the request's name becomes 조유진 or Ada Lovelace and Thyme asks for the email

#### Scenario: Name that looks like an ending
- **WHEN** a guest at the name step sends "김예요"
- **THEN** the name stays 김예요

#### Scenario: Not a name
- **WHEN** a guest at the name step sends only a greeting, or "저는 내일 오후에 시간 있어요"
- **THEN** no name is recorded and Thyme asks for the name again

#### Scenario: Email in a sentence
- **WHEN** a guest at the email step sends "제 이메일은 a@b.com 이에요"
- **THEN** the request is identified with a@b.com

#### Scenario: Unclear email
- **WHEN** a guest at the email step sends no address, or two different addresses
- **THEN** Thyme asks for a valid email address and identifies nothing

### Requirement: Calendar step in words
At the Calendar step of a guest's messenger intake, an exact skip SHALL settle the step and an exact done SHALL continue, as before. Any other message SHALL go to the request's requester conversation, not to a fixed reply. The requester assistant SHALL explain how to connect Calendar when asked, and SHALL have a tool that settles the step without Google when the guest says in their own words that they want to go on without connecting. The tool SHALL change nothing when Calendar is connected or the step is already settled, and SHALL never skip a group participant's Calendar.

#### Scenario: Going on without Calendar
- **WHEN** a guest at the Calendar step sends "캘린더 없어요, 그냥 진행할게요"
- **THEN** the message reaches the requester conversation, the Calendar step is settled and Thyme asks what the meeting is for

#### Scenario: Asking how to connect
- **WHEN** a guest at the Calendar step sends "어떻게 연결해요?"
- **THEN** Thyme explains the private link in the email and that skipping is possible, and the step stays open

#### Scenario: Exact skip
- **WHEN** a guest at the Calendar step sends "건너뛰기"
- **THEN** the step is settled and Thyme asks what the meeting is for, without a model turn
