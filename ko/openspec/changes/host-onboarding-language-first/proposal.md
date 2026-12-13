<!-- 번역 검토용. 원문: openspec/changes/host-onboarding-language-first/proposal.md -->
# 제안

추적 이슈: [#722](https://github.com/snuhcs-course/swpp-2026-project-team-01/issues/722).

## 이유

새 호스트에게 Thyme의 소개보다 캘린더와 미팅 시간 튜토리얼이 먼저 도착할 수 있습니다. 첫 대화는 영어로 Thyme을 소개하고 언어를 물은 다음, 답을 받은 후에만 설정을 시작해야 합니다.

## 변경 사항

- “Hi, I'm Thyme, your scheduling assistant. I'll help you set up your meeting availability.” 다음 “Which language would you like me to use? English or 한국어?”를 보냅니다.
- 새 대화가 언어 선택을 기다리는 동안 자동 설정 질문과 Google 복귀 후 안내를 보류합니다.
- 영어·한국어 선택을 받아 첫 수락 입력을 선택 기록으로 유지하고, 다시 인사하지 않고 해당 언어로 설정을 이어갑니다.
- 설정된 호스트와 이미 진행 중인 대화의 동작을 유지합니다.

## 기능

### 새 기능

없음.

### 수정 기능

- `host-imessage-channel`: 연결된 메시징 채널에서 새 호스트 설정 전에 소개와 언어 선택을 진행합니다.

## 영향

연결 환영, Google 복귀, 분석 완료, 호스트 수신 라우팅, 고정 응답 언어와 호스트 설정 지침. 릴레이와 데이터베이스 스키마 변경은 없습니다. [host-onboarding-in-chat](../host-onboarding-in-chat/proposal.md)과 [호스트 온보딩 UX](../../../documentations/user_experience/05_host_onboarding_flow.md)의 시작 순서를 보완하며, 캘린더 우선 질문은 언어 선택 뒤에 둡니다.
