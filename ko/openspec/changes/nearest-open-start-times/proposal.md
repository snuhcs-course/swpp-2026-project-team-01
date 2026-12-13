> 검토용 한국어 번역입니다. 기준 원문: `openspec/changes/nearest-open-start-times/proposal.md`. 영어 문서가 권위 있는 원문입니다.

# Proposal

## Why

베타 테스트에서 12:30 요청이 거절된 뒤 11:00과 13:30이 제안되었지만, 13:00을 직접 요청하자 예약된 사례가 보고되었습니다. 12:00–13:00 일정과 충돌하는 1시간 미팅으로 이 누락을 재현할 수 있습니다. 현재 검색은 가능한 시작 시각을 비교하는 대신 요청 구간과 겹치는 대안을 제외합니다.

추적 이슈: [#718](https://github.com/snuhcs-course/swpp-2026-project-team-01/issues/718). 이 변경은 [가장 가까운 빈 시간 계약](../../specs/meeting-feasibility/spec.md#requirement-nearest-open-times-around-the-requesters-windows)을 구체화하며 [PRD FR-13](../../../documentations/02_product_requirements.md)과 일치합니다. 원래 베타 요청의 미팅 길이와 캘린더 근거는 없습니다. 다른 호스트가 12:30을 수락했다는 사실만으로 캘린더 검사 실패를 단정할 수 없습니다.

## What Changes

- 요청 구간에 들어갈 수 있는 가장 이른 시작과 가장 늦은 시작의 앞뒤에서 대안을 찾으며, 미팅 전체 길이에 대한 검사를 유지합니다.
- 실패한 요청 구간 일부와 겹치더라도 시간을 옮긴 미팅이 가능하면 대안에 포함합니다.
- 7일 검색 범위, 마감 여유, 호스트 한도, 개인정보 보호와 명시적 선택 및 재평가 흐름을 유지합니다.

## Capabilities

### New Capabilities

없음.

### Modified Capabilities

- `meeting-feasibility`: 대안의 전체 구간이 요청 구간 밖에 있어야 한다는 기준을 시작 시각 기준으로 바꿉니다.

## Impact

기존 평가 검색과 단위·통합 테스트를 변경합니다. 데이터베이스, 공급자, 에이전트 프롬프트와 UI 계약은 바뀌지 않습니다. 동작 변경은 이 명세 델타가 소유하며 제품 의도와 설정 절차는 유지됩니다.
