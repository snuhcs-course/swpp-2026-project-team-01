> 검토용 번역: [영문 원문](../../../../../../openspec/changes/guest-imessage-first/specs/guest-imessage-entry/spec.md). 영문 문서가 기준입니다.

# Spec Delta

## Purpose

게스트가 호스트 공유 페이지에서 iMessage를 연결하고 연결된 대화에서 정해진 순서의 게스트 접수와 일정 조율을 완료하도록 한다.

## ADDED Requirements

### Requirement: Link before identity
준비된 호스트의 공개 페이지는 게스트가 이름이나 이메일을 먼저 입력하지 않고 비공개 초안을 시작해 요청 소유 일회용 코드를 iMessage로 보내도록 해야 한다(SHALL). 직접 iMessage 대화에서 도착한 유효한 코드만 발신자를 해당 초안에 연결해야 한다(SHALL). 재시도는 두 번째 초안이나 연결을 만들지 않아야 한다(SHALL).

#### Scenario: Connected start
- **WHEN** 게스트가 준비된 호스트 공유 페이지를 열고 표시된 코드를 Messages에서 보내면
- **THEN** 비공개 초안 하나가 해당 발신자에 연결되고 Thyme가 그 대화에서 이름을 묻는다

#### Scenario: Invalid code
- **WHEN** 코드가 만료되었거나 다른 채널 또는 그룹에서 도착하면
- **THEN** 게스트 연결이나 신원 단계가 시작되지 않는다

### Requirement: Preserve guest message order
연결된 대화는 게스트 이름, 이메일, Calendar 단계, 만남 목적과 선호 시간 순서로 물어야 한다(SHALL). 비공개 예약 링크는 이메일이 제공된 뒤에만 이메일로 보내야 한다(SHALL). Calendar 동의는 브라우저를 사용해야 하며(SHALL), 게스트는 iMessage에서 건너뛸 수 있어야 한다(SHALL). 이후 세부 사항, 시간 선택, 제안 동의, 결과는 웹 대화와 같은 요청 규칙을 사용해야 한다(SHALL).

#### Scenario: Identity and Calendar
- **WHEN** 연결된 게스트가 이름과 유효한 이메일을 차례로 답하면
- **THEN** 초안이 신원 입력을 마친 요청으로 바뀌고 비공개 예약 링크가 해당 주소로 발송되며 다음 메시지는 Calendar 연결 또는 건너뛰기를 제안한다

#### Scenario: Skip Calendar
- **WHEN** 게스트가 iMessage에서 Calendar를 명시적으로 건너뛰면
- **THEN** 해당 요청의 Calendar 단계가 확정되고 Thyme가 만남 목적을 묻는다

#### Scenario: Connect Calendar
- **WHEN** 게스트가 이메일의 비공개 링크를 열고 Calendar를 연결하면
- **THEN** 권한은 해당 요청에만 적용되며 다음 iMessage 턴은 만남 목적 단계에서 이어진다

#### Scenario: Later scheduling
- **WHEN** 게스트가 iMessage에서 세부 사항을 제공하고 현재 유효한 시간을 선택한 뒤 명시적으로 동의하면
- **THEN** 웹 접수와 같은 검증·리비전·호스트 승인 규칙이 적용된다

### Requirement: Start by text
SMS가 설정되어 있고 게이트웨이가 정상일 때 준비된 호스트의 Messages 전환 화면은 **Android · SMS** 탭을 제공해야 한다(SHALL). 코드 전에 SMS 동의를 보여 주고 그다음 SMS 번호로 보낼 코드를 보여 주어야 한다(SHALL). 해당 초안의 SMS 코드가 도착하면 번호를 연결하고 같은 이름·이메일·Calendar 및 이후 단계를 문자로 진행해야 한다(SHALL). 초안은 다른 메신저 코드를 수락하지 않아야 한다(SHALL).

#### Scenario: Text start
- **WHEN** 게스트가 Start in Messages 다음 Android · SMS를 선택하고 동의를 체크한 뒤 표시된 코드를 문자로 보내면
- **THEN** 초안이 해당 번호에 연결되고 Thyme가 문자로 이름, 이메일, Calendar 연결 또는 건너뛰기를 차례로 묻는다

