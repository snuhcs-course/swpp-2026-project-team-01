> 한국어 번역본 (검토용). 원본: documentations/technical_specification/08_decision_log.md

# Find Me a Time — 결정 기록

상태: 3단계에서 시작. 이후 단계는 각자의 절에 추가\
날짜: 2026-10-22\
관련 문서: [구현 계획](06_implementation_plan.md), [인수 기록](07_acceptance_record.md)

이 기록은 각 단계를 구현하며 내린 모든 결정 지점을 나열하여, 나중에 어느 것이든 다시 검토할 수 있게 합니다. 각 결정마다 선택, 검토한 대안, 결정이 기록된 위치, 바꾸는 방법을 적습니다. 소유 문서가 계속 권위를 가집니다. 변경은 그 단계의 OpenSpec 변경과 델타 명세에서 시작하고, 그다음 여기에 반영합니다. "사용자 대기 항목" 절은 되돌릴 수 없거나 제공자 콘솔에서만 할 수 있어서 진행하지 않은 단계를 나열합니다.

## 3단계 — `requester-intake-and-feasibility`

[제안서](../../openspec/changes/archive/2026-11-02-requester-intake-and-feasibility/proposal.md#decisions)가 D1–D13을 기록하고, [설계](../../openspec/changes/archive/2026-11-02-requester-intake-and-feasibility/design.md)가 그 근거를 기록하며, [제품 결정](../../openspec/changes/archive/2026-11-02-requester-intake-and-feasibility/product_decisions.md)은 검토 체크리스트입니다. Dohyeon Park이 팀원 검토 전인 2026-10-21과 2026-10-22에 D1–D13을 결정했습니다.

### 제품 결정

| # | 선택 | 대안 | 기록된 위치 | 바꾸는 방법 |
|---|---|---|---|---|
| D1 | Google이 경로를 돌려주는 곳이면 어디서나 경로를 계산하며 국가 목록은 없습니다. 각 구간은 간격과 관계없이 같은 현지 날짜의 가장 가까운 일정을 확인합니다. 추정치는 24시간 동안 재사용합니다 | 국가 허용 목록, 대한민국만, 3시간 인접 범위 | 설계 9; `meeting-feasibility` 델타 "Route estimates, geography and freshness" | 둘 다 수정한 뒤 `lib/server/routes-client.ts`(`ROUTE_ESTIMATE_TTL_HOURS`)와 `lib/server/feasibility.ts`의 인접 로직 수정 |
| D2 | 수동 이동 허용 시간은 한 후보의 한 구간을 대상으로 하며, 호스트 구간과 요청자 구간 모두 5분 단위로 5–240분입니다 | 요청별, 출발지·도착지 쌍별, 호스트의 상시 규칙 | 설계 10; `meeting-feasibility` 델타 "Manual travel allowance scope" | 둘 다 수정한 뒤 `travel_allowances`(스키마)와 `lib/server/request-proposals.ts`(`request.allow_trip`) 수정 |
| D3 | 연락처 확인은 선택 사항입니다. 생성 이메일에는 예약 링크와 확인 링크가 담기며, **Confirm this address**를 누르면 확인됩니다. 재전송은 확인된 주소로만 갑니다. 발송: 60초 간격, 요청당 시간당 5건, 주소당 시간당 10건, 하루 1,000건이며 모든 생성 이메일을 셉니다 | 참석자가 쓰기 전에 6자리 코드를 필수로 요구 | 설계 6; `meeting-requests` 델타 "Optional contact confirmation", "Recoverable confirmation email" | `lib/server/contact-confirmation.ts`의 `CONFIRMATION_LIMITS` |
| D4 | `Email Sending: Edit` 토큰을 쓰는 Cloudflare REST API. 증거는 수신자 수락과 `X-Fmat-Dispatch-Id`입니다 | `send_email` 바인딩을 쓰는 Worker 중계 | 설계 5; `email-delivery` 델타 | `lib/server/cloudflare-email.ts` |
| D5 | `evaluate_candidates`는 내구성 있는 애플리케이션 작업으로 실행되며, 도구는 최대 20초 기다립니다 | eve 도구 단계 안에서 평가 | 설계 8 | `lib/server/evaluation.ts`, `lib/server/request-tools.ts` |
| D6 | 온라인 미팅은 대상 캘린더가 허용하면 이벤트와 함께 Google Meet을 받고, 그렇지 않으면 요청자가 제공한 링크를 씁니다 | 호스트가 저장한 링크, 요청자 링크만 | 설계 11; `meeting-requests` 델타 "Online meeting link plan" | `lib/server/request-proposals.ts`; 4단계에서 회의를 생성 |
| D7 | 초안 요청과 요청: 출처당 시간당 5건, 하루 20건, 서비스 전체 하루 500건이며 호스트별 한도는 없습니다 | 호스트별 하루 30건 한도, 더 느슨한 수치 | 설계 2; `meeting-requests` 델타 "Bounded request creation" | `lib/server/request-start.ts`의 `CREATION_LIMITS`와 `DRAFT_LIMITS` |
| D8 | 요청자의 Google 동의는 캘린더 목록 및 읽기 전용 이벤트 범위를 요청하며, 바쁜 시간 규칙과 요청자 본인의 이동에 비공개로 사용합니다. 버튼은 항상 표시됩니다. 허가는 삭제만 가능하며 기본적으로 호스트 OAuth 클라이언트를 재사용합니다(2026-10-22) | 바쁨/한가함만, 게시 전까지 버튼 숨김, 종료 시 별도 클라이언트로 Google에서 철회 | 설계 3; `requester-calendar-access` 델타; PRD FR-12 및 §5 | 범위는 `lib/server/requester-google.ts`; 클라이언트 대체는 그 파일과 `lib/server/requester-calendar.ts`; 종료는 `lib/server/requester-grants.ts` |
| D9 | 로컬 메시징은 루프백 대역 제공자로만 보냅니다 | 로컬 발송 허용, 완전 거부 | 설계 13; `messaging-environments` 델타 | `lib/server/messaging.ts`의 `messagingAdmitted` |
| D10 | 예약 링크는 해시로 조회하고 봉인된 사본으로 보관합니다 | 재전송 때마다 링크 교체 | 설계 7; `meeting-requests` 델타 "Protected request continuation" | `lib/server/booking-links.ts` |
| D11 | `/{handle}`의 어시스턴트 대화로, 처음에는 별도의 익명 접수 아래에 둡니다. D13으로 수정됨 | 정적 접수 페이지 | 설계 2 | D13 참고 |
| D12 | 합의 전 확인. D3으로 철회됨 | — | 제안서 | — |
| D13 | 첫 메시지부터 하나의 게스트 스레드. 메시지가 숨겨진 초안 요청을 만들며, 게스트가 신원을 밝히지 않으면 24시간 뒤 삭제됩니다. 하나의 어시스턴트 세션이 합의까지 이어집니다. 모든 카드는 스레드 안에 있고 실행 가능한 카드는 한 번에 하나입니다. 신원을 밝히면 주소창이 제자리에서 `/booking/{id}`로 바뀝니다 | 별도의 접수 세션을 요청에 이어 붙이기 | 설계 2 및 12; `meeting-requests` 델타 "Continuous guest conversation"; `chat-workspaces` 델타 | `lib/server/request-start.ts`, `lib/server/guest-thread.ts`, `apps/web/app/_components/guest/guest-workspace.tsx` |

### 구현 결정

| 결정 | 선택 | 대안 | 기록된 위치 | 바꾸는 방법 |
|---|---|---|---|---|
| 익명 모델 지출 | 확인된 연락처도 Google 신원도 없는 요청은 초안 요청을 포함해 24시간당 USD 3를 받고 USD 50의 익명 풀에 합산됩니다 | 모든 요청에 전체 USD 30 | 설계 2; `meeting-requests` 델타 | `lib/server/model-limits.ts`의 `MODEL_LIMITS`(`anonymousPrincipalWindowUsd`, `anonymousWindowUsd`) |
| 모델 한도 회계 | 호출은 잠금 아래에서 상한으로 USD 0.60을 예약한 뒤, 제공자가 사용량을 보고하면 실제 비용(캐시되지 않은 입력, 캐시된 입력, 출력 토큰을 공개된 `gpt-5.6-terra` 가격으로 계산)으로 정산하며, 단위는 백만분의 1달러(`numeric(12, 6)`)이고 올림합니다. 실패하거나 중단되었거나 사용량이 없는 시도, 그리고 가격이 등재되지 않은 모델은 예약 전액을 유지합니다. 시도 횟수 상한은 없습니다. 지출은 USD 창만 제한하므로 입력당 8회와 순위 점검당 2회의 옛 한도는 사라지고, 측정된 지출이 달리 말해 주기 전까지 USD 상한은 그대로입니다 | 시도마다 USD 0.60 고정액을 계속 유지하는 방식. 지출이 아니라 시도 횟수를 센 것이어서(신원 미확인 게스트의 USD 3로는 메시지 약 두 개만 가능) 제외. USD 상한 옆에 시도 횟수 상한을 두는 방식 | 이슈 #54; 설계 6; `model-execution` 주 명세 | `lib/server/model-limits.ts`의 `MODEL_PRICES`와 `MODEL_LIMITS`; 모델이 바뀌면 가격을 다시 확인 |
| 초안 메시지 한도 | 신원을 밝히기 전 30개 메시지 | 한도 없음, 모델 지출 한도만 | 설계 2 | `lib/server/request-start.ts`의 `DRAFT_LIMITS` |
| 평가 한도 | 같은 리비전에서 실행 중인 평가는 재사용합니다. 요청당 시간당 새 평가는 최대 10건, 이동은 최대 40개 후보까지 확인, 순위는 처음 20개까지 매깁니다 | 무제한 | 설계 8; `meeting-feasibility` 델타 "Bounded evaluations per request" | `lib/server/evaluation.ts`의 `EVALUATIONS_PER_HOUR`와 `RANKING_LIMIT`; `lib/server/feasibility.ts`의 `CANDIDATE_LIMIT` |
| 공유 기한 | 토큰 갱신, Calendar, Routes, 순위 매기기를 합쳐 18초 | — (주 명세가 정함) | `meeting-feasibility` 주 명세 | 명세를 바꾼 뒤 `lib/server/evaluation.ts`의 `EVALUATION_DEADLINE_MS` |
| 대화 수용 | 호스트 또는 요청당 분당 20건, 시간당 100건; 서비스 전체 분당 200건, 시간당 2,000건 | — (주 명세가 정함) | `chat-workspaces` 주 명세 | 명세를 바꾼 뒤 `lib/server/conversation-admission.ts`의 `ADMISSION_LIMITS` |
| 링크 재전송 | 요청당 분당 1건과 시간당 5건, 수신자당 시간당 5건, 서비스 전체 분당 120건과 분당 600회 시도. 공개 응답은 항상 같으며 대조는 대기열에서 처리합니다 | — (주 명세가 정함) | 설계 7 | `lib/server/link-resend.ts`의 `LINK_RESEND_LIMITS` |
| 리비전 | 시간 선택, 협상 중으로의 자동 전환, 신원 확인은 요청 리비전을 올리지 않으며, 대기 중인 검토는 신원 확인을 따라갑니다 | 모든 변경마다 올림 | 설계 4 및 12 | `lib/server/request-proposals.ts`, `lib/server/request-lifecycle.ts`, `lib/server/request-start.ts` |
| 호스트 대기 중 세부 사항 | 요청자가 합의하면 잠깁니다 | 새로 합의하면 수정 가능 | 제품 결정 | `lib/server/request-reviews.ts` |
| 주간 한도 | 후보의 순서만 정합니다. 모든 후보가 가득 찬 주에 있어도 모두 제시합니다 | 호스트가 한도를 면제할 때까지 보류(주 명세 "Only full weeks"), 이는 4단계가 필요 | 제품 결정 | `lib/server/feasibility.ts`; 보관 전에 주 명세와 맞춰 해결 |
| 주간 미팅 수 | 기본적으로 한도에 반영되는 한 주의 수는 다른 요청에 대한 호스트의 Find Me a Time 예약(reserved, dispatching 또는 confirmed 상태)이며, 예약의 이벤트가 충돌 캘린더에 없어도 예약이 집계되도록 `app.bookings`에서 읽습니다. 설정 옵션 **All meetings with guests**(`weeklyLimitCounts: "all_meetings"`)는 충돌 캘린더의 집계된 미팅도 함께 셉니다. 집계 방식은 설정이 한도를 추론할 때와 같아서, 바쁨으로 표시되고 호스트 외에 거절하지 않은 참석자가 있는 시간 지정 이벤트이며 예약 자체의 이벤트는 제외합니다. 종일 이벤트, 시간표, 루틴, 작업, 집중 시간은 계속 시간을 막지만 한 주를 채우지는 않습니다. 이 옵션이 생기기 전에 확정된 정책은 예약만 셉니다. 사용자는 2026-11-02에, 설정이 미팅 28개로부터 주당 6개를 추론한 호스트가 모든 주를 "43"으로 보게 된 일을 계기로 집계된 미팅을 택했고, 2026-11-04에 예약만을 기본값으로, 모든 미팅을 옵션으로 바꿨습니다 | 메모성으로 제외되지 않은 모든 바쁜 이벤트, 주 명세가 말한 방식(주당 약 43개를 제안했을 것입니다); 모든 호스트에게 집계된 미팅, 2026-11-02의 규칙; 예약을 캘린더 이벤트로 세는 방식, 충돌 캘린더가 아닌 예약 캘린더를 놓칩니다 | 이슈 #73; `meeting-feasibility` 주 명세 | `lib/server/feasibility.ts`의 `plan()`과 `meetingGuests`(`lib/server/analysis.ts`가 공유); `lib/server/evaluation.ts`의 예약 쿼리 |
| 신원 카드 트리거 | 요청자 도구 `ask_for_identity`가 신원을 요청한 시점을 기록합니다. 카드는 `identity_required`와 메시지 한도에서도 나타납니다 | `draft_request_review`의 플래그 | 설계 12 | `agent/tools/request.ts`, `lib/server/guest-thread.ts` |
| 지금은 건너뛰기 | 요청에 저장됩니다(`calendar_settled_at`) | 탭별 | 설계 12 | `request.set_manual_availability` |
| 가림 처리 | 게스트 입력에서 숫자나 구두점이 있는 8자 이상의 베어러 값, 연결 증명, 자격 증명 URL 매개변수, 예약 링크, 단독 UUID를 제거합니다 | 모든 베어러 단어 제거, 모든 곳에서 단독 UUID 제거 | 설계 14 | `lib/server/redaction.ts` |
| Cloudflare 429 | 불확실이 아니라 거부로 기록 | 불확실로 기록하고 재전송 없음 | 설계 5 | `lib/server/cloudflare-email.ts` |
| 평가 전용 인증 | `createEvalRequesterAuth`는 `FMAT_EVAL_AUDIENCE=requester`일 때만, Vercel 밖의 `eve dev` 안에서 스텁 요청자 평가를 허용합니다 | 오프라인 평가 없음 | 에이전트 구성 | `lib/server/eve-auth.ts` |
| 호스트 설정 평가 인증 | `createEvalHostSetupAuth`는 `FMAT_EVAL_AUDIENCE=host_setup`일 때만, Vercel 밖의 `eve dev` 안에서, 평가가 시드한 설정 대화(#152)에 대해 호스트 설정 평가를 허용합니다 | 평가 프로세스에서 내부 bearer에 서명하기: 평가가 서명 키와 메시지 경로의 부기(bookkeeping)를 알아야 합니다 | 호스트 설정 평가 | `lib/server/eve-auth.ts` |
| 순위 모델 | 모델 한도를 거치는 `gpt-5.6-terra`; 실제 품질은 검증하지 않음 | 다른 모델 | 설계 8 | `lib/server/evaluation.ts` |
| 폐기된 접수 | 이전 테스트 요청이 기록을 계속 보여 주도록 접수 테이블과 `public_intake` 값을 유지하며, 새로 기록하는 것은 없습니다 | 지금 삭제 | 설계 2 | 열린 요청이 접수를 참조하지 않게 되면 이후 마이그레이션에서 `intakes`를 삭제 |

### 운영 결정

| 결정 | 선택 | 대안 | 기록된 위치 | 바꾸는 방법 |
|---|---|---|---|---|
| 검토 우회 | PR #26, #27, #28은 사용자의 요청으로 팀원 승인 없이 `--admin`으로 squash 병합했습니다 | 승인을 기다림 | squash 커밋 메시지 | 팀원이 나중에 [제품 결정](../../openspec/changes/archive/2026-11-02-requester-intake-and-feasibility/product_decisions.md)을 사용해 검토 |
| 마이그레이션 경로 | 3단계 마이그레이션 다섯 개를 `anelszynxtvxoxqvzgqt`에 `supabase db push --linked`로 푸시했으며, 매번 드라이 런 후 사용자의 승인을 받아 해당 프로젝트에 연결된 워크트리에서 실행했습니다. PR #26 뒤인 2026-10-22에 세 개, PR #28 뒤인 2026-10-22에 `guest_draft_requests`와 `guest_calendar_step`입니다. 메인 체크아웃은 예약된 `mriseqztcwmezvtawnbo`에 연결된 채로 두었고 사용하지 않았습니다 | 시크릿이 설정되지 않아 실패하는 `Deploy shared Supabase` 워크플로 | 이 기록; [인수 기록](07_acceptance_record.md#production-deployment-2) | 이후 마이그레이션이 CI를 거치도록 워크플로의 저장소 시크릿을 설정 |
| 프로덕션 배포 | PR #26, #27, #28 각각을 병합한 뒤 `origin/main`의 깨끗한 체크아웃에서 `findmeatime-release`에 연결해 `vercel deploy --prod`; 게스트 스레드 코드는 마이그레이션이 적용된 뒤에야 라이브가 되었습니다 | Git 연동 배포(구성되지 않음) | 이 기록; [인수 기록](07_acceptance_record.md#production-deployment-2) | 자동 배포를 원하면 Vercel 프로젝트를 저장소에 연결; 그때까지는 마이그레이션이 필요한 변경을 배포하기 전에 마이그레이션을 먼저 푸시 |

### 사용자 대기 항목

다음 단계는 제공자 콘솔, 사람 본인의 계정이나 실제 받은편지함이 필요하거나 되돌릴 수 없어서 진행하지 않았습니다.

- **Google Cloud Console:** 세 개의 `/connections/google/callback` 리디렉션 URI와 `calendar.events.readonly` 범위를 2026-10-22에 추가했고, 리디렉션 URI는 외부에서 확인되었습니다. **아직 열려 있음:** `GOOGLE_MAPS_API_KEY`에 **Routes API**가 활성화되어 있는지 확인하고, 민감한 Calendar 범위에 대한 Google 앱 검증을 제출합니다.
- **Cloudflare 발신자 확인:** `findmeatime.com`의 Email Sending DNS 레코드는 있지만, 아직 통제된 받은편지함으로 보낸 메시지는 없습니다.
- **3단계 프로덕션 증거(작업 7.1):**
  - 팀이 통제하는 받은편지함에서의 생성 이메일과 확인, 재전송된 링크
  - 합의까지의 흐름
  - 테스트 사용자로 **Continue with Google**(AC-27)
  - 키보드 및 휴대폰 너비 확인
  - 이 모두를 [인수 기록](07_acceptance_record.md)에 기록
- **실제 서울 경로 확인(작업 5.2)**과 **실제 모델 평가(작업 6.4):** 비용이 들어서 사용자의 승인 없이는 실행하지 않았습니다.
- D1–D13과 구현 결정에 대한 **팀원 검토**, 그다음 변경의 `openspec archive`.
- **공유 프로젝트 데이터:** 이전 테스트 접수와 요청이 남아 있습니다. 삭제는 공유 프로젝트의 데이터 변경이라 하지 않았습니다.

## 4단계 — `host-review-and-booking`

[제안서](../../openspec/changes/archive/2026-11-24-host-review-and-booking/proposal.md#decisions)가 D1–D12를 기록합니다. 구현을 맡은 세션이 사용자의 지시(모든 결정을 기록하고 바꿀 수 있게 유지)에 따라 2026-10-22에 이를 정했으며, 아직 팀원 검토를 받은 결정은 없습니다.

### 제품 결정

| # | 선택 | 대안 | 기록된 위치 | 바꾸는 방법 |
|---|---|---|---|---|
| D1 | 이벤트는 호스트 본인의 Google 권한 부여로 호스트가 확인한 예약 대상 캘린더에 생성되므로, 주최자는 Google이 보고하는 그 캘린더의 소유자입니다. 요청자만 참석자입니다 | 양쪽 모두를 초대하는 서비스 소유 캘린더 | 제안서 | 제안서와 이벤트 빌더 |
| D2 | 첫 디스패치 후 15분이 지나도 확정되지 않은 예약은 요청자에게 "아직 진행 중" 이메일을 한 번 보냅니다 | 5분; 1시간 | 제안서 | 제안서 |
| D3 | 리마인더는 미룹니다. 서비스는 리마인더나 후속 이메일을 보내지 않으며, 이벤트는 캘린더의 기본 알림을 유지합니다 | 24시간 전 서비스 리마인더 이메일 | 제안서; PRD 10절 | 제안서, 그다음 새 작업과 템플릿 |
| D4 | 이벤트 ID는 예약 ID에서 도출해 디스패치 전에 저장하므로, Google이 두 번째 삽입을 거부하고 재조정은 ID로 이벤트를 읽습니다 | Google이 부여하는 ID | 제안서 | 제안서와 이벤트 빌더 |
| D5 | Google이 자체 초대장을 보냅니다(`sendUpdates=all`). 우리 확인 이메일은 그 뒤에 보냅니다 | `sendUpdates=none`에 우리 캘린더 파트만 사용 | 제안서 | 제안서와 이벤트 빌더 |
| D6 | 호스트는 요청자와 어시스턴트의 대화를 보지 못합니다(2026-11-04 개정). 호스트는 호스트용 투영을 통해 요청을 보고 카드로만 행동합니다 | 요청자 대화의 읽기 전용 **공유(Shared)** 보기(최초의 D6, 제거됨: 요청자는 호스트가 이를 읽을 수 있다는 안내를 받지 못했습니다); 호스트 메시지를 요청자 스레드로 전달 | 제안서 | 제안서, 호스트 요청 보기, `conversation-access` |
| D7 | **변경 요청(Request changes)**과 `propose_shared_changes`는 대기 중인 제안 하나를 만들고, **수정된 내용 공유(Share revised details)**가 이를 적용하고 시간을 확인한 뒤 다음 제안 버전을 기록합니다 | 실현 가능성 확인 없이 공유 | 제안서 | 제안서와 공유 변경 모듈 |
| D8 | 모든 후보가 가득 찬 주에 걸리면, 호스트가 해당 요청의 주간 한도를 면제하거나 요청자가 기간을 넓힐 때까지 아무것도 제시하지 않습니다(주 명세 "Only full weeks"). 3단계의 순서만 정하던 동작을 대체합니다 | 순서만 정하는 동작 유지 | 제안서 | 제안서와 평가 작업의 요청자 프로젝션 |
| D9 | 디스패치가 시작되었을 수 있는 시점 이후에는 작업이 이벤트 ID로 재조정하고 고정된 페이로드를 같은 ID로 다시 삽입하기만 하며, 실현 가능성을 다시 검증하지 않습니다. 8번 시도한 뒤 **예약 진행 중(Booking in progress)**과 **예약 상태 확인(Check booking status)**을 표시합니다 | 재시도마다 다시 검증 | 제안서 | 제안서와 예약 작업 |
| D10 | 양쪽 모두 확인을 받습니다. 요청자의 Reply-To는 호스트의 Google 이메일(2026-11-23부터는 서비스 수신함이 있는 곳에서 그 수신함, [`guest-email-and-agree-notices`](#guest-email-and-agree-notices) D2)이고, 호스트의 Reply-To는 확인 여부와 관계없이 요청자의 연락처 주소입니다 | 확인 후에만 Reply-To | 제안서; `email-delivery` 델타 | 제안서와 확인 빌더 |
| D11 | 상태 이메일은 확인 여부와 관계없이 요청자의 연락처 주소로 보냅니다 | 확인된 주소만 | 제안서; `email-delivery` 델타 | 제안서와 알림 모듈 |
| D12 | 호스트는 `/app?request={requestId}`에서 요청을 열며, 예약 UUID는 호스트에게 전달되지 않습니다 | 인터페이스 문서의 `/app?request={bookingId}` | 제안서; 인터페이스 | 제안서와 호스트 워크스페이스 |

### 구현 결정

| 결정 | 선택 | 대안 | 기록된 위치 | 바꾸는 방법 |
|---|---|---|---|---|
| 재검증 범위 | 예약 재검증은 호스트 쪽만 다시 확인합니다. 새로 읽은 호스트 Calendar, 한 시간이 지나지 않은 경로 추정, 호스트의 다른 발송 중·확정 예약을 바쁜 시간으로 봅니다. 요청자가 그 시간에 동의했으므로 요청자의 캘린더는 다시 읽지 않습니다 | 요청자의 캘린더를 다시 읽기, 이 경우 요청자 읽기 실패가 예약을 막게 됨 | 설계 6 | `lib/server/bookings.ts`의 `checkInterval` 옵션(`requesterCalendar: false`) |
| 예약 잠금 | 요청 행, 이어서 호스트별 권고 잠금 `app.booking_host:{hostId}`를 재검증(최대 18초)과 발송 표시 동안 유지합니다 | 호스트 잠금 없이 캘린더에만 의존 | 설계 6 | `lib/server/bookings.ts`의 `lockHost` |
| 예약 시도 | 대기열의 배가 백오프로 8회 시도한 뒤, **예약 상태 확인(Check booking status)**을 누를 때까지 **예약 진행 중(Booking in progress)**; 작업자 배치당 예약 작업은 최대 3건 | 무제한 재시도 | 설계 7 | `lib/server/bookings.ts`의 `BOOKING_ATTEMPTS`; `lib/server/job-handlers.ts`의 `JOB_BATCH_LIMITS` |
| 반복 승인 | 같은 버전을 재시도 키와 관계없이 다시 승인하면 현재 예약을 돌려줍니다 | 오래된 요청으로 거부 | `calendar-booking` 델타 | `lib/server/bookings.ts`의 `approveCommand` |
| 예약 시점의 오래된 결정 | 최신 버전을 가리키지 않는 승인이나 합의는 예약을 `stale_decision`으로 실패시키고 요청을 승인 대기로 되돌립니다 | 충돌로 처리 | 설계 7 | `lib/server/bookings.ts`의 `claimBooking` |
| 발송 후 알 수 없는 오류 | 발송 표시 이후의 토큰 갱신 실패나 전송 오류는 불확실로 보고 대조하며, "보내지 않음"으로 처리하지 않습니다 | 확정으로 처리 | 설계 7 | `lib/server/bookings.ts`의 `write` |
| 이벤트 ID 제약 | `^[0-9a-v]{5,}$`에 길이 검사 1024 이하; Postgres 정규식이 반복 횟수를 255로 제한하기 때문입니다 | 패턴에 `{5,1024}` | `supabase/schemas/app/tables/bookings.sql` | 스키마 파일과 새 마이그레이션 |
| 새 오류 범주 | 발송이 시작됐을 수 있는 뒤의 철회, 거절, 변경에 대한 `booking_pending` | `request_closed` 재사용 | `lib/contracts/command-errors.ts` | 계약과 경로 상태 맵 |
| 링크 없는 알림 | 요청자의 봉인된 예약 링크를 열 수 없으면(폐기된 키) 상태 이메일이나 확인을 기록하지 않으며, 도메인 변경은 그대로 커밋됩니다 | 변경을 실패시킴 | `lib/server/booking-notices.ts` | 그 파일의 `requesterBookingUrl` |
| 공유 변경 확인 | 공유 제안은 고정 간격의 일반 평가 작업으로 확인하며, 그 하나의 후보가 다음 제안이 됩니다 | 별도의 확인 작업 | 설계 4 | `lib/server/shared-change-settle.ts`의 `settleSharedChange`; `lib/server/evaluation.ts`의 `interval` 페이로드 |
| 호스트 논의 범위 | (2026-11-23 개정, #326.) `/api/chat/*`는 호스트의 설정 논의만 다루며 모든 `request`에 `400 request_scope_unsupported`로 답합니다. 요청 논의는 연결된 메신저에서만 열리고, 다른 호스트의 요청, 초안, 알 수 없는 ID는 사용할 수 없는 것으로 거절됩니다 | `/api/chat/*`의 선택적 `request` 범위(호스트 웹 채팅과 함께 제거됨); 별도의 `/api/host/requests/{id}/messages` 경로 | 설계 2; [`remove-host-web-chat`](../../openspec/changes/archive/2026-11-23-remove-host-web-chat/proposal.md) | `lib/server/chat-routes.ts`의 `REQUEST_SCOPE_REFUSAL`; `lib/server/conversations.ts`의 `lockHostDiscussion` |
| 호스트 검토 허용 한도 | 호스트 검토 메시지는 설정과 같은 호스트별 허용 구간에 함께 집계됩니다 | 요청마다 별도의 구간 | 설계 2 | `lib/server/conversations.ts`의 `recordInput` |
| 호스트 모델 투영 | 요청자의 이름과 목적은 인용된 문자열로, 연락처 이메일은 `present`로, 시간은 호스트의 시간대로 모델에 전달됩니다 | 원본 값 | 설계 12 | `lib/server/host-review-tools.ts`의 `hostModelProjection` |
| 요청 화면 이동 | 메뉴에 **요청(Requests)**이 추가됩니다. `/app?view=requests`는 받은 요청함, `/app?request={requestId}`는 개별 요청이며 모두 같은 `/app` 페이지 안에 있습니다. 알 수 없거나 다른 호스트의 요청은 "That request is not available." 안내와 함께 받은 요청함으로 돌아갑니다 | 별도의 `/app/requests` 경로 | 설계 3; 페이지 목록 | `apps/web/app/_components/host-workspace.tsx`의 `HostWorkspace` |
| 요청 보기 | 요청 목록 안의 열려 있는 카드 하나이며, 채팅이나 요청자 대화로 가는 탭·경로는 없습니다(D6, 2026-11-04 개정; 채팅은 2026-11-23 제거, #326). 카드는 Request changes, 규칙 카드, Cancel / Change meeting을 유지합니다 | 탭 두 개, **Thyme과 비공개(Private with Thyme)**와 **{requester}와 공유(Shared with {requester})**(제거됨); 카드 옆의 비공개 논의(제거됨) | 설계 2; [`remove-host-web-chat`](../../openspec/changes/archive/2026-11-23-remove-host-web-chat/proposal.md) | `apps/web/app/_components/host/host-requests.tsx`의 `RequestPanel` |
| 열린 카드 순서 | 실행할 수 있는 카드는 하나만 보입니다. 대기 중이거나 확인 중인 제안이 먼저이고, 그다음 진행 중인 예약이나 재시도할 수 있는 실패, 그다음 보류가 있거나 해결되지 않은 이동이 있는 동안의 규칙 및 이동 검토, 마지막으로 제안서 검토입니다 | 모든 카드를 한꺼번에 보여주기 | 설계 3 | `apps/web/app/_components/host/host-request-cards.tsx`의 `nextHostStep` |
| 제안 편집기 | 시간은 호스트의 시간대로 입력하고, 길이는 15분에서 480분까지 5분 단위입니다. 존재하지 않는 현지 시간은 브라우저에서 거부하고, 두 번 나타나는 시간은 더 이른 시점을 씁니다 | 자유 입력 시간 | 설계 4 | `SuggestionEditor`; `lib/contracts/timezone.ts`의 `instantFromLocal`; `lib/server/shared-changes.ts`의 `sharedChangesSchema` |
| 정산 폴링 | 예약, 제안 확인, 평가가 대기 중인 동안 요청 화면은 3초마다 폴링합니다 | 푸시 업데이트 | 설계 3 | `host-requests.tsx`의 `SETTLING_POLL_MS` |
| 예약 중인 요청자 | 스레드의 상태 줄이 **예약 진행 중(Booking in progress)**과 **예약 상태 확인(Check booking status)**으로 바뀝니다. 예약이 끝난 요청의 링크에는 상태와 요청자의 시간대로 된 영수증만 보입니다 | 예약 뒤에도 대화를 열어 두기 | 설계 10 | `apps/web/app/_components/requester/cards.tsx`의 `AwaitingLine`; `apps/web/app/booking/[bookingId]/page.tsx`의 `Closed` |
| 이메일 회신 안내 | 확인 메일은 지원 주소 대신, 회신하면 상대 참석자에게 전달된다고 안내합니다. 지원 주소는 아직 정해지지 않았기 때문입니다 | 지원 주소 | 설계 9 | `lib/server/booking-emails.ts`의 `LABELS` |
| 호스트 안내문 언어 | 호스트의 확인 메일은 영어로, 호스트의 시간대로 보냅니다 | 요청자의 언어 | 설계 9 | `lib/server/booking-notices.ts`의 `enqueueConfirmations` |

### 운영 결정

| 결정 | 선택 | 대안 | 기록된 위치 | 바꾸는 방법 |
|---|---|---|---|---|
| 하나의 커밋으로 낸 B 레인 | B 레인 계획 항목 세 개를 하나의 커밋으로 냈습니다. 예약, 발송, 대조가 하나의 모듈이자 하나의 작업이기 때문이며, 이 커밋에는 평가 작업이 가져다 쓰는 A 레인의 공유 변경과 예외용 서버 모듈, 그리고 새 논의 키가 요구하는 호스트 논의의 요청 범위도 들어 있습니다 | 반쪽을 스텁으로 둔 커밋 세 개 | 이 기록; 커밋 메시지 | 이후 변경에서 필요하면 모듈을 나눔 |
| 하나의 커밋으로 낸 A 레인 카드 | 선택 카드와 전환, 제안서 카드와 제안 카드, 규칙 및 이동 검토를 함께 냈습니다. 하나의 화면, 하나의 카드 모듈, 하나의 브라우저 테스트를 공유하기 때문입니다 | 커밋 세 개 | 이 기록 | — |
| 이벤트 생성에 따른 참조 | OpenInstinct `agent/lib/google-workspace/calendar.ts` `0c2a7c6e`: 32자리 16진수 이벤트 ID, 참석자가 있을 때 `sendUpdates: "all"`, `409`는 `events.get`으로 다시 읽기 | Google이 지정하는 ID | 풀 리퀘스트 | — |
| 검토 우회 | PR #30은 2026-10-22에 사용자의 요청으로 CI가 통과한(7개 중 7개) 뒤 팀원 승인 없이 `--admin`으로 squash 병합했습니다 | 승인을 기다림 | squash 커밋 메시지 | 팀원이 나중에 [제안서](../../openspec/changes/archive/2026-11-24-host-review-and-booking/proposal.md#decisions)와 이 기록을 기준으로 검토 |
| 마이그레이션 경로 | `20261022021159_host_review_and_booking.sql`을 2026-10-22에 `anelszynxtvxoxqvzgqt`에 `supabase db push --linked`로 푸시했으며, 이것만 나열한 드라이 런 뒤 사용자의 요청으로 이를 필요로 하는 배포보다 먼저 실행했습니다. 이제 마이그레이션 22개가 적용되어 있습니다 | 시크릿이 아직 설정되지 않은 `Deploy shared Supabase` 워크플로 | [인수 기록](07_acceptance_record.md#phase-4--host-review-and-booking) | 이후 마이그레이션이 CI를 거치도록 워크플로의 저장소 시크릿을 설정 |
| 프로덕션 배포 | `708381cb`의 `origin/main` 깨끗한 체크아웃에서 `findmeatime-release`에 연결해 `npm ci`(`vercel.ts` 컴파일에는 `eve` 설치가 필요함) 뒤 `vercel deploy --prod` | Git 연동 배포(구성되지 않음) | 인수 기록 | 3단계와 같음 |
| 프로덕션 인수 확인 | 사용자가 로그인하고 주소를 알려 준 뒤, 사용자 본인의 호스트 계정과 게스트로서의 팀원 두 번째 주소를 사용해 내장 브라우저에서 실행했습니다 | 별도의 테스트 호스트 계정 | [인수 기록](07_acceptance_record.md#production-acceptance-check) | 전용 테스트 호스트가 생기면 그것을 사용 |

### 사용자 대기 항목

다음 단계는 되돌려도 취소할 수 없거나, 제공자 콘솔이 필요하거나, 팀 밖의 사람에게 발송되기 때문에 수행하지 않았습니다.

- **게스트 받은편지함:** `dodo4114@snu.ac.kr`에 도착한 게스트의 확인 사본과 Google의 초대는 세션이 읽을 수 없습니다; 호스트의 사본, 이벤트, Gmail의 `text/calendar` 첨부 파일은 2026-10-22에 확인했습니다([인수 기록](07_acceptance_record.md#production-acceptance-check)).
- **팀원 검토:** D1–D12와 구현 결정에 대한 검토, 이어서 변경의 `openspec archive`.

## 5단계 — `agent-access`

[제안서](../../openspec/changes/archive/2026-11-24-agent-access/proposal.md#decisions)가 D1–D16을 기록하고 [설계](../../openspec/changes/archive/2026-11-24-agent-access/design.md)가 그 근거를 기록합니다. 구현 세션이 2026-10-22에 모든 결정을 기록하고 변경 가능하게 유지하라는 사용자의 지시에 따라 이를 정했으며, 아직 팀원 검토를 받은 결정은 없습니다.

### 제품 결정

| # | 선택 | 대안 | 기록된 위치 | 바꾸는 방법 |
|---|---|---|---|---|
| D1 | 역할별 MCP 엔드포인트 하나가 두 프로토콜 세대를 모두 처리합니다: 요청별 메타데이터를 쓰는 `2026-07-28`, 그리고 상태 비저장 `initialize`를 통한 `2025-11-25`, `2025-06-18`, `2025-03-26`. JSON 응답과 도구만 지원합니다 | `2026-07-28`만; `2025-11-25`만 | 제안서; 설계 6; `agent-interfaces` 델타 | 제안서와 MCP 핸들러의 프로토콜 버전 |
| D2 | 클라이언트 ID 메타데이터 문서를 우선하고, 이를 쓰지 않는 클라이언트에는 동적 클라이언트 등록, 그리고 사전 등록된 `fmat-cli` | 동적 등록만; 메타데이터 문서만 | 제안서; 설계 3; `agent-client-authorization` 델타 "Bounded client registration" | 제안서, 인가 서버 메타데이터, 클라이언트 리졸버 |
| D3 | 스코프 `host:read`, `host:write`, `host:decide`, `request:read`, `request:write`, `request:decide`; 각 리소스는 자기 역할의 스코프만 받으며 동의 시 좁힐 수 있습니다 | 도구별 스코프 하나; 읽기-쓰기 스코프 하나 | 제안서; 설계 4; `agent-client-authorization` 델타 "Role-bound permission scopes" | 제안서, 델타, 계약의 스코프 표 |
| D4 | `cli/`의 `@findmeatime/cli`가 제공하는 CLI `fmat`, Node.js 20 이상, 의존성 없음; macOS Keychain과 Linux Secret Service; Windows는 파일 저장소만 지원하며 테스트하지 않음 | Go 또는 Rust 바이너리; 명령어 `findmeatime` | 제안서; 설계 9; CLI 방향 | 제안서와 `cli/` |
| D5 | 호스트는 `{origin}/mcp`, 요청자는 `{origin}/{handle}/mcp`를 쓰며, 토큰은 정확한 리소스에 바인딩됩니다 | 호스트 매개변수를 쓰는 단일 리소스 | 제안서; 설계 2 | 제안서, 라우트, 리소스 파서 |
| D6 | Ed25519 JWT 액세스 토큰 10분; 사용 시 회전하는 불투명 리프레시 토큰 30일; 코드 60초; 키 `AGENT_TOKEN_SIGNING_KEY` | 불투명 액세스 토큰; RS256 | 제안서; 설계 5 | 제안서와 토큰 모듈의 토큰 수명 |
| D7 | 동의 화면에서 시작한 로그인은 트랜잭션을 HTTP 전용 쿠키에 보관하며, 콜백은 살아 있는 트랜잭션일 때만 그곳으로 돌아가고 아니면 `/app`으로 갑니다 | `next` 쿼리 매개변수 | 제안서; 설계 7; `chat-workspaces` 델타 | 델타와 `google-sign-in.ts` |
| D8 | `/connect/authorize`는 프로토콜 라우트이고 페이지는 `/connect/consent`입니다 | 라우트 핸들러가 HTML을 렌더링하는 단일 URL | 제안서; 설계 7; 페이지 목록 | 제안서와 라우트 |
| D9 | 호스트의 승인과 거절에는 항상 `/app`에서의 호스트 클릭이 필요하며, 에이전트의 결정 도구는 검토 링크를 반환합니다. 2026-11-04에 [`agent-decisions-in-words`](#agent-decisions-in-words) D1–D2가 뒤집었습니다: 호스트의 에이전트가 호스트의 말에 따라 승인하고 거절합니다 | 클라이언트의 엘리싯테이션으로 승인 | 제안서; 설계 4; `agent-interfaces` 델타 | 제안서와 호스트 결정 도구 |
| D10 | `request:decide`를 가진 요청자의 에이전트는 동의와 철회를 할 수 있고, 호스트 승인을 기다리는 동의를 다시 열 수 있습니다(요청자 결정 결과 참고) | 동의는 요청자의 브라우저에서 | 제안서; 설계 4 | 제안서와 요청자 도구 |
| D11 | 종료된 요청의 허가는 종료 상태와 영수증만 읽을 수 있고, 예약 링크의 종료 후 접근 수명이 끝날 때까지 그 용도로만 갱신됩니다 | 주 명세대로 종료 시 모든 접근 거부 | 제안서; 설계 5; `agent-client-authorization` 델타 | 델타와 허가 검사 |
| D12 | 부트스트랩 허가는 24시간 유지됩니다. `create_request`는 요청 하나를 만들고 식별하며, 예약 링크를 이메일로 보내고, 같은 재시도 키에는 같은 요청을 반환하고 다른 키는 거부합니다. 생성은 동의한 브라우저의 출처 한도에 포함됩니다 | 동의 시점에 바인딩 | 제안서; 설계 8; `agent-client-authorization` 델타 "One future request grant" | 델타와 생성 모듈 |
| D13 | 요청자 동의 페이지는 기존 요청도 예약 링크로 연결하며, 같은 호스트만 허용합니다 | 예약 페이지의 연결 버튼 | 제안서; 설계 8 | 제안서와 동의 페이지 |
| D14 | 헤드리스 CLI 로그인은 코드를 `{origin}/connect/code`에 표시합니다 | 디바이스 인가 그랜트 | 제안서; 설계 9 | 제안서, 퍼스트파티 클라이언트, 페이지 |
| D15 | 리디렉션 URI: 스킴, 호스트, 경로, 쿼리가 정확히 일치; `https` 또는 루프백 `http`; 루프백 리디렉션은 `localhost`를 포함해 포트가 달라도 됩니다. 2026-10-29 개정: 처음 선택은 IP 리터럴 `127.0.0.1`과 `[::1]`만 포트를 바꿀 수 있게 하여, 클라이언트 ID 메타데이터 문서에 `http://localhost/callback`을 등록하고 그 주소의 빈 포트로 돌아오는 Claude Code를 거부했습니다 | 루프백에도 정확한 포트; IP 리터럴에만 포트 자유(처음 선택) | 제안서; 설계 3; `agent-client-authorization` 델타 | 제안서와 `lib/server/agent-clients.ts`의 `matchesRedirectUri` |
| D16 | 배포 후 프로덕션에서 클라이언트별 실행. 팀 호스트 계정과 팀 요청자 수신함을 쓰고, 각 클라이언트는 팀원 계정 아래 현재 버전으로 실행하며, 결과는 인수 기록에 남깁니다 | 스테이징 배포; SDK 픽스처 | 제안서; 설계 11 | 제안서와 클라이언트별 메모 |

### 구현 결정

| 결정 | 선택 | 대안 | 기록된 위치 | 바꾸는 방법 |
|---|---|---|---|---|
| 재전송 대응 | 재전송된 코드나 리프레시 토큰은 허가 전체를 철회하므로, 그 동의의 액세스 토큰은 리프레시 계열만이 아니라 다음 호출부터 모두 멈춥니다 | 계열만 철회, 이 경우 모든 액세스 토큰에 계열을 담아야 합니다 | `agent-grants.ts` | `lib/server/agent-grants.ts`의 `exchangeCode`와 `refreshTokens` |
| 리프레시 경계 | 계열의 30일은 코드 교환 시점에 시작해 움직이지 않습니다. 회전해도 만료가 유지되므로 호스트는 최소 한 달에 한 번 다시 연결합니다 | 회전마다 30일 슬라이딩 | `agent-grants.ts` | `lib/server/agent-grants.ts`의 `issueTokens`와 `REFRESH_DAYS` |
| 등록 인증 방식 | 등록은 요청된 `token_endpoint_auth_method`를 모두 받아들이고 RFC 7591이 허용하는 대로 `none`으로 답합니다. 클라이언트 시크릿은 없습니다 | 기밀 클라이언트 요청 거부 | `agent-clients.ts` | `lib/server/agent-clients.ts`의 `registerClient` |
| 리소스 오류 | 잘못되었거나 없는 리소스는 두 엔드포인트 모두 `invalid_target`(RFC 8707)으로 답합니다. 다만 다른 리소스에 바인딩된 코드는 `invalid_grant`로 답합니다 | `invalid_request` | `agent-authorize.ts`, `agent-oauth-routes.ts` | 해당 모듈 |
| 브라우저 바인딩 | 브라우저마다 무작위 논스 하나를 `/connect`의 HttpOnly 쿠키에 24시간 두고, 그 브라우저가 여는 모든 트랜잭션이 재사용합니다. 트랜잭션에는 그 해시를 저장합니다 | 트랜잭션별 쿠키 | `agent-authorize.ts` | 같은 파일의 `BINDING_COOKIE`와 `bindingCookie` |
| 로그인 복귀 쿠키 | `fmat_auth_return`을 `/auth`에 10분간 두며, 살아 있는 호스트 트랜잭션일 때만 설정하고 모든 콜백에서 지웁니다 | Supabase 리디렉션 URL로 트랜잭션 전달 | `google-sign-in.ts` | 같은 파일의 `RETURN_COOKIE` |
| 교차 출처 프로토콜 호출 | 디스커버리, 등록, 토큰, 철회는 쿠키를 읽지 않고 브라우저 기반 클라이언트가 호출하므로 `Access-Control-Allow-Origin: *`로 답합니다 | CORS 없음 | `agent-oauth-routes.ts` | 같은 파일의 `CORS` |
| 메타데이터 캐시 | 클라이언트 메타데이터 문서는 `max-age`만큼 캐시하며 최소 5분, 최대 24시간입니다. 클라이언트 ID당 시간당 최대 30번 가져옵니다 | 캐시 없음 | `agent-clients.ts` | 같은 파일의 `METADATA_LIMITS`와 `lib/server/agent-limits.ts`의 `AGENT_LIMITS` |
| 프로토콜 한도 | 등록은 출처당 시간당 60회, 하루 500회; 인가는 출처당 시간당 30회; 토큰은 제시된 코드 또는 갱신 토큰당 10회, 출처당 분당 600회; 도구 호출은 허가당 분당 120회. 2026-11-23 개정([#320](https://github.com/snuhcs-course/swpp-2026-project-team-01/issues/320)): 처음 선택한 출처당 시간당 등록 10회와 클라이언트당 분당 토큰 요청 60회는 claude.ai가 송신 주소와 메타데이터 문서 클라이언트 ID를 모든 사용자와 공유하므로 모든 Claude 사용자를 하나의 호출자로 셌습니다 | 무제한; 처음 선택; 자격 증명에서 조회한 허가당 토큰 요청(한도 확인 전 추가 읽기 필요); 클라이언트 ID당 더 큰 한도(공유 ID 아래의 잘못된 자격 증명이 여전히 모두를 잠글 수 있음) | 설계 12 | `lib/server/agent-limits.ts`의 `AGENT_LIMITS`, `registrationBounds`, `tokenBounds` |
| 동의 폼과 콘텐츠 보안 정책 | `/connect/consent`만 `form-action 'self' https: http:`를 허용합니다. Chrome이 `form-action`을 결정 뒤 에이전트 콜백으로 가는 리디렉션에도 적용하기 때문이며, 콜백 자체는 서버에서 검사합니다 | 콜백으로 가는 링크가 있는 페이지로 결정에 답하기 | `apps/web/next.config.ts` | 같은 파일의 `consentContentSecurityPolicy` |
| 동의 페이지 리퍼러 | `same-origin`입니다. `no-referrer`이면 Chrome이 폼 전송에 `Origin: null`을 보내 동일 출처 검사가 거부하기 때문입니다 | `no-referrer` | `apps/web/app/connect/consent/page.tsx` | 그 파일의 `metadata` |
| 스크립트 없는 동의 폼 | 허용과 거부는 `/connect/decision`으로 전송하는 일반 HTML 폼이므로 JavaScript 없이도 동의할 수 있습니다 | JSON 라우트를 호출하는 클라이언트 컴포넌트 | `apps/web/app/connect/consent/page.tsx` | 그 페이지와 `createDecisionHandler` |
| 정지된 호스트와 허가 | 정지된 호스트도 메뉴에서 자신의 에이전트를 조회하고 철회할 수 있습니다. 페이지 목록이 허가 철회를 계속 제공하기 때문이며, 그 에이전트의 호출은 이미 실패합니다 | 정지된 동안 연결된 에이전트 숨기기 | `agent-grant-routes.ts` | 같은 파일의 `hostAccountOf` |
| 도구 이름 | 제품 접두사 없는 평범한 동사(`list_requests`, `get_request`)입니다. 클라이언트가 이미 서버별로 도구를 구분하기 때문입니다 | `fmat_` 접두사 | `agent-host-tools.ts` | 도구 목록 |
| 명령 인자 | 카드 명령을 실행하는 도구는 `requestId`, `retryKey`, 선택 사항인 `expectedRevision`, 그리고 `input` 아래에 명령 자체의 인자를 받으며 `input`의 스키마는 그 명령의 스키마입니다 | 모든 명령의 필드를 도구에 평탄화 | `agent-host-tools.ts` | 같은 파일의 `requestCommandTool` |
| 실패 처리 | 명령 실패, 잘못된 인자, 닫힌 요청, 허가가 쓸 수 없는 도구는 `isError`와 `nextAction`이 있는 도구 결과입니다. 알 수 없는 도구와 잘못된 형식의 요청만 프로토콜 오류이며, 토큰에 없는 범위는 `insufficient_scope`와 함께 403으로 답합니다 | 모든 경우를 프로토콜 오류로 처리 | `agent-mcp.ts` | 같은 파일의 `callTool` |
| 지원하지 않는 핸드셰이크 버전 | 알 수 없는 버전의 `initialize`에는 `2025-11-25`로 답하고, 이후 호출에서 알 수 없는 `MCP-Protocol-Version`이 오면 지원 목록과 함께 `400`으로 답합니다 | 핸드셰이크 거부 | `agent-mcp.ts` | 같은 파일의 `createMcpHandler` |
| 서버 이름과 버전 | `find-me-a-time` 1.0.0, 제목은 "Find Me a Time"입니다 | 패키지 버전 | `agent-mcp.ts` | 같은 파일의 `SERVER_INFO` |
| CLI 프로토콜 | CLI는 자체 엔드포인트와만 통신하므로 MCP `2026-07-28`만 사용합니다 | 서버처럼 두 세대 모두 지원 | `cli/src/mcp.ts` | 같은 파일의 `PROTOCOL_VERSION` |
| CLI 도구 탐색 | `fmat call`은 먼저 `tools/list`를 읽으므로, 알 수 없거나 허가되지 않은 도구는 호출 전에 사용법 오류가 되며, 재시도 키는 스키마가 받는 도구에만 붙입니다 | 무조건 호출 | `cli/src/app.ts` | 같은 파일의 `main` |
| CLI 키체인 쓰기 | 자격 증명은 `security -i`의 표준 입력으로 16진수 인코딩해 macOS 키체인에 저장하므로 프로세스 목록에 나타나지 않습니다 | 값을 argv에 넣는 `security add-generic-password -w` | `cli/src/store.ts` | 같은 파일의 `writeSaved` |
| CLI 갱신 | 만료 30초 이내의 토큰은 먼저 갱신하며, 갱신이 거부되거나 응답이 없으면 저장된 연결을 지우고 종료 코드 3으로 끝냅니다 | 갱신 재시도. 이미 쓴 토큰을 다시 보내 허가를 철회시키게 됩니다 | `cli/src/app.ts`, `cli/src/oauth.ts` | 해당 파일의 `fresh`와 `refresh` |
| CLI 출처 | `https` 출처, 또는 로컬 실행용으로 `localhost`, `127.0.0.1`, `[::1]`의 `http` | 모든 출처 | `cli/src/app.ts` | 같은 파일의 `originOf` |
| CLI 빌드 | `npm run build:cli`는 `tsgo`로 `cli/src`를 `cli/dist`로 컴파일하고, `npm run fmat -- <command>`는 체크아웃에서 `tsx`로 실행합니다 | 번들러 | `package.json`, `cli/package.json` | 해당 파일 |
| 생성 재시도 식별 | 요청을 만든 재시도 키로 `create_request`를 부르면 다른 인자와 무관하게 그 요청을 돌려주고, 다른 키는 이미 만들어졌다며 거절합니다. 더 이상 목록에 나오지 않더라도 바인딩된 부트스트랩 허가로 호출할 수 있습니다 | 명령 파이프라인처럼 생성 입력을 해시 | `agent-requests.ts`, `agent-mcp.ts` | 해당 파일의 `createRequestForGrant`와 `callable` |
| 생성 전 요청자 도구 | 바인딩되지 않은 부트스트랩 허가는 범위가 허용하는 모든 요청자 도구를 목록에 보여 주며, 생성으로 바인딩되기 전까지는 `get_host`와 `create_request`만 실행됩니다. 나머지 도구는 "Create the request first with create_request."라고 답합니다. Claude 같은 클라이언트는 대화마다 `tools/list`를 한 번만 불러오고, 이 상태 없는 서버는 `notifications/tools/list_changed`를 보낼 수 없습니다 (#323) | 생성 전까지 부트스트랩 도구만 목록에 표시; 알림 스트림과 함께 `listChanged: true` | `agent-mcp.ts` | 해당 파일의 `visibleTools`와 `callable` |
| 생성 트랜잭션 | 생성은 `runCommand`를 거치지 않고 허가의 행 잠금 아래 자체 트랜잭션에서 실행됩니다. 행위자(바인딩된 요청)가 그 트랜잭션에서 만들어지기 전에는 존재하지 않기 때문이며, `insertDraftRequest`, `identifyDraft`와 세부 정보 명령을 재사용합니다 | 바인딩되지 않은 허가를 위한 새 행위자 종류 | `agent-requests.ts` | 해당 모듈 |
| 생성 시 세부 정보 | 에이전트가 준 세부 정보는 같은 트랜잭션에서 세부 정보 카드의 검증으로 적용되며, 거절되면 아무것도 만들지 않습니다 | 먼저 만들고 세부 정보를 따로 적용 | `agent-requests.ts` | 같은 파일의 `createRequestForGrant` |
| 요청자 투영 | 스레드, 대화 상태, 캘린더 연결, 링크를 뺀 예약 페이지의 뷰이며, 호스트 표시 이름은 따옴표로 묶은 데이터로 인코딩합니다 | eve 요청자 도구의 최소화된 뷰 | `agent-requester-tools.ts` | 같은 파일의 `agentRequesterProjection` |
| 시간 찾기 | `find_times`는 평가를 최대 15초 기다린 뒤 보류 상태로 돌려주며, 끝나면 `get_request`가 보여 줍니다 | eve 도구의 20초 | `agent-requester-tools.ts` | 같은 파일의 `FIND_TIMES_WAIT_MS` |
| 요청자 결정 결과 | (2026-11-23.) `change_agreement`는 예약 페이지의 **Change** 명령(`request:decide`)으로 승인 대기 중인 동의를 다시 엽니다. 요청이 승인을 기다리는 동안 거부된 `update_request_details`, `find_times`, `choose_time`은 이를 다음 단계로 안내합니다. `choose_time`과 `agree_to_proposal`은 모든 결과에 `next` 문장을 돌려주며, 기록된 동의만 호스트가 승인해야 한다고 말합니다 (#331, #381) | 게스트에게 예약 페이지의 **Change**를 안내함. 동의 이후에만 `next` 문장을 돌려줌 | [`requester-mcp-agreement`](../../openspec/changes/archive/2026-11-23-requester-mcp-agreement/proposal.md) | `agent-requester-tools.ts` |
| 요청자 에이전트 목록 | 예약 페이지의 스레드 메뉴에 `/app`과 같은 대화상자인 **Connected agents**가 추가되며, 철회는 `agent.revoke_grant`를 거칩니다 | 별도 페이지 | `guest-workspace.tsx` | 같은 파일의 `ThreadMenu` |
| 진입 문서 | 지침 버전 3은 각 역할의 MCP 엔드포인트와 권한, 동의 단계, 요청자의 번호 매긴 단계, 게시되지 않은 CLI를 명시하고 웹 이어가기를 유지하며, HTML 에이전트 섹션은 같은 내용을 한 문장으로 말합니다 | 클라이언트가 통과할 때까지 버전 2의 "아직 사용할 수 없음" 유지 | `entry-documents.ts`, `apps/web/app/page.tsx`, `apps/web/app/[handle]/page.tsx` | `hostEntryDocument`와 `requesterEntryDocument` |
| 클라이언트별 메모 | 새 기술 문서 `09_agent_clients.md`는 각 클라이언트가 시도할 연결 경로와 역할별 결과를 담으며, 기록되기 전까지는 "아직 실행되지 않음"입니다 | 인수 기록의 행만 사용 | `09_agent_clients.md` | 해당 문서 |

### 운영 결정

| 결정 | 선택 | 대안 | 기록된 위치 | 바꾸는 방법 |
|---|---|---|---|---|
| 로컬 합류 | 합류는 한 요청에서 요청자에는 스크립트된 MCP 클라이언트를, 호스트에는 CLI를 써서 호스트의 직접 승인과 Google 대역을 상대로 한 예약 작업까지 로컬에서 실행했으며, 명명된 클라이언트는 실행되지 않았습니다 | 합류 증거 전에 명명된 클라이언트를 기다림 | `tests/integration/agent-join.test.ts`; [인수 기록](07_acceptance_record.md#phase-5--agent-access) | 명명된 클라이언트별 실행을 [개인 에이전트 클라이언트](09_agent_clients.md)에 기록 |
| 공유 로컬 스택 | 모든 워크트리가 하나의 로컬 Supabase 스택을 공유하므로, 이 브랜치의 `supabase db reset --local`이 다른 브랜치들이 다시 리셋하기 전까지 그 테이블을 대체했습니다; 병렬 7단계 세션을 위해 적어 둠 | 워크트리마다 별도 스택 | 세션 노트 | 로컬에서 `supabase/config.toml`의 `project_id`를 워크트리마다 따로 지정 |
| 브라우저 테스트 대기 | agent-connect 여정은 에이전트의 리디렉션과 Connected agents 목록을 최대 20초 기다립니다. `next dev`가 그 라우트를 처음 쓸 때 컴파일하고 공유 기기의 부하 평균이 68 가까이였기 때문입니다 | 기본 5초 | `tests/e2e/agent-connect.test.ts` | 해당 기대식 |

### 사용자 대기 항목

다음 단계는 되돌려도 취소할 수 없거나, 제공자 콘솔이나 개인 계정이 필요하거나, 무언가를 게시하기 때문에 수행하지 않았습니다.

- **공유 프로젝트 마이그레이션:** `20261022132708_agent_access.sql`은 `anelszynxtvxoxqvzgqt`에 없습니다. 4단계를 포함한 이전 22개 마이그레이션은 그곳에 적용되어 있으므로(4단계 운영 결정), 대기 중인 것은 이것 하나뿐입니다. 드라이런을 보여 준 뒤, 그것이 필요한 배포보다 먼저 사용자의 승인을 받아 배포 워크플로나 `supabase db push --linked`로 적용해야 합니다.
- **서명 키:** Production용 `AGENT_TOKEN_SIGNING_KEY`와 Preview용 하나를 따로 생성해 Vercel 프로젝트 `findmeatime-release`에 설정합니다. 그때까지 토큰 엔드포인트는 구성 사용 불가를 보고합니다.
- **프로덕션 배포:** 병합된 뒤 이 브랜치의 배포, 마이그레이션 다음에.
- **CLI 게시:** `@findmeatime/cli`를 npm에 게시하며, 패키지 스코프도 필요합니다.
- **명명된 클라이언트 실행:** Dots, Muse, Instinct, ChatGPT, Codex, Claude, Claude Code를 각각 두 역할로, 프로덕션에서 팀원 본인의 계정으로 실행하고 [개인 에이전트 클라이언트](09_agent_clients.md)와 인수 기록(AC-14, AC-15, AC-19 ~ AC-25)에 기록합니다. 해결되지 않은 클라이언트는 릴리스 차단 요인입니다.
- **병합:** 풀 리퀘스트에는 팀원의 승인이 필요하며, 관리자 우회는 사용하지 않았습니다.
- **팀원 검토:** D1–D16과 구현 결정에 대한 검토, 이어서 변경의 `openspec archive`.

## 6단계 — `host-imessage-channel`

[제안서](../../openspec/changes/archive/2026-11-24-host-imessage-channel/proposal.md#decisions)가 D1–D19를 기록합니다. 계획은 어댑터와 발신자 형식, 회선 프로비저닝과 신규 대화 허용량, 코드 만료와 재전송 한도, 딥링크 형식을 이 단계에 배정했습니다. 사용자가 2026-10-23에 D3과 D4를 정했고, 나머지는 구현을 맡은 세션이 사용자의 지시(모든 결정을 기록하고 바꿀 수 있게 유지)에 따라 2026-10-23에 정했으며, 아직 팀원 검토를 받은 결정은 없습니다.

**팀원의 초안 PR #23은 채택하지 않았습니다.** PR #23(enu3379, `docs/host-imessage-linking`)은 호스트가 `/app`에서 번호를 입력하면 Thyme이 먼저 문자를 보내고, 두 자리 숫자 답장이 일치하면 번호를 연결합니다. 그러면 Thyme의 첫 메시지가 요청하지 않은 것이 되어 수신자에게는 스팸 배너로 보이고 회선의 일일 신규 대화 한도를 하나 소모하는데, PRD의 수신 우선 연결 코드는 바로 이를 피하기 위한 것이며 사용자는 2026-10-23에 PRD의 설계를 유지하기로 했습니다. 세 부분은 재사용하며 풀 리퀘스트에서 출처를 밝힙니다: Photon 웹훅 서명 검증(원본 본문에 대한 `v0:` HMAC, 5분 허용 구간, 웹훅 ID 확인), `2xx` 이전에 저장하고 처리 뒤 텍스트를 지우는 내구성 있는 수신 이벤트, 간격을 둔 발송 한도. 이 PR의 마이그레이션 타임스탬프는 이미 공유 프로젝트에 적용된 마이그레이션보다 앞서므로 스키마 파일은 하나도 복사하지 않았습니다. PR 자체는 건드리지 않았습니다.

**PR #23의 화면은 유지합니다(D15–D18).** 2026-10-23에 사용자는 연결 흐름이 이 단계의 호스트 발신 코드 위에서 자신의 프론트엔드 화면(PR #23의 번호 확인과 `feat/web-language-switch`의 랜딩 재설계)을 따르도록 결정했습니다. 번호 입력란은 로그인 직후의 전체 화면 "Thyme에게 메시지 하나 보내기" 단계가 되고, 랜딩의 iMessage 먼저 시작은 로그인 전에 메시지를 보내며, 화면은 재설계의 잉크 디자인을 영어와 한국어로 유지합니다. 서버 동작은 이 단계를, 화면 동작은 재설계를 따릅니다. 2026-10-20 스파이크에서 Photon의 공유 회선이 먼저 메시지를 보낸 적 없는 번호로의 첫 메시지를 거부함을 확인했으므로, 서비스는 먼저 문자를 보내지 않으며 대체 경로도 제공하지 않습니다. 이어서 사용자는 두 시작 모두 iMessage 대화로 끝나 그곳에서 Google 로그인과 캘린더를 포함한 설정을 이어가도록 요청했습니다(D19). 웹의 확인은 유지되고, 메시지 발송은 프로덕션에서만 허용됩니다.

### 제품 결정

| # | 선택 | 대안 | 기록된 위치 | 바꾸는 방법 |
|---|---|---|---|---|
| D1 | 애플리케이션이 소유하는 어댑터: `agent/channels/photon.ts`는 `200` 이전에 수신 기록과 작업을 저장하는 서명된 수신기만 호스팅하고, 애플리케이션이 발신자를 호스트가 선택한 논의로 매핑하며, 발신 텍스트는 하나의 전송 모듈(프로덕션은 Spectrum SDK, 그 밖에는 루프백 대역)과 발신함을 거칩니다 | eve의 네이티브 `photonIMessageChannel`: 아무것도 저장하지 않고 프로세스 내 디스패치 뒤에 확인 응답하며, iMessage 스레드마다 세션 색인 밖의 eve 세션 하나를 두고, 접수 한도 아래에서 메시지를 보류할 수 없고, 발신함이나 불확실 발송 기록이 없음 | 제안서; 설계 1; 에이전트 구성; 제공자 설정 | 제안서와 설계 1, 이어서 `agent/channels/photon.ts`와 `lib/server/photon.ts` |
| D2 | 발신자는 Photon의 `message.sender.id`입니다: E.164(`+15551234567`) 또는 소문자로 바꾼 Apple ID 이메일이며, 키 해시로 저장하고 봉인하고, `space.type = "dm"`만 인정하고 iMessage 이벤트만 인정하며(2026-11-02 추가, 이슈 #62: 같은 Photon 프로젝트의 WhatsApp Business도 같은 웹훅에 도착함), 텍스트나 스페이스 ID에서 파싱하지 않습니다 | 스페이스 ID로 매칭; 채팅 GUID에서 번호 파싱; 발신자 형식만 믿고 다른 플랫폼을 걸러내기 | 제안서; 설계 1; 제공자 설정 | `lib/server/photon-receiver.ts`의 `normalizeSender`와 `inboundMessage` |
| D3 | (사용자, 2026-10-23.) PRD의 범위: 호스트가 보내는 일회용 코드이므로 Thyme의 첫 메시지는 답장이며, 인증된 브라우저에서 발신자의 **확인 및 연결(Confirm and link)**을 거친 뒤에만 바인딩되고, 대체 경로는 **코드를 대신 보내 주세요(Send me a code instead)**이며, 호스트 계정을 만들거나 들어가는 유일한 방법은 계속 Google입니다 | PR #23의 발신 우선 문자 및 답장 확인; 전화번호 계정; iMessage 우선 계정 생성 | PRD 10절; 제안서; 설계 4 | PRD 먼저, 이어서 제안서 |
| D4 | (사용자, 2026-10-23.) **iMessage 연결(Connect iMessage)**은 코드를 받아 곧바로 메시지 앱을 엽니다: iOS와 iPadOS는 `sms:<number>&body=<text>`, Android는 `sms:<number>?body=<text>`이고 텍스트는 퍼센트 인코딩하며, 데스크톱과 그 밖의 브라우저는 번호, 코드, **복사(Copy)**, iOS 딥링크의 QR 코드가 있는 인라인 카드를 받고, 메시지 앱을 여는 것은 연결로 간주되지 않습니다 | 펼친 카드의 두 번째 탭으로서의 **메시지 앱 열기(Open Messages)**(이전 문서); `SMSTO:` QR 페이로드 | PRD 10절; 페이지 목록; 인터페이스; 호스트 온보딩 H11; 프론트엔드 아키텍처; 제공자 설정; 설계 5 | `lib/contracts/imessage.ts`의 `deepLinkFor`와 `messagesPlatform` |
| D5 | 연결 코드는 `FMAT-`에 크록포드 base32 문자 열 개(이미 모든 곳에서 마스킹되는 이메일 계열)를 붙인 형태이며, 메시지는 `Link my Find Me a Time account: FMAT-…`이고, 15분간 유효하며, 해시하고 봉인하며, 호스트당 시간당 최대 5개이고, 도착 뒤 확인까지 15분입니다 | 짧은 숫자 코드(유효 기간 안에 추측 가능); 별도의 마스킹이 필요한 코드 계열 | 제안서; 설계 4 | `lib/server/imessage-links.ts`의 `IMESSAGE_LINK_LIMITS` |
| D6 | 대체 경로: 6자리, 10분간 유효, 시도당 3회 발송에 60초 간격, 호스트당 24시간에 5회 발송, 잘못 입력 5회면 무효, 회선당 24시간에 대체 경로 발송 최대 20회(`PHOTON_FALLBACK_DAILY_LIMIT`) | 회선 전체 한도 없음(Photon은 회선당 일일 신규 대화를 제한하며 수치는 공개되지 않음) | 제안서; 설계 6 | `lib/server/imessage-links.ts`의 `IMESSAGE_FALLBACK_LIMITS`; 환경 변수 |
| D7 | 하나의 Photon 프로젝트에 회선 하나(`PHOTON_LINE_NUMBER`)와 수신기가 ID와 서명 비밀을 확인하는 웹훅 하나(`PHOTON_WEBHOOK_ID`, `PHOTON_WEBHOOK_SECRET`) | AgentMail처럼 지문이 있는 운영자 등록 수신기(웹훅 하나에 비해 움직이는 부분이 많음) | 제안서; 설계 2; 제공자 설정 | `lib/server/photon-receiver.ts`의 `photonReceiverConfig` |
| D8 | 메시지 전체가 명령이며 대소문자를 구분하지 않습니다: `help`, `requests`, `request <ref>`, `setup`, `review`, `changes`, `share <ref>`, `dismiss <ref>`, `approve <ref>`, `decline <ref>`, `confirm <ref>`; 참조는 요청 ID의 크록포드 문자 여섯 개, `<request>-<version>`, `<request>-S<n>`, 설정 제안 해시의 여덟 문자이며, 결정은 재시도 키 `imessage:{receiptId}`로 명령 파이프라인을 통해 실행됩니다 | 자연어 승인; 버튼(iMessage에는 신뢰할 만한 버튼이 없음) | 제안서; 설계 8; 에이전트 구성 | `lib/server/imessage-commands.ts`의 `parseCommand`와 참조 도우미 |
| D9 | 발신 메시지마다 고정되고 봉인된 발신함 행 하나를 `imessage_send`가 보내며, 시작되었지만 응답을 잃은 발송은 `uncertain`이 되어 다시 보내지 않고, 발송 전 거부는 최대 5회 재시도하며, 호스트 전용 행은 연결 해제 뒤 억제됩니다 | 불확실 발송 재시도(Photon은 확인 가능한 멱등성 키를 주지 않으므로 호스트가 중복을 받을 수 있음) | 제안서; 설계 3 | `lib/server/imessage-outbox.ts` |
| D10 | 연동되지 않은 직접 발신자에게는 24시간에 한 번 `/app`을 안내하는 고정 회신 하나를 보내고, 그룹 대화, 에코, 리액션에는 아무것도 보내지 않습니다 | 침묵(iMessage 우선 소개에는 안내가 없음); 모든 메시지에 회신 | 제안서; 설계 7 | `lib/server/imessage-receipts.ts`의 `UNLINKED_REPLY_HOURS` |
| D11 | 전달된 텍스트는 공유 논의에 `[iMessage] …`로 저장하고, 호스트 지시 조각이 iMessage에는 카드가 없음을 알리고 결정에 쓸 명령을 명시합니다 | 별도의 iMessage 논의; 표시 없음 | 제안서; 설계 9; 에이전트 구성 | `lib/server/imessage-receipts.ts`의 `IMESSAGE_PREFIX`; `agent/instructions/host-imessage.ts` |
| D12 | 새 요청, 승인 대기 중인 제안(정확한 명령 포함), 확정된 예약, 확정되지 않은 예약, 아직 보류 중인 예약(2026-11-23부터 더 이상 보내지 않음, #173: 확정 또는 실패 안내가 뒤따름)에 대한 호스트 요약을 이벤트당 `imessage_notice` 작업 하나로 도메인 트랜잭션에 기록하고, 작업이 이벤트의 레코드로부터 고정합니다 | 모든 상태 변경에 대한 요약. 도메인 트랜잭션에서 아웃박스 행을 봉인하는 방식(모든 명령에 토큰 키가 필요해짐) | 제안서; 설계 10 | `lib/server/imessage-notices.ts`의 `enqueueHostNotice`; `lib/server/imessage-notice-job.ts` |
| D13 | **연락처에 추가(Add to contacts)**는 네이티브 연락처 카드 공유 하나를 큐에 넣고, 상태는 큐에 있음, 수락됨, 실패, 불확실이며 "저장됨"은 절대 아니고, 불확실한 동안에는 재전송하지 않습니다 | 연동 시 카드를 자동으로 공유 | 제안서; 설계 11 | `lib/server/imessage-links.ts`의 `imessage.contact_card.share` |
| D14 | 수신 텍스트는 처리 시 지우고 수신 기록은 30일 뒤 삭제하며, 발신함 텍스트는 최종 상태에서 지우고, 연결 시도와 종료된 바인딩은 종료 30일 뒤 삭제합니다 | 진단용으로 수신 텍스트 보관 | 제안서; 설계 13 | `app.cleanup_imessage_records`와 새 마이그레이션 |
| D15 | (사용자, 2026-10-23.) `/?flow=imessage`는 로그인 전에 iMessage로 시작합니다. 호스트가 없는 코드 시도를 HttpOnly 쿠키(`fmat_imessage_start`, 30분)로 브라우저가 소유하며, 그 비밀값은 키 해시로만 저장합니다. 출처 주소당 시간당 5회, 서비스 전체 시간당 100회로 제한합니다. Google 콜백은 열린 시도를 로그인한 활성 호스트에게 넘기고, `/app`의 **확인 및 연결(Confirm and link)**이 바인딩합니다 | 로그인 후에만 연결 시작; 브라우저 확인 없이 도착 시 바인딩 | 제안서; 설계 14 | `lib/server/imessage-start.ts`; `IMESSAGE_START_LIMITS`; Google 콜백의 `claimStartedLink` |
| D16 | (사용자, 2026-10-23.) 로그인 직후 `/app`은 연결하지 않았고 준비되지 않았으며 **여기서 웹 채팅으로 설정하기**를 고르지 않은 호스트, 또는 열린 시도가 있는 호스트에게 전체 화면 연결 단계(PR #23의 번호 확인, 이제 "Thyme에게 메시지 하나 보내기")를 보여 줍니다. 카드는 메뉴에 남습니다. **대신 코드 받기**는 제공하지 않습니다. 2026-10-20 스파이크에서 Photon 공유 회선이 번호로의 첫 메시지 세 건을 모두 거부했습니다(`Target not allowed for this project`) | 설정 후 채팅 안의 카드만(#35); UI에 대체 경로 유지 | 제안서; 설계 14 | `apps/web/app/_components/ink/link-step.tsx`; 카드의 `none` 상태 |
| D17 | 터치 포인트가 없는 Macintosh 사용자 에이전트는 `mac`입니다. 연결 화면은 QR 코드와 **복사** 옆에 **이 Mac의 메시지 앱 열기**(iOS 딥링크 형식)를 제공하고, #35 카드는 그곳에서도 QR 코드를 유지합니다. Mac에서 미리 채운 본문은 2026-10-23에 사용자의 Mac에서 검증되었습니다 | Mac을 다른 데스크톱과 같이 취급 | 제안서; 설계 14 | `lib/contracts/imessage.ts`의 `messagesPlatform`과 `deepLinkFor` |
| D18 | (사용자, 2026-10-23.) 랜딩(두 시작 모두)과 연결 단계는 `.ink` 범위로 묶인 랜딩 재설계의 잉크 팔레트, Big Shoulders, Geist를 `lang` 쿠키에 따른 영어와 한국어로 사용합니다. 캘린더 체크박스를 해제하면 신원만으로 로그인합니다(`/auth/sign-in?calendar=0`). 에이전트 프롬프트가 보이는 에이전트 섹션이며 `/SKILL.md`로 연결됩니다. 앱의 나머지는 옮겨질 때까지 Thyme 테마를 유지하며, 2026-10-29 사용자가 잉크를 앱 전체에 대한 DESIGN.md의 방향으로 정했습니다 | 이 화면들에 Thyme 테마; 앱 전체에 잉크 디자인 | 제안서; 설계 14; DESIGN.md | `apps/web/app/_components/ink/`; `createGoogleSignInHandler` |
| D19 | (사용자, 2026-10-23.) iMessage 시작에서 온 코드에 대한 Thyme의 답장에는 `/imessage/continue?token={attempt}.{HMAC}`이 담기며, 시도가 확인을 기다리는 동안 어느 브라우저에서든 쓸 수 있습니다. 이 링크는 캘린더를 포함한 Google 로그인을 시작하고, 콜백은 다른 호스트가 쥐고 있지 않으면 그 시도를 해당 호스트에게 넘기며 확인 기한을 다시 시작합니다. **확인 및 연결**은 준비 상태와 캘린더에 따라 환영 메시지를 보냅니다. 준비된 호스트에게는 PR35의 문구를, 그렇지 않으면 캘린더 링크 `/auth/sign-in?consent=calendar&return=imessage` 또는 "How long should a typical meeting be?"를 보냅니다. 그 링크로 로그인하면 사용된 코드로 키를 매긴 "back from Google" 메시지가 하나 대기열에 들어갑니다. 2026-10-23의 기기 확인은 저장소 밖의 로컬 우회를 사용했습니다 | 메시지 게이트에서 지정한 수신자 한 명에 한해 로컬 실행의 Spectrum을 허용; 모든 호스트에게 같은 환영 메시지 | 제안서; 설계 17 | `lib/server/imessage-continuation.ts`; `claimContinuedLink`; `lib/server/imessage-links.ts`의 `linkedText`와 `resumeImessageOnboarding` |
| D20 | (사용자, 2026-11-04, 이슈 #84, #80의 검토에서.) 연동된 호스트의 iMessage 문자는 채널이 처리한 뒤 최선 노력 방식의 발신함 `signal` 하나로 읽음 표시되며, 입력 중 표시는 그 문자가 턴을 시작한 경우에만 보냅니다. 수락됨 외의 모든 응답은 최종이며 재시도하지 않고, 전달 문제로 보지 않으며, 게스트 라우팅과 카드의 상태에서도 무시합니다 | 모든 메시지에 입력 중 표시(명령의 즉시 답장 뒤에 따라붙어 멈춰 있을 수 있음); 웹훅 수신기에서 읽음 표시; 발신함과 별도로 둔 신호 | 제안서; 설계 18; `host-imessage-channel` 델타 | `lib/server/imessage-receipts.ts`의 `processReceipt`와 `recordSignal`; `lib/server/photon.ts`와 `lib/server/imessage-outbox.ts`의 `signal` 분기 |
| D21 | (사용자, 2026-11-04, 이슈 #84.) 영어 또는 한국어로 감사 인사만 담은 메시지에는 ❤️ 탭백을 보내고 턴을 시작하지 않으며, "ok", "yes", 👍는 여전히 대화에 전달됩니다 | 에이전트 도구를 통한 모델 선택 탭백(나중에); 승인으로서의 탭백 | 제안서; 설계 18 | `lib/server/imessage-receipts.ts`의 `isOnlyThanks`와 `THANKS_TAPBACK` |
| D22 | (사용자, 2026-11-04, 이슈 #84.) **확인 및 연결**은 iMessage에서 연락처 카드를 대기열에 넣고, 발신함의 새 `delaySeconds`로 환영 메시지 뒤에 15초 보류합니다. **연락처에 추가**는 그대로 유지합니다 | 요청이 있을 때만 카드 전송(처음 결정된 D13) | 제안서; 설계 18과 11 | `lib/server/imessage-links.ts`의 `bind`와 `CARD_AFTER_WELCOME_SECONDS` |
| D23 | (팀, 2026-11-04, 이슈 #88.) 연결된 호스트는 iMessage나 WhatsApp에서 자기 말로 현재 합의된 제안을 승인할 수 있습니다. 어시스턴트의 `approve_proposal` 도구는 해당 턴이 `[iMessage] ` 또는 `[WhatsApp] `가 붙은 메시지에 답하는 중일 때만, 그 도구가 지목한 현재 버전에 한해, 버튼과 같은 `approveCommand`로 승인합니다. 승인 대기 요약은 해당 요청을 선택하고 말로 하는 승인을 안내하며, 거절, 공유, 확인은 정확한 명령으로 남습니다 | 승인 전 다시 읽어 주는 확인; 고정된 긍정 단어; 정확한 명령만 유지(이전 규칙) | 제안서; 설계 19; `host-imessage-channel` 델타; PRD FR-27, AC-17, 10절 | `lib/server/host-review-tools.ts`의 `approveProposalForTool`; `agent/tools/request.ts`의 도구; `agent/instructions/host-imessage.ts`; `requestSummary`와 알림 작업 |
| D24 | (사용자, 2026-11-04, 이슈 #118.) 연결 카드는 발신자를 전체로 보여 줍니다: 전체 번호, 플러스 기호가 붙은 WhatsApp 연락처 ID, 또는 전체 Apple ID 이메일을 **확인 및 연결(Confirm and link)** 전과 연결된 카드에서, 호스트의 카드, iMessage 시작 페이지, 대체 번호, 게스트의 예약 페이지 카드에 보여 줍니다. 게스트 카드는 예약 링크로 열리므로, 링크를 전달받은 사람은 이제 게스트의 전체 번호를 보게 됩니다 | 처음 결정한 대로 마지막 네 자리(`•••• 2625`) 또는 마스킹된 이메일(D2와 카드 상태 결정) | 제안서 D2; 설계 3과 4; PRD와 UX 문서 | `lib/contracts/imessage.ts`의 `displaySender` |

### 구현 결정

| Spectrum SDK 패키지 | `@spectrum-ts/core`와 `@spectrum-ts/imessage` 12.14.0을 정확한 버전으로 고정하고, `lib/server/photon.ts`에서만 동적 import로 불러오며, SDK가 Photon에 OpenTelemetry 데이터를 보내지 않도록 `telemetry: false`로 둡니다; 두 패키지가 `^5 \|\| ^6` peer를 선언하므로 패키지 단위 `overrides` 항목으로 TypeScript 7을 받아들이게 합니다. `npm audit`은 이들의 `@photon-ai/otel` OpenTelemetry 체인에서 중간 등급 권고를 보고하지만, telemetry를 끄면 그 체인은 쓰이지 않습니다 | `spectrum-ts` 메타 패키지(Slack, Telegram, WhatsApp 제공자도 포함); eve에 번들된 사본(export되지 않음); 전체 트리에 `--legacy-peer-deps` | `package.json`; 설계 1 | `lib/server/photon.ts`의 `spectrumTransport`; `overrides` 항목 |
| 불확실한 전송 | 이후 시도에서 `dispatching` 상태로 발견된 행, 또는 응답이 유실되었거나 20초 후 시간 초과된 전송은 즉시 `uncertain`이 되며 다시 보내지 않습니다; `unavailable`(연결 거부, 클라이언트 없음)만 행을 `queued`로 되돌립니다 | 23시간 동안 같은 키로 재전송하는 7단계 방식, 이는 제공자의 멱등성 키가 필요합니다 | 설계 3 | `lib/server/imessage-outbox.ts`의 `createImessageSendHandler` |
| 전송 작업 배치와 시도 횟수 | 워커 배치당 전송 네 건; 메시지는 5회, 턴 답장은 8회(약 40분) 시도하며, 턴 답장의 텍스트는 아무것도 잠그기 전에 세션의 기록된 이벤트에서 읽습니다 | 기본 배치 | `lib/server/job-handlers.ts`; `lib/server/imessage-outbox.ts` | `JOB_BATCH_LIMITS`; `SEND_ATTEMPTS`와 `TURN_REPLY_ATTEMPTS` |
| 결정 | 선택 | 대안 | 기록된 위치 | 바꾸는 방법 |
|---|---|---|---|---|
| 카드 상태 순서 | 진행 중인 연결 시도(대기 중인 코드, 수신한 발신자 또는 대체 코드)가 활성 연결보다 먼저 표시되므로, 시도를 마치면 연결이 새 발신자로 옮겨 갑니다; 상태에는 대체 코드가 담기지 않으며, 발신자는 D24(#118)까지 마지막 네 자리 또는 이메일의 첫 글자와 도메인으로 가려졌으나 이제 전체로 표시됩니다 | 연결된 동안 시도를 숨김 | 설계 4 | `lib/server/imessage-links.ts`의 `readImessageStatus` |
| 잘못된 대체 코드 입력 | 틀린 코드는 오류가 아니라 결과(`wrong`과 남은 시도 횟수)로 응답하므로, 횟수가 명령의 트랜잭션에 저장됩니다; 다섯 번째 입력은 코드의 해시를 지웁니다 | 오류로 거절, 이 경우 횟수가 롤백됨 | 설계 6 | `lib/server/imessage-links.ts`의 `verifyImessageCodeCommand` |
| 다른 곳에 연결된 번호 | 다른 호스트가 이미 연결한 번호로 `send_code`를 보내면 전송처럼 응답하되 아무것도 큐에 넣지 않으므로, 카드로 이 제품에서 누가 iMessage를 쓰는지 알아낼 수 없습니다 | 눈에 보이게 거절 | 설계 6 | `sendImessageCodeCommand` |
| 카드 배치 | iMessage 연결 카드는 설정이 준비되면 공유 링크 다음에 표시되며, 호스트가 연결하거나 **Maybe later**를 누를 때까지(이 브라우저의 저장소에 기억됨) 유지됩니다; 메뉴의 새 **iMessage** 항목은 어느 단계에서든 카드를 열고, 연결된 호스트의 카드는 전송 실패, **Add to contacts**, **Unlink**를 보여 주기 위해 계속 남습니다 | 설정 대화상자; 설정이 준비되기 전에 표시 | 설계 5; 호스트 온보딩 H11 | `apps/web/app/_components/host-workspace.tsx`의 `SetupWorkspace` |
| 메시지 앱 열기 | **Connect iMessage**는 코드를 기다린 뒤 플랫폼의 딥링크로 `window.location.assign`을 호출합니다; 카드는 **Open Messages**를 일반 링크로 유지하며, QR 코드는 클라이언트에서 `uqr` 0.1.2로 렌더링한 SVG입니다. 기다린 요청 뒤에 iOS Safari가 메시지 앱을 여는지는 실제 기기에서만 확인합니다 | 페이지를 불러올 때 코드를 미리 가져와 탭하면 메시지 앱이 동기적으로 열리게 함(탭하지 않을 호스트에게도 코드가 발급됨) | 설계 5 | `apps/web/app/_components/imessage/imessage-card.tsx`의 `connect` |
| 대체 코드 재전송 | 재전송은 번호가 아니라 열려 있는 시도(`{ resend: true }`)를 지정하는데, 이를 결정할 때(D24 이전)는 카드가 번호를 가려진 형태로만 알았기 때문입니다 | 번호를 브라우저로 반환 | 설계 6 | `sendImessageCodeCommand` |
| 결정 리비전 | `approve`, `decline`, `share`, `dismiss`는 참조와 함께 읽은 요청 리비전을 명령의 기대 리비전으로 넘기고, `confirm`은 초안 리비전을 넘기므로, 읽은 뒤 결정하기 전에 변경이 생기면 거절됩니다 | 리비전을 넘기지 않음(명령이 이를 거절함) | 설계 8 | `lib/server/imessage-commands.ts`의 `decide`, `changes`, `confirmSettings` |
| 채널 트랜잭션 | 명령과 전달은 바인딩 갱신과 응답을 위해 수신 작업의 트랜잭션 안에서 실행되므로, 응답이 수신의 결과와 함께 커밋됩니다; 결정과 대화 입력은 각자의 연결에서 별도 트랜잭션으로 커밋하며, 재시도 키와 클라이언트 입력 ID 덕분에 반복해도 안전합니다 | 모든 쓰기를 각자의 연결에서 실행(바인딩에 대한 작업의 행 잠금이 선택 갱신을 막음) | 설계 8 | `lib/server/imessage-receipts.ts`의 `ChannelProcessor` |
| 수락 보류 | 수락 예산이 거절한 수신은 결과 `deferred`로 작업을 완료하고, 60초 뒤에 처리될 새 수신 작업을 게시합니다(최대 240회, 이후 수신은 무시됨). 작업 자체의 백오프가 20초에서 시작하는 반면 chat-workspaces 계약은 1분보다 일찍 처리하지 말라고 하기 때문입니다; 같은 대화의 이후 메시지는 그 뒤에서 계속 기다립니다 | 예외를 던져 20초 백오프를 따름 | 설계 7 | `lib/server/imessage-receipts.ts`의 `ADMISSION_RETRY_SECONDS`와 `ADMISSION_DEFERRALS` |
| 선택한 요청이 사라짐 | 더 이상 호스트의 것이 아니거나 초안인 요청을 선택한 상태에서 온 자유 텍스트는 선택을 해제하고, 설정으로 보내며, 안내를 한 번 보냅니다 | 메시지를 거절함 | 설계 9 | `lib/server/imessage-receipts.ts`의 `forward` |
| 턴 응답 길이 | 턴 응답은 가린 뒤 2,000자로 자르고 나머지는 `/app`에서 보도록 안내합니다; 최종 텍스트가 없는 턴이나 실패한 세션은 고정된 대체 문구를 보내고, 30분 안에 끝나지 않은 턴의 응답은 보내지 않습니다 | 긴 응답을 여러 메시지로 나눔 | 설계 9 | `lib/server/imessage-outbox.ts`의 `imessageTurnText`와 `TURN_REPLY_WAIT_MINUTES` |
| 안정적인 설정 제공자 | `/app` 대화는 항상 설정 제공자로 감싸므로(설정이 로드되기 전에는 값이 null), 설정 로딩이 끝나도 그 항목들이 다시 마운트되지 않습니다. 이전에는 이렇게 해서 부하 중에 Connect iMessage 카드가 입력한 번호와 단계를 잃었습니다 | 카드의 상태를 워크스페이스로 끌어올리기 | `apps/web/app/_components/host-workspace.tsx` | `ConversationSetup`과 `SetupProvider` |
| 장애 뒤 턴 응답(검토) | Photon을 쓸 수 없던 턴 응답은 고정된 텍스트와 함께 `queued`로 돌아가고, 다음 시도가 그 텍스트를 보냅니다 | 턴을 다시 읽는 것; 앞선 코드는 `queued` 행에서 이를 건너뛰어 응답이 전혀 전송되지 않았습니다 | 설계 3 | `lib/server/imessage-outbox.ts`의 `createImessageSendHandler` |
| 그룹 대화의 코드(검토) | 연결 코드는 그룹 확인보다 먼저 처리되므로, 그룹에 올린 코드는 그룹에 답장 없이 그 코드가 가리키는 시도를 무효로 합니다 | 그룹 메시지를 먼저 무시하는 것; 유출된 코드가 15분 동안 쓸 수 있는 채로 남았습니다 | 설계 4와 7 | `lib/server/imessage-receipts.ts`의 `processReceipt` |
| 다른 곳에 연결된 번호도 기록(검토) | 다른 호스트가 연결한 번호로의 억제된 전송은 `foreign_binding` 범주의 `suppressed` 발신함 행으로 기록되어 한도에 포함되고 카드에 전송됨으로 표시됩니다 | 행을 쓰지 않는 것; 카드의 상태와 한도가 이를 구별하지 못했습니다 | 설계 6 | `sendImessageCodeCommand`; `recordOutbound`의 `suppressedAs` |
| 재전송된 결정 응답(검토) | 결정 명령은 먼저 재시도 키로 저장된 결과를 찾아 그것으로 응답하므로, 요청이 넘어간 뒤에도 재시도된 수신은 첫 시도와 같게 응답합니다 | 요청을 다시 읽는 것; "바뀐 것 없음"이나 재시도 충돌로 응답했습니다 | 설계 8 | `lib/server/imessage-commands.ts`의 `savedDecisionReply` |
| 순서 대기(검토) | 먼저 온 수신이 아직 처리되지 않은 수신은 결과 `waiting`으로 작업을 끝내고 30초 뒤(최대 600번) 새 작업을 게시하며, 어떤 수신이든 결과가 기록되면 그 대화의 대기 중인 작업이 앞당겨집니다 | 시도를 실패시키는 것; 수신의 시도 횟수를 소진해 긴 연기 뒤로 밀려 버려질 수 있었습니다 | 설계 7 | `lib/server/imessage-receipts.ts`의 `ORDER_RETRY_SECONDS`, `ORDER_WAITS`, `record` |
| 처리 중 연결 해제(검토) | 수신 작업은 처리하는 내내 발신자의 바인딩을 행 잠금하고, 연결 명령의 바인딩 쓰기는 잠금을 최대 5초까지만 기다립니다 | 잠금 없는 읽기; 호스트가 연결을 해제한 뒤에도 결정이 실행될 수 있었습니다 | 설계 7 | `lib/server/imessage-links.ts`의 `lockActiveBindingOfSender` |
| 그 밖의 작은 검토 수정(검토) | 전송 전 Spectrum 실패는 최종 거절이 아니라 `unavailable`입니다; 연락처 카드는 명령의 재시도 키로 식별합니다; 같은 발신자가 코드를 다시 보내면 아무 일도 하지 않습니다; Apple ID 이메일은 처음 두 글자와 마지막 글자로 가렸습니다(D24부터 전체로 표시); 회선마다 하루 고정 거절은 최대 200개입니다; 정지된 호스트도 연결을 해제할 수 있습니다; 재시도된 전달은 첫 시도가 쓴 토론을 다시 씁니다; 작업 배치당 전송은 두 번입니다; 카드는 연락처 카드가 대기 중일 때 폴링하고 확인 창이 닫히면 새로 고칩니다 | — | 설계 3~9 | 지명된 모듈 |
| 계획의 목록을 넘는 명령 | 계획은 `request`, `review`, `changes`, 승인, 거절, `setup`을 꼽습니다; 이 변경은 `help`, `requests`(참조를 알기 위해), `share`와 `dismiss`(AC-16이 요구하듯 수정된 세부 사항을 텍스트로 공유할 수 있게), `confirm`(온보딩 흐름이 요구하는 설정 확인)을 더합니다 | 변경 공유를 웹에서만 허용 | 설계 8 | `lib/server/imessage-commands.ts`의 `parseCommand` |

### 운영 결정

| 결정 | 선택 | 대안 | 기록된 위치 | 바꾸는 방법 |
|---|---|---|---|---|
| 로컬 스택 | 이 브랜치의 체인으로 초기화한 기본 로컬 Supabase 스택. 다른 단계의 세션이 이 스택을 상대로 실행 중이지 않았기 때문입니다(5단계와 7단계는 병합됨) | 7단계처럼 별도 스택 | 인수 기록 | — (로컬 전용) |
| 따른 참조 | personal-agent 템플릿(`1c444386`의 `vercel-labs/personal-agent-template`): `agent/channels/photon.ts`(핸들은 번호 또는 Apple ID이며 D2가 이를 유지함; 메시지 텍스트가 실행 제목이 되지 않도록 고정된 실행 제목; 알 수 없는 번호에 대한 낯선 사람 세션은 따르지 않음: 세션 자체를 만들지 않음)와 `app/components/profile/PhoneInput.vue`(마스크가 있는 국가 선택기; 우리 대체 입력란은 E.164 번호를 직접 받고 공백과 구두점을 제거함). OpenInstinct(`0c2a7c6e`의 `Merit-Systems/OpenInstinct`): `agent/channels/linq.ts`와 `agent/lib/linq/transport.ts`(채널 뒤의 전송 모듈 하나, `lib/server/photon.ts`가 이를 따름), 그리고 지금은 `db/services/auth/tests/linq.test.ts`, `db/services/auth/tests/linq-delivery.test.ts`, `tests/agent/channels/linq-inbound-auth.test.ts`에 있는 테스트(결과마다 테스트 하나: 거부된 포워더, 버려지는 연결되지 않은 핸들, 범위가 정해진 검증된 핸들)이며, 우리 수신기, 채널, 발신함 테스트가 그 구성을 따릅니다. `e3c01d2`의 폐기된 반복 1 설계(발신함, 확인 응답 전 내구성 있는 웹훅, 불확실한 전송 잠금)와 eve 0.80.1에 포함된 `@photon-ai/chat-adapter-imessage`(서명 방식, 네이티브 채널 동작). 2026-10-23에 읽었으며 코드는 복사하지 않았습니다 | — | 풀 리퀘스트 | — |
| 독립 검토 | 별도의 검토 에이전트가 풀 리퀘스트 전에 브랜치를 읽었습니다. 연결되지 않은 발신자, 그룹, 다른 호스트, 위조된 웹훅이 권한을 얻을 방법은 찾지 못했고, 중간 수준 6건과 낮은 수준 9건을 찾았습니다; 중간 수준 6건과 위에 표시한 낮은 수준 항목은 모두 회귀 테스트와 함께 한 커밋에서 고쳤습니다. 바꾸지 않은 것: 검토가 열린 질문으로 제기한 연결 간 잠금 대기는 구조를 바꾸는 대신 5초 잠금 제한시간으로 한정했고, 요청을 기다린 뒤 iOS Safari가 메시지를 여는지는 기기 확인에 맡깁니다 | 풀 리퀘스트를 먼저 여는 것 | 이 기록("검토"로 표시한 행); 수정 커밋 | — |
| 회선 없는 스파이크 | 회선 프로비저닝과 번호로 문자 보내기는 사용자에게 막혀 있으므로, 스파이크는 eve 0.80.1에 포함된 Photon 어댑터 소스, Photon의 웹훅 문서, Spectrum SDK 12.14.0 타입 선언, PR #23으로 어댑터를 비교했고, 기기에 의존하는 사실(딥링크 동작, 실제 iPhone의 발신자 형식, 발송 경로)은 합류 단계로 남겼습니다 | 회선을 기다린 뒤 선택 | 설계 1; 이 기록 | — |
| 마이그레이션 경로 | `20261023024435_imessage_channel.sql`을 2026-10-23에 사용자의 요청으로 `anelszynxtvxoxqvzgqt`에 `supabase db push --linked`로 푸시했으며, 해당 프로젝트에 연결된 `origin/main`의 `873804b` 임시 분리 워크트리에서 Supabase CLI 2.119.0으로 실행했습니다. 앞선 드라이 런은 이것만 나열했으므로 5단계와 7단계의 마이그레이션은 이미 적용되어 있었고, 이후 드라이 런은 원격 데이터베이스가 최신이며 마이그레이션 27개가 모두 적용되었다고 보고했습니다. `mriseqztcwmezvtawnbo`에 연결된 메인 체크아웃은 사용하지 않았습니다 | 비밀이 아직 설정되지 않은 `Deploy shared Supabase` 워크플로 | [인수 기록](07_acceptance_record.md#phase-6--host-imessage-channel) | 이후 마이그레이션이 CI를 거치도록 워크플로의 저장소 시크릿을 설정 |

### 사용자 대기 항목

다음 단계는 되돌려도 취소할 수 없거나, 제공자 콘솔이 필요하거나, 사람들에게 문자를 보내기 때문에 수행하지 않았습니다.

- **Photon 회선:** 프로비저닝된 회선이 없고 프로젝트 자격 증명도 설정되지 않았습니다.
- **Photon 웹훅:** `{origin}/photon/webhook`에 등록된 웹훅이 없습니다.
- **실제 번호로의 문자 발송,** 스파이크 중 포함. 통제된 iPhone을 가진 사용자가 함께 있어야 합니다.
- 이 브랜치의 **프로덕션 배포**: `findmeatime-release`는 병합 이후 다시 배포되지 않았습니다. 마이그레이션은 2026-10-23에 적용했습니다(운영 결정).
- **실제 기기 확인**(AC-16 ~ AC-18, 딥링크와 QR 코드, 발신자 식별자), 통제된 iPhone에서.
- **팀원 검토**(D1–D14), 이어서 변경의 `openspec archive`.

## 7단계 — `requester-email-channel`

[제안서](../../openspec/changes/archive/2026-11-24-requester-email-channel/proposal.md#decisions)가 D1–D11을 기록합니다. 계획은 D1–D4를 이 단계에 배정했고 설계에서 D5–D11이 추가되었습니다. 구현을 맡은 세션이 사용자의 지시(모든 결정을 기록하고 바꿀 수 있게 유지)에 따라 2026-10-22에 이를 정했으며, 아직 팀원 검토를 받은 결정은 없습니다.

### 제품 결정

| # | 선택 | 대안 | 기록된 위치 | 바꾸는 방법 |
|---|---|---|---|---|
| D1 | 사용자 지정 eve 채널 `agent/channels/agentmail.ts`는 서명된 수신기만 호스팅합니다. 애플리케이션 작업이 검증된 텍스트를 요청의 기존 요청자 논의에 수락된 입력으로 전달하므로, 이메일과 웹이 하나의 세션을 공유합니다 | Chat SDK 브리지(Gmail 어댑터는 있으나 AgentMail 어댑터는 없음); 스레드마다 채널이 소유하는 eve 세션 | 제안서; 설계 1; 에이전트 구성 | 제안서와 설계 1, 그다음 채널과 `lib/server/email-receipts.ts` |
| D2 | 모든 호스트와 요청에 제품 받은편지함 `findmeatime@agentmail.to` 하나를 씁니다. 새 스레드는 제목의 `@handle`로 호스트를 지정하며, 공개 호스트 페이지가 미리 채워진 `mailto:` 링크를 제공합니다 | 호스트별 받은편지함(최대 세 개, 호스트마다 되돌릴 수 없음); 요청별 받은편지함; 플러스 주소 지정(문서화되지 않음) | 제안서; 설계 2; 제공자 설정 | `AGENTMAIL_INBOX_ID`와 `lib/server/email-receipts.ts`의 핸들 파싱 |
| D3 | 연결 코드는 확인된 연락처가 만료 전에 인증된 발신자 증거와 함께 보낸 새 스레드의 첫 메시지일 때만 바인딩되며, 그 밖의 도착은 조용히 코드를 무효로 만듭니다. 바인딩된 스레드는 바인딩된 주소의 메시지만 전달합니다. 예약 링크와 코드는 모델에 전달되기 전에 가려집니다 | 보낸 사람 주소만으로 바인딩 | 제안서; 설계 5; `requester-email-threads` 델타 | 제안서, 그다음 `lib/server/email-receipts.ts`와 `lib/server/redaction.ts` |
| D4 | 수신 기록은 위치 정보와 페이로드 해시만 남겨 30일간 보관합니다. 바인딩은 요청이 닫히면 중단되고 요청 생성 30일 뒤에 삭제되며, 최종 회신에는 텍스트나 비밀이 없습니다. 제공자 쪽 스레드는 8단계까지 AgentMail에 남습니다 | 수신 기록을 무기한 보관; 제공자 스레드를 지금 삭제 | 제안서; 설계 9; `requester-email-threads` 델타 | 스키마의 `app.cleanup_email_records`와 새 마이그레이션 |
| D5 | 메시지는 `unauthenticated`나 `spam` 라벨이 없는 `message.received`이면서, `authentication_results`가 `dmarc: pass`이거나 `dkim: pass`이고 `dkim_domain`이 From 도메인과 같을 때만 인정됩니다 | From 헤더를 신뢰; AgentMail의 라벨만 사용 | 제안서; 설계 5; `requester-email-threads` 델타 | `lib/server/agentmail.ts`의 `senderAuthenticated` |
| D6 | 준비된 호스트를 지정한 인증된 새 스레드는 식별된 요청을 만듭니다. 보낸 사람의 이름과 주소는 확인되지 않은 연락처로, 시간대는 호스트의 시간대로, 텍스트에 한글이 있으면 한국어로 설정하고, 이어서 3단계의 생성 이메일이 나갑니다. 생성 횟수 제한은 키가 있는 발신자 해시별로 집계합니다 | 신원을 기다리는 초안, 이메일로는 신원을 받을 수 없음 | 제안서; 설계 3; `meeting-requests` 델타 | `lib/server/email-receipts.ts`의 `startByEmail` |
| D7 | **이메일로 계속(Continue by email)**에는 확인된 연락처가 필요합니다. 코드는 `FMAT-`에 크록포드 base32 문자 열 개를 붙인 형태로 30분간 유효하며, 해시 후 봉인되고 요청당 시간당 최대 5개입니다. 바인딩은 이전 스레드를 대체하며, 연결 메시지는 모델에 전달되지 않습니다 | 확인된 연락처 없는 코드; 더 긴 유효 기간 | 제안서; 설계 4; `meeting-requests` 델타 | `lib/server/email-links.ts`의 `EMAIL_LINK_LIMITS` |
| D8 | 전달된 메시지마다 턴이 끝난 뒤 그 턴의 최종 텍스트를 담은 일반 텍스트 회신 하나를 보냅니다. 먼저 내용을 고정하고 회신 ID와 같은 `Idempotency-Key`로 보내며, 결과가 불확실한 발송은 같은 키로 23시간 동안 재시도한 뒤 불확실로 기록합니다 | 부분 회신을 스트리밍; 멱등성 키 없이 회신 | 제안서; 설계 6; `email-delivery` 델타 | `lib/server/email-replies.ts`의 `REPLY_RETRY_HOURS` |
| D9 | **이메일 연결 해제(Unlink email)**는 데이터베이스에서만 바인딩을 끝내므로 AgentMail 장애 중에도 동작합니다 | 연결 해제 시 스레드에 알림 | 제안서; 설계 4 | `lib/server/email-links.ts`의 `request.email_link.unlink` |
| D10 | 운영자 CLI는 비밀의 지문과 함께 수신기를 등록하고 받은편지함의 이전 수신기를 비활성화합니다. 웹훅 URL에는 수신기 ID가 들어 있으며, AgentMail에서 웹훅을 만드는 일은 운영자 단계로 남습니다 | 버전 없는 단일 웹훅 URL | 제안서; 설계 1; `requester-email-ingress` 델타 | `lib/server/operator.ts`의 `email-receiver` 명령 |
| D11 | 너무 긴 메시지와 닫힌 요청에는 고정된 회신 하나를 보냅니다. 첨부 파일은 가져오지 않으며, 우리 쪽에서 보낸 메시지는 무시합니다. 허용 한도에 걸리면 수신 기록을 버리지 않고 지연시킵니다 | 메시지 잘라 내기; 한도에서 메일 버리기 | 제안서; 설계 5 | `lib/server/email-receipts.ts` |

### 구현 결정

| 결정 | 선택 | 대안 | 기록된 위치 | 바꾸는 방법 |
|---|---|---|---|---|
| 서명 검증 | `lib/server/svix.ts`에 직접 작성한 Svix 방식(`{id}.{timestamp}.{body}`에 대한 HMAC-SHA256, 나열된 `v1` 서명 중 하나라도 일치하면 통과, 5분 허용 구간) | `svix` 패키지, 함수 하나를 위한 새 의존성 | 설계 1 | `lib/server/svix.ts`의 `verifySvixSignature` |
| 수신기가 실행되는 곳 | 사용자 지정 채널의 라우트로서 에이전트 서비스에서 실행합니다. `vercel.ts`가 `^/agentmail/(.*)$`를 웹 전체 포괄 라우트보다 먼저 생성된 `eve` 서비스로 보냅니다 | Next.js 웹 서비스의 라우트 | 설계 1 | `vercel.ts`와 `agent/channels/agentmail.ts` |
| 거부 코드 | 알 수 없거나, 비활성화되었거나, 교체되었거나, 키가 바뀐 수신기, 설정되지 않은 배포, 다른 받은편지함의 메시지는 `404`; 잘못되었거나 오래된 서명은 `401`; 너무 큰 본문(256 KiB)은 `413`; 내용이 바뀐 재시도는 `409`; 그 밖의 이벤트 유형은 `204`로 응답합니다 | 비활성화된 수신기와 알 수 없는 수신기를 구분하기 | `lib/server/agentmail-receiver.ts` | 같은 파일의 `receiveAgentMailWebhook` |
| 수신 기록 식별 | 제공자의 `event_id`를 쓰고, 전달 ID와 메시지 ID도 각각 고유해야 합니다. 중복은 이벤트, 받은편지함, 스레드, 메시지, 페이로드 해시가 모두 일치해야 하므로, 두 번째 구독이 같은 이벤트를 전달해도 여전히 중복입니다 | 구독마다 달라지는 Svix ID를 키로 쓰기 | `email_receipts` 스키마 | `lib/server/agentmail-receiver.ts`의 `storeReceipt` |
| 수신 기록 작업 시도 | 10회. 허용 구간이나 AgentMail 장애로 메시지가 최대 약 세 시간의 백오프만큼 지연된 뒤, 작업은 소진된 채 눈에 보이는 상태로 남습니다 | 기본값 5회 | `lib/server/agentmail-receiver.ts` | `EMAIL_RECEIPT_ATTEMPTS` |
| 수신기 감사 | 수신기 행 자체에 각 수신기를 누가 어느 환경에서 등록하고 비활성화했는지 기록합니다. 등록은 받은편지함별 권고 잠금을 잡습니다 | 별도의 감사 테이블 | `email_receivers` 스키마; `app.operator_register_email_receiver` | 스키마와 새 마이그레이션 |
| 전달 경로 | 수신 기록 작업은 수신 기록 ID를 클라이언트 입력 ID로 삼아 `acceptGuestMessage`를 거쳐 전달하므로, 웹과 똑같이 가림 처리, 허용, 세션 색인, 모델 한도가 적용되고 재시도된 작업은 같은 입력을 찾습니다 | 별도의 이메일 입력 경로 | `lib/server/email-receipts.ts` | 같은 파일의 `forward` |
| 바인딩 먼저, 생성 먼저 | 이메일로 시작하면 메시지를 전달하기 전에 스레드별 권고 잠금 아래의 커밋된 트랜잭션 하나에서 생성, 식별, 바인딩을 마칩니다. 재시도는 `bound_by_receipt_id`로 자신의 바인딩을 알아봅니다 | 작업의 트랜잭션 안에서 요청 생성하기. 대화 경로의 자체 연결에서는 보이지 않습니다 | `email_threads` 스키마 | `lib/server/email-receipts.ts`의 `start` |
| 이메일 요청 기본값 | 호스트의 시간대(설정되지 않았으면 UTC), 제목이나 본문에 한글이 있으면 한국어이고 없으면 영어입니다. 이름은 From 표시 이름이며 없으면 주소의 로컬 파트입니다 | 먼저 이메일로 시간대를 묻기 | 설계 3 | `lib/server/email-receipts.ts`의 `start`와 `messageLanguage` |
| 첫 메시지 텍스트 | 추출한 새 텍스트 앞에 `Subject: …`와 빈 줄을 붙여, 제목의 의미가 어시스턴트에게 닿게 합니다 | 제목 버리기 | `lib/server/email-receipts.ts` | 같은 파일의 `forward` |
| 턴 회신 시점 | 회신 작업은 전달 30초 뒤가 기한이며 턴이 실행되는 동안 재시도합니다. 턴이 끝나면 세션 소유자 훅이 앞당기고, 분당 스윕이 보냅니다. 12회 시도 뒤 대기 중인 회신은 억제됩니다 | 훅에서 직접 보내는 회신. 훅은 에이전트 서비스에서 실행되어 턴을 실패시킬 수 없습니다 | 설계 6 | `lib/server/email-replies.ts`의 `TURN_REPLY_DELAY_SECONDS`와 `REPLY_ATTEMPTS`; `agent/hooks/session-owner.ts` |
| 회신 텍스트 | 도구 호출로 끝나지 않는 턴의 `message.completed` 텍스트를 이어 붙인 뒤, 이메일로 보낸 예약 링크를 안내하는 두 줄짜리 바닥글을 붙입니다. 최대 20,000자입니다 | 중간 메시지를 모두 스트리밍하기 | 설계 6 | `lib/server/email-replies.ts`의 `turnReplyText`와 `withFooter` |
| 회신 응답 처리 | 메시지 ID가 있는 `200`은 수락, `409`(다른 텍스트에 키 재사용)는 즉시 불확실로 기록, `429`, `5xx`, 시간 초과, 유실된 응답은 같은 키로 재시도, 그 밖의 `4xx`는 거부됩니다 | `429`를 거부로 처리하기 | `lib/server/agentmail.ts` | 같은 파일의 `classifyReplyResponse` |
| 관문 위치 | 두 이메일 작업 모두 수신 기록이나 회신을 읽기 전에, 그리고 작업자의 클레임과 모든 전송 호출에서도 메시지 허용 여부를 확인합니다 | 전송에서만 확인하기 | `lib/server/email-receipts.ts`, `lib/server/email-replies.ts` | 핸들러 |
| 텍스트의 링크 코드 | 가림 처리는 호스트와 요청자를 가리지 않고 모든 대화 입력에서 `FMAT-` 코드를 제거합니다 | 이메일에서만 가리기 | `lib/server/redaction.ts` | 같은 파일의 `LINK_CODE` |
| 지침 | 요청자 지침 한 줄: 이메일 회신에는 카드가 보이지 않으므로, 어시스턴트는 카드를 이름으로 부르고 예약 페이지에 있다고 알리며 링크는 절대 쓰지 않습니다 | 별도의 이메일 대상 | `agent/instructions/requester.ts` | 해당 조각 |
| 연결 명령 | `request.email_link.create`와 `request.email_link.unlink`는 예약 페이지의 기존 명령 경로에서 실행되고, `GET /api/requests/{bookingId}/email-link`는 상태만 제공합니다. 저장된 명령 결과에는 링크 ID가 들어가며 코드는 절대 들어가지 않습니다 | 동작마다 별도의 POST 경로 | 설계 4 | `lib/server/requester-routes.ts`의 `requesterCommands`와 `createEmailLinkStatusHandler` |
| 연결 전 대기 | 다른 스레드가 연결되어 있어도 대기 중인 코드는 표시되며, 그 코드를 보내면 대화가 옮겨 갑니다. 코드의 **취소(Cancel)**는 `pendingOnly`를 넘겨 연결된 스레드를 유지합니다 | 연결된 동안 코드 숨기기 | 설계 4 | `lib/server/email-links.ts`의 `readEmailLinkStatus`와 `unlinkEmailCommand` |
| 확인되지 않은 연락처 | 코드를 만들면 `invalid_input`으로 응답하고, 카드는 먼저 주소를 확인하라고 안내하며 버튼을 보이지 않습니다 | 새 오류 범주 | 설계 4 | `lib/server/email-links.ts`의 `createEmailLinkCommand`, `apps/web/app/_components/requester/cards.tsx`의 `EmailLinkLine` |
| 카드 배치 | **이메일로 계속(Continue by email)**은 상태 줄 아래의 조용한 한 줄이며, 대기 중인 코드는 **이메일 열기(Open email)**, **복사(Copy)**, **이메일 링크 확인(Check email link)**, **취소(Cancel)**가 있는 대화 카드 하나로 열립니다. 명령 응답이 유실되면 같은 재시도 키로 **같은 연결 동작 다시 시도(Retry same linking action)**를 보입니다 | 상시 설정 패널 | 설계 4, DESIGN.md 대화 카드 | `EmailLinkLine` |
| 공개 페이지의 이메일 시작 | `AGENTMAIL_INBOX_ID`가 설정된 경우에만, 제목이 `Meeting with @{handle}`인 `mailto:`와 함께 "Prefer email? Write to {inbox}"를 보입니다 | 항상 보이기 | 설계 2 | `apps/web/app/[handle]/page.tsx` |
| 연결 확인 문구 | 요청의 언어로 "This thread is now linked to your request with {host}. Reply here to continue." | 코드 되풀이하기 | `lib/server/email-links.ts` | 같은 파일의 `CONFIRMATION` |
| 스레드 알림 복사본 | `enqueueStatusNotice`는 알림과 바인딩마다 스레드 회신 하나를 기록하며, 이메일의 템플릿과 매개변수로 만들어 바인딩의 최신 메시지에 회신하고 예약 링크는 발송 때까지 봉인해 둡니다. 확인 이메일은 Cloudflare로만 보냅니다 | 확인도 스레드로 보내기 | 설계 7 | `lib/server/booking-notices.ts`의 `enqueueStatusNotice` |
| 알림 유효성 | 스레드 알림도 이메일과 같은 규칙(`noticeStillCurrent`)으로 발송 때 확인하고, 바인딩이 더 이상 활성이 아니면 보내지 않습니다 | 바인딩만 확인하기 | 설계 7 | `lib/server/email-delivery.ts`의 `noticeStillCurrent`, `createEmailReplyHandler` |
| 바인딩된 스레드의 코드 (검토) | 코드는 바인딩되지 않은 스레드에만 바인딩됩니다. 바인딩된 스레드에서 회신의 `Re:` 제목이나 인용문이 연결 코드를 되풀이하면, 아직 대기 중인 코드는 무효로 처리하고 메시지는 코드를 가린 채 전달합니다. 바인딩 메시지 자체는 재시도 때 절대 전달하지 않습니다 | 모든 코드를 연결 시도로 취급하기. 이 방식은 연결 이후의 모든 회신을 폐기했습니다 | 설계 5 | `lib/server/email-receipts.ts`의 `processReceivedMessage` |
| 보관 중인 알림 텍스트 (검토) | 알림은 발송 중에는 렌더링된 텍스트를 저장하지 않으며, 보낼 때마다 봉인된 매개변수로 다시 렌더링해 같은 키에는 같은 페이로드가 나옵니다 | 렌더링된 텍스트 고정하기. 이 방식은 최대 23시간 동안 쓸 수 있는 예약 링크를 남겼습니다 | 설계 6 | `lib/server/email-replies.ts`의 `renderNotice` |
| 실패한 세션과 가림 처리 (검토) | 세션이 끝내 실패한 턴 회신은 대체 문구를 즉시 보내며(훅이 깨웁니다), 턴 텍스트는 보내기 전에 가립니다 | 시도가 끝나기를 기다린 뒤 보내지 않기 | 설계 6 | `lib/server/email-replies.ts`의 `turnText`, `wakeTurnReplies` |
| 소진된 수신과 순서 (검토) | 소진된 수신은 무시됨으로 기록하고, 그 메시지가 시작한 스레드에는 고정된 회신 하나를 보냅니다. 스레드의 처리되지 않은 첫 메시지를 앞지른 회신은 재시도하며, 재시도할 수 없는 입력 거부는 무시합니다 | 결과를 비워 두기 | 설계 5 | `lib/server/email-receipts.ts`의 `createEmailReceiptHandler` |
| 자동 회신과 DMARC 정렬 (검토) | `Auto-Submitted`, `Precedence: bulk/junk/list/auto_reply`, `X-Autoreply`는 무시하며, DMARC 통과는 `dmarc_domain`이 주어진 경우 그것이 From 도메인일 때만 인정합니다 | 회신 루프를 승인 한도에 맡기기 | 설계 5 | `lib/server/email-receipts.ts`의 `autoSubmitted`; `lib/server/agentmail.ts`의 `senderAuthenticated` |
| 보관 완전성 (검토) | 정리 작업은 만료된 대기 코드도 무효로 처리하고, 30일이 지난 최종 상태가 아닌 회신과 모든 상태의 링크를 삭제합니다 | 최종 상태 행만 | 설계 9; 마이그레이션 `20261023010200_email_review_fixes.sql` | `app.cleanup_email_records` |
| 연결 잠금 순서 (검토) | 연결은 카드의 명령과 같이 링크 행보다 요청을 먼저 잠급니다 | 링크 행 먼저. 이 방식은 **이메일로 계속(Continue by email)**이나 **취소(Cancel)**와 교착될 수 있었습니다 | `lib/server/email-links.ts` | `bindByCode` |
| 수신기 입력 (검토) | 웹훅 본문은 256 KiB 상한을 두고 스트림으로 읽으며, 받은편지함 ID는 대소문자를 구분하지 않고 비교합니다 | `Content-Length` 신뢰하기 | `lib/server/agentmail-receiver.ts` | `readBody`, `receiverConfigFromEnvironment` |

### 운영 결정

| 결정 | 선택 | 대안 | 기록된 위치 | 바꾸는 방법 |
|---|---|---|---|---|
| 로컬 스택 | 이 브랜치의 테스트는 별도의 로컬 Supabase 스택(`project_id` `fmat-phase7`, 포트 553xx, `SUPABASE_WORKDIR`와 `TEST_DATABASE_URL`로 선택)에서 실행했습니다. 5단계 세션이 기본 로컬 스택을 공유하고 있어서 이 브랜치의 마이그레이션으로 `db reset`을 하면 그 실행이 깨지기 때문입니다 | 공유된 기본 스택 초기화 | 이 기록; 인수 기록 | — (로컬 전용) |
| 따른 참조 | `7fa24384`의 eve memory 에이전트 템플릿: `agent/lib/integrations/slack/{channel,identity}.ts`와 그 테스트, `agent/lib/testing/slack.ts`(턴 전에 애플리케이션 코드에서 신원 확인, 검증되지 않았거나 자체 작성한 메시지는 대체 principal 없이 폐기, 테스트용 타입 있는 픽스처). `3c25e62d`의 eve chat 템플릿: `agent/channels/slack.ts`(기본 내보내기 하나짜리 채널 파일) | — | 풀 리퀘스트 | — |
| A 레인 테스트 수정 | 수신기의 `environment` 열보다 먼저 작성된 A 레인 pgTAP 테스트를 첫 B 레인 커밋에서 고쳤습니다 | 기록을 다시 쓰게 되는 A 레인 커밋 수정(amend) | B 레인 커밋 메시지 | — |
| 독립 검토 | 별도의 검토 에이전트가 풀 리퀘스트 전에 브랜치를 읽었으며, 높음 등급 발견(연결 이후 회신 폐기)과 확인된 중간·낮음 등급 발견은 회귀 테스트와 새 마이그레이션 하나와 함께 한 커밋에서 고쳤습니다 | 풀 리퀘스트를 먼저 열기 | 이 기록(“검토”로 표시된 행); 수정 커밋 | — |
| 5단계 이후 마이그레이션 순서 | 5단계가 먼저 병합되어, 7단계 마이그레이션 세 개를 `20261023010000_email_ingress.sql`, `20261023010100_email_threads.sql`, `20261023010200_email_review_fixes.sql`로 이름을 바꿔 `20261022132708_agent_access.sql` 뒤에 오게 했습니다. 내용은 바뀌지 않았고, 브랜치에 이미 푸시된 병합이 있었으므로 리베이스하지 않고 `main`을 병합했습니다 | 기존 타임스탬프를 유지하기(5단계 것과 뒤섞임) | 이 기록; 병합 커밋 | — |

### 사용자 대기 항목

다음 단계는 되돌려도 취소할 수 없거나, 제공자 콘솔이 필요하거나, 팀 밖의 사람에게 발송되기 때문에 수행하지 않았습니다.

- **AgentMail 받은편지함:** `findmeatime@agentmail.to`는 만들지 않았습니다. 계정이 받은편지함 세 개 한도에 도달했고, 받은편지함을 비우거나 만드는 일은 되돌릴 수 없습니다.
- **AgentMail 웹훅:** AgentMail에 등록한 웹훅이 없고, 공유 프로젝트에 등록한 수신기도 없습니다.
- **공유 프로젝트 마이그레이션과 프로덕션 배포:** 이 브랜치의 것.
- **실제 다중 턴 받은편지함 전달:** 팀이 통제하는 주소로 하는 증거(7단계 증거)이며, 받은편지함, 웹훅, 배포가 필요합니다.
- **팀원 검토:** D1–D11에 대한 검토, 이어서 변경의 `openspec archive`.

## 8단계 — `operations-and-release`

[제안서](../../openspec/changes/archive/2026-11-24-operations-and-release/proposal.md#decisions)가 D1–D14를 기록합니다. 계획은 D1–D4와 보존 및 삭제 규칙을 이 단계에 배정했고 나머지는 설계에서 제기되었습니다. 구현을 맡은 세션이 사용자의 지시(모든 결정을 기록하고 바꿀 수 있게 유지)에 따라 2026-10-23에 이를 정했으며, 아직 팀원 검토를 받은 결정은 없습니다.

### 제품 결정

| # | 선택 | 대안 | 기록된 위치 | 바꾸는 방법 |
|---|---|---|---|---|
| D1 | 측정 기간: 첫 외부 호스트가 릴리스 환경에 합류한 날부터 8주, 매주 보고 | 고정된 분기 단위 달력 기간; 첫 배포부터 측정 | 제안서; 설계 1; PRD 2절 | PRD와 설계 1 |
| D2 | 목표: 예약된 요청당 호스트 조치 중앙값 2회 이하; 유효한 요청의 50 % 이상 예약; 제출부터 예약까지 중앙값 24시간 이하, p90 72시간 이하; 코드로 확인되는 제약에 대한 실행 불가능한 제안 0건; 신뢰 사고 0건. 전환율이나 속도 미달은 롤백이 아니라 검토를 시작 | 성숙한 일정 조율 제품에서 가져온 목표; 데이터가 생길 때까지 목표 없음 | 제안서; 설계 1; PRD 2절 | PRD와 설계 1 |
| D3 | 주마다 순환하는 운영자 한 명이 매일 스냅샷을 읽고, 영업일 기준 이틀 안에 지원에 답하며, 자기 토큰으로 복구를 실행합니다. 저장소 소유자는 배포, 릴리스 마이그레이션, DNS, 콘솔을 계속 맡습니다. 지원은 `support@findmeatime.com`(Cloudflare Email Routing 규칙으로, 2026-11-02에 만들었고 순환이 시작될 때까지 저장소 소유자에게 전달됨) | 공유 개인 받은편지함; GitHub 이슈; 온콜 | 제안서; 설계 2; PRD 10절 | 설계 2와 `apps/web/app/privacy/`의 고지 |
| D4 | `npm run perf:check`: 공개 경로마다 순차 샘플 20회에서 p50 800 ms 이하, p95 2,000 ms 이하; 승인부터 확정까지 2분 이내, 첫 스트리밍 회신은 p95 기준 10초 이내이며, 도구가 생길 때까지 측정되지 않음으로 보고 | 프로덕션 대상 부하 테스트; 출시 전 목표 없음 | 제안서; 설계 3; PRD 10절 | `scripts/perf-check.ts`의 `TARGETS` |
| D5 | 고정된 스냅샷 범주 열 가지, 오래된 것부터, 식별자 최대 20개, 페이로드나 실패 텍스트 없음 | 종류별 세부 분류; 제공자 읽기 | 제안서; 설계 4; `operational-diagnostics` 델타 | `app.operator_diagnostics_snapshot`과 새 마이그레이션 |
| D6 | 거절은 명령 파이프라인에서 집계(`unauthenticated`, `forbidden`; `stale_revision`, `request_closed`). `DIAGNOSTICS_REJECTIONS=1`일 때, 500 ms 제한, 시간별 24개 버킷이 10,000에서 포화 | 애플리케이션에 없는 데이터베이스 RPC 집계; 메모리 내 카운터 | 제안서; 설계 5; `operational-diagnostics` 델타 | `lib/server/diagnostics.ts`의 `REJECTION_CATEGORIES` |
| D7 | `recover job`은 소진된 작업에만(새 시도 1~10회); `recover booking`은 라이브 작업이 없는 dispatching 예약에만 쓰이며 조정 작업 하나를 게시. 불확실한 메시지는 다시 보내지 않음; `operator_operations`에 감사 기록 | 예약의 수동 확정 또는 실패 처리; 불확실한 메시지 재전송 | 제안서; 설계 6; `operational-recovery` 델타 | `lib/server/recovery-operations.ts`와 운영자 함수 |
| D8 | `pg_dump`와 `pg_restore`로 합성 데이터를 채운 별도 로컬 데이터베이스에 복원 훈련; 호스팅 백업은 새 프로젝트에만 복원 | 공유 프로젝트의 사본으로 훈련 | 제안서; 설계 7; `data-stewardship` 델타 | `scripts/restore-drill.ts` |
| D9 | 종료된 요청은 종료 90일 뒤; 끝난 작업, 명령 결과, 시도 기록은 30일; 소진된 작업과 모델 예약은 90일; 운영자 감사는 1년; pg_cron 실행 이력은 7일; 시간별 패스 | 요청은 1년; 종료 시 삭제 | 제안서; 설계 8; PRD 8절 | `app.cleanup_retained_records`, `app-cron-history` 작업과 새 마이그레이션 |
| D10 | `delete-host`와 `delete-request`를 통한 요청 시 삭제. 삭제된 호스트는 핸들 이력과 함께 정지된, 이름 없는 계정 행을 남기며 복원할 수 없음 | 플래그를 쓰는 소프트 삭제; 핸들 이력 삭제 | 제안서; 설계 9; `data-stewardship` 델타 | `app.operator_delete_host`와 `app.operator_delete_request` |
| D11 | 저장을 끈 OpenAI 직접 호출; API 데이터로 학습하지 않음; 최대 30일의 악용 모니터링 로그; 무보존 주장은 하지 않음; 런타임 자체의 세션 사본은 패스 밖이라고 고지 | 무보존을 주장; 게이트웨이 경유 | 제안서; 설계 10; PRD 8절 | 고지 |
| D12 | 영어와 한국어의 `/privacy`, `/`, 호스트 페이지, 예약 페이지, **Continue with Google** 카드에서 링크; 동의 체크박스 없음. 2026-11-02 추가: 같은 고지를 Google의 Limited Use 명시와 함께 `/privacy-policy`에 두고, 영어와 한국어의 `/terms-of-service`를 `/`에서 링크 | 접수 단계의 동의 체크박스; 영어만; `/privacy-policy`에서의 리디렉션; 팀 결정 없이 준거법이나 최소 연령을 명시하는 것 | 제안서; 설계 11; 페이지 목록 P11, P12 | `apps/web/app/privacy/`, `apps/web/app/privacy-policy/`, `apps/web/app/terms-of-service/` |
| D13 | 릴리스: `findmeatime-release` 뒤의 `mriseqztcwmezvtawnbo`; 스테이징: `dev.findmeatime.com`의 `findmeatime-dev` 뒤의 공유 프로젝트; 릴리스 마이그레이션은 환경 승인을 거치는 수동 워크플로로 | 단일 환경 유지; 릴리스용 두 번째 Vercel 프로젝트 | 제안서; 설계 12; 제공자 설정 | `.github/workflows/deploy-release.yml`과 제공자 설정 |
| D14 | `APP_ORIGIN`이 설정되어 있지만 릴리스 출처가 아닌 프로덕션 배포는 스테이징이며 메시지 발송이 거부됨 | 릴리스 프로젝트의 새 옵트인 변수. 설정할 때까지 프로덕션 메일이 멈추게 됨 | 제안서; 설계 12; `messaging-environments` 델타 | `lib/server/messaging.ts`의 `RELEASE_ORIGINS` |

### 구현 결정

| 결정 | 선택 | 대안 | 기록된 위치 | 바꾸는 방법 |
|---|---|---|---|---|
| 스냅샷 형태 | `app.operator_diagnostics_snapshot`이 만드는 `jsonb` 객체 하나이며, `app.diagnostics_category`가 상수 쿼리 열 개로 구성합니다. 세션은 런타임 세션 ID가 아니라 저장된 해시로 식별합니다 | 범주마다 뷰 하나; CLI에서 범주마다 쿼리 하나 | `supabase/schemas/app/functions/operator_diagnostics.sql` | 함수와 새 마이그레이션 |
| 버킷 정렬 | `date_bin('1 hour', …, '2000-01-01 00:00:00+00')`, 세션 시간대에 의존하지 않으며 테이블의 체크 제약에도 사용합니다 | `date_trunc('hour', …)`, 세션의 `TimeZone`을 따릅니다 | `rejection_observations` 스키마 | 테이블, 함수, 새 마이그레이션 |
| 수집 지점 | `runCommand`에서 `commandFailure` 뒤에, `deps.db`(풀)와 `deps.env`로 실행하므로 롤백된 명령 트랜잭션이 횟수를 잃게 하지 않고 테스트의 환경이 결정합니다 | 명령 트랜잭션 안; 각 라우트 안 | `lib/server/commands.ts` | `lib/server/diagnostics.ts`의 `observeRejection` |
| CLI 구성 | 공유 헬퍼는 `lib/server/operator-shared.ts`로 옮기고, 진단은 `lib/server/diagnostics-admin.ts`에 두며, `operator.ts`는 첫 단어로 분기합니다 | 계속 커지는 `operator.ts` 하나 | 해당 모듈들 | — |
| 출력 | 기본은 읽기 쉬운 줄이고, `--json`은 환경을 더한 데이터베이스의 객체를 출력합니다. 모두 0인 스냅샷은 정상의 증거가 아님을 출력합니다 | JSON만 | `lib/server/diagnostics-admin.ts` | 같은 파일의 `printSnapshot`과 `printRejections` |
| 재큐 시도 횟수 | 기본 3회, 복구 한 번당 최대 10회이며, 테이블의 총 한도 100회를 넘지 않습니다 | 시도 횟수 카운터 초기화: 작업이 몇 번 실패했는지 가려집니다 | `app.operator_requeue_job` | 함수와 `lib/server/recovery-operations.ts` |
| 조정 작업 | 종류 `booking`, `bookingId` 페이로드, 승인 작업과 같은 8회 시도, 감사 행을 이름으로 가리키는 중복 제거 키, 그리고 올바른 워커가 가져가도록 `--project`에는 생산자 환경 `production`, `--local`에는 `local` | CLI에서 예약 핸들러를 직접 호출하기: 운영자의 컴퓨터에 호스트의 Calendar 자격 증명이 필요해집니다 | `app.operator_reconcile_booking` | 함수와 `lib/server/recovery-operations.ts`의 `producerFor` |
| 복구 감사 | 외래 키가 없는 `operator_operations`이며, 레인 B의 삭제에도 사용합니다. 정지 감사는 `operator_actions`에 그대로 둡니다 | 모든 운영자 작업을 위한 감사 테이블 하나: 2단계의 테이블이 바뀝니다 | `operator_operations` 스키마 | 테이블과 새 마이그레이션 |
| 확인 | 공유 `confirmChange`가 환경과 작업을 출력하고 입력된 ID를 대소문자 구분 없이 비교합니다 | 명령마다 별도의 프롬프트 | `lib/server/operator-shared.ts` | 그 안의 `confirmChange` |
| 훈련 데이터베이스 | 로컬 스택 컨테이너 안의 데이터베이스 두 개이며, `auth` 스키마를 읽을 수 있는 `supabase_admin`으로 훈련이 만들고 삭제하고, 덤프 파일은 컨테이너 안에 머물렀다가 삭제됩니다 | 두 번째 Postgres 컨테이너; 호스트 디스크의 덤프 | `scripts/restore-drill.ts` | 그 안의 `SOURCE`, `RESTORED`, `DUMP` |
| 훈련 비교 | `app`, `auth`, `supabase_migrations`에 대해 테이블별 행 수와 정렬된 모든 행의 텍스트 형태에 대한 MD5, 그리고 마이그레이션 이력과 `pg_constraint.convalidated` | 행 수만 비교하기 | `scripts/restore-drill.ts` | 그 안의 `tableFingerprints` |
| 요청 삭제 순서 | `app.delete_request_records`가 먼저 요청의 논의(호스트 검토, 요청자의 논의, 공개 페이지 접수의 논의)를 삭제하며 `deleteDraft`처럼 세션에서 모델 지출을 분리하고, 이어서 요청을 삭제하면 외래 키가 나머지로 연쇄 삭제됩니다 | 제한적 외래 키를 연쇄 삭제로 바꾸기 | `supabase/schemas/app/functions/data_deletion.sql` | 그 함수와 새 마이그레이션 |
| 호스트 삭제 범위 | `host_accounts`를 가리키는 외래 키가 있는 모든 테이블(`host_handles`, `handle_assignments`, `operator_actions` 제외)을 `pg_constraint`에서 읽고, 여기에 호스트의 논의와 명령 결과, 그리고 `auth.users` 행을 더합니다. `host_accounts.deleted_at`에는 삭제된 행이 정지 상태이고 이름이 없어야 한다는 검사를 둡니다 | 고정된 테이블 목록: 나중에 추가되는 테이블이 빠져나갑니다 | `app.operator_delete_host`; `host_accounts` 스키마 | 그 함수와 새 마이그레이션 |
| 예약 쓰기 중의 삭제 | `dispatching` 예약이 있는 요청이나 호스트는 거부하고 `recover booking`을 안내합니다 | 그래도 삭제하기: 예약이 더는 없는 이벤트가 남을 수 있습니다 | `app.operator_delete_request`, `app.operator_delete_host` | 그 함수들 |
| 보존의 한도와 시각 | 실행당 규칙마다 1,000행, 매시간 17분: 15분 단위 정리와 겹치지 않습니다 | 하루에 한 번 제한 없는 일괄 처리 | `supabase/schemas/app/cron/retention.sql` | 일정과 새 마이그레이션 |
| 고지 링크 | 공개 페이지의 시작 문구 아래 한 줄(호스트 페이지와 예약 페이지에 표시), **Continue with Google** 카드의 버튼 아래 "How we use your calendar", 그리고 `/`의 바닥글 링크 | 루트 레이아웃의 사이트 전체 바닥글: 화면 전체 높이의 대화 페이지가 이를 숨겨야 합니다 | `apps/web/app/_components/guest/guest-workspace.tsx`, `apps/web/app/page.tsx` | 그 파일들 |
| 고지 언어 | `?lang=ko`를 쓰는 페이지 하나이며, 주장이 파일 하나 곁에 있도록 본문을 페이지 모듈에 둡니다 | 언어별 별도 경로; CMS | `apps/web/app/privacy/page.tsx` | 그 페이지 |
| 스테이징 판정 | `isStagingOrigin`은 `APP_ORIGIN`을 파싱한 출처를 `RELEASE_ORIGINS`와 정확히 비교하므로, 비슷하게 생긴 호스트나 `http://`는 스테이징이고 읽을 수 없는 값도 스테이징입니다. 작업 워커는 `messagingAdmitted`를 통해 이를 물려받아 스테이징에서는 어떤 전달 종류도 가져가지 않습니다 | 부분 문자열 또는 접미사 일치 | `lib/server/messaging.ts` | 그곳의 `RELEASE_ORIGINS`와 `isStagingOrigin` |
| 릴리스 워크플로 방어 | `workflow_dispatch`만, GitHub 환경 `release`, `main`이 아니면 실패하는 단계, 사전 실행 전에 `fmat` 스키마가 존재하면 실패하는 단계 | 공유 워크플로처럼 병합 시 푸시하기 | `.github/workflows/deploy-release.yml` | 그 워크플로 |
| 호스트 삭제 잠금(검토) | `operator_delete_host`는 발송 중인 예약이 있는지 확인하기 전에 호스트의 모든 요청을 잠급니다. 예약 워커는 호스트 행을 건드리지 않고 요청 잠금 아래에서 발송을 커밋하기 때문입니다 | 요청 잠금 없이 확인하기: 그사이에 커밋되는 발송이 통과해 버립니다 | 마이그레이션 `20261023070353_operations_review_fixes.sql` | `app.operator_delete_host` |
| 대기 중인 턴 응답(검토) | 논의를 삭제할 때는 먼저 그 입력을 기다리는 이메일 응답과 iMessage 메시지를 삭제합니다. 이들은 더 이상 전송될 수 없고 발신함의 턴 입력 확인을 깨뜨리기 때문입니다 | 연쇄 삭제가 `input_id`를 null로 설정하게 두기: 삭제와 모든 보존 실행이 중단되었습니다 | `app.delete_discussion_records` | 그 함수 |
| 보존 방어(검토) | 발송 중인 예약이 있는 종료된 요청은 조정될 때까지 유지하며, 각 삭제가 넓게 연쇄되므로 실행당 종료된 요청은 최대 100건만 삭제합니다 | 요청과 행에 하나의 `row_limit` 쓰기 | `app.cleanup_retained_records` | 그 함수 |
| 예약 재큐(검토) | `recover job`은 `recover booking`처럼 같은 예약의 다른 작업이 라이브인 동안 예약 작업을 거부합니다 | 한 예약의 조정 두 번 | `app.operator_requeue_job` | 그 함수 |
| 훈련 격리(검토) | 훈련 중 로컬 데이터베이스가 바뀌면 경고로 처리합니다. 로컬 스택의 일정이나 개발 서버가 쓸 수 있기 때문입니다 | 훈련 실패 처리 | `scripts/restore-drill.ts` | 그곳의 최종 점검 |
| 훈련 픽스처 | 생성된 호스트, 신원, 핸들, 설정, 다섯 가지 상태의 요청, 예약 링크, 전달, 작업, 명령 결과, 운영자 작업, 거부 구간을 담은 일반 SQL 파일이며 주소는 모두 `example.test`이고, `supabase test db`가 `supabase/tests/` 아래의 모든 SQL 파일을 실행하므로 `scripts/fixtures/`에 둡니다 | 통합 스위트를 원본에 실행하기 | `scripts/fixtures/restore-drill.sql` | 그 픽스처 |

### 운영 결정

| 결정 | 선택 | 대안 | 기록된 위치 | 바꾸는 방법 |
|---|---|---|---|---|
| 릴리스 프로젝트 점검 | 저장소를 프로젝트에 연결하지 않고 2026-10-23에 `supabase db query --linked --project-ref mriseqztcwmezvtawnbo`로 읽기 전용 쿼리를 실행했으며, CLI가 프로젝트에 임시 `cli_login_postgres` 로그인 역할을 만들었습니다 | 체크아웃을 프로젝트에 연결하기 | 설계 12; 제공자 설정 | — |
| 공유 프로젝트 상태 | 2026-10-23의 읽기 전용 쿼리에서 6단계의 `20261023024435_imessage_channel.sql`까지 모든 마이그레이션이 `anelszynxtvxoxqvzgqt`에 적용되어 있음을 확인했습니다(그날 사용자의 요청으로 푸시함; 6단계 운영 결정). `Deploy shared Supabase` 워크플로는 비밀이 없어 푸시마다 여전히 실패하는데도 그렇습니다. 이 단계는 마이그레이션을 하나 더 추가하며, 아직 적용되지 않았습니다 | 6단계와 7단계 마이그레이션이 빠져 있다고 가정하기 | 이 기록 | — |
| 독립 검토 | 별도의 검토 에이전트가 풀 리퀘스트 전에 브랜치의 코드를 읽었습니다. 높음 판정 하나(호스트 삭제가 예약 발송과 경합할 수 있음), 중간 판정 둘, 낮음 판정 셋을 회귀 테스트와 마이그레이션 하나와 함께 한 커밋으로 고쳤으며, 경합 자체에는 자동 테스트가 없습니다 | 풀 리퀘스트를 먼저 열기 | 이 기록("검토"로 표시된 행); 수정 커밋 | — |
| 워크플로 린트 | GitHub 릴리스에서 세션의 임시 디렉터리로 내려받은 `actionlint` 1.7.7로 두 배포 워크플로를 모두 점검했으며, 저장소나 CI에는 추가하지 않습니다 | 이번 변경에서 CI에 추가하기 | 이 기록 | — |
| 루트 도메인 | 반복하지 않음: `findmeatime.com`과 `release.findmeatime.com`은 2026-10-19부터 `findmeatime-release`에 있으며, 2026-10-23에 읽기 전용으로 확인했습니다 | 도메인 다시 연결 | 설계 12; 인수 기록 | — |

### 사용자 대기 항목

다음 단계는 되돌려도 취소할 수 없거나, 제공자 콘솔이 필요하거나, 공유 환경 또는 릴리스 환경을 바꾸기 때문에 수행하지 않았습니다. 이것이 릴리스 체크리스트이며, 릴리스가 필요로 하는 순서대로 나열하고 각 단계가 무엇에 의존하는지 적습니다.

1. D1–D14와 풀 리퀘스트에 대한 **팀원 검토**, 이어서 일반 병합(관리자 우회 없음).
2. `Deploy shared Supabase`용 **저장소 비밀과 변수**: 비밀 `SUPABASE_ACCESS_TOKEN`, `SUPABASE_DB_PASSWORD`, `WORKER_URL`, `WORKER_SECRET`, `GOOGLE_CLIENT_SECRET`과 변수 `SUPABASE_AUTH_SITE_URL`, `SUPABASE_AUTH_ADDITIONAL_REDIRECT_URLS`, `GOOGLE_CLIENT_ID`. 설정하기 전에는 `main`에 푸시할 때마다 워크플로가 실패합니다.
3. **공유 프로젝트의 이 단계 마이그레이션**(`20261023062139_operational_diagnostics.sql`, `20261023063140_operator_recovery.sql`, `20261023063957_data_stewardship.sql`, `20261023070353_operations_review_fixes.sql`): 2단계가 끝나면 워크플로로, 아니면 사용자의 승인 아래 `supabase db push --linked --dry-run` 뒤에 수동으로. 이전 마이그레이션은 모두 이미 적용되어 있습니다.
4. `findmeatime-release`로의 **`main` 프로덕션 배포**(깨끗한 체크아웃에서 `vercel deploy --prod`)로, `/privacy`를 포함한 6, 7, 8단계가 반영됩니다. 이어서 두 오리진에 `npm run perf:check`를, 그리고 `npm run admin -- diagnostics snapshot --operator <name> --project anelszynxtvxoxqvzgqt`를 실행합니다.
5. 팀이 거부 횟수를 원한다면 Vercel Production의 **`DIAGNOSTICS_REJECTIONS=1`**.
6. Cloudflare Email Routing 규칙으로 만든 **지원 별칭** `support@findmeatime.com`. `/privacy`가 이미 이를 명시합니다. 2026-11-02에 완료: `support` 규칙이 순환이 시작될 때까지 저장소 소유자의 인증된 주소로 전달하고, 시작된 뒤에는 당번 운영자에게 전달합니다.
7. **Google**: OAuth 앱을 **In production**으로 옮기고, 홈페이지 `https://findmeatime.com`, 개인정보 처리방침 `https://findmeatime.com/privacy-policy`(`/privacy` 고지), 이용약관 `https://findmeatime.com/terms-of-service`로 Calendar 스코프 검증을 제출합니다(4단계 필요). 코드가 요청하는 스코프만 정확히 선언합니다. 호스트용 `calendar.calendarlist.readonly`와 `calendar.events`, 요청자용 `calendar.events.readonly`, 그리고 `openid`, `email`, `profile`입니다. 프로토타입에서 남은 다른 스코프는 모두 제거하십시오. 제한된 스코프라 보안 평가가 필요해지는 Gmail 스코프도 포함합니다.
8. 프로덕션이 사용하는 프로젝트에서 `no-reply@findmeatime.com`으로 보내는 해당 Supabase Auth 알림용 **Cloudflare 사용자 정의 SMTP**.
9. **릴리스 프로젝트 `mriseqztcwmezvtawnbo` 비우기**: 1차 반복 프로토타입의 `fmat` 스키마, `pg_cron` 작업 17개, Vault 비밀 5개, Auth 사용자 2명, 마이그레이션 기록 143개, 그리고 CLI의 `cli_login_postgres` 역할. 파괴적이며, `fmat` 스키마가 사라지기 전에는 워크플로가 이 프로젝트를 거부합니다.
10. 필수 검토자와 릴리스 프로젝트의 비밀 및 변수를 갖춘 **GitHub 환경 `release`**(2단계와 같되 새 `WORKER_SECRET` 사용); Google OAuth 클라이언트에 `https://mriseqztcwmezvtawnbo.supabase.co/auth/v1/callback`을 추가하고, `main`에서 `Deploy release Supabase`를 실행합니다.
11. **프로덕션을 릴리스 프로젝트로 전환**: `findmeatime-release` Production의 `DATABASE_URL`, `SUPABASE_URL`, 키를 이 프로젝트로 돌리고 새 `TOKEN_ENCRYPTION_KEY`, `EVE_INTERNAL_SIGNING_KEY`, `AGENT_TOKEN_SIGNING_KEY`를 설정한 뒤 다시 배포하며, 실제 데이터가 생기면 [제공자 설정](03_provider_setup.md#backup-restoration)이 설명하는 대로 호스팅된 백업을 새 프로젝트에 복원합니다. 공유 프로젝트의 데이터는 옮겨 가지 않습니다.
12. **스테이징**: `findmeatime-dev`에 `APP_ORIGIN=https://dev.findmeatime.com`과 자체 키로 공유 프로젝트의 값을 주고 배포하며, 공유 워크플로의 `WORKER_URL`과 Auth 사이트 URL을 `dev.findmeatime.com`으로 옮깁니다.
13. **Photon**: 회선을 프로비저닝하고, 웹훅을 `https://findmeatime.com/photon/webhook`에 등록하고, 프로덕션에 `PHOTON_*` 변수를 설정합니다(6단계).
14. **AgentMail**: `findmeatime@agentmail.to`(받은편지함 세 개 제한에 막힘), 그 웹훅, `AGENTMAIL_*` 변수, 그리고 `npm run admin -- email-receiver register … --project <release ref>`를 만듭니다(7단계).
15. `findmeatime-release`의 **오래된 프로토타입 변수 제거**.
16. **프로덕션 인수**: [personal-agent 클라이언트](09_agent_clients.md)의 명명된 클라이언트 점검, 통제된 iPhone 실행, 실제 받은편지함 전달, 손님의 받은편지함 확인, 로그인한 설정을 [릴리스 요약](07_acceptance_record.md#release-summary)에 맞춰 기록하고, 이어서 `openspec archive operations-and-release`.
## 9단계 — `host-whatsapp-channel`

[제안서](../../openspec/changes/archive/2026-11-24-host-whatsapp-channel/proposal.md#decisions)는 D1–D13을 기록합니다. 팀은 WhatsApp Business를 프로덕션 Photon 프로젝트에 연결한 뒤인 2026-11-02에, 이제부터 WhatsApp을 통해 Android 호스트를 지원하기로 결정했습니다. 이 변경을 작성한 세션은 같은 날 그 결정에 따라 D1–D13을 채택했습니다. 이들은 팀원 검토를 기다리는 제안이며, 아직 이를 구현하는 코드는 없습니다. 추적 이슈: #66.

**이전 경위.** 2026-11-02에 이슈 #62와 PR #63이 iMessage 수신기가 플랫폼이 iMessage가 아닌 모든 이벤트를 버리도록 만들었습니다. 이 변경이 구현되기 전까지 회선으로 오는 WhatsApp 메시지는 확인 응답한 뒤 무시됩니다.

### 제품 결정

| # | 선택 | 대안 | 기록된 위치 | 바꾸는 방법 |
|---|---|---|---|---|
| — | (팀, 2026-11-02.) 옵트인 WhatsApp 채널로 Android 호스트를 지원합니다. 호스트의 채널만 다루며, 요청자는 웹과 이메일을 유지합니다. SMS, RCS, KakaoTalk, 개인 WhatsApp, WhatsApp 그룹, 요청자 메시징은 범위 밖으로 유지합니다 | Android를 계속 보류(2026-10-07 결정); Photon을 통한 SMS 또는 RCS; 한국 호스트를 위한 KakaoTalk | PRD 1, 3, 6, 9, 10절 | PRD를 먼저, 그다음 제안서. WhatsApp을 통한 요청자 메시징은 2026-11-04에 [`guest-whatsapp-link`](#guest-whatsapp-link)와 함께 들어왔습니다. SMS는 2026-11-26에 다시 들어왔습니다([SMS 채널 범위](#sms-채널-범위)) |
| D5 | iMessage와 WhatsApp을 가로질러 호스트당 활성 메시징 바인딩 하나. 다른 채널을 확인하면 카드의 안내 뒤에 이전 바인딩을 대체합니다 | 두 채널 동시 사용, 요약이 두 배가 되고 두 대화가 하나의 결정을 두고 경합할 수 있음 | 제안서; 설계 5; PRD FR-37 | PRD의 FR-37을 먼저, 그다음 `imessage_bindings_active_host_key`와 `confirmImessageLinkCommand` |
| D7 | Android는 WhatsApp만 받습니다. iPhone, iPad, Mac은 **대신 WhatsApp 사용(Use WhatsApp instead)**이 있는 iMessage를 받습니다. 그 밖의 컴퓨터는 호스트가 어떤 앱을 쓰는지 묻습니다 | 모든 호스트에게 묻기; 두 가지를 나란히 제공(한 번에 두 가지를 생각하게 되어 디자인 원칙에 어긋남) | 제안서; 설계 6 | `lib/contracts/messaging-channel.ts` |
| D9 | 창 밖에서는 `en_US` 유틸리티 템플릿 세 개를 사용합니다. 유일한 매개변수는 요청 참조이며, 요청자 이름, 시간, 장소는 없습니다. 호스트당 12시간에 최대 하나, 회선당 하루 최대 50개 | 모든 세부 정보를 담은 요약별 템플릿(비공개 텍스트가 Meta의 검토와 알림을 거침); 범용 템플릿 하나; 알림 없음(조용한 유실) | 제안서; 설계 8 | 설계 8, 그다음 `lib/server/whatsapp.ts`의 템플릿 이름과 WhatsApp Manager |
| D12 | 호스트 자신의 메시지와 카드의 문장이 있는 **확인 및 연결(Confirm and link)**이 옵트인입니다. `stop`은 연결을 해제합니다 | 별도의 옵트인 체크박스 | 제안서; 설계 8 | 설계 8과 카드의 문구 |

### 구현 결정

| 결정 | 선택 | 대안 | 기록된 위치 | 바꾸는 방법 |
|---|---|---|---|---|
| D1 | 클라우드 모드의 Spectrum `whatsapp_business` 공급자(`@spectrum-ts/whatsapp-business` 12.14.0, MIT)를 기존 `PHOTON_PROJECT_ID`와 `PHOTON_PROJECT_SECRET`으로 사용하며, WhatsApp 회선 하나를 `PHOTON_WHATSAPP_NUMBER`에 둡니다 | 우리 환경에 Meta 토큰을 두는 직접 모드; 네이티브 eve 채널(없으며, iMessage D1의 이유가 적용됨) | 제안서; 설계 1; 제공자 설정 | `lib/server/photon.ts` |
| D2 | 웹훅 하나와 서명 확인 한 번 뒤에 플랫폼에 따라 라우팅합니다. `inboundMessage`는 iMessage 전용으로 유지되고, `inboundWhatsAppMessage`는 모든 플랫폼 필드가 `whatsappbusiness`로 정규화되어야 합니다 | iMessage 확인을 넓히기; WhatsApp용 두 번째 웹훅(Photon은 등록된 모든 웹훅에 모든 플랫폼을 보냄) | 제안서; 설계 2 | `receivePhotonWebhook`과 `inboundWhatsAppMessage` |
| D3 | 발신자는 `message.sender.id`이며 `+` 없는 숫자입니다(8–15자리, 앞에 0 없음). 스페이스 ID는 이와 같아야 하고, `space.type`은 없거나 `dm`이어야 합니다. 해시는 `whatsapp:<digits>`이며 iMessage와 별도의 네임스페이스입니다 | iMessage 해시 재사용, 한 번호의 iMessage 바인딩이 WhatsApp 메시지와 일치하게 됨; `+` 형식을 별개의 발신자로 인정 | 제안서; 설계 3 | `normalizeWhatsAppSender` |
| D4 | 네 개의 `imessage_*` 테이블에 `channel` 열; 이름은 유지하고 이름 변경은 미룹니다 | `whatsapp_*` 테이블 네 개; pg-delta로 지금 이름 변경(프로덕션 테이블의 삭제와 생성) | 제안서; 설계 4 | `supabase/schemas/app/tables/imessage_*.sql` |
| D6 | 채널을 기록한 `FMAT-` 코드; `https://wa.me/<digits>?text=<message>`. 다른 채널의 코드는 시도를 무효로 하며, 서비스가 보내는 대체 코드는 제공하지 않습니다 | WhatsApp 전용 코드 계열; `api.whatsapp.com/send` 링크; 인증 템플릿을 통한 대체 경로 | 제안서; 설계 6 | `imessage.link.create`; `whatsAppLinkFor` |
| D8 | 발송 시점에 호스트의 마지막 메시지가 23시간 50분 이하일 때만 자유 형식 텍스트를 보냅니다. 그렇지 않을 때와 Meta 오류 131047에서는 행이 `window_closed`로 최종 상태가 되고 `/app`에 표시됩니다 | 보내고 Meta가 거부하게 두기; 호스트가 다시 쓸 때까지 메시지 보류 | 제안서; 설계 7 | `createImessageSendHandler`의 창 확인 |
| D10 | Meta 오류 매핑: 131047은 `window_closed`; 131026은 거부됨; 132xxx는 `template_unavailable`; 130429와 131056은 사용 불가로 보고 재시도. 불확실한 전송은 다시 보내지 않습니다 | 모든 오류 재시도 | 제안서; 설계 9 | `lib/server/whatsapp.ts`의 오류 맵 |
| D11 | 명령, 참조, 전달(`[WhatsApp] …`), 요약, 설정, 접수, 순서, 보존은 6단계와 같습니다. WhatsApp에는 **연락처에 추가(Add to contacts)**가 없습니다 | WhatsApp 전용 명령 집합; 결정을 위한 대화형 버튼 | 제안서; 설계 10 | 채널별 6단계 모듈 |
| D13 | 식별된 프로덕션 배포에서만 메시징합니다. 대역이 WhatsApp 전송, 템플릿, 131047에 응답합니다 | — | 제안서; 설계 10 | `lib/server/messaging.ts`; 대역 |
| D14 | (팀, 2026-11-04, 이슈 #88.) 호스트가 자기 말로 하는 승인은 iMessage와 같이 WhatsApp에서도 작동합니다(6단계 D23) | WhatsApp에서는 정확한 명령만 | 제안서; `host-whatsapp-channel` 델타 | 6단계 D23 |
| D15–D17 | (사용자, 2026-11-04.) WhatsApp 읽음 표시와 입력 중 표시는 `@photon-ai/whatsapp-business`의 `markRead(messageId, { typingIndicator })` 호출 하나로 처리하고, 감사 인사에는 ❤️ 반응을 보내며, 창 안의 결정 요약에는 우리가 정하고 제목에서는 절대 읽지 않는 ID(`a:<ref>-<version>` …)를 가진 답장 버튼을 최대 세 개 붙입니다. 웹훅에 ID가 없으면 `WHATSAPP_BUTTONS`로 꺼 둡니다 | Spectrum의 `typing` 콘텐츠(WhatsApp에서는 아무 동작 없음); Spectrum의 `poll` 버튼(메모리에 보관되는 `opt_N` ID); 템플릿 안의 버튼(새 Meta 검토 필요) | 제안서; 설계 11 | 설계 11 |
| 템플릿과 대체 제약(2.1) | 스키마는 강제할 수 있는 채널 규칙을 강제합니다. 대체 시도는 iMessage 전용이고, `template` 발신함 행은 WhatsApp 전용이며 템플릿 이름을 가져야 하고, 템플릿 행만 이름을 가집니다. 기존 행은 `imessage`가 기본값입니다 | 애플리케이션 코드에 맡기기 | `supabase/schemas/app/tables/imessage_{links,outbox}.sql`; `supabase/tests/whatsapp_channel.test.sql` | 해당 파일, 그다음 새 마이그레이션 |
| 수신기의 WhatsApp 그룹(2.2) | 대화가 그룹이거나 발신자와 같지 않은 WhatsApp 이벤트는 수신기가 영수증 없이 버립니다. iMessage 그룹 메시지는 저장되므로 거기에 올린 코드는 해당 시도를 무효로 합니다. WhatsApp 공급자는 일대일 대화만 지원하므로 그런 이벤트에는 답장할 대화가 없습니다 | iMessage처럼 그룹 영수증으로 저장 | `lib/server/whatsapp.ts`의 `inboundWhatsAppMessage` | 그 함수와 설계 3 |
| 채널이 답하기 전의 저장(2.2) | 작업 2.2부터 수신기는 WhatsApp 영수증을 저장합니다. 채널이 완성되기 전까지 영수증 작업은 이를 `ignored`로 기록하므로 WhatsApp 메시지는 iMessage 경로에 도달하지 않습니다 | 채널이 생기기 전에 라우팅; 끝날 때까지 아무것도 저장하지 않기 | `createImessageReceiptHandler` | WhatsApp 영수증을 처리하는 커밋에서 제거 |
| Meta 오류 코드(2.3) | `whatsAppSendFailure`는 오류, 그 원인, 메시지, 세부 정보, 컨텍스트에서 Meta 코드(`130xxx`–`132xxx`)를 읽고, 없으면 SDK 오류 클래스로 대체합니다. `RateLimitError`는 사용 불가, `AuthenticationError`는 거부됨, 그 밖은 불확실로 처리합니다 | 공급자 패키지가 문서화하지 않은 필드 하나만 신뢰; 모든 SDK 오류를 사용 불가로 처리(이미 나간 메시지를 다시 보낼 수 있음) | `lib/server/whatsapp.ts` | 합류 단계에서 Photon이 코드를 어디에 두는지 확인한 뒤 그 함수 |
| Meta가 나중에 보고하는 거부(2.3) | Cloud API는 전송을 수락한 뒤 상태 이벤트로 131047을 나중에 보고할 수 있으며, Photon은 이를 웹훅으로 전달하지 않으므로 그런 행은 `accepted`로 남습니다. 닫힌 창에서 텍스트가 나가지 않게 하는 것은 이 매핑이 아니라 발송 시점의 창 확인(D8)입니다 | 웹훅 설계 밖에서 SDK 스트림으로 상태 이벤트 구독 | 설계 9; 이 기록 | Photon이 상태 이벤트를 전달하기 시작하면 설계 9 |
| 공급자 패키지(2.3) | `@spectrum-ts/whatsapp-business` 12.14.0을 정확히 고정하고, 다른 Spectrum 패키지와 같은 TypeScript `overrides` 항목을 두며, `lib/server/photon.ts`에서만 동적 import로 불러오고, 전송마다 WhatsApp 공급자와 `telemetry: false`만 가진 Spectrum 인스턴스를 만듭니다. `npm audit`은 iMessage 패키지와 같은 `@photon-ai/otel` 권고를 통해 이를 moderate로 보고합니다 | 두 공급자가 하나의 인스턴스를 공유 | `package.json`; `lib/server/photon.ts` | `sendWhatsApp` |
| 카드 계약(3.1) | `GET /api/host/imessage`와 `/api/imessage/start`의 모든 상태는 `channels`(iMessage 회선과 WhatsApp 번호, 구성되지 않았으면 `null`)를 명시하고, 시도나 바인딩은 자신의 `channel`을 명시하며, `lineNumber`는 그 채널의 번호입니다. `received`에는 `replaces`가 추가되어, 확인하면 끝나게 될 바인딩의 다른 채널을 설계 5의 알림에 알려 줍니다. 두 채널 모두 구성되지 않았을 때만 카드를 사용할 수 없습니다 | WhatsApp용 두 번째 엔드포인트와 카드 | `lib/contracts/imessage.ts`; `readImessageStatus` | 해당 파일, 그리고 이를 읽는 카드 |
| 대체된 바인딩의 대기열(3.1) | 발신자를 확인하면 호스트의 이전 바인딩이 어느 채널이든 끝나고, 그 바인딩 앞으로 대기 중이거나 대기열에 있던 것은 연결 해제가 `unlinked`로 하듯이 즉시 범주 `replaced`로 `suppressed` 처리됩니다. 발송 작업에 맡기지 않습니다 | 발송 시점에만 억제 | `lib/server/imessage-links.ts`의 `bind`와 `suppressQueued` | `suppressQueued` |
| 채널별 거절 한도(3.1) | 발신자당 하루 한 번의 거절과 회선당 하루 200건은 채널마다 자기 회선이 있으므로 채널별로 셉니다 | 두 회선을 합쳐 한 번에 계산 | `refusalSentRecently` | 그 함수 |
| 연결 시점의 창 시작(4.1) | 새 바인딩의 `last_inbound_at`은 연결 메시지가 도착한 시각이므로, 연결된 메시지와 환영 메시지는 그 메시지가 연 창 안에 들어갑니다 | 호스트가 다시 쓸 때까지 비워 두기(환영 메시지에서 창이 닫혔음) | `lib/server/imessage-links.ts`의 `bind` | 그 insert |
| 바인딩 없는 답장(4.1) | 바인딩 없이 기록된 WhatsApp 답장(연결 답장이나 연동되지 않은 발신자에 대한 답장)은 23시간 50분 이내에 기록되었다면 창 안에 있는 것으로 셉니다. 답하려는 메시지를 처리할 때 함께 기록되기 때문입니다 | 답하려는 영수증을 조회 | `createImessageSendHandler` | select의 `fresh` 열 |
| 템플릿 한도(4.1) | 호스트당 12시간 확인은 보냈든 아니든 모든 템플릿 행을 세고, 회선당 개수는 지난 24시간의 모든 템플릿을 포함합니다. 둘 다 하나의 어드바이저리 락 아래에서 읽으므로, 요약 두 건이 동시에 닫혀도 템플릿은 하나만 대기열에 들어갑니다 | 수락된 템플릿만 세기 | `lib/server/imessage-outbox.ts`의 `queueTemplate` | `TEMPLATE_HOST_HOURS`, `TEMPLATE_DAILY_LIMIT` |
| 요청 참조(4.1) | 발신함은 `main`에서 PR #75가 옮겨 둔 `lib/server/request-ref.ts`의 `requestRef`로 템플릿에서 요청을 이름으로 가리키며, 명령 모듈을 가져오지 않습니다(이 변경이 열려 있는 동안 옮겨졌고, 이 변경은 한동안 자체 사본을 두었습니다) | 요약을 기록할 때 참조 계산 | `lib/server/request-ref.ts` | — |
| 두 채널의 `stop`(4.2) | `stop`과 `unlink`는 WhatsApp과 마찬가지로 iMessage에서도 정확한 명령이므로 파서는 하나로 유지됩니다. 이 명령은 영수증의 트랜잭션 안에서 바인딩을 끝내고, 그 바인딩 앞으로 대기열에 있던 것을 억제하며, 바인딩에 묶이지 않은 확인 메시지 하나를 대기열에 넣어 그대로 나가게 합니다 | WhatsApp 전용 명령; "stop"을 어시스턴트에 전달 | `lib/server/imessage-commands.ts`의 `executeCommand` | `parseCommand`와 그 case |
| 지침(4.2) | 호스트 채널 조각은 두 접두사를 모두 다루고 WhatsApp 규칙 하나를 더합니다. 창이 닫힐 수 있으므로 나중에 호스트에게 먼저 쓰겠다고 약속하지 않습니다 | WhatsApp용 두 번째 지침 파일 | `agent/instructions/host-imessage.ts` | 그 파일 |
| 상태의 전달 사유(4.2) | 연결된 카드의 `delivery`는 바인딩 앞으로 간 최근 메시지가 창이나 Meta에 의해 중단되었을 때 `reason`(`window_closed`, `template_unavailable`)을 명시하며, 억제된 그 행도 실패한 전달로 셉니다 | 실패로만 표시 | `readImessageStatus`; `ImessageDelivery` | 해당 항목, 그리고 카드 |
| 다시 전환(3.2) | Android가 아닌 모든 기기에서 WhatsApp 화면은 iPhone의 iMessage 화면이 **대신 WhatsApp 사용(Use WhatsApp instead)**을 제공하듯 **대신 iMessage 사용(Use iMessage instead)**을 제공합니다. 전환은 "none" 상태와 코드가 대기 중일 때 보이며, 전환하면 새 코드가 만들어져 대기 중이던 코드는 무효가 됩니다 | 한 방향 전환 | `lib/contracts/messaging-channel.ts`의 `otherChannel`; 카드와 연결 단계 | `otherChannel` |
| 랜딩의 시작(3.2) | 기기 규칙을 적용하지 않는 랜딩에서는 `/?flow=whatsapp`만이 WhatsApp을 고릅니다. 이 브라우저에 이미 있는 시도는 자기 채널을 유지합니다. 작은 글씨는 "By sending, you agree to get WhatsApp messages from Thyme about your meetings. Reply STOP to stop anytime."입니다 | 랜딩에 기기 규칙 적용(설계 10의 미해결 질문) | `apps/web/app/_components/ink/imessage-start.tsx`, `copy.ts` | 해당 파일 |
| 화면 문구(3.2) | 앱 질문은 "Which app do you use on your phone?"("휴대폰에서 어떤 앱을 쓰나요?"), 전환은 "Use {app} instead"("대신 {app} 쓰기"), 대체 문구는 "This replaces your {app} link."("기존 {app} 연결을 대신해요."), 컴퓨터의 WhatsApp 패널은 "Open WhatsApp here"(WhatsApp 웹 또는 데스크톱 앱)를 제공하고, 카드의 사용 불가 오류는 채널 중립적이며, `/app` 메뉴 항목은 "iMessage"로 유지됩니다 | 다른 문구 | `apps/web/app/_components/ink/copy.ts`; `imessage-card.tsx` | 해당 파일 |
| 전달 알림(3.2) | 연결된 카드는 `window_closed`에 "Not sent on WhatsApp: you haven't written for a day. Send Thyme any message to pick up here, or check your requests below."를, `template_unavailable`에 "A WhatsApp notice couldn't be sent. Your requests are all here in Find Me a Time."를 보여 주고, 다른 실패는 기존 문구를 유지하되 채널을 이름으로 가리킵니다 | 일반적인 실패 문구 하나 | `imessage-card.tsx`의 `deliveryNotice` | 그 함수 |
| WhatsApp 색(3.2) | 잉크 화면은 iMessage 파랑 옆에서 WhatsApp을 아이콘과 초록 말풍선(`#008069`)으로 표시합니다 | Thyme 색만 사용 | `apps/web/app/_components/ink/ink.css`, `icons.tsx` | 해당 파일 |
| iMessage e2e 사용자 에이전트(3.2) | iMessage 브라우저 여정은 Mac 사용자 에이전트로 실행합니다. WhatsApp이 구성되어 있으면 Playwright의 기본 Windows 에이전트가 앱 질문을 먼저 받기 때문입니다 | 그 스위트에서 WhatsApp 번호 해제 | `tests/e2e/imessage-link.test.ts` | 그 파일 |
| 게스트 시도는 iMessage 유지(병합) | PR #75(게스트 iMessage)를 병합한 뒤, 요청(게스트의 요청)에 속한 연결 시도는 제약에 따라 iMessage여야 합니다. WhatsApp을 통한 요청자 메시징은 범위 밖이기 때문입니다. WhatsApp 해시는 자체 네임스페이스를 가지므로 게스트 바인딩은 WhatsApp 발신자와 일치하지 않습니다 | 애플리케이션 코드에 맡기기 | `supabase/schemas/app/tables/imessage_links.sql`의 `imessage_links_request_channel` | 요청자 WhatsApp을 추가하는 변경과 함께 그 제약. 2026-11-04에 [`guest-whatsapp-link`](#guest-whatsapp-link) D1이 대체했으며, 이는 게스트의 시도에 `whatsapp`을 허용합니다 |

### 운영 결정

| 결정 | 선택 | 대안 | 기록된 위치 | 바꾸는 방법 |
|---|---|---|---|---|
| 회선 없는 출처 | 설계는 2026-11-02에 npm tarball의 `@spectrum-ts/whatsapp-business` 12.14.0과 Photon 문서를 읽었습니다. WhatsApp 메시지는 보내거나 받지 않았으므로, 플랫폼 철자와 발신자 형식은 합류 단계에서만 확인됩니다 | 사용자에게 막혀 있는 테스트 메시지 전송 | 설계 맥락 | — |
| 계획만 | 이 풀 리퀘스트는 문서와 OpenSpec 변경만 바꾸며, 코드, 스키마, 구성은 없습니다 | 레인 A를 곧바로 구현 | 계획 9단계 | — |
| Supabase CLI | 마이그레이션은 AGENTS.md가 명시한 2.119.0이 아니라 이 기기에 설치된 Supabase CLI 2.122.0으로 생성하고 체인을 다시 구성했습니다. 생성된 SQL은 열과 제약만 추가하며, 다시 구성한 스택에서 `supabase test db`가 통과합니다 | 마이그레이션 하나를 위해 CLI 낮추기 | 이 기록 | 팀이 고정된 버전으로 생성하기를 원하면 2.119.0으로 다시 생성 |
| 한국어 미러 어긋남 | 네 개의 미러(`03_provider_setup`, `04_page_list`, `05_host_onboarding_flow`, `08_decision_log`)는 이 변경 이전에 이미 영어 원문과 몇 줄 어긋나 있었습니다. WhatsApp 줄은 내용에 따라 배치했고, 이전의 어긋남은 별도 작업으로 남깁니다 | 여기서 이전의 어긋남 바로잡기 | 이 기록 | 그 파일들에 대한 미러 작업 |
| `main`과의 병합 | `origin/main`의 `fdd09ac6`(PR #75, 게스트 예약)을 이 브랜치에 일반 병합으로 합쳤습니다. iMessage 테이블, 발신함, 연결, 명령의 충돌은 양쪽을 모두 유지했고, 마이그레이션은 병합된 체인에 맞춰 `20261103150235_whatsapp_channel.sql`로 다시 생성했습니다. `main`의 모든 마이그레이션보다 늦으므로 단순한 `supabase db push`로 적용되며, 병합된 체인에서 `supabase db reset --local`과 `supabase test db`가 통과합니다 | 리베이스(작업 규칙이 배제함) | 이 기록 | — |
| WhatsApp 번호와 등급 | 사용자가 2026-11-04에 WhatsApp Business 번호는 +1 711-454-9153(`PHOTON_WHATSAPP_NUMBER=17114549153`)이고 메시징 한도는 24시간당 고객 250명이라고 알려 주었습니다. 템플릿이 유일한 비즈니스 발신 메시지이므로 `PHOTON_WHATSAPP_TEMPLATE_DAILY_LIMIT`는 그 한도보다 낮은 기본값 50을 유지합니다 | 템플릿 한도를 등급까지 올리기 | 제공자 설정, WhatsApp Business | Vercel Production의 `PHOTON_WHATSAPP_TEMPLATE_DAILY_LIMIT` |
| 템플릿 문구 (2026-11-04) | 각 템플릿 본문은 참조를 한 번만 언급합니다("Reply request {{1}} …"). WhatsApp Manager는 변수가 반복되는 본문을 제출받지 않기 때문입니다. 코드는 매개변수 하나를 보내므로 그대로입니다 | 같은 값의 매개변수 두 개, 전송 코드가 바뀌게 됩니다 | 설계 8 | 설계 8과 WhatsApp Manager, 매개변수가 바뀌면 `lib/server/imessage-outbox.ts`의 `contentOf` |
| 두 번째 WhatsApp 회선 제거 (2026-11-04) | 사용자가 Photon 프로젝트에 연결해 두었던 +1 555-701-1140을 사용자의 요청에 따라 `photon spectrum lines rm`으로 제거했으므로, 설계 1이 요구하는 대로 제공자에는 발신할 회선이 하나뿐입니다 | 둘 다 유지하기, 다른 번호로 답장이 나갈 수 있게 됩니다 | 설계 1 | — |

### 사용자 대기 항목

다음 단계는 제공자 콘솔을 바꾸거나, 사람에게 메시지를 보내거나, 공유 환경 또는 릴리스 환경을 바꾸기 때문에 수행하지 않았습니다:

- **Meta WhatsApp Manager**: 설계 8의 템플릿 세 개는 2026-11-04에 사용자의 요청으로 영어(미국)의 유틸리티로, 샘플 `K7Q2MX`와 함께 제출되었으며 **검토 중**입니다. Meta가 `{{1}}`을 반복하는 본문을 거부했으므로 각 본문은 이를 한 번만 사용합니다(설계 8). 번호에는 아직 표시 이름 **Astia**가 표시됩니다. Meta는 2026-11-03 16:21 UTC에 "Find Me a Time"을 승인했지만 적용하려면 번호를 다시 등록해야 하며, 사용자가 Photon에 이를 요청했습니다. 비즈니스 검증도 아직 남아 있습니다.
- **모든 WhatsApp 메시지 전송**, 합류 단계의 이벤트 하나 수집과 Android 인수 실행을 포함합니다.
- **Android에서의 프로덕션 점검**(AC-29부터 AC-31), AC-31에는 템플릿이 필요합니다.
- **2026-11-04에 사용자의 요청으로 완료:** 병합 시 `Deploy shared Supabase` 워크플로가 `20261103150235_whatsapp_channel.sql`을 `anelszynxtvxoxqvzgqt`에 적용했고(`44c71257`, 성공), `findmeatime-release` Production에 `PHOTON_WHATSAPP_NUMBER=17114549153`을 추가했으며, `44c71257`의 `main`을 깨끗한 분리 체크아웃에서 `vercel deploy --prod`로 배포해 `https://findmeatime.com`에 별칭을 연결했습니다. 이후 읽기 전용 점검: `/`와 `/?flow=whatsapp`가 200으로 응답하고, `GET /api/imessage/start`가 두 채널을 모두 명시하며(`"whatsapp":"17114549153"`), 서명 없는 `POST /photon/webhook`은 거부됩니다. Photon 프로젝트는 읽기만 했고(`photon projects ls`: `imessage, whatsapp_business`) 아무것도 바꾸지 않았습니다.
- **병합**: PR #79는 사용자의 요청으로 팀원 승인 없이 관리자 우회로 스쿼시 병합했습니다.
- D1–D13과 설계의 미해결 질문에 대한 **팀원 검토**.

## 10단계 — `host-telegram-channel`

[제안서](../../openspec/changes/archive/2026-11-24-host-telegram-channel/proposal.md#decisions)는 D1–D13을 기록합니다. 2026-11-04에 사용자가 봇 `@findmeatime_bot`을 만들고 호스트 채널을 Telegram에 구성해 달라고 요청했습니다. 이 변경을 작성한 세션은 같은 날 D1–D13을 채택했습니다. 이들은 팀원 검토를 기다리는 제안입니다. 레인 A(작업 2.1–2.4)는 그 검토에 앞서 사용자의 요청으로 웹훅, 레코드, Bot API 전송을 구현하고, 레인 B(작업 3.1과 3.2)는 카드, 연동 단계, `/?flow=telegram`에서 Telegram 보낸 사람을 연결합니다. 레인 C(작업 4.1–4.3)는 버튼, Telegram 부가 기능, 채널의 동작을 구현합니다. 추적 이슈: #111.

**이전 경위.** 2026-11-03에 Meta가 9단계의 WhatsApp Business 계정을 "허용되는 사용 정책 위반"을 이유로 메시지를 한 건도 보내기 전에 비활성화했고, 2026-11-04에 사용자의 요청으로 프로덕션에서 `PHOTON_WHATSAPP_NUMBER`를 제거했으므로 카드는 iMessage만 제공합니다([제공자 설정](03_provider_setup.md#whatsapp-business), PR #110).

### 제품 결정

| # | 선택 | 대안 | 기록된 위치 | 바꾸는 방법 |
|---|---|---|---|---|
| — | (사용자, 2026-11-04.) 모든 기기의 호스트를 위한 호스트 채널로, 봇과의 옵트인 Telegram 대화를 추가합니다. 호스트의 채널만 다루며, 요청자는 웹과 이메일을 유지합니다. 그룹, 채널, Mini App, Telegram 로그인, 결제는 범위 밖으로 유지합니다 | Meta의 검토를 기다리기; 새 WhatsApp 포트폴리오(제재 회피) | PRD 1, 3, 10절 | PRD 1절 |
| D5 | 9단계 D5처럼 iMessage, WhatsApp, Telegram을 가로질러 호스트당 활성 메시징 바인딩 하나 | 여러 채널 동시 사용 | 제안서; 설계 5 | 바인딩 인덱스 |
| D7 | 모든 기기에서 Telegram: Android는 구성되어 있으면 **대신 Telegram 사용(Use Telegram instead)**이 있는 WhatsApp, 아니면 Telegram을 받고, Apple 기기는 **대신 Telegram 사용(Use Telegram instead)**이 있는 iMessage를 받으며, 그 밖의 컴퓨터는 구성된 채널 중에서 묻습니다 | Android에서만 Telegram; 모든 곳에서 Telegram 우선 | 제안서; 설계 6 | `lib/contracts/messaging-channel.ts` |
| D8 | `callback_data`가 요청과 제안 버전을 명시하는 **Approve**, **Decline**, **Show details** 인라인 버튼. 탭은 정확한 명령이며 바인딩된 발신자의 것만 받아들이고, 오래된 버전은 아무것도 결정하지 않습니다 | 입력한 명령만; 요청은 명시하되 버전은 명시하지 않는 버튼 | 제안서; 설계 7; PRD 10절 | 설계 7 |
| D10 | 명령 메뉴, 입력 중 표시, 아무것도 필요 없는 알림의 무음 전달, 일반 텍스트를 사용합니다. 사용하지 않음: Mini App, Telegram 로그인, 그룹, 연락처 요청, 결제, `protect_content` | Markdown 또는 HTML 서식; 결정을 위한 Mini App | 제안서; 설계 8 | 설계 8 |
| D13 | **확인 및 연결(Confirm and link)** 전에 카드가 Telegram이 봇 대화를 자사 서버에 보관한다고 안내하며, 개인정보 처리방침이 Telegram을 명시합니다 | 안내 없음 | 제안서; 설계 11 | 카드의 문구; `/privacy` |

### 구현 결정

| # | 선택 | 대안 | 기록된 위치 | 바꾸는 방법 |
|---|---|---|---|---|
| D1 | `lib/server/telegram.ts`에서 `fetch`로 쓰는 Bot API, 대역용 `TELEGRAM_BOT_TOKEN`, `TELEGRAM_BOT_USERNAME`, `TELEGRAM_API_URL`; SDK는 쓰지 않음 | Vercel Function이 유지할 수 없는 지속적인 Fusor WebSocket(`wss://fusor-ws.spectrum.photon.codes/v1/subscribe`)으로 업데이트가 도착하는 `@spectrum-ts/telegram` 12.14.0; 오래 실행되는 워커 | 제안서; 설계 1 | 설계 1 |
| D2 | 에이전트 서비스의 `POST /telegram/webhook`; `X-Telegram-Bot-Api-Secret-Token`이 `TELEGRAM_WEBHOOK_SECRET`과 같아야 함; `200` 전에 `update_id`를 키로 하는 영수증; `message`, `callback_query`, 차단을 뜻하는 `my_chat_member`만; `npm run telegram:webhook`이 이를 등록 | Telegram을 Photon 웹훅으로 라우팅; 시크릿 없음 | 제안서; 설계 2 | `agent/channels/telegram.ts` |
| D3 | 발신자는 `from.id`; 대화 ID가 발신자와 같은 비공개 대화만, 봇은 제외; `telegram:<id>`로 해시; 확인용으로 이름과 `@username`을 표시; 전화번호는 받지 않음 | `request_contact`로 전화번호 요청 | 제안서; 설계 3 | `lib/server/telegram.ts` |
| D4 | 네 개의 `channel` 검사에 `telegram` 추가; 영수증 메시지 ID는 `update:<update_id>`; 테이블 이름은 유지 | `telegram_*` 테이블 | 제안서; 설계 4 | 스키마 파일 |
| D6 | `https://t.me/findmeatime_bot?start=<code>`; `/start <code>` 또는 코드만 보내면 Telegram 시도가 완료됨; `/start`만 보내면 연동되지 않은 발신자 응답을 받음; 컴퓨터에는 QR과 **복사(Copy)** | 봇이 먼저 보내는 코드 | 제안서; 설계 6 | `lib/contracts/messaging-channel.ts` |
| D9 | 결정되었거나 철회되었거나 대체된 제안의 버튼은 Telegram의 48시간 편집 제한 안에서 `editMessageReplyMarkup`으로 제거하고 텍스트는 유지 | 텍스트 편집; 버튼을 그대로 두기 | 제안서; 설계 7 | 발신함 |
| D11 | Bot API 결과: `403`은 `blocked`로 거부되며 바인딩 종료; `400`은 거부; `429`는 `retry_after` 뒤에 사용 불가; `5xx`나 쓰기 후 타임아웃은 불확실이며 다시 보내지 않음; 한 대화에는 전송 사이 1초 간격; 4,096자를 넘는 텍스트는 분할 | 모든 오류 재시도 | 제안서; 설계 9 | 전송 |
| D12 | 명령, 참조, 호스트 자신의 말로 하는 승인, 전달(`[Telegram] …`), 요약, 설정, 접수, 순서, 보존은 6단계와 같음; 창도 템플릿도 없음 | Telegram 전용 명령 집합 | 제안서; 설계 10 | 6단계 D8–D14 |

### 운영 결정

| 결정 | 선택 | 대안 | 기록된 위치 | 바꾸는 방법 |
|---|---|---|---|---|
| 봇 업데이트 없는 출처 | 설계는 2026-11-04에 Photon의 Telegram 문서, npm의 `@spectrum-ts/telegram` 12.14.0과 `@spectrum-ts/core` 12.14.0, Telegram Bot API 레퍼런스를 읽었습니다. 서비스에 도착한 업데이트가 없으므로 픽스처는 합류 단계에서 확인됩니다 | 실제 업데이트를 기다리기 | 설계 맥락 | 작업 5.1 |
| 봇 자격 증명 | 사용자가 2026-11-04에 메인 체크아웃의 `.env`에 `TELEGRAM_BOT_TOKEN`과 `TELEGRAM_BOT_USERNAME`(`findmeatime_bot`)을 넣었습니다. 에이전트 세션은 토큰을 읽거나 출력하거나 복사하지 않으며, 사용자가 Vercel Production에 설정합니다 | 에이전트가 설정 | 제공자 설정 | — |
| 계획만 | 이 풀 리퀘스트는 문서와 OpenSpec 변경만 바꾸며, 코드, 스키마, 구성은 없습니다 | 레인 A를 곧바로 구현 | 계획 10단계 | — |

### 레인 A 구현 결정

2026-11-04에 작업 2.1–2.4를 구현하면서, D1–D13에 대한 팀원 검토에 앞서 사용자의 요청으로 내린 결정입니다. 아직 팀원 검토를 받지 않았습니다.

| 결정 | 선택 | 대안 | 기록된 위치 | 바꾸는 방법 |
|---|---|---|---|---|
| 스키마 변경(작업 2.1) | 네 개의 `channel` 검사만 바뀝니다. pg-delta가 각 검사를 삭제하고 다시 추가하며, 테이블, 열, 행은 건드리지 않습니다. `edit_markup`과 그 밖의 레인 C 발신함 종류는 레인 C를 기다립니다. 로컬 머신에 있는 Supabase CLI 2.122.0(저장소는 2.119.0을 지정)으로 생성했으며, 결과물은 평범한 제약 조건 SQL입니다 | 레인 C 발신함 종류를 지금 추가; 손으로 쓴 마이그레이션 | `supabase/migrations/20261104050046_telegram_channel.sql`, `supabase/tests/telegram_channel.test.sql` | 새 마이그레이션 |
| 업데이트 세부 정보가 있는 곳(작업 2.2) | Telegram 수신 기록은 `text_ciphertext`에 JSON 봉투 하나를 봉인합니다: 텍스트(또는 콜백 데이터), 보낸 사람의 이름과 `@username`, 그리고 `answerCallbackQuery`와 버튼 제거에 필요한 콜백의 ID와 메시지 ID입니다. `openTelegramText`가 이를 다시 읽습니다 | `imessage_receipts`에 봉인된 열을 새로 추가; 텍스트만 남기고 콜백 ID를 잃기 | `lib/server/telegram.ts` | `sealedTelegramText`와 마이그레이션 |
| 콘텐츠 유형(작업 2.2) | `text`, `command`(앞의 `/`), `callback`, `blocked`(`my_chat_member` kicked), `attachment`(미디어), `other`(둘 다 아닌 메시지) | 텍스트가 아닌 메시지를 웹훅에서 버리기 | `lib/server/telegram.ts` | `inboundTelegramUpdate` |
| 수신 모듈과 응답(작업 2.2) | `photon-receiver.ts` 옆의 `lib/server/telegram-receiver.ts`가 웹훅 ID `telegram`으로 `storeReceipt`를 공유합니다. 시크릿이 설정되지 않으면 틀린 시크릿과 마찬가지로 `401`로 답합니다. 256 KB를 넘는 본문, JSON이 아닌 본문, 숫자 `update_id`가 없는 본문은 `400`으로 답합니다. 다시 전달된 `update_id`는 페이로드와 관계없이 `200`으로 답하며(`409`는 Telegram이 하루 동안 다시 보내게 하므로), 새로 저장하는 것은 없습니다. 저장 실패는 `500`으로 답합니다 | Photon처럼 구성되지 않았을 때 `404`; 페이로드가 바뀌면 `409` | `lib/server/telegram-receiver.ts` | 그 파일 |
| 채널 유형(작업 2.2) | 수신 기록과 해시를 위한 `StoredChannel` 유형(`MessagingChannel`에 `telegram`을 더한 것). `MessagingChannel`, `isMessagingChannel`, 기기 규칙은 레인 B가 Telegram을 제공할 때까지 iMessage와 WhatsApp에 머물러, 레인 A에서는 화면이 바뀌지 않습니다 | 지금 `MessagingChannel`을 넓히기(연결 화면과 `imessage.link.create`에 영향) | `lib/contracts/messaging-channel.ts` | 레인 B(작업 3.2) |
| 레인 B와 C 이전의 수신 기록(작업 2.2) | 수신 기록 작업은 Telegram 수신 기록을 `ignored`로 기록하고 비우며 아무 답도 보내지 않습니다. 9단계가 작업 2.2에서 WhatsApp에 한 것과 같습니다 | Telegram 텍스트를 곧바로 iMessage 경로로 처리 | `lib/server/imessage-receipts.ts` | 작업 3.1과 4.1 |
| 클라이언트와 전송(작업 2.3) | `botApiClient`는 메시징 게이트 아래에서 10초 제한 시간으로 `{endpoint}/bot{token}/{method}`에 게시합니다. `TELEGRAM_API_URL`은 `PHOTON_API_URL`처럼 프로덕션 밖에서만 적용됩니다. `telegramTransport`는 발신함의 기존 전송 인터페이스를 따르므로 Telegram 행도 같은 확보, 동결, 네 가지 결과를 거치며, 발신함이 행의 채널로 이를 고릅니다. 401 또는 404(잘못된 토큰)는 `provider_authentication`으로, 그 밖의 4xx는 `provider_rejected`로 거부됩니다 | Telegram 전용 발신함; 프로덕션에서 대역 URL 적용 | `lib/server/telegram.ts`, `lib/server/imessage-outbox.ts` | 그 파일들 |
| 긴 텍스트 나누기(작업 2.3) | 4,096자를 넘는 텍스트는 발신함 행 하나 안에서 문단 나눔, 줄 바꿈, 공백 순으로 나누어 1초 간격의 순서 있는 `sendMessage` 호출로 보냅니다. 한 부분이 수락된 뒤의 실패는 `uncertain`이므로 어떤 부분도 반복되지 않습니다. 설계 9는 "순서 있는 행으로"라고 했지만, 행 하나가 행 사이 순서 지정 없이 순서를 지키며 턴 응답은 어차피 2,000자로 제한됩니다 | 부분마다 행 하나; 별도 작업이 순서를 어겨 보낼 수 있음 | `splitTelegramText`, `telegramTransport` | 설계 9 |
| 대화 간격과 속도 제한(작업 2.3) | 확보 단계에서 대화별 권고 잠금을 잡고 마지막 전송으로부터 최소 1초 뒤인 대화의 다음 슬롯을 `dispatched_at`에 예약하며, 작업은 보내기 전에 그때까지 기다립니다. `429`는 행을 `queued`(`rate_limited`)로 되돌리고 `retry_after` 뒤에 실행될 새 작업을 게시하며, 시도 횟수는 쓰지 않고, 최대 10번까지만 허용된 뒤에는 일반 실패 시도가 됩니다 | 예약 없이 잠자기(동시 작업 둘이 모두 건너뜀); 작업 자체의 백오프(`retry_after`를 무시함) | `lib/server/imessage-outbox.ts` | `telegramSlot`, `RATE_LIMIT_RETRIES` |
| 차단된 전송(작업 2.3) | `403`은 행을 `blocked`로 실패시키고, 그 연결을 끝내며(`unlinked`, 봉인된 값 삭제), 그 연결의 대기 및 큐 행을 `blocked` 범주로 억제합니다. 사용자가 봇을 차단했으므로 확인 메시지는 보내지 않습니다. `my_chat_member` kicked 수신 기록은 레인 C부터 연결을 끝냅니다 | 중지 확인 메시지 보내기 | `lib/server/imessage-outbox.ts`의 `endBlockedBinding` | 작업 4.2 |
| 대역(작업 2.3) | 형제 파일 `tests/integration/support/fake-telegram.ts`가 `/bot<token>/<method>`에서 일곱 가지 메서드에 답하고, 각 호출을 토큰과 함께 기록하며, `403`(호출별 또는 차단된 대화별), `retry_after`가 있는 `429`, `400`, `5xx`, 끊긴 응답을 위한 스위치를 갖습니다 | `fake-photon.ts`의 Telegram 분기 | `tests/integration/support/fake-telegram.ts` | 그 파일 |
| 웹훅 스크립트(작업 2.4) | `scripts/telegram-webhook.mjs`(`npm run telegram:webhook`, `npm run admin`처럼 `.env`에 이어 `.env.local`을 읽음)는 아무것도 호출하기 전에 `https://findmeatime.com` 이외의 출처, `A–Z a–z 0–9 _ -` 32~256자를 벗어난 시크릿, 없는 토큰, 루프백이 아닌 `TELEGRAM_API_URL`을 거부합니다. `getWebhookInfo`의 URL, 업데이트 유형, 연결 수, 대기 건수, 마지막 오류를 출력하고 모든 메시지에서 토큰을 지웁니다 | 다른 호스트를 위한 `--force`; CI에서 등록 | `scripts/telegram-webhook.mjs` | 그 파일 |

### 레인 B 구현 결정

2026-11-04에 작업 3.1과 3.2를 구현하면서, D1–D13에 대한 팀원 검토에 앞서 사용자의 요청으로 내린 결정입니다. 아직 팀원 검토를 받은 것은 없습니다.

| 결정 | 선택 | 대안 | 기록된 위치 | 바꾸는 방법 |
|---|---|---|---|---|
| Telegram 이름이 있는 곳(작업 3.1) | `imessage_links`와 `imessage_bindings`의 널 허용 `sender_ciphertext` 옆에 `sender_name_ciphertext`를 두고, 보낸 사람과 같은 컨텍스트로 봉인해 **Confirm and link**와 연결된 카드에 쓸 "First (@username)"을 담습니다. `BEFORE INSERT OR UPDATE` 트리거(`app.clear_sender_name`)가 `sender_ciphertext`가 지워질 때마다 이름도 지우고, 검사가 보낸 사람 없는 이름을 거부하므로 종료, 연결 해제, `stop`, 차단된 봇, 정리는 바꿀 필요가 없습니다 | 발신함이 대화 ID로 읽는 봉인된 보낸 사람 안에 이름 넣기; 답장이 읽는 `space_ciphertext`에 이름 넣기; 바인딩에 이름을 두지 않아 연결된 카드가 사용자 ID의 네 자리를 보여주기 | `supabase/migrations/20261104054324_telegram_sender_name.sql`, `supabase/tests/telegram_sender_name.test.sql` | 새 마이그레이션 |
| 컴퓨터에서 Telegram 열기(이슈 #369, 2026-11-23) | 컴퓨터에서 **Open Telegram**은 시작 링크를 새 탭(`target="_blank"`)에서 열고, 휴대폰에서는 같은 탭을 유지합니다. `telegram.me`는 Telegram의 실행 페이지로, 같은 탭에서는 Start를 기다리던 페이지를 대체해 **Is this you?**가 나타나지 않았습니다 | 코드가 도착하면 봇이 답하는 것으로, 그러면 봇의 첫 메시지가 환영 메시지가 아니게 됩니다(D6); 모든 앱 링크를 새 탭에서 여는 것으로, WhatsApp과 Messages에는 여기서 필요하지 않습니다 | 설계 6 | `lib/contracts/messaging-channel.ts`의 `appLinkTarget` |
| Telegram으로 연결되는 것(작업 3.1) | iMessage처럼 텍스트나 명령 메시지의 어디에 있든 `FMAT-` 코드: 시작 링크의 `/start <code>`, `/start@bot <code>`, 코드만 입력한 경우. 코드는 Telegram 시도만 완료하며 그 코드가 가리키는 다른 시도는 무효로 만듭니다. 버튼 탭이나 차단 업데이트는 연결이 아닙니다 | 정확한 `/start <code>`만 | `lib/server/imessage-receipts.ts`의 `telegramLinking` | 그 함수 |
| 코드 없는 `/start`(작업 3.1) | 활성 Telegram 바인딩이 없는 보낸 사람이 페이로드 없이 또는 코드가 아닌 페이로드로 `/start`를 보내면, 보낸 사람당 하루 최대 한 번 `CHANNEL_TEXTS.unlinkedTelegram`(findmeatime.com/app을 안내)으로 답하며 이는 Telegram의 다른 거부와 함께 셉니다. 연결된 호스트의 `/start`는 레인 C에 맡깁니다 | 모든 `/start`에 답하기; 침묵 | `telegramLinking` | 그 함수 |
| 코드가 도착해도 답하지 않음(작업 3.1) | 보낸 사람을 기록하는 Telegram 코드는 아무것도 큐에 넣지 않으며, `/?flow=telegram` 시작에서 온 시도도 마찬가지입니다. **Confirm and link** 뒤의 환영 메시지가 봇의 첫 메시지입니다(설계 6, 명세의 "Link from a phone"). 시작 페이지와 카드가 폴링하므로 iMessage 시작에서 답장에 넣던 로그인 링크는 필요 없습니다. 거부된 코드에는 `LINK_TEXTS.refusedTelegram`으로 답합니다 | iMessage의 "Got it" 답장 | `lib/server/imessage-links.ts`의 `receiveLinkCode` | 그 함수 |
| 상태에 나타나는 Telegram 시도(작업 3.1) | `lineNumber`는 봇의 사용자 이름이고 `message`는 코드 그 자체이며, 화면이 여기서 `t.me` 링크를 만듭니다. 보낸 사람은 Telegram 이름이며, Telegram이 이름도 사용자 이름도 주지 않으면 "your Telegram account"입니다. `LinkChannels`에 `telegram`(`TELEGRAM_BOT_USERNAME`의 사용자 이름)이 추가됩니다 | 별도의 Telegram 상태 형태 | `lib/contracts/imessage.ts`, `imessage-links.ts`의 `attemptMessage`와 `shownSender` | 그 파일들 |
| 레인 C를 위한 라우팅 훅(작업 3.1) | `processReceipt`는 Telegram 수신 기록을 먼저 `telegramLinking`으로 보내고, 그 밖의 것은 레인 C가 그 줄을 대체할 때까지 `ignored`로 기록합니다. `openReceipt`는 Telegram 봉투를 `text`와 `OpenedReceipt.telegram`으로 엽니다. `MessagingChannel`에 `telegram`이 포함되고 `StoredChannel`은 그 별칭으로 남습니다 | 별도의 Telegram 수신 기록 작업 | `lib/server/imessage-receipts.ts`, `lib/contracts/messaging-channel.ts` | 작업 4.1과 4.2 |
| 마이그레이션 생성(작업 3.1) | 레인 A처럼 Supabase CLI 2.122.0; 결과물은 열 두 개, 함수 하나, 트리거 두 개, 검사 두 개를 추가합니다 | 손으로 쓴 마이그레이션 | 그 마이그레이션 | — |
| 기기 규칙의 형태(작업 3.2) | `deviceKind`(`android`, `apple`, `other`)가 `channelOffer`를 대체합니다. `shownChannel`은 구성된 채널과 호스트의 선택을 받고, `switchChannels`는 기기가 할 수 있는 모든 전환을 반환하므로 iPhone은 **Use Telegram instead**와 **Use WhatsApp instead**를 조용한 동작으로 나란히 보여줍니다. `askChannels`는 질문에 쓸 구성된 채널을 나열합니다. 기기에 제안되지 않을 채널만 구성된 배포에서도 그 채널은 전과 같이 보입니다 | 기기마다 "다른 채널" 하나만 두기(전환 두 개를 제안할 수 없음) | `lib/contracts/messaging-channel.ts` | 그 파일 |
| 화면의 Telegram 코드(작업 3.2) | 카드에는 자체 Telegram 상태가 있습니다. 봇, 코드, 모든 기기의 **Open Telegram**(컴퓨터에서는 Telegram Desktop 또는 Telegram Web), `t.me` 링크의 **Copy**, 컴퓨터에서는 그 QR 코드입니다. 잉크 패널의 미리보기는 **Start**가 보내는 `/start <code>`를 보여주고, 복사 행에는 링크와 코드가 들어가며, 가운데 방법은 모든 컴퓨터에서 Telegram을 엽니다 | 코드만 복사하기(호스트가 먼저 봇을 찾아야 함) | `imessage-card.tsx`, `ink/send.tsx` | 그 파일들 |
| 문구(작업 3.2) | `ink/copy.ts`에 `wa` 옆으로 영어와 한국어의 `tg` 오버레이를 두고, 기본 문구에 설계 11의 프라이버시 문장과 "This replaces your Telegram link."를 넣습니다. Telegram의 파란색으로 된 Telegram 글리프를 씁니다 | WhatsApp 문구 재사용 | `apps/web/app/_components/ink/copy.ts`, `icons.tsx` | 그 파일들 |
| "WhatsApp 없이" 테스트(작업 3.2) | Playwright가 `TELEGRAM_BOT_USERNAME`을 설정합니다. 웹 서비스 하나가 실행 전체를 담당하므로, WhatsApp 없는 실행은 브라우저가 읽는 상태에서 WhatsApp 번호를 숨깁니다(`channels.whatsapp`을 다시 쓰는 라우트). WhatsApp 테스트 묶음은 이제 Android에서 **Use Telegram instead**를 기대합니다 | `PHOTON_WHATSAPP_NUMBER`가 없는 두 번째 웹 서비스 | `tests/e2e/telegram-link.test.ts`, `playwright.config.ts` | 그 파일들 |

### 레인 C 구현 결정

2026-11-04에 작업 4.1–4.3을 구현하면서, D1–D13에 대한 팀원 검토에 앞서 사용자의 요청으로 내린 결정입니다. 아직 팀원 검토를 받지 않았습니다. 레인 B는 동시에 진행되었으며, 레인 C가 레인 B가 넓히는 유형에서 Telegram을 필요로 한 곳은 호출 지점에서 형변환하고 유형은 레인 B에 맡겼습니다. 레인 B(#127)를 병합하면서 그 형변환과, 다른 Telegram 수신 기록을 `ignored`로 기록하던 레인 B의 임시 줄을 지웠으므로, 연결이 아닌 Telegram 수신 기록은 레인 C의 분기로 갑니다.

| 결정 | 선택 | 대안 | 기록된 위치 | 바꾸는 방법 |
|---|---|---|---|---|
| 버튼을 보관하는 곳(작업 4.1) | `imessage_outbox`의 `buttons` 열이 Telegram 행을 보낼 때 쓴 키보드를 가리킵니다: `{"kind":"decision","ref","version"}` 또는 `{"kind":"settings","ref"}`. 요청 참조와 버전이라 비밀이 아니며, 행이 최종 상태가 된 뒤에도 남아 있으므로 제거할 때 행의 Telegram `message_id`를 찾을 수 있습니다. 새 종류가 둘 있습니다. `edit_markup`(중복 방지 키 `edit:<row>`가 메시지의 행을 가리키고, 봉인된 텍스트가 메시지 ID)과 `callback_answer`(봉인된 텍스트가 콜백 ID와 답)이며, 둘 다 Telegram 전용입니다. 마이그레이션 `20261104054627_telegram_buttons` | 키보드를 텍스트와 함께 봉인(최종 상태에서 지워짐); 보낸 키보드의 별도 테이블 | `supabase/schemas/app/tables/imessage_outbox.sql` | 새 마이그레이션 |
| 버튼이 붙는 메시지(작업 4.1) | **Approve**, **Decline**, **Show details**는 승인 대기 요약 아래에 붙고, 그 요청에 승인을 기다리는 합의된 제안이 있는 동안에는 `request <ref>`, `review`, **Show details**에 대한 답 아래에도 붙습니다. **Confirm settings**는 확인 명령으로 끝나는 설정 검토 아래에 붙습니다. 텍스트가 여전히 정확한 명령을 밝히므로 버튼이 없어도 똑같이 읽힙니다 WhatsApp 버튼(#126) 이후로 명령은 두 채널에 공통인 버튼 한 벌(`decisionButtons`, `settingsButtons`)을 만들며, 그 ID가 곧 이 변경의 콜백 데이터입니다. 아웃박스는 `telegramButtonsOf`로 이 버튼에서 Telegram 키보드를 만들고, 공통 읽음 표시와 ❤️ 탭백은 Telegram에 보내지 않습니다. | 승인 대기 요약에만 버튼 | `lib/server/imessage-commands.ts`의 `decisionButtons`; `lib/server/imessage-notice-job.ts` | `decisionButtons` |
| 탭 받아들이기(작업 4.1) | 콜백 수신 기록은 메시지처럼 연결 및 게스트 검사를 통과한 뒤, 보낸 사람의 활성 Telegram 연결이 있어야 합니다. 그 데이터는 `parseCallbackData`가 정확한 명령으로 해석하여 수신 기록을 재시도 키로 삼아 `executeCommand`로 실행합니다. 어떤 명령도 가리키지 않는 데이터는 답만 하고 아무것도 하지 않습니다. 다른 보낸 사람의 탭은 "Not linked"로 답하고 연결되지 않은 보낸 사람 메시지는 보내지 않으므로, 하루 거부 한도에 포함되지 않습니다 | 탭에도 연결되지 않은 보낸 사람 텍스트 보내기; 알 수 없는 데이터를 조용히 버리기 | `lib/server/imessage-receipts.ts`의 `processReceipt` | 그 함수 |
| 탭에 답하기(작업 4.1) | 모든 탭은 `receipt:<id>:answer` 키의 `callback_answer` 행 하나를 받습니다. 명령이 실행되었거나 거부되었거나 재현된 경우에는 빈 답이고, 승인 또는 거절이 현재가 아닌 버전을 가리킨 경우에는 "This proposal has changed. Here is the current one."이며 이어서 버튼이 붙은 현재 요약이 옵니다. 이 행은 신호처럼 최선 노력 방식입니다. 대화의 1초 간격 슬롯을 차지하지 않고, Telegram이 늦은 답을 어차피 거부하므로 거부된 뒤 재시도하지 않습니다 | 수신 기록 작업의 트랜잭션 안에서 직접 API 호출로 답하기(롤백된 작업이 이를 반복함) | `lib/server/imessage-commands.ts`의 `answerCallback`과 `CALLBACK_TEXTS`; `lib/server/imessage-outbox.ts` | 그 파일들 |
| 버튼을 제거하는 시점(작업 4.1) | `enqueueButtonRetirement(tx, requestId)`는 버튼이 가리키는 것을 끝내거나 바꾸는 각 변경의 트랜잭션에서 실행됩니다. 승인(요청이 `booking`이 됨), `closeRequest`(거절, 철회, 만료), 요청자의 **Change**, 공유된 변경, 새로 합의된 버전이 그 경우입니다. 요청에 버튼이 붙은 Telegram 행이 있을 때만 `telegram_buttons` 작업 하나를 게시합니다. 이 작업은 결정 버튼이 지금 승인을 기다리는 버전이 아닌 버전을 가리키는, 수락된 모든 메시지마다 `edit_markup` 행을 큐에 넣습니다. 설정을 저장하면 같은 방식으로 호스트의 **Confirm settings** 버튼을 제거합니다 | `app.requests`에서 SQL로 작업을 게시하는 트리거(채팅 ID를 봉인할 수 없고 생산자 환경이 없음); 호스트 알림에서만 제거(웹 거절, 철회, **Change**를 놓침) | `lib/server/imessage-notices.ts`, `lib/server/telegram-jobs.ts` | 그 파일들 |
| 수정 제한(작업 4.1) | `edit_markup` 행은 메시지가 수락된 지 48시간이 넘은 뒤에 확보되면 `edit_expired`로 억제되며, 제거 작업은 그런 메시지에 대해서는 행을 큐에 넣지 않습니다. 수정은 메시지를 보낸 연결이 활성인 동안 그 연결에만 갑니다. 메시지 텍스트는 절대 수정하지 않습니다 | Telegram이 거부할 때까지 재시도 | `lib/server/imessage-outbox.ts`의 `createImessageSendHandler` | `lib/server/telegram.ts`의 `TELEGRAM_EDIT_HOURS` |
| 메뉴의 명령(작업 4.2) | 첫 단어는 `/name` 또는 `/name@<bot>`일 수 있으며, 멘션은 모든 봇 사용자 이름처럼 `bot`으로 끝나야 합니다. 멘션이 붙은 단어만으로는 명령이 아닙니다. 연결된 호스트가 보낸 `/start`만 있는 메시지는 `help`이고, `/start <code>`는 연결이며 어떤 명령보다 먼저 읽습니다. 명령 메뉴 자체는 `npm run telegram:webhook`(레인 A)이 설정합니다 | 모든 `@mention` 받아들이기; 멘션을 `TELEGRAM_BOT_USERNAME`과 대조하기(파서에 이 값을 넘겨야 함) | `lib/server/imessage-commands.ts`의 `parseCommand` | 그 함수 |
| Thyme이 작업하는 동안의 입력 표시(작업 4.2) | 전달된 Telegram 메시지는 입력 신호를 즉시 하나 기록하고 `telegram_typing` 작업을 시작합니다. 이 작업은 턴이 끝나지 않은 동안 5초마다 신호를 하나씩 더 기록하며, 모두 합쳐 최대 12개입니다. 턴의 입력이 완료되거나 세션이 실패하면, 답이 전송되기 전이라도 멈춥니다. 각 신호는 최선 노력 방식의 신호 행이므로 대화의 간격 슬롯을 차지하지 않습니다 | 수신 기록 작업 안의 반복문; iMessage처럼 턴마다 신호 하나(Telegram은 5초 뒤에 숨김) | `lib/server/telegram-jobs.ts`의 `startTypingRepeats`와 `createTelegramTypingHandler` | `TYPING_INTERVAL_SECONDS`, `TYPING_MAX` |
| 반응(작업 4.2) | iMessage 탭백에 해당하는 Telegram의 기능은 감사 인사만 담은 메시지에 다는 👍 `setMessageReaction`이며, 이 메시지는 턴을 시작하지 않고 같은 신호 행을 거칩니다. 다른 메시지에는 반응을 달지 않습니다. 봇은 메시지를 읽음으로 표시할 수 없고, 모든 메시지에 반응을 달면 잡음이 되기 때문입니다. ❤️ 대신 👍를 쓴 것은 Telegram의 기본 반응 집합에 있기 때문입니다 | 읽음 표시로 모든 메시지에 👍; 반응 없음 | `lib/server/imessage-receipts.ts`의 `processReceipt`, `telegramTransport` | `lib/server/telegram.ts`의 `THANKS_REACTION` |
| 무음 전달(작업 4.2) | 예약 확정과 진행 중인 예약은 `disable_notification`으로 나갑니다. 새 요청, 승인 대기 요약, 실패한 예약, 호스트 본인의 메시지에 대한 모든 답은 알림을 울립니다 | 새 요청도 무음으로 보내기 | `lib/server/imessage-outbox.ts`의 `contentOf` | `SILENT_NOTICES` |
| Telegram 전용 문구(작업 4.2) | 연결 안 됨: "This Telegram account isn't linked …, choose Connect Telegram." 중지: "Unlinked. You won't get Telegram messages from Find Me a Time." 텍스트만 가능: 사진, 스티커, 음성 메시지를 이름으로 짚어 알립니다. 도움말에는 "Or tap Approve, Decline or Show details under a proposal."가 덧붙습니다. 연결되지 않은 계정의 탭에는 "Not linked" 답만 갑니다 | 번호와 iMessage를 언급하는 iMessage 문구 | `CHANNEL_TEXTS`, `STOP_TEXTS`, `TELEGRAM_HELP_TEXT` | 그 상수들 |
| 차단과 게스트(작업 4.2) | 연결된 호스트의 `blocked` 수신 기록은 `403`이 쓰는 것과 같은 `endBlockedBinding`으로 연결을 끝내며, 결과는 `command`이고 답은 없습니다. 다른 사람의 것이면 `ignored`로 처리하고 아무것도 보내지 않습니다. 게스트는 iMessage로만 쓰므로 Telegram 보낸 사람은 게스트 경로를 건너뜁니다 | 중지 확인 메시지 보내기(Telegram이 거부함) | `processReceipt` | 그 함수 |
| 대화 기록 접두사와 지침(작업 4.2) | `[Telegram] `이 `lib/contracts/messaging-channel.ts`의 두 접두사에 더해져, `cameFromMessagingChannel`이 호스트가 Telegram에서도 말로 승인하게 해 줍니다. 호스트 채널 조각은 Telegram을 언급하고, 그 요약에는 서비스가 붙이는 버튼이 달리지만 답에는 결코 달리지 않는다고 알려 줍니다 | Telegram 전용 조각 | `agent/instructions/host-imessage.ts`, `agent/instructions/host-review.ts`, `agent/tools/request.ts` | 그 파일들 |

### 사용자 대기 항목

다음 단계는 제공자 콘솔을 바꾸거나, 사람에게 메시지를 보내거나, 공유 환경 또는 릴리스 환경을 바꾸기 때문에 수행하지 않았습니다:

- **@BotFather**: 봇의 이름, 설명, 소개 문구, 사진.
- **Vercel Production**: `TELEGRAM_BOT_TOKEN`, `TELEGRAM_BOT_USERNAME`, 새 `TELEGRAM_WEBHOOK_SECRET`.
- 배포 뒤 프로덕션을 대상으로 `npm run telegram:webhook`으로 **웹훅 등록**.
- 검토 뒤 **공유 프로젝트 마이그레이션과 배포**.
- 업데이트 하나 수집과 AC-32부터 AC-34까지의 실행을 포함한 **모든 Telegram 메시지 전송**.
- D1–D13과 설계의 미해결 질문에 대한 **팀원 검토**.

## `guest-flow-completion`

[제안서](../../openspec/changes/guest-flow-completion/proposal.md#decisions)는 사용자와 팀이 2026-10-29과 2026-10-30에 합의한 U1–U5와 D1–D10을 기록하며, [설계](../../openspec/changes/guest-flow-completion/design.md)가 그 근거를 기록합니다. 아래 결정은 2026-10-30에 풀 리퀘스트 1(작업 그룹 1–5a)을 구현하면서 내렸으며, 아직 팀원 검토를 거치지 않았습니다.

### 제품 결정(사용자 검토, 2026-11-01)

사용자가 2026-11-01에 D1–D10과 O1–O4를 하나씩 검토했습니다(작업 0.1).

| # | 선택 | 대안 | 기록된 위치 | 바꾸는 방법 |
|---|---|---|---|---|
| D1–D3, D7–D9 | 작성된 대로 승인 | — | 제안서 | — |
| 요청 Calendar가 있는 게스트 호스트 캘린더(D8) | 게스트 호스트의 충돌 캘린더와 요청에 연결된 Calendar의 바쁜 시간을 합칩니다(사용자, 2026-11-02) | 요청에 묶인 권한이 호스트 캘린더를 대체하는 방식. Calendar와 함께한 Google 동의 뒤에도 해당 항목이 쓰이지 않은 채 남았음 | 제안서 D8; 설계 6 | `lib/server/requester-host-profiles.ts`의 `readGuestHostSource`, `lib/server/evaluation.ts`의 요청자 바쁜 시간 읽기 |
| 호스트 측 분리(U2, U16, U17, D9) | 호스트 측 코드는 이번 변경에 포함하지 않습니다(사용자, 2026-11-02): **Decline** 옆의 호스트 요일(#58), 호스트 화면의 철회된 출처(#59), 엔진 순서의 소프트 선호(#60), 호스트 프로필 iMessage 항목(#61)은 이슈로 둡니다 | 여기서 호스트 화면, 호스트 iMessage 명령, 엔진의 순서를 바꾸기 | 제안서 U2, U17, D9 | — |
| U15(D4, O2) | 게스트는 iMessage, 이메일, 웹 채팅에서 말로 결정합니다: 세부 사항 적용, 시간 선택, 동의, **Change**, 철회; 호스트가 승인한 뒤에는 호스트에게 연락합니다. 상태 알림에는 예약 링크가 없고, 모두 제품 받은편지함에서 요청의 스레드 또는 요청에 묶인 새 스레드로 나갑니다(iMessage 부분은 2026-10-30 팀 결정) | 결정을 예약 페이지의 카드에서만 받기; 회신 불가 알림에 링크 유지 | 제안서 U15; `meeting-requests`와 `email-delivery` 델타 | `lib/server/request-tools.ts`, `agent/instructions/requester.ts`, `lib/server/booking-notices.ts`, `lib/server/email-replies.ts` |
| U16(O4) | 철회된 요청은 거절되거나 만료된 요청처럼 수정된 요청으로 이어집니다 | 철회 뒤에는 수정 불가 | 제안서 U16; 설계 5 | `lib/server/revised-requests.ts`의 `isRevisable` |
| U17(D5, D6) | 수정된 요청은 아직 남은 게스트의 시간 창과 제외된 시간을 가져옵니다: 거절된 시간과 닫힌 요청 자체의 제외된 시간이며, 사유는 가져오지 않습니다. 시작 요약에는 앞서 제안한 시간을 나열합니다. 호스트가 거절하며 지정한 요일은 호스트 측이므로 #58에 맡깁니다 | 시간을 가져오지 않기 | 제안서 U17; `meeting-requests` 델타 | `lib/server/evaluation.ts`의 `excludedBusy`, `lib/server/revised-requests.ts`, `lib/server/request-reviews.ts`의 `excludedWindowProblem`(전적으로 그 안에 들어가는 초안 시간은 사유 없이 거부) |
| U18(O1) | 예약 뒤에도 대화는 미팅에 관한 질문을 위해 읽기 전용으로 열려 있습니다 | 종료 알림 | 제안서 U18 | `lib/server/request-tools.ts`의 `fenced`, `lib/server/conversations.ts`의 `withPrincipalAuthority` |
| U19(O3) | 수정된 요청에는 호스트 차단이 없습니다. 10개의 체인과 생성 한도는 그대로입니다 | 호스트의 "이 게스트 더 이상 받지 않기" | 제안서 U19 | `REVISED_CHAIN_LIMIT` |
| U13 재개(#53) | `read_request`는 게스트의 어시스턴트에게 호스트가 Thyme에게 남긴 메모도 제안을 다듬는 용도의 인용된 데이터로만 제공합니다. U13의 나머지는 모두 그대로입니다(저장소 소유자, 2026-11-23) | `read_request`를 호스트가 모든 게스트에게 제공하는 내용으로 한정하기 | [`host-preference-notes`](#host-preference-notes) | `lib/server/host-notes.ts`의 `guestNotesView`, `lib/server/request-tools.ts`의 `readRequestForTool` |

### 구현 결정

| 결정 | 선택 | 대안 | 기록된 위치 | 바꾸는 방법 |
|---|---|---|---|---|
| 제외된 시간 | `requests.details.excludedTimes`이며, 구간은 모든 평가에서 종일 호스트 바쁜 시간으로 더해집니다 | 마이그레이션이 필요한 새 테이블이나 열 | 제안서 U17 | `lib/server/evaluation.ts`의 `excludedBusy` |
| 알림용 스레드 | `email_replies.reply_to_message_id`가 null이면 AgentMail의 `messages/send`로 새 메시지를 보내며, 수락되면 스레드가 수신 영수증 없이 `email_threads.origin = 'notified'`로 바인딩됩니다. 발송 전에 스레드가 생긴 요청은 대신 그 스레드에 회신을 받습니다 | 스레드가 없는 요청에는 회신 불가 이메일 유지 | 제안서 U15; 마이그레이션 `20261101120000_notified_email_threads` | `lib/server/email-replies.ts` |
| 게스트 바인딩이 끝나는 방식 | 네 상태: `active`, `unlinked`(게스트의 **Unlink iMessage**, 게스트에게 아직 발송되지 않은 메시지를 막음), `ended`(정리 작업의 30일) 그리고 `moved`(수정된 요청으로). 2026-11-01부터 요청을 닫아도 끝나지 않습니다. 철회된 요청은 수정된 요청으로 이어지고(U16) 예약된 요청은 질문에 답합니다(U18). 발송 시점에는 `unlinked`만 막습니다 | 철회와 예약 시점에 끝내기(풀 리퀘스트 1의 동작) | 설계 2; `requester_imessage_bindings` 스키마 | `lib/server/request-lifecycle.ts`의 `closeRequest`; `lib/server/imessage-notice-job.ts` |
| 라우팅이 읽는 것 | `imessage_outbox.requester_binding_id`가 게스트 메시지를 표시하고, 어느 바인딩이든 그 발신자에게 간 마지막 발신 행이 경로를 정합니다 | 별도의 라우팅 테이블 | 설계 3; `imessage_outbox` 스키마 | `lib/server/imessage-receipts.ts`의 `guestRoute` |
| 연동된 호스트의 명령 | 호스트 바인딩이 있는 발신자의 정확한 명령은 마지막 메시지가 게스트 것이어도 호스트 경로를 탑니다. 단, 자신의 게스트 요청을 지정하는 `request <ref>`는 예외입니다 | 게스트 알림 뒤의 모든 메시지를 게스트의 어시스턴트로 보내기 | 설계 3 | `lib/server/imessage-receipts.ts`의 `guestRoute` |
| 카드 엔드포인트 | 상태는 `GET /api/requests/{bookingId}/imessage`, `request.imessage_link.*` 명령은 **Continue by email**처럼 요청자 명령 경로에 둡니다 | 별도의 `POST` 경로 | 작업 3.2 | `lib/server/requester-routes.ts` |
| 이메일 스레드 옮기기 | 활성 `email_threads` 행을 제자리에서 다시 바인딩(`request_id`가 바뀜)하므로, 활성 스레드 고유성이 유지되고 재시도된 수신이 `bound_by_receipt_id`로 이를 알아봅니다 | 행을 끝내고 새 행 삽입 | 설계 5 | `lib/server/revised-requests.ts`의 `moveChannel` |
| 수정된 요청의 요약 | 수정된 논의의 첫 입력으로, 수정된 요청의 ID를 키로 하고 `REVISED_SUMMARY_PREFIX`로 시작하며 게스트 스레드는 이를 조용한 메모로 보여 줍니다. 게스트의 메시지가 다음 입력이므로 어시스턴트는 두 턴을 진행합니다 | 요약을 게스트의 메시지에 합치기. 게스트의 말이 메모 뒤에 숨게 됨 | 설계 5(D6) | `lib/server/revised-requests.ts`의 `revisedSummary` |
| **Change**의 위치 | 승인 대기 중에는 합의된 시간의 영수증(제안 영수증)에 두고, 그 뒤 대기 줄은 다시 열렸다고 표시합니다 | 시간 영수증. 요청이 승인 대기에 들어가면 더 이상 현재 것이 아님 | 설계 10 | `apps/web/app/_components/guest/guest-workspace.tsx`의 `threadEntries` |
| 요청 참조 | `requestRef`를 `lib/server/request-ref.ts`로 옮겨(`imessage-commands.ts`에서 다시 내보냄) 호스트 화면이 순환 import 없이 이전 요청을 지칭할 수 있게 합니다 | `imessage-commands.ts`에서 가져오기 | 작업 5.3 | `lib/server/request-ref.ts` |
| 게스트의 긴 답장 | 호스트와 같이 잘라내되, `/app` 대신 "your booking page, linked in your email"을 가리킵니다 | 호스트의 `/app` 안내 | 설계 4 | `lib/server/imessage-outbox.ts`의 `imessageTurnText` |

## `imessage-number-registration`

[제안](../../openspec/changes/archive/2026-11-24-imessage-number-registration/proposal.md#decisions)은 D1–D3을 기록합니다. 이슈 #94에서 Photon의 공유 회선이 등록된 사용자의 메시지만 전달한다는 것이 확인된 뒤, 사용자가 2026-11-04에 정했습니다.

| # | 선택 | 대안 | 기록 위치 | 바꾸려면 |
|---|---|---|---|---|
| D1 | 모든 iMessage 연결 시작은 먼저 번호를 묻고 Photon 공유 사용자로 등록하며, 그 뒤 메시지를 보내고 확인하는 흐름이 이어집니다 | Business 요금제의 전용 회선; 수동으로 등록한 테스터에게만 iMessage 제공 | 제안; 설계 1 | `lib/server/imessage-links.ts`의 `registeredLineNumber`; `lib/server/photon.ts`의 `photonRegistrar` |
| D2 | 코드는 Photon이 배정한 번호로 보내도록 안내하며, 이 번호는 `imessage_links.line_number`에 보관합니다 | 항상 `PHOTON_LINE_NUMBER` | 제안; 설계 2 | `imessage-links.ts`, `imessage-start.ts`, `requester-imessage-links.ts`의 상태 읽기 함수 |
| D3 | 랜딩 리디자인의 전화번호 필드(d3ca3be8)를 ink 화면에서는 ink 모양으로, 카드에서는 PR #23의 카드 모양으로 씁니다 | 새 필드 | 제안; 설계 3 | `apps/web/app/_components/ink/number-form.tsx` |
| 2026-10-20 실험 재해석 | `Target not allowed for this project`는 먼저 메시지를 보내지 않았다는 뜻만이 아니라 등록된 사용자가 아니라는 뜻이었습니다. 공유 회선에서 먼저 보내는 것은 필요하지만 충분하지 않습니다 | — | 이슈 #94 | — |

## `guest-whatsapp-link`

[제안](../../openspec/changes/archive/2026-11-24-guest-whatsapp-link/proposal.md#decisions)은 D1–D4를 기록합니다. 이슈 #117에 대한 사용자의 요청에 따라 변경을 작성한 세션에서 2026-11-04에 정했습니다. 이는 `host-whatsapp-channel`이 제외했던(그 비목표와 위의 2026-11-02 Android 결정) WhatsApp을 통한 요청자 메시징을 범위에 들이고, `imessage-number-registration` 설계 1의 "WhatsApp 시도는 번호를 받지 않는다"를 뒤집습니다. 아직 팀원의 검토를 받지 않았습니다.

| # | 선택 | 대안 | 기록 위치 | 바꾸려면 |
|---|---|---|---|---|
| D1 | `requester_imessage_bindings`에 `channel` 열(`imessage` 기본값, `whatsapp`)을 두고, `imessage_links_request_channel`은 게스트의 시도에 `whatsapp`을 허용하며, `imessage_links_line_number_channel`은 `line_number`를 iMessage 시도에만 둡니다 | `requester_whatsapp_bindings` 테이블: 라우팅, 연동 해제, 수정된 요청으로의 이동, 정리를 중복하게 됨 | 제안; 설계 1 | `supabase/schemas/app/tables/requester_imessage_bindings.sql`, `imessage_links.sql`; `lib/server/imessage-outbox.ts`의 `ownerChannel` |
| D2 | 게스트의 WhatsApp 행은 게스트의 마지막 메시지(연결 메시지 포함)로부터 23시간 50분 이내에만 일반 텍스트로 보내며, 그 밖에서는 `window_closed`로 보류하고 다른 것은 보내지 않습니다. 게스트 템플릿도 답장 버튼도 없습니다 | 게스트 템플릿: Meta 검토가 필요하고 예약 이메일이 이미 담는 내용을 반복함 | 제안; 설계 3 | `lib/server/imessage-outbox.ts`의 `createImessageSendHandler`에 있는 요청자 바인딩 창 검사 |
| D3 | 모든 WhatsApp 연결 시작(호스트 연결 단계, Connect WhatsApp 카드, `/?flow=whatsapp`, 게스트 카드)은 번호를 묻고 `photonRegistrar`로 등록하며, 배정된 번호는 저장하지 않고 코드는 `PHOTON_WHATSAPP_NUMBER`로 보내도록 안내합니다 | `imessage-number-registration` D1이 남겨 둔 번호 없는 WhatsApp | 제안; 설계 4 | `lib/server/imessage-links.ts`의 `attemptLineNumber` |
| D4 | **Get updates in iMessage**와 **Get updates in WhatsApp**이 각각 설정된 곳에 나타나는 게스트 카드 하나. 요청당 한 번에 하나의 연동. WhatsApp에는 연락처 카드 없음. Telegram은 호스트 전용으로 유지 | 호스트 카드가 다른 컴퓨터에서 묻듯 채널 질문을 먼저 함 | 제안; 설계 2 | `apps/web/app/_components/requester/cards.tsx`의 `ImessageUpdates` |

### 구현 결정

| 결정 | 선택 | 대안 | 기록 위치 | 바꾸려면 |
|---|---|---|---|---|
| 게스트 창의 시작 | 확인하면 호스트 바인딩처럼 바인딩의 `last_inbound_at`을 연결 메시지의 수신 시각으로 설정합니다. 수정된 요청으로 옮겨진 바인딩은 채널을 유지하고 이동 시점에 창을 시작하며, 이는 게스트의 메시지가 일으킵니다 | 게스트가 다시 쓸 때까지 null로 두기: 환영 메시지가 보류됨 | 설계 3 | `lib/server/requester-imessage-bindings.ts`의 `bindRequester`; `lib/server/revised-requests.ts`의 `moveChannel` |
| 채널별로 보관하는 번호 | 연결 단계와 Connect 카드는 방문 동안 입력한 번호를 채널별로 보관하므로, 채널을 바꾸면 다시 묻습니다 | 두 채널에 번호 하나 | 설계 4 | `apps/web/app/_components/ink/link-step.tsx`, `imessage/imessage-card.tsx` |
| 모호한 발신자 답장 | 여러 대화를 가진 발신자에게 선택을 요청하는 답장은 수신 기록의 채널로 나갑니다 | 기본 iMessage 채널: WhatsApp 발신자는 결코 받지 못함 | 설계 1 | `lib/server/imessage-receipts.ts`의 `processReceipt` |

## `channel-actions-in-words`

[제안서](../../openspec/changes/channel-actions-in-words/proposal.md#decisions)는 D1–D5를 기록하며, 이는 모든 것이 어디서나 자연어로 되어야 한다는 사용자의 결정(이슈 #148, #137과 #138을 포함)에서 비롯되어 변경을 작성한 세션에서 2026-11-04에 내렸습니다. 이들은 `host-imessage-channel` D23(말로 승인)과 D26(말로 전환)을 확장하며, 아직 팀원 검토를 거치지 않았습니다.

| # | 선택 | 대안 | 기록된 위치 | 바꾸는 방법 |
|---|---|---|---|---|
| D1 | `decline_request`, `share_changes`, `dismiss_changes`, `confirm_settings`는 각각 입력이 채널 수신 기록에서 왔고 그 접두어가 붙은 턴에서만, 현재 버전·대기 중인 제안·설정 검토에 대해서만, 열린 요청에 대해서만, 한 번만 동작합니다. `list_host_requests`는 설정에서, 웹에서도 쓸 수 있습니다 | 결정마다 되읽기 확인을 두는 방식. D23이 승인에 대해 거부함 | 제안서; 설계 1 | `lib/server/host-review-tools.ts`, `lib/server/setup-channel-tools.ts`, `agent/tools/request.ts`와 `setup.ts`, `agent/instructions/host-imessage.ts` |
| D2 | 정확한 명령은 모델 턴 이전에 그대로 동작하며, 안내하지 않습니다 | 입력된 명령어를 Thyme에 전달하는 방식. 답장 버튼, Telegram 메뉴, `setup`과 `request <ref>`가 기록하는 선택이 깨짐 | 제안서; 설계 2 | `lib/server/imessage-commands.ts`의 `parseCommand`와 `executeCommand` |
| D3 | 고정된 답장, 도움말, 요약, 설정 검토 어디에도 명령을 적지 않습니다. 각각 Thyme에게 무엇을 말할지 알려 주거나 브라우저로 안내하며, 연동 해제는 `/app`의 **Unlink**를 가리키되 `stop`은 계속 동작합니다 | 답장에서 말과 함께 명령도 유지하기 | 제안서; 설계 3 | `lib/server/channel-texts.ts` |
| D4 | 고정된 답장, 호스트 알림, 버튼 제목은 영어와 한국어로 제공합니다: 한글이면 한국어, 그 밖의 글자면 영어이며, 명령·탭·알림은 호스트가 Thyme에게 보낸 가장 최근 메시지를 따릅니다 | 고정된 답장을 모두 Thyme에게 넘기는 방식. 탭마다 모델 턴이 필요하고 버튼을 실을 수 없음 | 제안서; 설계 4 | `lib/server/channel-language.ts`, `channel-texts.ts` |
| 요청의 대화에서 설정 바꾸기(이슈 #367, 2026-11-23) | 호스트 검토 도구의 `read_settings`와 `change_settings`는 연동된 대화에서 온 턴에 대해 `read_setup_state`와 `draft_settings`를 실행하므로, 선호 장소 같은 저장된 설정을 요청을 떠나지 않고 바꿀 수 있으며, 준비된 호스트의 변경은 바로 저장됩니다 | Thyme에게 먼저 설정으로 전환하라고 말하는 것으로, 호스트가 변경을 두 번 써야 합니다 | 설계 1 | `lib/server/setup-tools.ts`의 `authorizeSetupTool`과 `changeSettingsFromRequestForTool`, `agent/tools/request.ts`, `agent/instructions/host-imessage.ts` |
| D5 | 대화가 여러 개이고 현재 선택이 없는 발신자는 말이 가리키는 대화(자신이 호스트라고 말하는 경우, 또는 게스트 요청의 참조나 호스트 이름이 하나의 단어로 쓰인 경우)로 연결됩니다. 지나가듯 언급된 역할은 아무것도 가리키지 않습니다. 그렇지 않으면 질문이 메시지의 언어로 각 대화를 지칭합니다 | 기본적으로 호스트 자신의 대화로 전달하기; 라우팅 전에 모델 호출로 메시지를 분류하기 | 제안서; 설계 5 | `lib/server/imessage-receipts.ts`의 `namedConversation`과 `processReceipt` |

## `agent-decisions-in-words`

[제안](../../openspec/changes/archive/2026-11-24-agent-decisions-in-words/proposal.md#decisions)은 D1–D4를 기록합니다. 자연어는 에이전트를 포함해 어디서나 통한다는 사용자의 결정(이슈 #149)에 따라 변경을 작성한 세션에서 2026-11-04에 정했습니다. 이는 `agent-access` D9를 뒤집고 `host:decide`에 대한 D3의 문구를 고칩니다. 아직 팀원의 검토를 받지 않았습니다.

| # | 선택 | 대안 | 기록 위치 | 바꾸려면 |
|---|---|---|---|---|
| D1 | `approve_proposal`과 `decline_request`가 `request_host_decision`을 대체하며, 웹 버튼의 `request.approve`와 `request.decline`을 명령의 가드(현재 합의된 버전, 열린 요청, 예상 개정, 승인된 버전당 예약 한 건)와 함께 `runAsGrant`로 실행합니다 | `request_host_decision`을 함께 유지; `decision` 필드가 있는 단일 `decide` 도구 | 제안; 설계 1; `agent-interfaces` 델타 "Host decisions in the host's words" | `lib/server/agent-host-tools.ts`의 `HOST_TOOLS` |
| D2 | 필수인 `hostInstruction`(다듬은 뒤 1–500자, 저장하지 않음)이 호스트의 말을 전달하며, 두 도구 모두 `expectedRevision`이 필수입니다. 설명, 서버 지침, `/SKILL.md`는 호스트가 분명히 말할 때만, 에이전트의 판단이나 요청자의 말로는 결코, 조건을 붙여서도 결코 하지 말라고 안내합니다 | MCP 엘리싯테이션; 말을 저장; 불리언 `confirmed` | 제안; 설계 2 | `agent-host-tools.ts`의 `hostInstructionSchema`; `lib/server/agent-mcp.ts`의 `INSTRUCTIONS`; `lib/server/entry-documents.ts`의 `hostEntryDocument` |
| D3 | `host:decide`가 두 도구를 허용하며, 동의 문구는 "에이전트에게 말할 때 요청을 승인하고 거절합니다"가 됩니다. 이 권한이 있는 기존 부여도 두 도구를 얻습니다 | 새 권한; 변경 이후에 만든 부여만 | 제안; 설계 3; `agent-client-authorization` 델타 "Role-bound permission scopes" | `lib/contracts/agent-access.ts`의 `SCOPE_DESCRIPTIONS`, 동의 페이지, `connected-agents.tsx` |
| D4 | CLI는 `fmat call approve_proposal`과 `fmat call decline_request`로 이들에 닿으며, 새 하위 명령은 없습니다 | `fmat approve`와 `fmat decline` | 제안; 설계 4 | `cli/src/app.ts` |

## `guest-time-place-pairs`

[설계](../../openspec/changes/archive/2026-11-23-guest-time-place-pairs/design.md)는 다음 선택을 기록합니다. 이슈 #182(반복 4 킥오프, 2026-11-08)를 위해 변경을 작성한 세션에서 2026-11-14에 정했습니다. 아직 팀원의 검토를 받지 않았습니다.

| # | 선택 | 대안 | 기록 위치 | 바꾸려면 |
|---|---|---|---|---|
| D1 | 장소가 없는 대면 요청은 호스트가 확인한 장소, 그다음 지역과 짝지으며 최대 여섯 개입니다. 요청된 장소, 회의마다 결정(Decide per meeting), 온라인 회의는 하나의 장소 또는 장소 없음을 유지합니다 | 게스트의 장소도 호스트의 장소와 짝짓기; 캘린더 분석에서 가져온 장소 | 설계 1 | `lib/server/evaluation.ts`의 `hostPlaces` |
| D2 | 각 빈 시간은 바쁜 시간에 대해 한 번, 이후 장소마다 이동에 대해 한 번 확인합니다. 후보 40개 제한은 짝의 수를 세며 시작 시간, 그다음 장소 순으로 정렬합니다. 같은 날 이동 순위는 짝에 적용되지 않습니다 | 모든 시간에 대해 모든 장소 확인하기; 장소 우선 순서 | 설계 2 | `lib/server/feasibility.ts`의 `plan()` |
| D3 | 짝 ID에 장소 인덱스를 더합니다(`-p<index>`). 게스트는 어느 시간의 두 번째 짝보다 모든 시간의 첫 번째 짝을 먼저 봅니다 | 시간과 장소를 따로 선택하기; 시간당 짝 하나 | 설계 3과 4 | `candidateId`, `requesterProjection` |
| D4 | 다른 지역은 검토 카드를 거쳐 요청의 장소가 됩니다. 가능한 곳이 없으면 메시지가 장소를 밝히되 이유는 말하지 않으며, 기존의 시간당 평가 10회 제한이 이를 포함합니다 | 지역별 별도 제한; 게스트의 장소 옆에 호스트의 장소를 함께 제시하기 | 설계 5와 6 | `lib/contracts/feasibility.ts`의 `noMatchMessage`, `agent/instructions/requester.ts` |
| D5 | 합의 시 다시 확인과 예약 재검증은 제안 자체의 장소를 확인합니다 | 그 시간에 호스트의 모든 장소를 다시 확인하기 | 설계 7 | `EvaluateOptions.place`; `agreeCommand`, 예약 작업 |

## `same-day-trips`

[설계](../../openspec/changes/archive/2026-11-23-same-day-trips/design.md)는 이슈 #103에 대한 이 선택들을 기록합니다. 엔진 결정(1–5)은 PR #106에서 출시되었고, 설정 결정(6–7)은 이를 구현한 세션에서 2026-11-14에 정했으며 아직 팀원의 검토를 받지 않았습니다.

| # | 선택 | 대안 | 기록 위치 | 바꾸려면 |
|---|---|---|---|---|
| D1 | **하루에 묶기(Group trips by day)**는 호스트의 선호 조건이며, 기본적으로 꺼져 있고 이 기능이 생기기 전에 확정된 모든 정책에서도 꺼져 있습니다. 대면 후보의 순서만 정하고 후보를 제거하지 않습니다 | 먼 날을 걸러 내는 필터; 기본으로 켜 두기 | 제안; 설계 1; `meeting-feasibility` 델타 "Same-day trip preference" | `lib/contracts/setup.ts`의 `groupTripsOf` |
| D2 | 먼 곳은 선호 지역에서 30분을 넘는 곳, 가까운 곳은 15분 이내로 하며, 이동 확인이 쓰는 Routes 추정과 캐시를 호스트의 이동 수단으로 사용합니다. 추정이 없으면 그날은 순서를 정하지 않습니다 | 직선 거리: 이동 확인과 어긋나고 좌표가 필요함; 모델의 순위 신호: 장소를 전혀 보지 못함 | 설계 2 | `lib/server/feasibility.ts`의 `TRIP_FAR_MINUTES`, `TRIP_NEAR_MINUTES` |
| D3 | 이동 순위는 주당 상한 다음, 요청자의 선호와 요일 분산 앞에 옵니다 | 주당 상한 앞; 요청자의 선호 뒤 | 설계 3 | `plan()`의 가중 정렬 |
| D4 | `groupTrips`는 선택적 설정 필드로, 대면 또는 둘 다 방식일 때만 저장하고, 장소를 미팅마다 정하는 경우가 아니면 이동 버퍼 다음의 별도 단계로 웹에서 묻습니다. 웹 검토와 연결된 채팅의 설정 검토에 표시되며, 채팅 설정에서는 묻지 않습니다 | 대면 답변에서 필수로 받기; 장소에 후보가 있을 때만 저장 | 설계 6; `host-setup` 델타 "Same-day trip setting" | `lib/contracts/setup.ts`의 `IN_PERSON_OPTIONAL_FIELDS`; `apps/web/app/_components/setup/steps.ts`의 `setupSteps` |
| D5 | 스캔은 가장 자주 가는 곳이 아닌 장소에서 대면 일정이 있었고 그 장소가 다른 날에도 나타난 날이 이틀 이상이면 켜는 것으로 제안합니다. 장소 텍스트로 판단하고 횟수만 저장하며, 호스트가 확인한 뒤에야 정책이 됩니다 | 선호 지역이 아직 없는 스캔 중의 경로 추정; 호스트의 장소 답변과 비교 | 설계 7; `host-setup` 델타 "Same-day trip suggestion" | `lib/server/analysis.ts`의 `tripEvidence`, `suggestFromEvidence` |

## Product language

Dohyeon Park이 2026-11-16에 결정했으며, 2026-11-14 UAT 회의가 [이슈 #200](https://github.com/snuhcs-course/swpp-2026-project-team-01/issues/200)에 남긴 질문, 곧 고정 문구가 영어가 되면 어시스턴트의 답장도 영어가 되는지를 정리합니다. 아직 팀원 검토를 받지 않았습니다.

| # | 선택 | 대안 | 기록 위치 | 바꾸려면 |
|---|---|---|---|---|
| — | 고정 제품 문구와 이메일은 영어로만 제공합니다: 페이지, 카드, 영수증, 채팅의 고정 답장, 알림과 버튼 제목. 어시스턴트(웹의 Thyme, 연결된 iMessage·WhatsApp·Telegram 채팅, MCP나 CLI를 통한 에이전트)는 사용자가 쓰는 언어로 답합니다. 이슈 #178과 #179가 요구한 "영어와 한국어 사본"과 `channel-actions-in-words` D4의 한국어 고정 답장을 대체합니다 | 대화가 언어를 바꾸지 않도록 어시스턴트 답장도 영어로 하기; 요청의 언어를 따르는 고정 문구(한 스레드에서 언어가 섞였음, 이슈 #200) | PRD FR-27과 10절 "지원 언어"; 이슈 #200 | 먼저 PRD. 고정 문구: `lib/server/booking-emails.ts`, `lib/server/email-templates.ts`, `apps/web/app/_components/guest/guest-workspace.tsx`, `lib/server/channel-language.ts`, `channel-texts.ts`. 어시스턴트 답장: `agent/instructions/base.md`, `host-setup.ts`, `host-imessage.ts`, `requester.ts` |

2026-11-16 기준 상태: PR #217이 랜딩과 호스트 설정을 영어 전용으로 만들었습니다. 게스트 이메일, 게스트 작업 공간의 고정 메시지, 연결된 채팅의 고정 답장은 아직 요청 또는 호스트의 언어를 따릅니다. 이슈 #200이 이 작업을 추적하며, `email-delivery`와 `meeting-requests` 명세, 에이전트 구성, 호스트 온보딩 흐름은 그 작업과 함께 바뀝니다. 어시스턴트는 이미 사용자의 언어로 답하며, `agent/instructions/base.md`는 영어 또는 한국어를 명시합니다.

## `guest-email-and-agree-notices`

[제안서](../../openspec/changes/archive/2026-11-23-guest-email-and-agree-notices/proposal.md#decisions)는 D1–D4를 기록합니다. 저장소 소유자가 [이슈 #332](https://github.com/snuhcs-course/swpp-2026-project-team-01/issues/332)에서 반송 후 주소 변경, 확인 이메일에 대한 답장이 Thyme에 도달하는 것, 채팅에서의 재전송을 구현하기로 결정한 뒤, 그리고 [이슈 #179](https://github.com/snuhcs-course/swpp-2026-project-team-01/issues/179)에 따라, 변경을 작성한 세션에서 2026-11-23에 정했습니다. 대화형 수신함이 있는 배포에서는 요청자 확인 이메일의 Reply-To에 대해 `host-review-and-booking` D10을 대체합니다. 아직 팀원의 검토를 받지 않았습니다.

| # | 선택 | 대안 | 기록 위치 | 바꾸려면 |
|---|---|---|---|---|
| D1 | **Change email**은 연락처가 확인되지 않았고 가장 최근의 생성 이메일이 거부되었거나 차단된 경우에만 제공합니다 | 페이지에서 언제든 변경 | 제안서; 설계 1 | `lib/server/contact-confirmation.ts`의 `changeEmailCommand`와 `contactChangeAllowed`; `apps/web/app/_components/requester/cards.tsx`의 `SentLine` |
| D2 | 게스트의 확인 이메일은 서비스 수신함으로 회신되며, 답장은 발신자가 해당 발송의 수신자이자 요청의 연락처인지로 대응시키고, In-Reply-To 또는 References로 확인 이메일을 고릅니다 | 요청별 회신 주소: AgentMail 수신함은 제공하지 않음; 제목으로 대응 | 제안서; 설계 2 | `lib/server/booking-notices.ts`의 `enqueueConfirmations`; `lib/server/email-receipts.ts`의 `confirmationReply` |
| D3 | 어시스턴트의 재전송은 확인된 주소로만 갑니다 | 확인되지 않은 연락처에 생성 이메일 재전송 | 제안서; 설계 3 | `lib/server/link-resend.ts`의 `resendLinkCommand`; `agent/tools/request.ts`의 `resend_booking_link` |
| D4 | 동의한 버전과 게스트 바인딩마다 동의 알림 한 건, 영어 전용 | 버전당 한 건: 동의한 뒤에 연결한 게스트는 놓침 | 제안서; 설계 4 | `lib/server/imessage-notices.ts`의 `enqueueAgreementNotice`; `lib/server/agreement-notice.ts` |

## `guest-telegram-link`

[제안](../../openspec/changes/archive/2026-11-24-guest-telegram-link/proposal.md#decisions)은 D1–D6을 기록합니다. WhatsApp을 숨긴(#221) 뒤 게스트가 Telegram에서 업데이트를 받게 해 달라는 사용자의 요청에 따라 변경을 작성한 세션에서 2026-11-16에 정했습니다(추적 이슈 #227). 이는 `host-telegram-channel`이 제외했던 Telegram을 통한 요청자 메시징을 범위에 들이고, `guest-whatsapp-link` D4의 "Telegram은 호스트 전용으로 유지"를 대체합니다. 아직 팀원의 검토를 받지 않았습니다.

| # | 선택 | 대안 | 기록 위치 | 바꾸려면 |
|---|---|---|---|---|
| D1 | `requester_imessage_bindings.channel`이 `telegram`을 허용하고, 바인딩은 봉인된 Telegram 이름을 `sender_name_ciphertext`에 보관하며 `clear_sender_name`이 발신자와 함께 지웁니다. 모든 채널이 허용되므로 `imessage_links_request_channel`은 삭제합니다 | `requester_telegram_bindings` 테이블 | 제안; 설계 1 | `supabase/schemas/app/tables/requester_imessage_bindings.sql`, `imessage_links.sql`, `triggers/imessage_clear_sender_name.sql` |
| D2 | `TELEGRAM_BOT_USERNAME`이 설정된 곳에서는 번호도 등록도 없이 **Get updates in Telegram**을 제공하며, 대기 중 카드는 봇과 코드만 알려 줍니다 | 번호 요청: Telegram은 봇에게 번호를 알려 주지 않음 | 제안; 설계 2 | `apps/web/app/_components/requester/cards.tsx`의 `ImessageUpdates`; `createRequesterImessageLinkCommand` |
| D3 | 비공개 대화에서 보낸 `/start <code>` 또는 코드만으로 요청의 Telegram 시도가 완료되며, **Confirm and link**를 누르기 전에는 답장하지 않습니다 | 수신 확인 답장: 게스트가 확인하기 전에 봇이 먼저 쓰게 됨 | 제안; 설계 3 | `lib/server/imessage-links.ts`의 `receiveLinkCode` |
| D4 | 게스트와 연결된 발신자의 Telegram 텍스트와 `/` 명령은 게스트 iMessage와 똑같이 라우팅되며 `[Telegram] `이 붙습니다. 버튼 탭은 게스트에게 닿지 않고, 연결된 게스트의 단독 `/start`는 무시합니다 | Telegram을 호스트 전용으로 유지 | 제안; 설계 4 | `lib/server/imessage-receipts.ts`의 `processReceipt`와 `telegramLinking` |
| D5 | 차단 업데이트는 발신자의 Telegram 게스트 바인딩을 끝내고, `blocked`로 거부된 전송은 그것이 향한 바인딩을 끝내며 대기 중이던 것을 보류합니다 | 게스트가 연동을 해제할 때까지 바인딩 유지 | 제안; 설계 5 | `lib/server/imessage-outbox.ts`의 `endBlockedRequesterBindings` |
| D6 | Telegram 게스트에게는 버튼, 입력 중 표시, 반응, 연락처 카드, 창이 없습니다 | 게스트에게 호스트의 Telegram 부가 기능 제공 | 제안; 설계 6 | `lib/server/imessage-outbox.ts`, `imessage-receipts.ts` |

## `post-booking-changes`

[제안서](../../openspec/changes/post-booking-changes/proposal.md#decisions)와 [설계](../../openspec/changes/post-booking-changes/design.md)는 이슈 #234(예약 후 재협상, #169)에 대한 이 선택들을 기록합니다. 사용자는 2026-11-16에 제품이 예약된 미팅의 취소와 변경을 지원하기로, 취소를 먼저 하기로 정했으며, 이 변경을 작성한 세션이 같은 날 D1–D6을, 이 변경을 마무리한 세션이 2026-11-24에 D7을 정했으며, 아직 팀원의 검토를 받지 않았습니다. PRD의 비목표 "예약 후 자동 일정 변경 및 취소"는 FR-43으로 대체됩니다.

| # | 선택 | 대안 | 기록 위치 | 바꾸려면 |
|---|---|---|---|---|
| D1 | 어느 쪽이든 시작 시간 전까지 예약된 미팅을 취소할 수 있습니다. 게스트는 어시스턴트에게 말하거나 자신의 에이전트를 통해, 호스트는 `/app`의 **Cancel meeting**, 연결된 채팅의 말, 또는 `hostInstruction`을 쓰는 자신의 에이전트를 통해 취소합니다 | 시작 몇 시간 전의 마감 시한; 호스트만 | 설계 1; `meeting-requests` 델타 "Cancelling a booked meeting" | `lib/server/booking-cancellation.ts`의 `cancelBookingCommand`; `lib/server/request-tools.ts`, `host-review-tools.ts`, `agent-requester-tools.ts`, `agent-host-tools.ts`의 도구 |
| D2 | 새로운 닫힌 요청 상태 `cancelled`; 예약은 `host_cancelled` 또는 `requester_cancelled`로 취소되며 `confirmed_at`과 증거를 유지합니다 | 요청을 `booked`로 유지; 다시 여는 것 | 설계 2; `requests.sql`, `bookings.sql` | 스키마 파일과 새 마이그레이션; `lib/contracts/`의 `REQUEST_STATES`와 `BOOKING_FAILURES` |
| D3 | 명령이 커밋하고, `booking_cancel` 작업이 이벤트를 삭제하며(`sendUpdates=all`), 불확실한 결과는 최대 8번 재시도하고, 거부되거나 권한을 잃으면 호스트에게 직접 삭제하라고 알립니다 | 명령 안에서 삭제; `cancelling` 상태 | 설계 3 | `createBookingCancelHandler`, `BOOKING_CANCEL_ATTEMPTS` |
| D4 | 취소하지 않은 쪽만 우리의 알림을 받습니다. 게스트는 `status_cancelled` 이메일과 채팅 메시지, 호스트는 `booking_cancelled` 이메일과 채팅 메시지를 받으며, Google의 취소 알림은 어느 쪽이든 게스트에게 닿습니다. 게스트가 이메일이나 iMessage로 다시 쓰면 취소된 요청은 새 요청으로 이어집니다 | 양쪽 모두에게 알림 | 설계 4; `email-delivery` 델타 | `lib/server/booking-notices.ts`, `booking-emails.ts`, `imessage-notice-job.ts`; `revised-requests.ts`의 `isRevisable` |
| D5 | 예약 후 변경은 예약된 미팅이 유지된 채로 제안 흐름을 다시 열고, 승인되면 같은 이벤트를 패치합니다 | 취소 후 다시 예약; 별도의 일정 변경 흐름 | 설계 5; `meeting-requests` 델타 "Changing a booked meeting" | `lib/server/booking-cancellation.ts`의 `changeBookingCommand`; `lib/server/bookings.ts`의 `patchChange`와 `confirm` |
| D6 | 변경은 요청을 `negotiating`으로 다시 열며(기한: 7일 또는 미팅 시작 중 먼저 오는 쪽), 남아 있는 확정 예약으로 식별합니다. `replaces_booking_id`를 가진 두 번째 예약 행이 이벤트 ID를 공유하고, 미팅 자신의 이벤트는 바쁜 시간으로 치지 않으며, 철회, 거절, 만료 시에는 미팅이 유지됩니다 | `rebooking` 요청 상태; 확정된 예약 행 수정 | 설계 5 | `lib/server/request-lifecycle.ts`의 `standingBookingOf`와 `dropChange`; `lib/server/evaluation.ts`의 `notOwnEvent`; `bookings.sql` |
| D7 | 더 이상 Google Meet을 쓰지 않는 변경(대면, 또는 게스트 자신의 링크)은 이벤트를 `conferenceData: null`로 패치해 Meet을 없애고, 장소가 없는 변경은 이벤트의 위치를 비웁니다. Meet을 계속 쓰는 변경은 기존 Meet을 유지합니다. 게스트 자신의 링크를 쓰는 미팅은 항상 그 링크를 보여 줍니다 | 이벤트에 Meet을 남겨 두기(첫 구현); 이벤트를 지우고 다시 만들기 | 제안서; 설계 5; `meeting-requests` 델타 "Online meeting changes to in person" | `lib/server/bookings.ts`의 `changePatchBody`; `lib/contracts/booking.ts`의 `bookingJoinUrl` |

## `self-service-account-deletion`

[설계](../../openspec/changes/archive/2026-11-24-self-service-account-deletion/design.md)는 이슈 #228에 대한 다음 선택을 기록합니다. 그 이슈의 제안 코멘트를 바탕으로, 이를 구현한 세션에서 2026-11-16에 정했습니다. 유예 기간과 예약된 미팅의 처리는 거기서 열린 질문이었으며, 이슈 담당자의 동의를 기다리고 있습니다.

| # | 선택 | 대안 | 기록 위치 | 바꾸려면 |
|---|---|---|---|---|
| D1 | 호스트는 설정에서 핸들(핸들이 없으면 Google 주소)을 입력해 삭제를 예약하며, 7일 뒤에 실행됩니다. 그 사이 Google로 로그인하면 취소됩니다 | 즉시 삭제; 채팅에서 삭제; 다른 유예 기간 | 제안; 설계 1–3; `host-account-deletion` 델타 | `lib/server/account-deletion.ts`의 `DELETION_GRACE_DAYS` |
| D2 | 예약은 `host_accounts.deletion_due_at`과 지연 실행되는 `host_deletion` 작업 하나이며, 작업은 예정 시각이 여전히 계정의 것일 때만 실행됩니다 | pg_cron 스윕; 모든 자격 확인이 읽어야 하는 `pending_deletion` 상태 | 설계 1 | 해당 컬럼, `createHostDeletionHandler`, 새 마이그레이션 |
| D3 | 작업은 `self-service`로 감사되는 `app.operator_delete_host`를 실행하며, 이 함수가 이제 예약을 지웁니다 | 두 번째 삭제 함수 | 설계 4 | `supabase/schemas/app/functions/data_deletion.sql` |
| D4 | 예약된 미팅은 취소하지 않습니다. 열린 요청은 닫히고 게스트는 이메일을 받으며, 호스트는 예약, 취소, 실행 때 이메일을 받습니다. 계정 이메일에는 요청이 없으므로 끝난 지 30일 뒤에 삭제합니다 | 호스트 대신 캘린더 이벤트 취소; 채팅으로 게스트에게 알리기 | 제안; 설계 5 | `lib/server/account-emails.ts`, `accountEmailCurrent`, `account_emails` 보존 규칙 |
| D5 | 예약하면 Supabase의 전역 범위로 모든 세션에서 로그아웃합니다 | 세션을 유지하고 취소 버튼 제공 | 설계 2 | `createAccountDeletionHandler` |
| D6 | 채팅과 MCP 서버는 삭제하지 않고 `/app?settings=account`를 안내합니다 | 확인 절차를 거치는 삭제 도구 | 설계 6 | `agent/instructions/base.md`, `host-imessage.ts`, `lib/server/agent-mcp.ts` |

## `host-preference-notes`

저장소 소유자가 2026-11-23에 [이슈 #53](https://github.com/snuhcs-course/swpp-2026-project-team-01/issues/53)을 결정했습니다: 만든다. 나머지는 [제안서](../../openspec/changes/archive/2026-11-23-host-preference-notes/proposal.md)와 [설계](../../openspec/changes/archive/2026-11-23-host-preference-notes/design.md)에 기록되어 있으며, 아래 구현 선택은 아직 팀원 검토를 받지 않았습니다.

| # | 선택 | 대안 | 기록 위치 | 바꾸려면 |
|---|---|---|---|---|
| 범위(소유자) | 호스트는 설정 단계, Settings, 메신저에서 말로 Thyme에게 자유 형식 메모를 남길 수 있습니다. 게스트의 어시스턴트는 메모를 제안을 다듬는 데에만 사용하며, 인용하지 않고, 설정보다 우선하는 규칙으로 취급하지 않으며, 제안이 보여 주는 것 이상을 드러내지 않습니다. 이는 `guest-flow-completion`의 U13을 재개합니다 | `read_request`를 호스트가 모든 게스트에게 제공하는 내용으로 한정하기 | 제안서 | — |
| 저장 | `host_accounts.assistant_notes`와 `assistant_notes_updated_at`을 `setup.save_assistant_notes`가 즉시 저장합니다. 답하기 전에는 null, 메모 없음은 빈 값이며, 계정이 삭제로 표시되면 트리거가 지웁니다 | 설정 초안 필드(일정과 무관한 텍스트에 확인과 캘린더 재확인이 필요함); `host_settings` 컬럼(첫 확인 전에는 없음); `app.operator_delete_host` 수정 | 설계 1–2; 마이그레이션 `20261123064947_host_assistant_notes` | `lib/server/host-notes.ts`, `supabase/schemas/app/tables/host_accounts.sql` |
| 게스트 보기 | 요청자용 `read_request`에서만 `host.notes: { quoted, use }`로 제공합니다. 카드, 이메일, 호스트 검토 어시스턴트, MCP나 CLI를 통한 에이전트에는 제공하지 않습니다 | 게스트 측 모든 화면에 제공하기 | 설계 3 | `guestNotesView`, `agent/instructions/requester.ts` |
| 설정 단계 | 마지막 선택 단계이며 **No notes**와 **Skip for now**가 있고, 최신 저장에 대해 영수증 하나만 보여 줍니다 | 미팅 방식 앞의 단계 | 설계 4 | `apps/web/app/_components/setup/steps.ts`, `assistant-notes-card.tsx` |

## `guest-account-history`

[설계](../../openspec/changes/archive/2026-11-23-guest-account-history/design.md)는 이슈 #48과 #233, 그리고 #228의 게스트 부분에 대한 다음 선택을 기록합니다. #48과 #233에 대한 저장소 소유자의 결정을 바탕으로 2026-11-23에 정했습니다.

| # | 선택 | 대안 | 기록 위치 | 바꾸려면 |
|---|---|---|---|---|
| D1 | 삭제되지 않은 계정과 연결된 종료된 요청은 계정이 있는 동안 보관하며, 계정을 삭제하면 연결이 사라져 90일 규칙이 다시 적용됩니다 | 요청에 `retain_until` 컬럼 추가; 대화를 계정 테이블로 복사 | 설계 1; `guest-account-history` "Account-owned request history" | `supabase/schemas/app/functions/cleanup_retained_records.sql`과 새 마이그레이션 |
| D2 | 열려 있지 않은 보낸 요청은 계정을 확인하는 라우트에서 Requests에 대화를 읽기 전용으로 보여 주며, 에이전트는 활성 계정이 그 요청을 소유한 동안에만 이를 제공합니다 | 요청별 링크 유지; 별도의 기록 페이지 | 설계 2 | `lib/server/host-request-routes.ts`의 `createSentRequestConversationHandler`; `lib/server/eve-auth.ts`의 `guestMayUse` |
| D3 | `app.operator_delete_host`가 `account_requests_close` 작업 하나를 발행하며, 이 작업이 계정의 열린 보낸 요청을 철회하고 앞으로 예정된 예약 미팅을 요청자로서 취소합니다 | SQL에서 닫기; 설정 작업에서만 닫기 | 설계 3 | `supabase/schemas/app/functions/data_deletion.sql`; `lib/server/account-requests-close.ts` |
| D4 | 계정 자체의 Google 권한 부여는 연결을 해제하거나 계정이 삭제될 때까지 유지되며, 요청을 닫으면 그 요청의 선택만 지워집니다 | 계정 권한 부여에 만료 두기 | 설계 4 | `lib/server/request-lifecycle.ts`의 `closeRequest` |
| D5 | `delete-host`는 핸들이 없는 계정에 대해 Google 주소를 받습니다 | 별도의 `delete-guest` 명령 | 설계 5 | `lib/server/data-deletion.ts` |

## `link-on-code`

[제안](../../openspec/changes/link-on-code/proposal.md#decisions)과 [설계](../../openspec/changes/link-on-code/design.md)는 이슈 #412(호스트 연결)와 #383(게스트의 Telegram 연결)에 대한 다음 선택을 기록합니다. 저장소 소유자가 2026-11-23에 D1을 정했고, D2~D5는 그 결정을 바탕으로 변경안을 작성한 세션에서 구체화했습니다. 이 선택들은 `host-imessage-channel` D3, D15, D19, `host-whatsapp-channel` D12, `host-telegram-channel` D13, `guest-flow-completion` D1, `guest-telegram-link` D3의 브라우저 확인 절차를 대체합니다.

| # | 선택 | 대안 | 기록 위치 | 바꾸려면 |
|---|---|---|---|---|
| D1 | 시도한 채널의 직접 대화에서 온, 대기 중이며 만료되지 않은 코드는 도착하는 즉시 발신자를 바인딩합니다. iMessage, WhatsApp, Telegram의 호스트·게스트 시도 모두 같습니다. 메신저는 연결됨 메시지(아직 설정 중인 호스트에게는 설정으로 이어지는 환영 메시지)를 받고, 코드를 보여 준 페이지는 스스로 **연결됨(Linked)**으로 넘어갑니다. **Is this you?**, **Is this your Telegram?**, **Confirm and link**, **This isn't me**, 확인 명령은 없어집니다. 에이전트 주도 `/connect/link` 페이지는 연결되었다고만 알려 줍니다 | 브라우저로 한 번 더 돌아가야 하는 **Confirm and link** 유지; "브라우저로 돌아가세요"라고만 답하는 응답(#398에서도 기각) | 제안; 설계 1 | `lib/server/imessage-links.ts`, `lib/server/requester-imessage-links.ts`의 `receiveLinkCode` |
| D2 | 복구: 연결됨 화면이 발신자를 알려 주고, 호스트에게는 **내 번호가 아님 — 연결 해제(Not my number — unlink)**(Telegram은 **내 Telegram이 아님 — 연결 해제(Not my Telegram — unlink)**)를, 게스트에게는 기존 **연결 해제(Unlink …)**를 제공하며, 이는 `imessage.unlink` 또는 `request.imessage_link.unlink`를 실행합니다. 그 뒤 새 코드를 만듭니다 | 연결할 때마다 게스트에게 이메일 보내기(#383의 제안), 나중으로 미룸 | 제안; 설계 2 | `apps/web/app/_components/ink/link-step.tsx`, `imessage/imessage-card.tsx`, `requester/cards.tsx` |
| D3 | 확인 절차를 대신하는 장치: 코드는 한 번만 쓸 수 있고(사용되거나 무효화되거나 교체된 코드는 다시 연결되지 않음), 15분 동안 유효하며, 그 코드를 보여 준 로그인 계정, 요청 또는 시작 브라우저가 소유하고, 소유자당 시간당 5개로 제한되며, 그룹, 다른 채널, 다른 호스트가 보유한 발신자에게서 오면 무효화됩니다 | 더 짧은 만료 시간. 앱을 오가는 사람에게는 시간이 필요하고, 위험 구간은 본인이 코드를 보내기 전의 시간뿐이기 때문 | 제안; 설계 3 | `lib/server/imessage-links.ts`의 `IMESSAGE_LINK_LIMITS` |
| D4 | 연결됨 화면은 번호를 `•••• 1234`로, Apple ID 이메일은 전체로, Telegram 발신자는 이름과 @username으로 보여 줍니다. 로그인 전 iMessage 시작 화면은 여전히 발신자를 전체로 보여 줍니다 | 번호 전체. #118이 이를 원한 것은 확인 전에 본인이 점검하게 하려는 것뿐이었음 | 제안; 설계 4 | `lib/contracts/imessage.ts`의 `maskedSender` |
| D5 | 아직 호스트가 없는 랜딩의 iMessage 시작에서 온 코드는 `received`로 기록합니다. 그 브라우저에서의 Google 로그인(`claimStartedLink`) 또는 Thyme의 로그인 링크(`claimContinuedLink`)가 `bindReceivedAttempt`로 이를 바인딩하며, 코드가 아직 도착하지 않은 시작은 호스트의 대기 중 시도가 됩니다 | 계정이 아직 없는데 호스트 없이 바인딩 | 제안; 설계 5 | `lib/server/imessage-start.ts`, `lib/server/imessage-links.ts`의 `bindReceivedAttempt` |

D1과 D3과 함께 감수하는 남은 위험: 코드의 주인이 보내기 전에 코드가 유출되면(어깨너머로 본 화면, 전달된 스크린샷, 복사된 시작 링크나 QR 코드) 가장 먼저 보낸 사람이 연결됩니다. 게스트라면 그 발신자가 요청의 업데이트를 받고 게스트로서 답장할 수 있는데, 이는 예약 링크를 가진 사람이 이미 웹에서 할 수 있는 일입니다. 호스트라면 호스트가 연결을 해제할 때까지 그 번호가 메신저에서 미팅 승인을 포함해 호스트를 대신해 행동할 수 있습니다. 페이지는 잘못된 발신자의 마지막 네 자리 또는 이름을 즉시 보여 주고, **내 번호가 아님 — 연결 해제(Not my number — unlink)**가 바인딩을 끝내며, 이후 호스트가 옛 코드로 보낸 본인의 메시지는 거절 응답을 받고, 새 코드가 올바른 번호를 연결합니다.

## `imessage-onboarding-calendar-consent`

[제안서](../../openspec/changes/imessage-onboarding-calendar-consent/proposal.md#decisions)는 이슈 #407에 대한 다음 선택을 기록합니다. 이슈가 제안한 수정안을 바탕으로 이를 구현한 세션에서 구체화했습니다.

| # | 선택 | 대안 | 기록 위치 | 바꾸려면 |
|---|---|---|---|---|
| D1 | iMessage 대화를 연결하는 Google 로그인(iMessage 시작 쿠키, Thyme의 로그인 링크에서 온 이어가기 쿠키 또는 `return=imessage`)은 `prompt=consent`와 `include_granted_scopes=true`를 보내므로, 이전에 클라이언트를 승인한 계정에도 Google이 리프레시 토큰을 반환합니다. 이미 사용할 수 있는 권한 부여가 있던 호스트는 동의 화면을 한 번 더 보게 됩니다 | 콜백에서 환영 메시지 전에 두 번째 Calendar 동의로 리디렉션하기(바인딩이 미뤄지고 두 번째 왕복 동안 시작 쿠키를 유지해야 함); 콜백 전에는 알 수 없는, 사용할 수 있는 권한 부여가 없는 호스트로만 프롬프트 한정하기 | 제안서 D1; `host-imessage-channel` "Calendar consent on the onboarding sign-in" | `lib/server/google-sign-in.ts`의 `createGoogleSignInHandler` |
| D2 | Google 권한 부여가 있는 호스트에게 Calendar 링크를 보내는 환영 메시지는 저장된 권한 부여를 바탕으로 이유를 밝힙니다. 종료됨(`invalidated_at`), 지속적인 접근 없음(리프레시 토큰 없음), Google이 권한을 확인하지 않음(Calendar 스코프 누락 또는 읽을 수 없음) 중 하나입니다. 권한 부여가 없는 호스트에게는 이유 줄이 없습니다 | 하나의 일반적인 이유 | 제안서 D2 | `lib/server/imessage-links.ts`의 `linkedText`와 `CALENDAR_ASK_CAUSES` |

## `place-settles-in-person`

[제안서](../../openspec/changes/archive/2026-11-24-place-settles-in-person/proposal.md)는 이슈 #378에 대한 이 선택을 기록합니다. 저장소 소유자가 2026-11-23에 이슈에서 정했으며, #280을 위해 `guest-assistant-story-fixes`(PR #357)가 추가한 규칙을 뒤집습니다.

| # | 선택 | 대안 | 기록 위치 | 바꾸려면 |
|---|---|---|---|---|
| D1 | 호스트가 온라인 또는 대면을 제안했고 게스트가 만날 곳으로 장소를 말하면("어디서 만날까요?"에 "역삼역으로요") 게스트 어시스턴트는 그 장소를 검토 카드에 담아 대면으로 초안을 작성합니다. 장소가 지나가듯 나오거나 같은 답이 온라인 쪽으로 기울 때만 방식을 묻습니다 | 장소가 나오면 항상 방식을 묻기(#280 규칙); 언급된 모든 장소를 대면으로 보기 | `meeting-requests` 델타 "Guest assistant answers within its scope"; 문서 13의 GU-50, GU-A04, GU-A08, GU-A09 | `agent/instructions/requester.ts`의 장소와 방식 규칙 및 `evals/requester/story-cases.ts`의 해당 케이스 |

## `host-decisions-in-one-message`

[제안서](../../openspec/changes/host-decisions-in-one-message/proposal.md#decisions)는 이슈 #382에 대한 이 선택들을 기록합니다. 변경을 구현한 세션에서 2026-11-24에 이슈의 기대 동작을 바탕으로 정했습니다. `host-imessage-channel` D23과 D26, `channel-actions-in-words` D1을 확장하며, 아직 팀원 검토를 받지 않았습니다.

| # | 선택 | 대안 | 기록 위치 | 바꾸려면 |
|---|---|---|---|---|
| D1 | `approve_proposal`과 `decline_request`는 선택 항목 `request`(참조 번호 또는 호스트가 쓴 요청자 이름)를 받으며, 한 메시지가 정하는 요청마다 한 번씩 호출됩니다. 대화는 원래 요청에 머뭅니다 | 결정 목록을 받는 일괄 도구, 호출 사이에 대화를 전환하는 방식 | 제안서, `host-imessage-channel` 델타 "Several decisions in one message" | `lib/server/host-review-tools.ts`의 `requestReferenceInput`과 `decisionTarget`, `agent/tools/request.ts`, `agent/instructions/host-imessage.ts` |
| D2 | 참조는 호스트 자신의 요청 가운데서 참조 번호로, 또는 소유를 나타내는 말을 뗀 요청자의 정확한 이름으로 찾습니다. 승인일 때 여러 요청이 맞으면 승인을 기다리는 유일한 요청으로 좁힙니다. 여러 요청이 맞거나 하나도 맞지 않으면 그 요청에 대해서는 아무것도 정하지 않고, 어시스턴트는 그 요청만 따로 묻습니다 | 한 이름이 다른 이름을 포함하기만 하면 맞는 `switch_conversation`의 느슨한 방식("Lee"가 Eunwoo Lee와 맞음), 가장 최근 또는 첫 번째로 맞는 요청을 고르는 방식 | 제안서 | `lib/server/channel-selection.ts`의 `matchHostRequests`, `host-review-tools.ts`의 `chooseDecisionTarget` |
| D3 | 이름으로 지목한 요청의 결정은 `list_host_requests`가 준 그 요청의 `proposalVersion`에 답하며, 대화의 요청과 같은 방식으로 확인합니다 | 지목한 요청에는 버전을 요구하지 않는 방식 | 제안서 | `host-review-tools.ts`의 `hostRequestsForModel` |

## SMS 채널 범위

Dohyeon Park이 2026-11-25에 Photon의 10DLC 캠페인 등록을 시작한 뒤, 2026-11-26에 [이슈 #489](https://github.com/snuhcs-course/swpp-2026-project-team-01/issues/489)에서 이를 결정했습니다. 아직 팀원 검토는 없습니다.

| # | 선택 | 대안 | 기록된 곳 | 바꾸려면 |
|---|---|---|---|---|
| — | SMS가 옵트인 메시징 채널로 다시 범위에 들어옵니다. 이는 "Photon을 통한 SMS 또는 RCS"를 기각한 2026-11-02의 제품 결정([9단계](#9단계--host-whatsapp-channel))과, 이슈 #90을 계획 없음으로 닫은 것을 뒤집습니다. 동의는 SMS 연결 코드를 여는 선택 사항이며 기본값이 해제된 SMS 체크박스이고([이슈 #488](https://github.com/snuhcs-course/swpp-2026-project-team-01/issues/488)), SMS에는 번호를 입력하지 않습니다([`sms-channel`](../../openspec/changes/sms-channel/proposal.md) D6). 누구를 위한 것인지, 무엇을 담는지, 미국 외 번호, 비용과 한도는 OpenSpec 변경에 맡깁니다 | SMS를 계속 범위 밖에 두고 Android는 WhatsApp과 Telegram에 의존(2026-11-04의 입장); RCS | PRD 1, 3절; 이슈 #488, #489 | PRD를 먼저, 그다음 SMS 채널의 OpenSpec 변경 |
| — | (사용자, 2026-11-26.) SMS는 한국 SIM이 든 Android 휴대폰에서 종단간 암호화를 켠 클라우드 모드의 SMS Gate(capcom6/android-sms-gateway)로 보냅니다. 서비스가 HELP, START, STOP에 직접 응답합니다. iPhone, iPad, Mac은 iMessage를 쓰고, 그 밖의 모든 기기는 SMS를 씁니다. 이 채널은 호스트와 게스트를 위해 다른 채팅과 같은 내용을 담아 모든 국가 코드로 동작합니다([`sms-channel`](../../openspec/changes/sms-channel/proposal.md) D1, D2, D7, D8, D11) | Photon SMS(미국 번호만 가능하고 10DLC 캠페인이 승인되기 전까지 막힘; `+82` 발송은 [스파이크](03_provider_setup.md#photon-sms)에서 거부됨); 한국 SMS API(수신 문자 없음); TextBee; httpSMS | `sms-channel` 제안서와 설계; PRD 1절 | PRD를 먼저, 그다음 `sms-channel` |

## `host-kakaotalk-channel`

[제안서](../../openspec/changes/host-kakaotalk-channel/proposal.md#decisions)는 이 선택들을 기록합니다. KakaoTalk 호스트 채널을 eve에 연결해 달라는 사용자의 요청에 따라, 변경을 작성한 세션에서 2026-11-26에 제안했습니다. 이 선택들은 **보류 중**입니다. 풀 리퀘스트에 대한 팀원의 승인이 열린 질문 Q1부터 Q5와 함께 이를 결정합니다. 그때까지 [PRD](../02_product_requirements.md#outside-the-initial-release)는 KakaoTalk을 범위 밖에 둡니다.

| # | 선택 | 대안 | 기록 위치 | 바꾸려면 |
|---|---|---|---|---|
| D1 | 팀이 보유한 Android 릴레이 폰. 알림은 리스너로 들어옵니다. 비공개 내용은 연결된 대화방 알림의 답장 동작으로만 나갑니다. 고정 안내는 접근성을 통해 보낼 수 있습니다. [`host-kakaotalk-mac-relay`](#host-kakaotalk-mac-relay) D1은 Mac 릴레이를 주 릴레이로, 이 폰을 그 대기 릴레이로 제안합니다 | 먼저 쓸 수 없는 KakaoTalk 채널 챗봇, 리셀러와 템플릿 심사가 필요한 알림톡과 친구톡, 시간 초과가 났던 Mac의 `openkakao-cli`, 채팅 이름으로 보내는 비공개 내용 | 제안서, 설계 1 | 설계 1, 그다음 `apps/kakaotalk-relay/` |
| D2 | 메서드, 경로, 타임스탬프, nonce, 본문에 대한 HMAC-SHA256. 수신용과 발신함용 시크릿을 따로 두며 각각 교체할 수 있습니다 | 공유 시크릿 하나, 본문만 서명하는 방식 | 제안서, 설계 2 | `lib/server/kakaotalk.ts`와 릴레이의 서명기 |
| D3 | 1:1 대화방 ID가 발신자를 대신합니다. 그룹과 오픈채팅의 텍스트는 폰 밖으로 나가지 않으며, 거기서 본 코드는 그 시도를 무효로 합니다 | 표시 이름을 신원으로 쓰는 방식 | 제안서, 설계 3 | 설계 3 |
| D5 | 토큰이 있는 120초 임대. 결과는 `accepted`, `failed`, `uncertain`으로 대응되고, 다시 대기열에 넣는 `not_started`가 더해집니다 | 폰으로 푸시, 불확실한 메시지 재전송 | 제안서, 설계 5 | 설계 5와 발신함 클레임 |
| D7 | 1분마다 보내는 하트비트로 보는 릴레이 상태. 5분간 조용하면 클레임하지 않고, 폰이 잠긴 동안에는 안내를 보내지 않습니다 | 하트비트 없음 | 제안서, 설계 7 | 설계 7 |



## `host-kakaotalk-mac-relay`

[제안서](../../openspec/changes/host-kakaotalk-mac-relay/proposal.md#decisions)는 이 선택들을 기록합니다. 제품의 KakaoTalk 계정에 로그인한 Mac mini에서 `kakaocli`가 메시지를 읽고 보낸 뒤인 2026-11-26에 제안했습니다. 이 선택들은 **보류 중**이며, [`host-kakaotalk-channel`](#host-kakaotalk-channel)과 함께 같은 풀 리퀘스트와 같은 팀원 승인이 Q1부터 Q3와 함께 결정합니다.

| # | 선택 | 대안 | 기록 위치 | 바꾸려면 |
|---|---|---|---|---|
| D1 | Mac mini의 KakaoTalk for Mac을 `kakaocli`로 구동하는 것이 주 릴레이입니다. Android 폰은 대기 릴레이입니다 | 두 릴레이를 동시에 실행 | 제안서, 설계 1 | 설계 1, 그다음 `apps/kakaotalk-mac-relay/` |
| D2 | `KAKAOTALK_ACTIVE_RELAY`가 릴레이를 고르며 기본값은 `android`입니다. Mac의 모든 본문은 서명 안에 `"relay": "mac"`을 담고, 다른 릴레이에는 `409`로 응답합니다 | 하트비트에 따른 자동 장애 조치, 릴레이별 별도 시크릿 | 제안서, 설계 1 | 설계 1과 `lib/server/kakaotalk.ts` |
| D3 | 데이터베이스의 `chatId`가 대화방 ID이며 폰과 같습니다. 발신자의 Kakao 사용자 ID는 보내지만 저장하지 않습니다 | Mac 발신자를 위한 새 신원 | 제안서, 설계 2 | 설계 2 |
| D4 | 2초마다 `kakaocli query`, ID는 텍스트로, 대화방별 로그 ID 표시를 저장 | JSON에서 19자리 ID가 깨지는 `kakaocli sync`, Node의 SQLCipher | 제안서, 설계 3 | 설계 3 |
| D5 | 다른 어떤 대화방의 이름에도 포함되지 않는 이름의 대화방에만 비공개 내용을 보내며, 보내기 전에는 데이터베이스와 채팅 목록에서, 보낸 뒤에는 데이터베이스에서 확인합니다. 다른 곳에서 발견된 메시지는 사유 `wrong_room`의 `uncertain`이 되고 알림이 남습니다 | `kakaocli`의 이름 일치를 그대로 신뢰 | 제안서, 설계 5 | 설계 5 |
| D6 | 먼저 보내는 1:1 메시지는 없습니다. 상대가 먼저 쓴 뒤에만 대화방으로 보낼 수 있고, Mac에서는 안내를 보내지 않습니다 | 계정을 친구로 추가한 사람에게 먼저 쓰기 | 제안서, 설계 6 | 설계 6 |
| D7 | 발신함 종류 `leave_room`, 클레임 모드 `leave`, Mac 릴레이 전용 | 직접 나가기 | 제안서, 설계 7 | 설계 7 |
| D8 | LaunchAgent가 `kakao-ax` 헬퍼를 시작하며, 헬퍼가 접근성 권한을 갖고 데몬을 자식 프로세스로 실행합니다 | `node`에 접근성 권한 부여, SSH로 실행 | 제안서, 설계 9 | 설계 9 |

## `kakaotalk-group-conversations`

[제안서](../../openspec/changes/kakaotalk-group-conversations/proposal.md#decisions)는 Mac 릴레이의 기기 확인 뒤인 2026-11-26에 사용자의 답변을 바탕으로 한 이 선택들을 기록합니다. 이 선택들은 **보류 중**이며, [`host-kakaotalk-channel`](#host-kakaotalk-channel), [`host-kakaotalk-mac-relay`](#host-kakaotalk-mac-relay)와 함께 같은 풀 리퀘스트에서 Q1부터 Q3와 함께 결정합니다. Mac 릴레이의 KakaoTalk 그룹에 대해서는 그룹 텍스트가 릴레이 밖으로 나가지 않는다는 규칙을 대체합니다.

| # | 선택 | 대안 | 기록 위치 | 바꾸려면 |
|---|---|---|---|---|
| D1 | 계정이 속한 모든 그룹, 모든 구성원의 텍스트 | 코드로 연결된 그룹만, 연결된 호스트의 메시지만 | 제안서, 설계 1 | 설계 1 |
| D2 | `group_chat` 대화와 도구 없는 `kakaotalk_group` 주체 | 구성원 호스트의 세션에서 그룹 메시지 실행 | 제안서, 설계 2 | 설계 2와 `lib/server/kakaotalk-groups.ts` |
| D3 | 계정 또는 어시스턴트의 이름을 부르는 메시지에만 답하고, 나머지는 24시간 동안 맥락으로만 씁니다 | 모든 메시지에 답하기; `@`로 시작하는 모든 메시지 | 제안서, 설계 3 | 설계 3 |
| D4 | 이름 규칙으로 고른, 제목이 있는 그룹에만 Mac 릴레이를 통해 답합니다 | 구성원 이름으로 제목 없는 그룹에 보내기 | 제안서, 설계 4 | 설계 4 |
| D5 | 24시간 동안 그룹당 30회, 전체 300회 호출. 그룹 자체의 모델 허용량과 `group` 허용 범위 | 익명 모델 풀 | 제안서, 설계 5 | 설계 5 |
| D6 | 도구 없이 짧고 평이하게 답하며, 확인했다거나 예약했다는 주장은 하지 않습니다 | 그룹에 일정 도구 제공 | 제안서, 설계 6 | 설계 6과 `agent/instructions/group-chat.ts` |

## `group-chat-scheduling`

[제안서](../../openspec/changes/group-chat-scheduling/proposal.md#decisions)는 이 선택들을 기록합니다. 변경을 작성한 세션이 2026-11-26에 사용자의 답변을 바탕으로 제안했습니다. 저장소 소유자가 2026-11-30에 열린 질문에 답했습니다. 주최자의 KakaoTalk 사용자 ID로 방에서 확정, 마감, 취소하는 것을 받아들였고(Q1), enu3379가 [`group-scheduling`](../../openspec/specs/group-scheduling/spec.md)의 확장에 동의했으며 이 기록은 이를 소유자의 보고로 남기고(Q2), 제품이 보유하는 일정 캘린더와 기본 시간은 주최 링크로 대체되었습니다(Q3). 어느 팀원도 이 변경을 리뷰하지 않았습니다. 제안됨으로 표시된 선택은 소유자의 답이 제품 선택을 열어 둔 부분에 대한 이 변경의 해석입니다. 이 변경은 팀원 리뷰가 아직 남아 있는 [`host-kakaotalk-channel`](#host-kakaotalk-channel)과 함께만 출시되며, KakaoTalk 그룹에 대해 [`kakaotalk-group-conversations`](#kakaotalk-group-conversations)의 D2와 D6을 바꿉니다. 호출은 미팅을 시작하는 도구를 받고, 고정 명령은 모델보다 먼저 실행됩니다.

| # | 선택 | 대안 | 기록 위치 | 바꾸려면 |
|---|---|---|---|---|
| D1 | `group-scheduling` 위의 KakaoTalk 방 계층이며, 자체 투표 페이지, 참여자 테이블, 검색은 없습니다 | 자체 투표, 참여자 기록, 검색(이전 초안) | 제안서, 설계 1 | 설계 1 |
| D2 | 해시한 호출자의 KakaoTalk 사용자 ID가 주최자입니다. 호스트는 연동된 신원(Mac 릴레이의 연결된 1:1 방에서 확인), 또는 주최 링크로 기록된 신원(D14)으로 알아봅니다. 프로필 이름은 절대 인정하지 않습니다 | 프로필 이름; 방을 연결하는 `FMAT-G` 코드 | 제안서, 설계 2 | 설계 2 |
| D3 | 어느 구성원의 호출이든 시작할 수 있으며, 부르는 메시지만으로 확인합니다. 요청을 받을 수 있는 알려진 호스트는 미팅을 바로 받고, 그 밖의 사람은 주최 링크를 받습니다. 방마다 진행 중인 시작 또는 미팅은 하나, 호출자당 세 개입니다 | 연결된 호스트만 시작하고 나머지는 가입 안내 답장을 받기 | 제안서, 설계 3 | 설계 3 |
| D4, D15 | 방 참여자는 두 번 탭해 끝내거나, 부여 없이 참여자 요청으로서 Google 없이 시간을 칠해 끝내며, 이는 미팅을 닫지 않고 초대도 받지 않습니다. 답은 마감 전까지 바꿀 수 있습니다 | `group-scheduling`의 전체 흐름; Google 필수 | 제안서, 설계 4; `group-scheduling` 델타 | 설계 4 |
| D4 (#552, 2026-11-30, 저장소 소유자) | Google 멤버의 그리드에서: 이미 브라우저에서 Google로 계속한 적이 있으면 Google 화면을 건너뛰고 그 사실을 알려 줍니다. 멤버는 읽을 캘린더를 고를 수 있고(그때까지는 주 캘린더), 첫 전송 전에 개별 이벤트를 한가함으로 표시할 수 있습니다. 어느 것도 필수 단계가 아닙니다 | 주 캘린더만 읽고 바쁜 시간을 고정하기(작업 2.5의 구현); 로그인한 호스트 본인의 부여 읽기; 제목이 있는 이벤트 목록 | 설계 4 "구현 결과 (#552)"; 작업 2.7 | 설계 4 |
| D5, D6 | 방은 호스트의 이름, 조건, 링크, 완료 인원 수, 세 명 이상 끝낸 때부터 인원 수가 붙은 번호 매긴 선택지, 확정을 봅니다. 이름, 이벤트, 장소, 이메일은 절대 보지 못합니다 | 각 선택지에 누가 올 수 없는지 보여 주기 | 제안서, 설계 5와 6 | 설계 5 |
| D7 | 주최자가 모델보다 먼저 사용자 ID로 확인되는 고정 명령으로 방에서 확정, 마감, 취소합니다(Q1, 2026-11-30 수락) | 어느 구성원이든 확정; 모델이 예약 | 제안서, 설계 6과 7 | 설계 6, 그다음 그룹 대화 앞의 명령 |
| D9 | `stop`은 방을 분리하며 절대 취소하지 않습니다. 제안됨: `group-scheduling`에는 취소가 없으므로 주최자의 방 `취소`만 취소합니다 | `stop`이 취소; 말로 하는 호스트 취소 | 제안서, 설계 8 | 설계 8 |
| D14 | 모든 방 미팅은 호스트 계정에 속합니다. 서비스가 모르는 호출자는 방에서 주최 링크를 받고, 그 링크의 첫 로그인이 호스트가 됩니다(Q3, 소유자, 2026-11-30). 제안됨: 해시로 저장하는 일회용 `/g/claim/<token>` 링크, 유효 기간 24시간; 방에는 주최를 맡은 계정의 Google 이름을 알림; 미팅은 호스트가 요청을 받을 수 있을 때, 일반 설정 뒤에만 생성; 주최자가 정해진 시작은 7일 뒤 소멸; 주최 링크로 기록된 신원은 이후 호출을 위해 유지되고, 연동된 신원으로 대체되며, 주최자의 취소로 제거됨 | 09:00부터 22:00까지 시간이 있는 제품 보유 일정 캘린더(소유자가 거부함); 주최를 맡는 사람이 방에서 되돌려 보내는 코드; 호스트 설정 전에 구성원이 답하기 | 제안서, 설계 3a | 설계 3a, 그다음 주최 링크 페이지와 방 시작 |
| D10부터 D13 | `/kickout`은 `leave_room`으로 나갑니다; Mac 릴레이만 씁니다; 헬퍼는 메시지가 보이는 창에서만 동작합니다; 계정은 1:1 채팅에서 먼저 쓰지 않습니다 | 스스로 나가기; 폰 릴레이; 채팅 목록 이름만으로 게시 | 제안서, 설계 9와 10 | 설계 9와 10 |

## `thyme-mood-cats`

[제안서](../../openspec/changes/thyme-mood-cats/proposal.md#decisions)는 2026-11-27에 오너와 함께 내린 이 선택들을 기록합니다. 팀원이 이 변경을 검토할 때까지 **보류 중**입니다.

| # | 선택 | 대안 | 기록 위치 | 바꾸려면 |
|---|---|---|---|---|
| D1 | 말풍선 오른쪽 아래 모서리에 8° 기울인 48px 고양이 스티커 | 마지막 단어 뒤 인라인 마크, 마지막 줄 끝 도장, 본문 아래 선 위의 마크, 프사 표정 바꾸기 | 제안서, `DESIGN.md` | 제안서, 그다음 `apps/web/components/chat/message.tsx`의 `ThymeCatSticker` |
| D2 | 게스트의 웹 대화에서 결정은 기록된 동의, `read_booking_status`가 알리는 예약, 예약 완료 안내입니다 | 확정된 예약만 | 제안서, `chat-workspaces` 델타 | 제안서, 그다음 `lib/contracts/thyme-cat.ts` |
| D3 | 행복한 고양이는 메시지의 도구 부분에 있는 기록에서 나오며, `show_cat`으로는 게스트가 요청할 때만 나옵니다 | 모델이 스스로 결정 | 제안서, 두 델타 | 제안서, 그다음 `lib/contracts/thyme-cat.ts`와 `agent/instructions/requester.ts` |
| D4 | 모델은 부작용 없는 `show_cat` 도구로 신호를 보내며, 이 호출은 도구 기록에 보이지 않습니다 | 답장 글 속의 숨은 표시를 모든 채널 경로에서 지우기 | 제안서, `meeting-requests` 델타 | 제안서, 그다음 `agent/tools/request.ts` |
| D5 | `output-error` 상태의 도구 부분은 죄송한 고양이를 부르고, 출력으로 돌아온 거절은 부르지 않습니다 | 모든 `recorded: false` | 제안서 | 제안서, 그다음 `lib/contracts/thyme-cat.ts` |
| D6 | 메시지당 고양이 하나: 요청된 행복한 고양이, 죄송한 고양이, 기록된 행복한 고양이 순서입니다. 요청이 없으면 직전 Thyme 메시지의 고양이를 다시 쓰지 않습니다 | 고양이 여러 마리, 반복 규칙 없음 | 제안서, `chat-workspaces` 델타 | 제안서, 그다음 `catsOfThread` |
| D7 | 웹과 게스트의 Telegram 답장. 답장의 마지막 글 뒤에 URL로 `sendSticker`를 보내되 실패해도 답장에는 영향이 없고, 고양이는 그 턴에 기록된 도구 결과로 정합니다(오너, 2026-11-28) | 답장 글 속 이모지; 별도 outbox 행; 호스트의 Telegram 답장; iMessage, WhatsApp, KakaoTalk | 제안서 | `lib/server/thyme-cat-turns.ts`, `lib/server/telegram.ts` |
