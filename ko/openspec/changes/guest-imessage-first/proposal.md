<!-- 번역 검토용. 원문: openspec/changes/guest-imessage-first/proposal.md -->
# 제안

## 이유

[게스트 예약 흐름](../../../documentations/user_experience/06_guest_booking_flow.md)은 웹챗에서 시작하고 합의 후에만 iMessage를 제공합니다. 게스트는 호스트의 공유 페이지에서 iMessage를 연결하고 신원 질문부터 같은 순서의 대화를 Messages에서 이어갈 수 있어야 합니다. 추적 이슈: [#639](https://github.com/snuhcs-course/swpp-2026-project-team-01/issues/639).

## 변경 사항

- 준비된 호스트의 공개 페이지에서 **Start in iMessage**로 비공개 초안을 만들고 이름이나 이메일을 묻기 전에 요청 소유의 일회용 코드를 보여줍니다.
- 게스트가 Messages에서 코드를 보내면 Thyme이 이름과 이메일을 묻습니다. 이메일을 입력하면 생성 이메일로 비공개 예약 링크를 보냅니다.
- 웹과 같이 신원 확인 다음, 미팅 목적 질문 전에 Calendar 단계를 진행합니다. Google 동의에는 비공개 예약 페이지를 사용하며 iMessage에서 Calendar를 건너뛸 수 있습니다.
- 이후 세부 정보, 시간, 제안과 결정 대화는 기존 요청과 어시스턴트 도구를 사용합니다. 웹은 동의, 상태 확인과 복구에 계속 사용합니다.
- **Start in Messages**(2026-12-12)는 iMessage와 SMS를 통합합니다. SMS가 설정되고 게이트웨이가 정상일 때 연결 화면에 iMessage / Android · SMS 플래그를 제공합니다. 공개 시작 화면과 메신저 연결 화면에서 웹 온보딩 버튼을 제거하고 AI agent 안내는 접힌 보조 항목으로 둡니다. SMS 동의 후 문자로 보낼 코드를 표시하며 이후 이름, 이메일과 Calendar 단계를 문자로 진행합니다. KakaoTalk 시작은 별도 변경에서 다룹니다.

## 기능

### 새 기능

- `guest-imessage-entry`: 연결된 iMessage 대화에서 웹과 같은 단계 순서로 게스트 요청을 시작하고 신원을 확인합니다.

### 수정 기능

없음. 기존 `meeting-requests` 계약은 메신저 대화를 허용하며 이 변경은 진입과 연결 계약을 추가합니다.

## 영향

공개 게스트 시작 화면, 초안 연결, iMessage 수신기의 고정 신원·Calendar 질문, 요청자 지침, 통합 검증과 [게스트 예약 흐름](../../../documentations/user_experience/06_guest_booking_flow.md)이 바뀝니다. Photon 전송과 호스트 연결은 유지합니다. 보관 전에 대기 중인 `guest-flow-completion`의 게스트 iMessage 변경과 조정합니다.