#### Scenario: Gateway down
- **WHEN** 게이트웨이가 비정상으로 판정되는 시간 동안 SMS 게이트웨이 응답이 없으면
- **THEN** 전환 화면은 Android · SMS 탭을 제공하지 않는다

#### Scenario: Purpose after Calendar
- **WHEN** Calendar를 건너뛴 게스트가 iMessage 또는 문자로 만남 목적을 답하면
- **THEN** 해당 답변이 요청자 대화에 도달한다

### Requirement: Recover safely
비공개 예약 페이지는 같은 요청의 Calendar·상태·웹 이어가기를 유지해야 한다(SHALL). iMessage 연결을 해제하면 이후 발신자 메시지가 해당 요청에 도달하지 않아야 한다(SHALL). 미완료 초안은 비공개로 유지되고 기존 초안 수명에 따라 만료되어야 한다(SHALL).

#### Scenario: Unlinked sender
- **WHEN** 게스트가 iMessage 연결을 해제한 뒤 다시 메시지를 보내면
- **THEN** 해당 메시지가 그 요청의 대화에 들어가지 않는다

### Requirement: Compact public messenger entry
공개 호스트 페이지는 iMessage와 SMS를 위한 **Start in Messages** 액션 하나를 제공해야 하며(SHALL), 랜딩 또는 메신저 전환 화면에 웹 온보딩 버튼을 제공하지 않아야 한다(SHALL NOT). AI 에이전트 안내는 처음에는 접혀 있고 시각적으로 보조적이어야 한다(SHALL). SMS가 가능하면 전환 화면은 iMessage와 Android · SMS 탭을 보여 주어야 하며(SHALL), SMS는 명시적 동의를 유지해야 한다(SHALL). 기존 비공개 예약 페이지와 Google 복귀는 계속 사용할 수 있어야 한다(SHALL).

#### Scenario: Change messaging app
- **WHEN** 연결되지 않은 게스트가 iMessage와 Android · SMS 탭 사이를 전환하면
- **THEN** 같은 비공개 초안이 유지되고 새 채널이 표시되기 전에 이전 대기 코드가 취소되며 SMS 코드 생성 전에 동의가 필요하다

#### Scenario: Connected or busy messenger
- **WHEN** 메신저가 연결되어 있거나 연결 명령이 실행 중이면
- **THEN** 채널 전환을 사용할 수 없고 연결된 메신저를 해제할 수 없다

#### Scenario: SMS unavailable
- **WHEN** SMS가 설정되지 않았거나 게이트웨이가 비정상이면
- **THEN** Messages 액션은 Android · SMS 탭 없이 iMessage를 연다

#### Scenario: Direct iMessage number entry
- **WHEN** 연결되지 않은 게스트가 Messages 전환 화면을 열거나 iMessage 탭으로 돌아오면
- **THEN** 별도 Connect iMessage 액션 없이 휴대전화 번호 폼이 표시되고 휴대전화와 데스크톱 너비 모두에서 동의 아래 오른쪽에 Cancel과 Next가 나란히 배치된다
- **AND** 게스트가 유효한 번호를 제출한 뒤에만 연결 코드가 생성된다

### Requirement: Compact entry consent
게스트 SMS 시작은 코드 액션 전에 미선택 상태의 짧은 동의 체크박스, 정책 링크, STOP 수신 거부, 암호화 및 통신사 요금 안내를 보여 주어야 한다(SHALL). 버전이 있는 전체 동의 원문은 변경 없이 처음에는 닫힌 **SMS consent details** 펼침 영역에서 볼 수 있어야 한다(SHALL). 코드 생성에는 계속 체크박스 선택이 필요해야 한다(SHALL).

#### Scenario: Read full consent
- **WHEN** 게스트가 SMS consent details를 펼치면
- **THEN** 같은 화면을 떠나지 않고 버전이 있는 전체 동의 문구를 읽을 수 있다
