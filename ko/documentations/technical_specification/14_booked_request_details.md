<!-- Source: documentations/technical_specification/14_booked_request_details.md -->
# 워크스페이스의 확정 예약

Requests에서 예약된 보낸 미팅을 펼치면 확정된 미팅 상세를 보여 준다. 호스트가 변경을 시작해 기존 미팅이 유지되는 동안에도 같다. 이는 이전 게스트 계정 기록 흐름에서 예약된 보낸 미팅에 과거 웹챗과 요청 페이지 링크를 표시하던 동작을 대체한다. 상세 동작은 [booked-request-details 변경](../../../openspec/changes/booked-request-details/specs/chat-workspaces/spec.md)이 정의한다.

공유 예약 내역에는 제목, 시간, 길이, 참석자, 장소, 접속 링크가 나온다. 요청을 받은 호스트와 게스트의 아코디언은 미팅 제목을 상세 제목으로 사용하고 Meeting/Booking 분류 라벨과 중복 What 행을 생략하며 확정 배지를 유지한다. 요청을 받은 호스트는 기존 변경 및 취소 기능을 유지한다. 게스트는 미팅 시작 전 명시적으로 확인한 뒤 취소할 수 있다. 로그인한 요청자 계정은 비공개 예약 링크가 만료된 뒤에도 자신이 보낸 미팅을 조회하거나 취소할 수 있으며, 검증된 계정 연결이 권한의 근거다. 다른 계정에는 상세 정보를 공개하지 않는다. 게스트 내역에는 호스트 전용 캘린더 이벤트 URL을 포함하지 않는다.

계정 경로는 `GET /api/host/workspace-requests/{requestId}`와 `POST /api/host/workspace-requests/{requestId}/commands`다. 후자는 `booking.cancel`만 받고 동일 출처의 JSON 요청인지 검사하며 기존 리비전, 재시도 중복 방지, 취소 알림 및 제공자 정리 절차를 사용한다. 확정된 미팅이 없는 진행 중 요청은 기존 경로를 유지한다. 그 밖의 종료된 보낸 요청에는 과거 채팅 없이 현재 상태를 표시한다.
