> 검토용 한국어 번역입니다. 기준 원문: `openspec/changes/nearest-open-start-times/specs/meeting-feasibility/spec.md`. 영어 문서가 권위 있는 원문입니다.

## MODIFIED Requirements

### Requirement: Nearest open times around the requester's windows
요청자 자신의 시간 구간에서 후보가 없으면, 예약 가능성 검사는 가장 이른 요청 시작보다 앞선 가장 가까운 가능한 시작과 요청 구간에 들어갈 수 있는 가장 늦은 시작보다 뒤인 가장 가까운 시작을 각 경계로부터 7일 안에서 찾아야 합니다(SHALL). 동일한 결정적 검사를 적용하고 요청자 선호는 제외하며 호스트 주간 한도가 있으면 한도 미만이어야 합니다. 각 구간의 마지막 시작은 끝에서 미팅 길이를 뺀 값이며, 구간이 더 짧으면 시작으로 제한해야 합니다(SHALL). 대안은 실패한 요청 구간과 겹칠 수 있지만(MAY) 전체 미팅의 예약 가능성 검사를 통과해야 합니다(SHALL). 요청자에게 후보가 없을 때만 대안을 투영해야 합니다(SHALL). 마감을 넘기지 않도록 검색을 일찍 멈추고 찾은 결과는 유지해야 합니다(SHALL). 요청자 출력은 실패 이유나 호스트 일정, 규칙, 버퍼 및 이동 정보를 제공해서는 안 됩니다(SHALL NOT).

#### Scenario: Nothing fits the requested morning
- **WHEN** 요청자가 월요일 10:00–11:00을 요청했지만 호스트가 바쁘고 직전 금요일 17:00까지와 월요일 12:00부터 비어 있으면
- **THEN** 평가 후보는 없고 가장 가까운 이전 시간인 금요일 16:30과 이후 시간인 월요일 12:00을 이유 없이 제시합니다.

#### Scenario: A time fits
- **WHEN** 요청 구간에 제안 가능한 후보가 하나 이상 있으면
- **THEN** 가장 가까운 대체 시간을 제공하지 않습니다.

#### Scenario: Nothing open within a week
- **WHEN** 호스트가 요청 구간 양쪽 7일보다 더 오래 바쁘면
- **THEN** 대체 시간을 제공하지 않고 일치하는 시간이 없다는 메시지를 보냅니다.

#### Scenario: Picking a nearest time
- **WHEN** 요청자가 대체 시간 중 하나를 선택하면
- **THEN** 그 시간이 요청자의 가능 시간으로 초안에 반영되고 재검색된 뒤에만 선택 가능한 시간이 됩니다.

#### Scenario: Shift past a lunch conflict
- **WHEN** 12:30–13:30의 1시간 요청에 후보가 없고 호스트 근무시간은 10:00–17:00, 바쁜 시간은 12:00–13:00이며 버퍼나 다른 제약이 없으면
- **THEN** 가장 가까운 대안은 11:00과 13:00에 시작하며 후자가 실패한 요청 구간과 겹쳐도 포함됩니다.

#### Scenario: Shift earlier across the request boundary
- **WHEN** 12:30–13:30의 1시간 요청이 13:00에 시작하는 일정과 충돌하고 12:00–13:00은 모든 검사를 통과하면
- **THEN** 가장 가까운 이전 대안은 12:00에 시작합니다.

#### Scenario: Host buffers still apply
- **WHEN** 바쁜 시간이 13:00에 끝나고 호스트가 12:30에 요청된 1시간 미팅 전에 15분 버퍼를 요구하면
- **THEN** 이후 대안은 13:15보다 일찍 시작하지 않습니다.

#### Scenario: No lunch conflict for a different host
- **WHEN** 요청된 12:30 미팅이 다른 호스트의 확정된 근무시간과 캘린더 및 다른 모든 검사를 통과하면
- **THEN** 12:30을 정상 제안하고 대체 시간은 투영하지 않습니다.
