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
| D2 | 수동 이동 허용 시간은 후보 하나의 한 구간을 다루며, 호스트 구간과 요청자 구간 모두 5분 단위로 5~240분입니다 | 요청과 끝점 쌍 단위, 상시 호스트 규칙 | 설계 10; `meeting-feasibility` 델타 "Manual travel allowance scope" | 둘 다 수정한 뒤 `travel_allowances`(스키마)와 `lib/server/request-proposals.ts`(`request.allow_trip`) 수정 |
| D3 | 연락처 확인은 선택 사항입니다. 생성 이메일에 예약 링크와 확인 링크가 담기며, **Confirm this address**를 누르면 확인됩니다. 재전송은 확인된 주소로만 갑니다. 발송: 60초 간격, 요청당 시간당 5건, 주소당 시간당 10건, 하루 1,000건이며 모든 생성 이메일을 셉니다 | 참석자가 쓰기 전에 6자리 코드를 필수로 요구 | 설계 6; `meeting-requests` 델타 "Optional contact confirmation", "Recoverable confirmation email" | `lib/server/contact-confirmation.ts`의 `CONFIRMATION_LIMITS` |
| D4 | `Email Sending: Edit` 토큰을 쓰는 Cloudflare REST API. 증거는 수신자 수락과 `X-Fmat-Dispatch-Id`입니다 | `send_email` 바인딩을 쓰는 Worker 릴레이 | 설계 5; `email-delivery` 델타 | `lib/server/cloudflare-email.ts` |
| D5 | `evaluate_candidates`는 내구성 있는 애플리케이션 작업으로 실행되며, 도구는 최대 20초 기다립니다 | eve 도구 단계 안에서 평가 | 설계 8 | `lib/server/evaluation.ts`, `lib/server/request-tools.ts` |
| D6 | 온라인 회의는 목적지가 허용하면 일정과 함께 Google Meet을 받고, 그렇지 않으면 요청자가 제공한 링크를 받습니다 | 호스트가 저장한 링크, 요청자 링크만 | 설계 11; `meeting-requests` 델타 "Online meeting link plan" | `lib/server/request-proposals.ts`; 4단계에서 회의를 생성 |
| D7 | 초안과 요청: 출처당 시간당 5건, 하루 20건, 서비스 전체 하루 500건이며 호스트별 상한은 없습니다 | 하루 30건의 호스트별 상한, 더 느슨한 수치 | 설계 2; `meeting-requests` 델타 "Bounded request creation" | `lib/server/request-start.ts`의 `CREATION_LIMITS`와 `DRAFT_LIMITS` |
| D8 | 요청자 Google 동의는 캘린더 목록과 읽기 전용 일정 범위를 요청하며, 바쁜 시간 규칙과 요청자 본인의 이동에 비공개로 사용합니다. 버튼은 항상 표시됩니다. 권한 부여는 삭제만 가능하며 기본적으로 호스트 OAuth 클라이언트를 재사용합니다(2026-10-22) | Free/busy만, 게시 전까지 버튼 숨김, 종료 시 별도 클라이언트로 Google에서 철회 | 설계 3; `requester-calendar-access` 델타; PRD FR-12 및 §5 | `lib/server/requester-google.ts`의 범위; 그 파일과 `lib/server/requester-calendar.ts`의 클라이언트 대체 처리; `lib/server/requester-grants.ts`의 종료 처리 |
| D9 | 로컬 메시징은 루프백 대역 stand-in으로만 발송합니다 | 로컬 발송 허용, 전면 금지 | 설계 13; `messaging-environments` 델타 | `lib/server/messaging.ts`의 `messagingAdmitted` |
| D10 | 예약 링크는 해시로 조회하고 봉인된 사본으로 보관합니다 | 재전송할 때마다 링크 교체 | 설계 7; `meeting-requests` 델타 "Protected request continuation" | `lib/server/booking-links.ts` |
| D11 | `/{handle}`의 어시스턴트 대화로, 처음에는 별도의 익명 접수 아래에 둡니다. D13으로 개정됨 | 정적 접수 페이지 | 설계 2 | D13 참조 |
| D12 | 동의 전 확인. D3으로 철회됨 | — | 제안서 | — |
| D13 | 첫 메시지부터 하나의 게스트 스레드. 메시지가 숨겨진 초안 요청을 만들며, 게스트가 신원을 밝히지 않으면 24시간 뒤 삭제합니다. 하나의 어시스턴트 세션이 합의까지 이어집니다. 모든 카드가 스레드 안에 들어가며 한 번에 실행 가능한 카드는 하나입니다. 신원이 확인되면 주소창이 그 자리에서 `/booking/{id}`로 바뀝니다 | 별도의 접수 세션을 요청에 이어 붙이기 | 설계 2와 12; `meeting-requests` 델타 "Continuous guest conversation"; `chat-workspaces` 델타 | `lib/server/request-start.ts`, `lib/server/guest-thread.ts`, `apps/web/app/_components/guest/guest-workspace.tsx` |

### 구현 결정

| 결정 | 선택 | 대안 | 기록된 위치 | 바꾸는 방법 |
|---|---|---|---|---|
| 익명 모델 지출 | 확인된 연락처도 Google 신원도 없는 요청은 초안을 포함해 24시간당 USD 3을 받으며, USD 50 익명 풀에 합산됩니다 | 모든 요청에 USD 30 전액 | 설계 2; `meeting-requests` 델타 | `lib/server/model-limits.ts`의 `MODEL_LIMITS`(`anonymousPrincipalWindowUsd`, `anonymousWindowUsd`) |
| 모델 허용량 회계 | 호출은 잠금 아래에서 상한으로 USD 0.60을 예약하고, 제공자가 사용량을 보고하면 실제 비용(캐시되지 않은 입력, 캐시된 입력, 출력 토큰을 `gpt-5.6-terra`의 공시 가격으로 계산)으로 정산합니다. 단위는 백만분의 1달러(`numeric(12, 6)`)이며 올림합니다. 실패하거나 중단되었거나 사용량이 없는 시도, 또는 가격이 없는 모델은 예약 전액을 유지합니다. 시도 횟수 상한은 없습니다. USD 창만 지출을 제한하므로 예전의 입력당 8회와 순위 확인당 2회는 없어졌고, 측정된 지출이 달리 말해 줄 때까지 USD 상한은 그대로입니다 | 시도당 고정 USD 0.60을 계속 유지(지출이 아닌 시도 횟수를 센 것으로, 신원 미확인 게스트의 USD 3으로는 메시지 두 개쯤만 가능했음); USD 상한 옆에 시도 횟수 상한 유지 | 이슈 #54; 설계 6; `model-execution` 주 명세 | `lib/server/model-limits.ts`의 `MODEL_PRICES`와 `MODEL_LIMITS`; 모델이 바뀌면 가격을 다시 확인 |
| 초안 메시지 상한 | 신원 확인 전 메시지 30개 | 상한 없음, 모델 지출 상한만 | 설계 2 | `lib/server/request-start.ts`의 `DRAFT_LIMITS` |
| 평가 한도 | 같은 리비전에서 실행 중인 평가는 재사용합니다. 요청당 시간당 새 평가는 최대 10건, 이동 확인은 최대 후보 40개, 순위 매기기는 처음 20개까지입니다 | 무제한 | 설계 8; `meeting-feasibility` 델타 "Bounded evaluations per request" | `lib/server/evaluation.ts`의 `EVALUATIONS_PER_HOUR`와 `RANKING_LIMIT`; `lib/server/feasibility.ts`의 `CANDIDATE_LIMIT` |
| 공유 마감 시간 | 토큰 갱신, Calendar, Routes, 순위 매기기를 합쳐 18초 | — (주 명세가 정함) | `meeting-feasibility` 주 명세 | 명세를 바꾼 뒤 `lib/server/evaluation.ts`의 `EVALUATION_DEADLINE_MS` |
| 대화 접수 | 호스트 또는 요청당 분당 20건, 시간당 100건; 서비스 전체 분당 200건, 시간당 2,000건 | — (주 명세가 정함) | `chat-workspaces` 주 명세 | 명세를 바꾼 뒤 `lib/server/conversation-admission.ts`의 `ADMISSION_LIMITS` |
| 링크 재전송 | 요청당 분당 1건, 시간당 5건, 수신자당 시간당 5건, 서비스 전체 분당 120건과 분당 600회 시도. 공개 응답은 항상 같고 매칭은 대기열에 넣습니다 | — (주 명세가 정함) | 설계 7 | `lib/server/link-resend.ts`의 `LINK_RESEND_LIMITS` |
| 리비전 | 시간 선택, 협상 중으로의 자동 전환, 신원 확인은 요청 리비전을 올리지 않으며, 대기 중인 검토는 신원 확인을 따릅니다 | 모든 변경마다 올리기 | 설계 4와 12 | `lib/server/request-proposals.ts`, `lib/server/request-lifecycle.ts`, `lib/server/request-start.ts` |
| 호스트 대기 중 세부 정보 | 요청자가 동의하면 잠깁니다 | 새로 동의를 받고 수정 가능 | 제품 결정 | `lib/server/request-reviews.ts` |
| 주간 한도 | 후보의 순서만 정합니다. 모든 후보가 가득 찬 주에 속하더라도 모든 후보를 제시합니다 | 호스트가 한도를 면제할 때까지 보류(주 명세 "Only full weeks"), 이는 4단계가 필요함 | 제품 결정 | `lib/server/feasibility.ts`; 보관 전에 주 명세와 맞춰 해소 |
| 주간 회의 수 | 기본적으로 한도에 반영되는 한 주의 수는 다른 요청에 대한 호스트의 Find Me a Time 예약(예약됨, 발송 중 또는 확정)이며, `app.bookings`에서 읽으므로 일정이 충돌 캘린더에 없어도 예약이 셈에 들어갑니다. 설정 옵션인 **All meetings with guests**(`weeklyLimitCounts: "all_meetings"`)는 충돌 캘린더의 집계 대상 회의도 함께 셉니다. 설정이 한도를 추정할 때 세는 방식과 같아서, 바쁨 상태이고 시간이 지정되었으며 호스트 외에 거절하지 않은 참석자가 있는 일정 중 예약 자체의 일정을 제외한 것입니다. 종일 일정, 시간표, 루틴, 작업, 집중 시간 블록은 여전히 시간을 막지만 한 주를 채우지는 않습니다. 옵션이 생기기 전에 확정된 정책은 예약만 셉니다. 사용자는 2026-11-02에 집계 대상 회의를 택했는데, 설정이 회의 28건에서 주 6건을 추정한 호스트가 모든 주를 "43건"으로 본 뒤였으며, 2026-11-04에는 예약만 기본값으로 하고 모든 회의를 옵션으로 바꾸었습니다 | 메모 같은 일정을 제외한 모든 바쁜 일정(주 명세가 말한 방식으로, 주 약 43건을 제안하게 됨); 모든 호스트에 집계 대상 회의(2026-11-02의 규칙); 예약을 캘린더 일정으로 세기(충돌 캘린더가 아닌 예약 캘린더를 놓침) | 이슈 #73; `meeting-feasibility` 주 명세 | `lib/server/feasibility.ts`의 `plan()`과 `meetingGuests`(`lib/server/analysis.ts`가 공유); `lib/server/evaluation.ts`의 예약 쿼리 |
| 신원 카드 트리거 | 요청자 도구 `ask_for_identity`가 신원을 요청한 시점을 기록합니다. 카드는 `identity_required`와 메시지 상한에서도 나타납니다 | `draft_request_review`의 플래그 | 설계 12 | `agent/tools/request.ts`, `lib/server/guest-thread.ts` |
| 지금은 건너뛰기 | 요청에 저장합니다(`calendar_settled_at`) | 탭별 | 설계 12 | `request.set_manual_availability` |
| 비식별화 | 숫자나 문장부호가 포함된 8자 이상의 bearer 값, 연결 증명, 자격 증명 URL 매개변수, 예약 링크, 게스트 입력의 단독 UUID를 제거합니다 | 모든 bearer 단어 제거; 단독 UUID를 모든 곳에서 제거 | 설계 14 | `lib/server/redaction.ts` |
| Cloudflare 429 | 불확실이 아니라 거절로 기록합니다 | 불확실로 처리하고 재전송 없음 | 설계 5 | `lib/server/cloudflare-email.ts` |
| 평가 전용 인증 | `createEvalRequesterAuth`는 `FMAT_EVAL_AUDIENCE=requester`일 때만, Vercel 밖의 `eve dev` 안에서 스텁 처리된 요청자 평가를 허용합니다 | 오프라인 평가 없음 | 에이전트 구성 | `lib/server/eve-auth.ts` |
| 호스트 설정 평가 인증 | `createEvalHostSetupAuth`는 `FMAT_EVAL_AUDIENCE=host_setup`일 때만, Vercel 밖의 `eve dev` 안에서, 평가가 시드한 설정 대화(#152)에 대해 호스트 설정 평가를 허용합니다 | 평가 프로세스에서 내부 bearer에 서명하기: 평가가 서명 키와 메시지 경로의 부기(bookkeeping)를 알아야 합니다 | 호스트 설정 평가 | `lib/server/eve-auth.ts` |
| 순위 모델 | 모델 한도를 거치는 `gpt-5.6-terra`; 실제 품질은 검증되지 않음 | 다른 모델 | 설계 8 | `lib/server/evaluation.ts` |
| 폐기된 접수 | 이전 테스트 요청이 대화 기록을 계속 보여 주도록 접수 테이블과 `public_intake` 값은 유지하며, 새로 쓰는 것은 없습니다 | 지금 삭제 | 설계 2 | 열려 있는 요청 중 접수를 참조하는 것이 없어지면 이후 마이그레이션이 `intakes`를 삭제 |

### 운영 결정

| 결정 | 선택 | 대안 | 기록된 위치 | 바꾸는 방법 |
|---|---|---|---|---|
| 검토 우회 | PR #26, #27, #28은 사용자의 요청에 따라 팀원 승인 없이 `--admin`으로 스쿼시 병합했습니다 | 승인을 기다리기 | 스쿼시 커밋 메시지 | 팀원이 이후 [제품 결정](../../openspec/changes/archive/2026-11-02-requester-intake-and-feasibility/product_decisions.md)을 사용해 검토 |
| 마이그레이션 경로 | 3단계 마이그레이션 다섯 개는 `anelszynxtvxoxqvzgqt` 프로젝트에 연결된 워크트리에서, 매번 드라이 런을 거치고 사용자의 승인을 받아 `supabase db push --linked`로 반영했습니다. PR #26 이후 2026-10-22에 세 개, PR #28 이후 2026-10-22에 `guest_draft_requests`와 `guest_calendar_step`입니다. 메인 체크아웃은 예약된 `mriseqztcwmezvtawnbo`에 연결된 채 두었고 사용하지 않았습니다 | 시크릿이 설정되지 않아 실패하는 `Deploy shared Supabase` 워크플로 | 이 기록; [인수 기록](07_acceptance_record.md#production-deployment-2) | 이후 마이그레이션이 CI를 거치도록 워크플로의 저장소 시크릿을 설정 |
| 프로덕션 배포 | PR #26, #27, #28 각각 이후에 `findmeatime-release`에 연결된 `origin/main`의 깨끗한 체크아웃에서 `vercel deploy --prod`; 게스트 스레드 코드는 마이그레이션 이후에만 라이브가 되었습니다 | Git 연동 배포(구성되지 않음) | 이 기록; [인수 기록](07_acceptance_record.md#production-deployment-2) | 자동 배포를 원하면 Vercel 프로젝트를 저장소에 연결; 그때까지는 마이그레이션이 필요한 변경을 배포하기 전에 마이그레이션을 먼저 푸시 |

### 사용자 대기 항목

다음 단계는 제공자 콘솔, 사람 본인의 계정이나 실제 받은편지함이 필요하거나 되돌릴 수 없어서 진행하지 않았습니다.

- **Google Cloud Console:** 세 개의 `/connections/google/callback` 리디렉션 URI와 `calendar.events.readonly` 범위를 2026-10-22에 추가했고, 리디렉션 URI는 외부에서 확인되었습니다. **Routes API**는 2026-12-10에 `GOOGLE_MAPS_API_KEY`에 대해 활성화된 것을 Geocoding, Places (New)와 함께 확인했습니다([Maps APIs](03_provider_setup.md#maps-apis-routes-geocoding-places), #487). **아직 열려 있음:** 민감한 Calendar 범위에 대한 Google 앱 검증을 제출합니다.
- **Cloudflare 발신자 확인:** `findmeatime.com`의 Email Sending DNS 레코드는 있지만, 아직 통제된 받은편지함으로 보낸 메시지는 없습니다.
- **3단계 프로덕션 증거(작업 7.1):**
  - 팀이 통제하는 받은편지함에서의 생성 이메일과 확인, 재전송된 링크;
  - 합의까지의 흐름;
  - 테스트 사용자로 **Continue with Google**(AC-27);
  - 키보드 및 휴대폰 너비 확인;
  - 이 모두를 [인수 기록](07_acceptance_record.md)에 기록.
- **실제 서울 경로 확인(작업 5.2)** 과 **실제 모델 평가(작업 6.4):** 비용이 들어서 사용자의 승인 없이는 실행하지 않았습니다.
- D1–D13과 구현 결정에 대한 **팀원 검토**, 그다음 변경의 `openspec archive`.
- **공유 프로젝트 데이터:** 이전 테스트 접수와 요청이 남아 있습니다. 이를 삭제하는 것은 공유 프로젝트의 데이터 변경이라 하지 않았습니다.

## 4단계 — `host-review-and-booking`

[제안서](../../openspec/changes/archive/2026-11-24-host-review-and-booking/proposal.md#decisions)가 D1–D12를 기록합니다. 구현 세션은 모든 결정을 기록하고 바꿀 수 있게 유지하라는 사용자의 지시에 따라 2026-10-22에 이를 결정했으며, 아직 팀원 검토를 받은 것은 없습니다.

### 제품 결정

| # | 선택 | 대안 | 기록된 위치 | 바꾸는 방법 |
|---|---|---|---|---|
| D1 | 일정은 호스트 본인의 Google 권한 부여로 호스트가 확정한 예약 대상 캘린더에 생성되므로, Google이 보고하는 대로 주최자는 그 캘린더의 소유자입니다. 요청자가 유일한 참석자입니다 | 양쪽을 초대하는 서비스 소유 캘린더 | 제안서 | 제안서와 일정 빌더 |
| D2 | 첫 발송 후 15분이 지나도 확정되지 않은 예약은 요청자에게 "아직 진행 중" 이메일을 한 통 보냅니다 | 5분; 1시간 | 제안서 | 제안서 |
| D3 | 리마인더는 보류합니다. 서비스에서 보내는 리마인더나 후속 이메일은 없으며, 일정은 캘린더의 기본 알림을 유지합니다 | 24시간 전 서비스 리마인더 이메일 | 제안서; PRD 10절 | 제안서, 그다음 새 작업과 템플릿 |
| D4 | 일정 ID는 예약 ID에서 파생해 발송 전에 저장하므로 Google이 두 번째 삽입을 거부하고 조정(reconciliation)은 ID로 일정을 읽습니다 | Google이 부여하는 ID | 제안서 | 제안서와 일정 빌더 |
| D5 | Google이 자체 초대장을 보내고(`sendUpdates=all`), 우리 확인 이메일이 뒤따릅니다 | `sendUpdates=none`에 우리 캘린더 부분만 | 제안서 | 제안서와 일정 빌더 |
| D6 | 호스트는 요청자와 어시스턴트의 대화를 절대 보지 못합니다(2026-11-04 개정). 호스트는 호스트 프로젝션을 통해 요청을 보고 카드로만 행동합니다 | 요청자 대화의 읽기 전용 **Shared** 보기(최초의 D6, 제거됨: 요청자에게 호스트가 읽을 수 있다고 알린 적이 없음); 호스트 메시지를 요청자 스레드로 중계 | 제안서 | 제안서, 호스트 요청 보기, `conversation-access` |
| D7 | **Request changes**와 `propose_shared_changes`는 대기 중인 제안 하나를 만들고, **Share revised details**가 이를 적용하며 시간을 확인하고 다음 제안 버전을 씁니다 | 실현 가능성 확인 없이 공유 | 제안서 | 제안서와 공유 변경 모듈 |
| D8 | 모든 후보가 가득 찬 주에 속하면, 호스트가 그 요청의 주간 한도를 면제하거나 요청자가 기간을 넓힐 때까지 아무것도 제시하지 않습니다(주 명세 "Only full weeks"); 3단계의 순서만 정하던 동작을 대체합니다 | 순서만 정하는 동작 유지 | 제안서 | 제안서와 평가 작업의 요청자 프로젝션 |
| D9 | 발송이 시작되었을 수 있는 이후에는 작업이 일정 ID로 조정하고 같은 ID로 고정된 페이로드를 다시 삽입하기만 합니다. 실현 가능성 재검증은 없으며, 8회 시도 후 **Booking in progress**와 **Check booking status**를 표시합니다 | 재시도마다 재검증 | 제안서 | 제안서와 예약 작업 |
| D10 | 양측 모두 확인을 받습니다. 요청자의 Reply-To: 호스트의 Google 이메일(2026-11-23부터는 제품 받은편지함이 있는 경우 그것, [`guest-email-and-agree-notices`](#guest-email-and-agree-notices) D2); 호스트의 Reply-To: 요청자의 연락처 주소(확인 여부 무관) | 확인 후에만 Reply-To | 제안서; `email-delivery` 델타 | 제안서와 확인 빌더 |
| D11 | 상태 이메일은 확인 여부와 관계없이 요청자의 연락처 주소로 갑니다 | 확인된 주소만 | 제안서; `email-delivery` 델타 | 제안서와 알림 모듈 |
| D12 | 호스트는 `/app?request={requestId}`에서 요청을 엽니다. 예약 UUID는 호스트에게 도달하지 않습니다 | 인터페이스 문서가 말한 `/app?request={bookingId}` | 제안서; 인터페이스 | 제안서와 호스트 워크스페이스 |

### 구현 결정

| 결정 | 선택 | 대안 | 기록된 위치 | 바꾸는 방법 |
|---|---|---|---|---|
| 재검증 범위 | 예약 재검증은 호스트 쪽만 다시 확인합니다. 새로 읽은 호스트 Calendar, 한 시간이 지나지 않은 경로 추정, 호스트의 다른 발송 중·확정 예약을 바쁜 시간으로 봅니다. 요청자가 그 시간에 동의했으므로 요청자의 캘린더는 다시 읽지 않습니다 | 요청자의 캘린더를 다시 읽기, 이 경우 요청자 읽기 실패가 예약을 막게 됨 | 설계 6 | `lib/server/bookings.ts`의 `checkInterval` 옵션(`requesterCalendar: false`) |
| 예약 잠금 | 요청 행, 그다음 호스트별 어드바이저리 잠금 `app.booking_host:{hostId}`를 재검증(최대 18초)과 발송 표시 동안 유지합니다 | 호스트 잠금 없이 캘린더만 신뢰 | 설계 6 | `lib/server/bookings.ts`의 `lockHost` |
| 예약 시도 | 대기열의 배수 백오프로 8회 시도한 뒤 **Check booking status**까지 **Booking in progress**; 워커 배치당 예약 작업은 최대 3개 | 무제한 재시도 | 설계 7 | `lib/server/bookings.ts`의 `BOOKING_ATTEMPTS`; `lib/server/job-handlers.ts`의 `JOB_BATCH_LIMITS` |
| 반복 승인 | 같은 버전에 대한 두 번째 승인은 재시도 키가 무엇이든 현재의 예약을 돌려줍니다 | 오래된 것으로 거부 | `calendar-booking` 델타 | `lib/server/bookings.ts`의 `approveCommand` |
| 예약 시점의 오래된 결정 | 최신 버전을 가리키지 않는 승인이나 합의는 예약을 `stale_decision`으로 실패시키고 요청을 승인 대기로 되돌립니다 | 충돌로 처리 | 설계 7 | `lib/server/bookings.ts`의 `claimBooking` |
| 발송 후 알 수 없는 오류 | 발송 표시 이후의 토큰 갱신 실패나 전송 오류는 불확실로 보고 조정하며, "보내지 않음"으로 보지 않습니다 | 확정적인 것으로 처리 | 설계 7 | `lib/server/bookings.ts`의 `write` |
| 일정 ID 제약 | `^[0-9a-v]{5,}$`에 길이 1024 이하 검사를 더합니다. Postgres 정규식이 반복 횟수를 255로 제한하기 때문입니다 | 패턴에 `{5,1024}` | `supabase/schemas/app/tables/bookings.sql` | 스키마 파일과 새 마이그레이션 |
| 새 오류 범주 | 발송이 시작되었을 수 있는 이후의 철회, 거절, 변경에 대한 `booking_pending` | `request_closed` 재사용 | `lib/contracts/command-errors.ts` | 계약과 경로 상태 매핑 |
| 링크 없는 알림 | 요청자의 봉인된 예약 링크를 열 수 없으면(폐기된 키) 상태 이메일이나 확인을 기록하지 않으므로, 도메인 변경은 그대로 커밋됩니다 | 변경을 실패시킴 | `lib/server/booking-notices.ts` | 그곳의 `requesterBookingUrl` |
| 공유 변경 확인 | 공유된 제안은 고정된 간격의 일반 평가 작업이 확인하며, 그 하나의 후보가 다음 제안이 됩니다 | 별도의 확인 작업 | 설계 4 | `lib/server/shared-change-settle.ts`의 `settleSharedChange`; `lib/server/evaluation.ts`의 `interval` 페이로드 |
| 호스트 대화 범위 | (2026-11-23 개정, #326.) `/api/chat/*`는 호스트의 설정 대화만 제공하며 어떤 `request`에도 `400 request_scope_unsupported`로 답합니다. 요청 대화는 연결된 메신저에서만 열리고, 다른 호스트의 요청, 초안, 알 수 없는 ID는 사용할 수 없는 것으로 거부됩니다 | `/api/chat/*`의 선택적 `request` 범위(호스트 웹 채팅과 함께 제거됨); 별도의 `/api/host/requests/{id}/messages` 경로 | 설계 2; [`remove-host-web-chat`](../../openspec/changes/archive/2026-11-23-remove-host-web-chat/proposal.md) | `lib/server/chat-routes.ts`의 `REQUEST_SCOPE_REFUSAL`; `lib/server/conversations.ts`의 `lockHostDiscussion` |
| 호스트 검토 접수 | 호스트 검토 메시지는 설정과 같은 호스트별 접수 창에 셉니다 | 요청별 별도 창 | 설계 2 | `lib/server/conversations.ts`의 `recordInput` |
| 호스트 모델 프로젝션 | 요청자의 이름과 목적은 인용 문자열로, 연락처 이메일은 `present`로, 시간은 호스트의 시간대로 모델에 전달됩니다 | 원시 값 | 설계 12 | `lib/server/host-review-tools.ts`의 `hostModelProjection` |
| 요청 보기 탐색 | 메뉴에 **Requests**가 추가됩니다. `/app?view=requests`는 받은 요청함이고 `/app?request={requestId}`는 하나의 요청이며, 같은 `/app` 페이지 안입니다. 알 수 없거나 다른 사람의 요청은 "That request is not available."와 함께 받은 요청함으로 돌아갑니다 | 별도의 `/app/requests` 경로 | 설계 3; 페이지 목록 | `apps/web/app/_components/host-workspace.tsx`의 `HostWorkspace` |
| 요청 보기 | Requests 목록에서 요청의 열린 카드 하나, 채팅 없음, 요청자 대화로 가는 탭이나 경로 없음(D6, 2026-11-04 개정; 채팅은 2026-11-23 제거, #326). 카드는 Request changes, 규칙 카드, Cancel / Change meeting을 유지합니다 | 두 개의 탭 **Private with Thyme**와 **Shared with {requester}**(제거됨); 카드 옆의 비공개 논의(제거됨) | 설계 2; [`remove-host-web-chat`](../../openspec/changes/archive/2026-11-23-remove-host-web-chat/proposal.md) | `apps/web/app/_components/host/host-requests.tsx`의 `RequestPanel` |
| 열린 카드 순서 | 실행 가능한 카드는 하나: 대기 중이거나 확인 중인 제안, 그다음 진행 중인 예약 또는 재시도 가능한 실패, 그다음 보류나 해결되지 않은 이동이 있는 동안의 규칙과 이동 검토, 그다음 제안 검토 | 모든 카드를 한꺼번에 표시 | 설계 3 | `apps/web/app/_components/host/host-request-cards.tsx`의 `nextHostStep` |
| 제안 편집기 | 시간은 호스트의 시간대로 입력하고, 길이는 5분 단위로 15~480분입니다. 건너뛰는 현지 시간은 브라우저에서 거부하고, 반복되는 시간은 더 이른 시점을 택합니다 | 자유 텍스트 시간 | 설계 4 | `SuggestionEditor`; `lib/contracts/timezone.ts`의 `instantFromLocal`; `lib/server/shared-changes.ts`의 `sharedChangesSchema` |
| 정착 폴링 | 예약, 제안 확인, 평가가 대기 중인 동안 요청 보기는 3초마다 폴링합니다 | 푸시 업데이트 | 설계 3 | `host-requests.tsx`의 `SETTLING_POLL_MS` |
| 예약 중인 요청자 | 스레드의 상태 줄이 **Booking in progress**와 **Check booking status**로 바뀝니다. 예약된 요청의 링크는 상태와 요청자 시간대의 영수증만 보여 줍니다 | 예약 후에도 대화를 열어 둠 | 설계 10 | `apps/web/app/_components/requester/cards.tsx`의 `AwaitingLine`; `apps/web/app/booking/[bookingId]/page.tsx`의 `Closed` |
| 이메일 답장 안내 | 지원 주소가 정해지지 않았으므로 확인 이메일은 지원 주소 대신 답장하면 다른 참석자에게 닿는다고 알려 줍니다 | 지원 주소 | 설계 9 | `lib/server/booking-emails.ts`의 `LABELS` |
| 호스트 사본 언어 | 호스트의 확인 이메일은 영어이며 호스트의 시간대를 씁니다 | 요청자의 언어 | 설계 9 | `lib/server/booking-notices.ts`의 `enqueueConfirmations` |

### 운영 결정

| 결정 | 선택 | 대안 | 기록된 위치 | 바꾸는 방법 |
|---|---|---|---|---|
| 레인 B를 하나의 커밋으로 | 레인 B의 계획 항목 세 개를 하나의 커밋으로 반영했습니다. 예약, 발송, 조정이 하나의 모듈이자 하나의 작업이기 때문입니다. 이 커밋에는 평가 작업이 가져오는 레인 A의 공유 변경과 예외용 서버 모듈, 그리고 새 대화 키가 요구하는 호스트 대화의 요청 범위도 들어 있습니다 | 반쪽을 스텁으로 둔 세 개의 커밋 | 이 기록; 커밋 메시지 | 이후 변경에 필요하면 모듈을 분리 |
| 레인 A 카드를 하나의 커밋으로 | 선택 카드와 전환, 제안 및 제안 변경 카드, 규칙과 이동 검토를 함께 반영했습니다. 하나의 보기, 하나의 카드 모듈, 하나의 브라우저 테스트를 공유하기 때문입니다 | 세 개의 커밋 | 이 기록 | — |
| 일정 생성에서 따른 참조 | OpenInstinct `agent/lib/google-workspace/calendar.ts`의 `0c2a7c6e`: 32자리 16진수 일정 ID, 참석자가 있을 때 `sendUpdates: "all"`, 그리고 `409`는 `events.get`으로 다시 읽기 | Google이 부여하는 ID | 풀 리퀘스트 | — |
| 검토 우회 | PR #30은 CI 통과(7개 중 7개) 후 2026-10-22에 사용자의 요청에 따라 팀원 승인 없이 `--admin`으로 스쿼시 병합했습니다 | 승인을 기다리기 | 스쿼시 커밋 메시지 | 팀원이 이후 [제안서](../../openspec/changes/archive/2026-11-24-host-review-and-booking/proposal.md#decisions)와 이 기록을 기준으로 검토 |
| 마이그레이션 경로 | `20261022021159_host_review_and_booking.sql`은 그것만 나열한 드라이 런을 거친 뒤 사용자의 요청에 따라, 이를 필요로 하는 배포 이전인 2026-10-22에 `supabase db push --linked`로 `anelszynxtvxoxqvzgqt`에 반영했습니다. 지금은 마이그레이션 22개가 적용되어 있습니다 | 시크릿이 아직 설정되지 않은 `Deploy shared Supabase` 워크플로 | [인수 기록](07_acceptance_record.md#phase-4--host-review-and-booking) | 이후 마이그레이션이 CI를 거치도록 워크플로의 저장소 시크릿을 설정 |
| 프로덕션 배포 | `npm ci`(`vercel.ts`를 컴파일하려면 `eve`가 설치되어 있어야 함) 후 `findmeatime-release`에 연결된 `708381cb`의 `origin/main` 깨끗한 체크아웃에서 `vercel deploy --prod` | Git 연동 배포(구성되지 않음) | 인수 기록 | 3단계와 같음 |
| 프로덕션 인수 확인 | 사용자가 로그인하고 주소를 지정한 뒤, 사용자 본인의 호스트 계정에서 팀원의 두 번째 주소를 게스트로 삼아 내장 브라우저에서 실행했습니다 | 별도의 테스트 호스트 계정 | [인수 기록](07_acceptance_record.md#production-acceptance-check) | 전용 테스트 호스트가 생기면 그것을 사용 |

### 사용자 대기 항목

다음 단계는 되돌려도 취소할 수 없거나, 제공자 콘솔이 필요하거나, 팀 외부 사람에게 발송되므로 진행하지 않았습니다.

- **게스트의 받은편지함:** 세션이 읽을 수 없는 `dodo4114@snu.ac.kr`의 게스트 확인 사본과 Google 초대장; 호스트의 사본, 일정, Gmail의 `text/calendar` 첨부는 2026-10-22에 확인했습니다([인수 기록](07_acceptance_record.md#production-acceptance-check)).
- D1–D12와 구현 결정에 대한 **팀원 검토**, 그다음 변경의 `openspec archive`.

## 5단계 — `agent-access`

[제안서](../../openspec/changes/archive/2026-11-24-agent-access/proposal.md#decisions)가 D1–D16을 기록하고 [설계](../../openspec/changes/archive/2026-11-24-agent-access/design.md)가 그 근거를 기록합니다. 구현 세션은 모든 결정을 기록하고 바꿀 수 있게 유지하라는 사용자의 지시에 따라 2026-10-22에 이를 결정했으며, 아직 팀원 검토를 받은 것은 없습니다.

### 제품 결정

| # | 선택 | 대안 | 기록된 위치 | 바꾸는 방법 |
|---|---|---|---|---|
| D1 | 역할별 MCP 엔드포인트 하나가 두 프로토콜 세대를 모두 제공합니다. 요청별 메타데이터를 쓰는 `2026-07-28`, 그리고 상태 없는 `initialize`를 거치는 `2025-11-25`, `2025-06-18`, `2025-03-26`입니다. JSON 응답과 도구만 지원합니다 | `2026-07-28`만; `2025-11-25`만 | 제안서; 설계 6; `agent-interfaces` 델타 | 제안서와 MCP 핸들러의 프로토콜 버전 |
| D2 | 클라이언트 ID 메타데이터 문서를 우선하고, 이것이 없는 클라이언트에는 동적 클라이언트 등록, 그리고 사전 등록된 `fmat-cli` | 동적 등록만; 메타데이터 문서만 | 제안서; 설계 3; `agent-client-authorization` 델타 "Bounded client registration" | 제안서, 인가 서버 메타데이터, 클라이언트 리졸버 |
| D3 | 범위 `host:read`, `host:write`, `host:decide`, `request:read`, `request:write`, `request:decide`; 각 리소스는 자기 역할의 범위만 받으며, 동의 시 범위를 좁힐 수 있습니다 | 도구당 범위 하나; 읽기·쓰기 범위 하나 | 제안서; 설계 4; `agent-client-authorization` 델타 "Role-bound permission scopes" | 제안서, 델타, 계약의 범위 표 |
| D4 | `cli/`에 있는 `@findmeatime/cli`의 CLI `fmat`, Node.js 20 이상, 의존성 없음; macOS Keychain과 Linux Secret Service; Windows는 파일 저장소로만, 미검증 | Go 또는 Rust 바이너리; 명령 `findmeatime` | 제안서; 설계 9; CLI 방향 | 제안서와 `cli/` |
| D5 | 호스트는 `{origin}/mcp`를, 요청자는 `{origin}/{handle}/mcp`를 씁니다. 토큰은 정확한 리소스에 묶입니다 | 호스트 매개변수가 있는 하나의 리소스 | 제안서; 설계 2 | 제안서, 경로, 리소스 파서 |
| D6 | 10분 동안 유효한 Ed25519 JWT 액세스 토큰; 사용할 때마다 교체되는 불투명 리프레시 토큰, 30일; 코드 60초; 키 `AGENT_TOKEN_SIGNING_KEY` | 불투명 액세스 토큰; RS256 | 제안서; 설계 5 | 제안서와 토큰 모듈의 토큰 수명 |
| D7 | 동의에서의 로그인은 트랜잭션을 HTTP 전용 쿠키에 보관합니다. 콜백은 유효한 트랜잭션이 있을 때만 그곳으로 돌아가고, 아니면 `/app`으로 갑니다 | `next` 쿼리 매개변수 | 제안서; 설계 7; `chat-workspaces` 델타 | 델타와 `google-sign-in.ts` |
| D8 | `/connect/authorize`는 프로토콜 경로이고, 페이지는 `/connect/consent`입니다 | 경로 핸들러에서 HTML을 렌더링하는 하나의 URL | 제안서; 설계 7; 페이지 목록 | 제안서와 경로 |
| D9 | 호스트의 승인과 거절에는 항상 `/app`에서 호스트의 클릭이 필요하며, 에이전트의 결정 도구는 검토 링크를 돌려줍니다. 2026-11-04에 [`agent-decisions-in-words`](#agent-decisions-in-words) D1–D2로 뒤집힘: 호스트의 에이전트가 호스트의 말에 따라 승인과 거절을 합니다 | 클라이언트의 elicitation에서 승인 | 제안서; 설계 4; `agent-interfaces` 델타 | 제안서와 호스트 결정 도구 |
| D10 | `request:decide`를 가진 요청자의 에이전트는 합의와 철회를 할 수 있고, 대기 중인 합의를 다시 열 수 있습니다(요청자 결정 결과 참조) | 합의를 위한 요청자의 브라우저 | 제안서; 설계 4 | 제안서와 요청자 도구 |
| D11 | 종료된 요청의 권한 부여는 종료 상태와 영수증만 읽을 수 있으며, 예약 링크의 종료 후 접근 수명이 끝날 때까지 그것을 위해 갱신됩니다 | 주 명세가 말한 대로 종료 시 모든 접근 거부 | 제안서; 설계 5; `agent-client-authorization` 델타 | 델타와 권한 부여 확인 |
| D12 | 부트스트랩 권한 부여는 24시간 유지됩니다. `create_request`는 요청 하나를 만들고 신원을 확인하며, 예약 링크를 이메일로 보내고, 같은 재시도 키에는 같은 요청을 돌려주고 다른 키는 거부합니다. 생성은 동의한 브라우저의 출처 한도에 셉니다 | 동의 시점에 연결 | 제안서; 설계 8; `agent-client-authorization` 델타 "One future request grant" | 델타와 생성 모듈 |
| D13 | 요청자 동의 페이지는 기존 요청도 예약 링크로 연결하며, 같은 호스트만 가능합니다 | 예약 페이지의 연결 버튼 | 제안서; 설계 8 | 제안서와 동의 페이지 |
| D14 | 헤드리스 CLI 로그인은 `{origin}/connect/code`에 코드를 보여 줍니다 | 디바이스 인가 부여 | 제안서; 설계 9 | 제안서, 퍼스트파티 클라이언트, 페이지 |
| D15 | 리디렉션 URI: 스킴, 호스트, 경로, 쿼리가 정확히 일치해야 하고, `https` 또는 루프백 `http`; 루프백 리디렉션의 포트는 `localhost`를 포함해 달라도 됩니다. 2026-10-29 개정: 처음 선택은 IP 리터럴 `127.0.0.1`과 `[::1]`만 포트를 바꿀 수 있게 했는데, 이는 클라이언트 ID 메타데이터 문서에 `http://localhost/callback`을 등록하고 그곳의 빈 포트로 돌아오는 Claude Code를 거부했습니다 | 루프백에 정확한 포트; IP 리터럴만 포트 자유(처음 선택) | 제안서; 설계 3; `agent-client-authorization` 델타 | 제안서와 `lib/server/agent-clients.ts`의 `matchesRedirectUri` |
| D16 | 배포 후 프로덕션에서 클라이언트별 실행, 팀 호스트 계정과 팀 요청자 받은편지함을 쓰며, 각 클라이언트는 팀원의 계정으로 현재 버전을 사용합니다. 결과는 인수 기록에 남깁니다 | 스테이징 배포; SDK 픽스처 | 제안서; 설계 11 | 제안서와 클라이언트별 노트 |

### 구현 결정

| 결정 | 선택 | 대안 | 기록된 위치 | 바꾸는 방법 |
|---|---|---|---|---|
| 재사용 응답 | 재사용된 코드나 리프레시 토큰은 권한 부여 전체를 폐기하므로, 그 동의의 액세스 토큰은 리프레시 계열만이 아니라 다음 호출에서 멈춥니다 | 계열만 폐기(모든 액세스 토큰에 계열이 있어야 함) | `agent-grants.ts` | `lib/server/agent-grants.ts`의 `exchangeCode`와 `refreshTokens` |
| 리프레시 재시도 | (2026-11-20.) 계열이 다음으로 넘어가기 전, 방금 교체된 리프레시 토큰을 같은 클라이언트가 60초 안에 다시 제시하면 같은 계열에서 토큰당 최대 세 개까지 새 쌍을 받습니다. 그 밖의 재사용은 여전히 권한 부여를 폐기합니다. 유실된 리프레시를 재시도하거나 동시에 리프레시하는 클라이언트는 더 이상 연결이 끊기지 않습니다 | 유예 창 없음(처음 선택); 동일한 후속 토큰을 돌려주기(평문 저장이 필요) | 설계 5; `agent-client-authorization` 델타 | `lib/server/agent-grants.ts`의 `refreshRetry`, `REFRESH_GRACE_SECONDS`, `REFRESH_GRACE_PAIRS` |
| 리프레시 리소스 | (2026-11-20.) 리프레시는 `resource`(RFC 8707)를 생략할 수 있으며 토큰의 리소스를 유지합니다. 다른 리소스는 `invalid_target`입니다. 코드 교환은 MCP 인가 명세가 클라이언트에 보내라고 요구하므로 여전히 이를 요구합니다 | 리프레시에도 요구(처음 선택) | 설계 5; `agent-client-authorization` 델타 | `lib/server/agent-oauth-routes.ts`의 `createTokenHandler` |
| 챌린지 범위 | (2026-11-20.) MCP 엔드포인트의 `401` 챌린지는 도구 목록에서 도출해 도구가 필요로 하는 모든 범위를 명시합니다. 계정 요청자 도구 이후 `/mcp`에서는 여섯 개 전부입니다 | 역할 자체의 범위만(처음 선택, 새 Claude 연결에 요청 범위가 없었음) | 설계 2; `account-requester-mcp` | `lib/server/agent-mcp.ts`의 `challengeScopes` |
| 리프레시 경계 | 계열의 30일은 코드 교환에서 시작해 움직이지 않으며, 교체해도 그 만료가 유지되므로 호스트는 최소 한 달에 한 번 다시 연결합니다 | 교체마다 30일 슬라이딩 | `agent-grants.ts` | `lib/server/agent-grants.ts`의 `issueTokens`와 `REFRESH_DAYS` |
| 등록 인증 방식 | 등록은 요청된 어떤 `token_endpoint_auth_method`도 받아들이고 RFC 7591이 허용하는 대로 `none`으로 답하며, 클라이언트 시크릿은 없습니다 | 기밀 요청 거부 | `agent-clients.ts` | `lib/server/agent-clients.ts`의 `registerClient` |
| 리소스 오류 | 잘못되었거나 없는 리소스는 두 엔드포인트 모두 `invalid_target`(RFC 8707)로 답하며, 다른 리소스에 묶인 코드만 `invalid_grant`로 답합니다 | `invalid_request` | `agent-authorize.ts`, `agent-oauth-routes.ts` | 해당 모듈 |
| 브라우저 바인딩 | `/connect`의 HttpOnly 쿠키에 브라우저당 무작위 논스 하나를 24시간 두며, 그 브라우저가 여는 모든 트랜잭션이 재사용합니다. 트랜잭션은 그 해시를 저장합니다 | 트랜잭션당 쿠키 | `agent-authorize.ts` | 그곳의 `BINDING_COOKIE`와 `bindingCookie` |
| 로그인 복귀 쿠키 | `/auth`의 `fmat_auth_return`을 10분 동안 두며, 유효한 호스트 트랜잭션에만 설정하고 모든 콜백이 지웁니다 | Supabase의 리디렉션 URL로 트랜잭션 전달 | `google-sign-in.ts` | 그곳의 `RETURN_COOKIE` |
| 교차 출처 프로토콜 호출 | 디스커버리, 등록, 토큰, 폐기는 쿠키를 읽지 않고 브라우저 기반 클라이언트가 호출하므로 `Access-Control-Allow-Origin: *`로 답합니다 | CORS 없음 | `agent-oauth-routes.ts` | 그곳의 `CORS` |
| 메타데이터 캐시 | 클라이언트 메타데이터 문서는 `max-age`만큼 캐시하되 최소 5분, 최대 24시간이며, 클라이언트 ID당 시간당 최대 30회 가져옵니다 | 캐시 없음 | `agent-clients.ts` | 그곳의 `METADATA_LIMITS`와 `lib/server/agent-limits.ts`의 `AGENT_LIMITS` |
| 프로토콜 한도 | 등록은 출처당 시간당 60건, 하루 500건; 인가는 출처당 시간당 30건; 토큰은 제시된 코드 또는 리프레시 토큰당 10건, 출처당 분당 600건; 도구 호출은 권한 부여당 분당 120건. 2026-11-23 개정([#320](https://github.com/snuhcs-course/swpp-2026-project-team-01/issues/320)): 처음 선택은 출처당 시간당 등록 10건, 클라이언트당 분당 토큰 요청 60건으로, claude.ai가 송신 주소와 메타데이터 문서 클라이언트 ID를 모든 사용자가 공유하므로 모든 Claude 사용자를 한 명의 호출자로 셌습니다 | 무제한; 처음 선택; 자격 증명에서 조회한 권한 부여당 토큰 요청(한도 앞에 추가 읽기 필요); 클라이언트 ID당 더 큰 한도(공유 ID 아래의 잘못된 자격 증명이 모두를 잠글 수 있음) | 설계 12 | `lib/server/agent-limits.ts`의 `AGENT_LIMITS`, `registrationBounds`, `tokenBounds` |
| 동의 폼과 콘텐츠 보안 정책 | `/connect/consent`만 `form-action 'self' https: http:`를 허용합니다. Chrome이 결정의 에이전트 콜백 리디렉션에 `form-action`을 적용하기 때문이며, 콜백 자체는 서버에서 확인합니다 | 콜백으로 연결되는 링크가 있는 페이지로 결정에 답하기 | `apps/web/next.config.ts` | 그곳의 `consentContentSecurityPolicy` |
| 동의 페이지 리퍼러 | `same-origin`. `no-referrer`에서는 Chrome이 폼 전송에 `Origin: null`을 보내 동일 출처 검사가 거부하기 때문입니다 | `no-referrer` | `apps/web/app/connect/consent/page.tsx` | 그 `metadata` |
| 스크립트 없는 동의 폼 | Allow와 Deny는 `/connect/decision`으로 전송되는 순수 HTML 폼이므로 JavaScript 없이도 동의가 작동합니다 | JSON 경로를 호출하는 클라이언트 컴포넌트 | `apps/web/app/connect/consent/page.tsx` | 그 페이지와 `createDecisionHandler` |
| 정지된 호스트와 권한 부여 | 정지된 호스트도 페이지 목록이 권한 부여 폐기를 계속 제공하므로 메뉴에서 자신의 에이전트를 나열하고 폐기할 수 있으며, 그 에이전트의 호출은 이미 실패합니다 | 정지 중에는 Connected agents 숨김 | `agent-grant-routes.ts` | 그곳의 `hostAccountOf` |
| 도구 이름 | 제품 접두사 없는 평범한 동사(`list_requests`, `get_request`); 클라이언트는 이미 서버별로 도구의 범위를 정합니다 | `fmat_` 접두사 | `agent-host-tools.ts` | 도구 목록 |
| 명령 인수 | 카드 명령을 실행하는 도구는 `requestId`, `retryKey`, 선택적 `expectedRevision`, 그리고 `input` 아래에 명령 자체의 인수를 받으며, 그 스키마는 명령의 스키마입니다 | 모든 명령의 필드를 도구에 평탄화 | `agent-host-tools.ts` | 그곳의 `requestCommandTool` |
| 실패 | 명령 실패, 잘못된 인수, 종료된 요청, 권한 부여가 쓸 수 없는 도구는 `isError`와 `nextAction`이 있는 도구 결과이고, 알 수 없는 도구나 잘못된 형식의 요청만 프로토콜 오류입니다. 토큰에 없는 범위는 `insufficient_scope`와 함께 403으로 답합니다 | 모든 것을 프로토콜 오류로 | `agent-mcp.ts` | 그곳의 `callTool` |
| 지원되지 않는 핸드셰이크 버전 | 알 수 없는 버전의 `initialize`는 `2025-11-25`로 답하며, 알 수 없는 `MCP-Protocol-Version`의 이후 호출은 지원 목록과 함께 `400`으로 답합니다 | 핸드셰이크 거부 | `agent-mcp.ts` | 그곳의 `createMcpHandler` |
| 서버 이름과 버전 | 제목 "Find Me a Time"인 `find-me-a-time` 1.0.0 | 패키지 버전 | `agent-mcp.ts` | 그곳의 `SERVER_INFO` |
| CLI 프로토콜 | CLI는 우리 엔드포인트와 통신하므로 MCP `2026-07-28`만 사용합니다 | 서버처럼 두 세대 지원 | `cli/src/mcp.ts` | 그곳의 `PROTOCOL_VERSION` |
| CLI 도구 탐색 | `fmat call`은 먼저 `tools/list`를 읽으므로, 알 수 없거나 허용되지 않은 도구는 호출 전에 사용법 오류가 되고, 재시도 키는 스키마가 받는 도구에만 추가됩니다 | 무조건 호출 | `cli/src/app.ts` | 그곳의 `main` |
| CLI 키체인 쓰기 | 자격 증명은 프로세스 목록에 나타나지 않도록 16진수로 인코딩해 stdin의 `security -i`를 통해 macOS Keychain으로 갑니다 | 값을 argv에 넣는 `security add-generic-password -w` | `cli/src/store.ts` | 그곳의 `writeSaved` |
| CLI 리프레시 | 만료 30초 이내의 토큰은 먼저 리프레시합니다. 리프레시가 거부되거나 응답이 없으면 저장된 연결을 삭제하고 종료 코드 3으로 끝냅니다 | 리프레시 재시도(사용된 토큰을 재사용해 권한 부여가 폐기됨) | `cli/src/app.ts`, `cli/src/oauth.ts` | 그곳의 `fresh`와 `refresh` |
| CLI 출처 | `https` 출처, 또는 로컬 실행에는 `localhost`, `127.0.0.1`, `[::1]`의 `http` | 모든 출처 | `cli/src/app.ts` | 그곳의 `originOf` |
| CLI 빌드 | `npm run build:cli`는 `tsgo`로 `cli/src`를 `cli/dist`로 컴파일하고, `npm run fmat -- <command>`는 체크아웃에서 `tsx`로 실행합니다 | 번들러 | `package.json`, `cli/package.json` | 해당 파일 |
| 생성 재시도 신원 | 요청을 만든 재시도 키로 `create_request`를 호출하면 다른 인수와 관계없이 그 요청을 돌려주고, 다른 키는 이미 생성되었다며 거부합니다. 더 이상 목록에 없어도 바인딩된 부트스트랩 권한 부여에서 호출할 수 있습니다 | 명령 파이프라인처럼 생성 입력을 해시 | `agent-requests.ts`, `agent-mcp.ts` | 그곳의 `createRequestForGrant`와 `callable` |
| 생성 전 요청자 도구 | 바인딩되지 않은 부트스트랩 권한 부여는 그 범위가 허용하는 모든 요청자 도구를 나열하며, 생성이 바인딩하기 전에는 `get_host`와 `create_request`만 실행됩니다. 나머지는 "Create the request first with create_request."로 답합니다. Claude 같은 클라이언트는 대화당 한 번만 `tools/list`를 불러오고 이 상태 없는 서버는 `notifications/tools/list_changed`를 보낼 수 없습니다(#323) | 생성 전까지 부트스트랩 도구만 나열; 알림 스트림과 `listChanged: true` | `agent-mcp.ts` | 그곳의 `visibleTools`와 `callable` |
| 생성 트랜잭션 | 행위자(바인딩된 요청)가 트랜잭션이 만들기 전에는 존재하지 않으므로, 생성은 `runCommand`가 아니라 권한 부여의 행 잠금 아래 자체 트랜잭션에서 실행되며 `insertDraftRequest`, `identifyDraft`, 세부 정보 명령을 재사용합니다 | 바인딩되지 않은 권한 부여를 위한 새 행위자 종류 | `agent-requests.ts` | 그 모듈 |
| 생성 시 세부 정보 | 에이전트가 준 세부 정보는 같은 트랜잭션에서 세부 정보 카드의 검증과 함께 적용되며, 거부되면 아무것도 만들지 않습니다 | 먼저 만들고 세부 정보를 따로 적용 | `agent-requests.ts` | 그곳의 `createRequestForGrant` |
| 요청자 프로젝션 | 스레드, 대화 상태, 캘린더 연결, 링크가 없는 예약 페이지의 보기; 호스트의 표시 이름은 인용된 데이터로 인코딩됩니다 | eve 요청자 도구의 최소화된 보기 | `agent-requester-tools.ts` | 그곳의 `agentRequesterProjection` |
| 시간 찾기 | `find_times`는 평가를 최대 15초 기다린 뒤 대기 중으로 돌려주며, `get_request`가 완료되면 이를 보여 줍니다 | eve 도구의 20초 | `agent-requester-tools.ts` | 그곳의 `FIND_TIMES_WAIT_MS` |
| 요청자 결정 결과 | (2026-11-23.) `change_agreement`는 예약 페이지의 **Change** 명령(`request:decide`)으로 대기 중인 합의를 다시 엽니다. 요청이 승인을 기다리는 동안 거부된 `update_request_details`, `find_times`, `choose_time`은 이를 다음 단계로 명시합니다. `choose_time`과 `agree_to_proposal`은 모든 결과에 `next` 문장을 돌려주며, 기록된 합의만이 호스트가 승인해야 한다고 말합니다(#331, #381) | 게스트를 예약 페이지의 **Change**로 안내; 합의 후에만 `next` 문장 | [`requester-mcp-agreement`](../../openspec/changes/archive/2026-11-23-requester-mcp-agreement/proposal.md) | `agent-requester-tools.ts` |
| 요청자 에이전트 목록 | 예약 페이지의 스레드 메뉴에 `/app`과 같은 대화상자인 **Connected agents**가 추가되며 `agent.revoke_grant`를 통해 폐기합니다 | 별도의 페이지 | `guest-workspace.tsx` | 그곳의 `ThreadMenu` |
| 진입 문서 | 지침 버전 3은 각 역할의 MCP 엔드포인트와 권한, 동의 단계, 요청자의 번호 매긴 단계, 게시되지 않은 CLI를 명시하고 웹 이어가기를 유지합니다. HTML 에이전트 섹션은 같은 내용을 한 문장으로 말합니다 | 클라이언트가 통과할 때까지 버전 2의 "not available yet" 유지 | `entry-documents.ts`, `apps/web/app/page.tsx`, `apps/web/app/[handle]/page.tsx` | `hostEntryDocument`와 `requesterEntryDocument` |
| 클라이언트별 노트 | 새 기술 문서 `09_agent_clients.md`가 각 클라이언트의 시도할 연결 경로와 역할별 결과를 담으며, 기록되기 전에는 "not yet run"입니다 | 인수 기록의 행만 | `09_agent_clients.md` | 그 문서 |

### 운영 결정

| 결정 | 선택 | 대안 | 기록된 위치 | 바꾸는 방법 |
|---|---|---|---|---|
| 로컬 조인 | 조인은 로컬에서 요청자용 스크립트 MCP 클라이언트와 호스트용 CLI로 한 요청에 대해 호스트 본인의 승인과 Google stand-in에 대한 예약 작업을 거쳐 실행했으며, 이름이 있는 클라이언트는 실행되지 않았습니다 | 조인 증거를 얻기 전에 이름이 있는 클라이언트를 기다리기 | `tests/integration/agent-join.test.ts`; [인수 기록](07_acceptance_record.md#phase-5--agent-access) | 이름이 있는 클라이언트별 실행을 [개인 에이전트 클라이언트](09_agent_clients.md)에 기록 |
| 공유 로컬 스택 | 모든 워크트리가 하나의 로컬 Supabase 스택을 공유하므로, 이 브랜치의 `supabase db reset --local`이 다른 브랜치의 테이블을 다시 리셋하기 전까지 대체했습니다. 병행 7단계 세션을 위해 기록해 둡니다 | 워크트리마다 별도 스택 | 세션 노트 | 로컬의 `supabase/config.toml`에서 워크트리마다 고유한 `project_id`를 부여 |
| 브라우저 테스트 대기 | `next dev`가 그 경로를 처음 사용할 때 컴파일하고 공유 머신의 로드 평균이 68 근처였기 때문에, 에이전트 연결 시나리오는 에이전트의 리디렉션과 Connected agents 목록을 최대 20초 기다립니다 | 기본 5초 | `tests/e2e/agent-connect.test.ts` | 해당 기대 조건 |

### 사용자 대기 항목

다음 단계는 되돌려도 취소할 수 없거나, 제공자 콘솔이나 사람 본인의 계정이 필요하거나, 무언가를 게시하므로 진행하지 않았습니다.

- **공유 프로젝트 마이그레이션:** `20261022132708_agent_access.sql`은 `anelszynxtvxoxqvzgqt`에 없습니다. 4단계의 것을 포함한 이전 마이그레이션 22개가 그곳에 적용되어 있으므로(4단계 운영 결정), 이것이 유일하게 남은 것입니다. 이를 필요로 하는 배포 전에 드라이 런을 보여 준 뒤 사용자의 승인을 받아 배포 워크플로나 `supabase db push --linked`로 반영해야 합니다.
- **서명 키:** Production용 `AGENT_TOKEN_SIGNING_KEY`와 Preview용 키를 따로 생성해 Vercel 프로젝트 `findmeatime-release`에 설정합니다. 그때까지 토큰 엔드포인트는 구성을 사용할 수 없다고 보고합니다.
- 병합 후 마이그레이션 이후에 이 브랜치의 **프로덕션 배포**.
- **CLI 게시:** `@findmeatime/cli`를 npm에 게시하며, 패키지 스코프도 필요합니다.
- **이름이 있는 클라이언트 실행:** Dots, Muse, Instinct, ChatGPT, Codex, Claude, Claude Code를 각각 두 역할 모두에서 프로덕션의 팀원 본인 계정으로 실행하고 [개인 에이전트 클라이언트](09_agent_clients.md)와 인수 기록(AC-14, AC-15, AC-19~AC-25)에 기록합니다. 해결되지 않은 클라이언트는 릴리스 차단 요인입니다.
- **병합:** 풀 리퀘스트에는 팀원의 승인이 필요하며, 관리자 우회는 쓰지 않았습니다.
- D1–D16과 구현 결정에 대한 **팀원 검토**, 그다음 변경의 `openspec archive`.

## 6단계 — `host-imessage-channel`

[제안서](../../openspec/changes/archive/2026-11-24-host-imessage-channel/proposal.md#decisions)가 D1–D19를 기록합니다. 계획은 어댑터와 발신자 형식, 회선 프로비저닝과 새 대화 허용량, 코드 만료와 재전송 한도, 딥링크 형식을 이 단계에 배정합니다. 사용자가 2026-10-23에 D3과 D4를 결정했고, 구현 세션이 나머지를 2026-10-23에 모든 결정을 기록하고 바꿀 수 있게 유지하라는 사용자의 지시에 따라 결정했으며, 아직 팀원 검토를 받은 것은 없습니다.

**팀원의 초안 PR #23은 채택하지 않습니다.** PR #23(enu3379, `docs/host-imessage-linking`)은 호스트가 `/app`에서 번호를 입력하면 Thyme이 먼저 문자를 보내고, 일치하는 두 자리 답장이 그 번호를 연결합니다. 이는 Thyme의 첫 메시지를 요청하지 않은 것으로 만들어 수신자에게 스팸 배너를 보여 주고 회선의 일일 새 대화 한도 하나를 소모하는데, PRD의 수신 우선 연결 코드가 피하려는 바로 그것이며, 사용자는 2026-10-23에 PRD의 설계를 유지했습니다. 그중 세 가지는 재사용하고 풀 리퀘스트에서 출처를 밝힙니다. Photon 웹훅 서명 확인(원문 본문에 대한 `v0:` HMAC, 5분 창, 웹훅 ID 확인), `2xx` 이전에 저장하고 처리 후 텍스트를 지우는 내구성 있는 수신 이벤트, 간격을 둔 발송 한도입니다. 그 마이그레이션 타임스탬프는 공유 프로젝트에 이미 적용된 마이그레이션보다 앞서므로 그 스키마 파일은 하나도 복사하지 않습니다. PR 자체는 그대로 둡니다.

**PR #23의 화면은 유지합니다(D15–D18).** 2026-10-23에 사용자는 연결 흐름이 이 단계의 호스트 발송 코드에 대해 사용자의 프런트엔드 화면(PR #23의 전화 확인과 `feat/web-language-switch`의 랜딩 리디자인)을 따르도록 결정했습니다. 번호 입력란은 로그인 직후의 전체 화면 "Thyme에게 메시지 하나 보내기" 단계가 되고, 랜딩의 iMessage 우선 시작은 로그인 전에 메시지를 보내며, 화면은 영어와 한국어로 리디자인의 잉크 디자인을 유지합니다. 서버 동작은 이 단계를, 화면 동작은 리디자인을 따릅니다. 2026-10-20의 스파이크에서 Photon의 공유 회선은 먼저 쓰지 않은 번호에 대한 첫 메시지를 거부한다는 것이 확인되었으므로, 서비스는 절대 먼저 문자를 보내지 않으며 대체 수단도 제공하지 않습니다. 이후 사용자는 두 시작 모두 iMessage 대화로 끝나고 Google 로그인과 Calendar를 포함한 설정을 그곳에서 이어 가도록 요청했습니다(D19). 웹의 확인은 유지되며, 메시징은 프로덕션 전용으로 유지됩니다.

### 제품 결정

| # | 선택 | 대안 | 기록된 위치 | 바꾸는 방법 |
|---|---|---|---|---|
| D1 | 애플리케이션 소유 어댑터: `agent/channels/photon.ts`는 `200` 이전에 수신 확인과 작업을 저장하는 서명된 수신기만 호스팅하고, 애플리케이션이 발신자를 호스트가 선택한 대화에 매핑하며, 아웃바운드 텍스트는 하나의 전송 모듈(프로덕션은 Spectrum SDK, 그 외는 루프백 stand-in)과 아웃박스를 거칩니다 | eve의 네이티브 `photonIMessageChannel`: 저장 없이 프로세스 내 디스패치 후 확인 응답, 세션 인덱스 밖에서 iMessage 스레드당 eve 세션 하나, 접수 한도 아래에서 메시지를 보류할 방법 없음, 아웃박스나 불확실 발송 기록 없음 | 제안서; 설계 1; 에이전트 구성; 제공자 설정 | 제안서와 설계 1, 그다음 `agent/channels/photon.ts`와 `lib/server/photon.ts` |
| D2 | 발신자는 Photon의 `message.sender.id`입니다. E.164(`+15551234567`) 또는 Apple ID 이메일을 소문자로 바꿔 키 해시로 저장하고 봉인하며, `space.type = "dm"`만, 그리고 iMessage 이벤트만 인정합니다(2026-11-02 추가, 이슈 #62: 같은 Photon 프로젝트의 WhatsApp Business가 같은 웹훅에 도달함). 텍스트나 스페이스 ID에서 파싱하지 않습니다 | 스페이스 ID로 매칭; 채팅 GUID에서 번호 파싱; 발신자 형식만으로 다른 플랫폼을 막을 것이라 신뢰 | 제안서; 설계 1; 제공자 설정 | `lib/server/photon-receiver.ts`의 `normalizeSender`와 `inboundMessage` |
| D3 | (사용자, 2026-10-23.) PRD의 범위: 호스트가 보내는 일회용 코드이므로 Thyme의 첫 메시지는 답장이며, 인증된 브라우저에서 발신자에 대해 **Confirm and link**를 한 뒤에만 바인딩하고, 대체 수단은 **Send me a code instead**이며, Google이 호스트 계정을 만들거나 들어가는 유일한 방법으로 유지됩니다 | PR #23의 발신 우선 텍스트와 답장 확인; 전화 계정; iMessage 우선 계정 생성 | PRD 10절; 제안서; 설계 4 | PRD 먼저, 그다음 제안서 |
| D4 | (사용자, 2026-10-23.) **Connect iMessage**는 코드를 받고 즉시 Messages를 엽니다. iOS와 iPadOS에서는 `sms:<number>&body=<text>`, Android에서는 `sms:<number>?body=<text>`이며 텍스트는 퍼센트 인코딩합니다. 데스크톱과 다른 브라우저는 번호, 코드, **Copy**, iOS 딥링크의 QR 코드가 있는 인라인 카드를 받으며, Messages를 여는 것은 연결로 세지 않습니다 | 펼쳐진 카드의 두 번째 탭인 **Open Messages**(이전 문서); `SMSTO:` QR 페이로드 | PRD 10절; 페이지 목록; 인터페이스; 호스트 온보딩 H11; 프런트엔드 아키텍처; 제공자 설정; 설계 5 | `lib/contracts/imessage.ts`의 `deepLinkFor`와 `messagesPlatform` |
| D5 | 연결 코드는 `FMAT-`에 Crockford base32 문자 열 개(이메일 계열로, 이미 모든 곳에서 비식별화됨); 메시지는 `Link my Find Me a Time account: FMAT-…`; 15분간 유효; 해시되고 봉인됨; 호스트당 시간당 최대 5개; 도착 후 확인까지 15분 | 짧은 숫자 코드(유효 기간 안에 추측 가능); 자체 비식별화가 필요한 별도 코드 계열 | 제안서; 설계 4 | `lib/server/imessage-links.ts`의 `IMESSAGE_LINK_LIMITS` |
| D6 | 대체 수단: 6자리, 10분간 유효, 시도당 60초 간격으로 3회 발송, 호스트당 24시간에 5회 발송, 잘못된 입력 5회면 무효, 회선당 24시간에 대체 수단 발송 최대 20회(`PHOTON_FALLBACK_DAILY_LIMIT`) | 회선 전체 상한 없음(Photon은 회선당 하루 새 대화를 제한하나 수치는 공개되지 않음) | 제안서; 설계 6 | `lib/server/imessage-links.ts`의 `IMESSAGE_FALLBACK_LIMITS`; 환경 변수 |
| D7 | 회선 하나(`PHOTON_LINE_NUMBER`)를 가진 Photon 프로젝트 하나와, 수신기가 ID와 서명 시크릿을 확인하는 웹훅 하나(`PHOTON_WEBHOOK_ID`, `PHOTON_WEBHOOK_SECRET`) | AgentMail처럼 지문이 있는 운영자 등록 수신기(웹훅 하나에 움직이는 부분이 더 많아짐) | 제안서; 설계 2; 제공자 설정 | `lib/server/photon-receiver.ts`의 `photonReceiverConfig` |
| D8 | 대소문자를 구분하지 않는 전체 메시지 명령: `help`, `requests`, `request <ref>`, `setup`, `review`, `changes`, `share <ref>`, `dismiss <ref>`, `approve <ref>`, `decline <ref>`, `confirm <ref>`; 참조는 요청 ID의 Crockford 문자 여섯 개, `<request>-<version>`, `<request>-S<n>`, 설정 제안 해시의 여덟 문자이며, 결정은 재시도 키 `imessage:{receiptId}`로 명령 파이프라인을 거칩니다 | 자연어 승인; 버튼(iMessage에는 신뢰할 수 있는 것이 없음) | 제안서; 설계 8; 에이전트 구성 | `lib/server/imessage-commands.ts`의 `parseCommand`와 참조 헬퍼 |
| D9 | 아웃바운드 메시지마다 고정되고 봉인된 아웃박스 행 하나를 `imessage_send`가 발송합니다. 시작했으나 응답을 잃은 발송은 `uncertain`이며 절대 반복하지 않고, 발송 전의 거부는 최대 5회 재시도하며, 호스트 비공개 행은 연결 해제 후 억제됩니다 | 불확실한 발송 재시도(Photon은 확인 가능한 멱등성 키를 주지 않으므로 호스트가 중복을 받을 수 있음) | 제안서; 설계 3 | `lib/server/imessage-outbox.ts` |
| D10 | 연결되지 않은 직접 발신자는 24시간당 `/app`을 안내하는 고정 답장을 한 번 받으며, 그룹 대화, 에코, 반응에는 아무것도 보내지 않습니다 | 침묵(iMessage 우선 소개에는 안내가 없게 됨); 모든 메시지에 답장 | 제안서; 설계 7 | `lib/server/imessage-receipts.ts`의 `UNLINKED_REPLY_HOURS` |
| D11 | 전달된 텍스트는 공유 대화에 `[iMessage] …`로 저장되며, 호스트 지침 조각이 iMessage에는 카드가 없다고 알리고 결정용 명령을 명시합니다 | 별도의 iMessage 대화; 표식 없음 | 제안서; 설계 9; 에이전트 구성 | `lib/server/imessage-receipts.ts`의 `IMESSAGE_PREFIX`; `agent/instructions/host-imessage.ts` |
| D12 | 새 요청, 승인 대기 중인 제안(정확한 명령 포함), 확정된 예약, 확정되지 않은 예약, 아직 대기 중인 예약(2026-11-23부터 더 이상 보내지 않음, #173: 확정 또는 실패가 뒤따름)에 대한 호스트 요약을 도메인 트랜잭션에서 이벤트당 하나의 `imessage_notice` 작업으로 기록하고, 작업이 이벤트의 기록에서 고정합니다 | 모든 상태 변경에 대한 요약; 도메인 트랜잭션에서 아웃박스 행 봉인(모든 명령에 토큰 키가 필요해짐) | 제안서; 설계 10 | `lib/server/imessage-notices.ts`의 `enqueueHostNotice`; `lib/server/imessage-notice-job.ts` |
| D13 | **Add to contacts**는 기본 연락처 카드 공유 하나를 대기열에 넣습니다. 상태는 대기, 수락, 실패, 불확실이며 "저장됨"은 절대 아니고, 불확실한 동안 재전송하지 않습니다 | 연결 시 카드를 자동으로 공유 | 제안서; 설계 11 | `lib/server/imessage-links.ts`의 `imessage.contact_card.share` |
| D14 | 수신 텍스트는 처리 시 지우고 수신 확인은 30일 뒤 삭제합니다. 아웃박스 텍스트는 최종 상태에서 지우고, 연결 시도와 종료된 바인딩은 종료 30일 뒤 삭제합니다 | 진단을 위해 수신 텍스트 보관 | 제안서; 설계 13 | `app.cleanup_imessage_records`와 새 마이그레이션 |
| D15 | (사용자, 2026-10-23.) `/?flow=imessage`는 로그인 전에 iMessage에서 시작합니다. 호스트가 없는 코드 시도를 HttpOnly 쿠키(`fmat_imessage_start`, 30분)로 브라우저가 소유하며 그 시크릿은 키 해시로 저장됩니다. 출처 주소당 시간당 5회, 서비스 전체 시간당 100회 시작할 수 있고, Google 콜백이 열린 시도를 로그인한 활성 호스트에게 넘기며 `/app`의 **Confirm and link**가 이를 바인딩합니다 | 로그인 후에만 연결 시작; 브라우저 확인 없이 도착 시 바인딩 | 제안서; 설계 14 | `lib/server/imessage-start.ts`; `IMESSAGE_START_LIMITS`; Google 콜백의 `claimStartedLink` |
| D16 | (사용자, 2026-10-23.) 로그인 직후 `/app`은 준비되지 않았고 **Set up here in web chat**을 택하지 않은 연결되지 않은 호스트, 또는 열린 시도가 있는 모든 호스트에게 전체 화면 연결 단계(PR #23의 전화 확인, 이제 "Thyme에게 메시지 하나 보내기")를 보여 주며, 카드는 메뉴에 남습니다. **Send me a code instead**는 제공하지 않습니다. 2026-10-20 스파이크에서 Photon의 공유 회선이 번호에 대한 첫 메시지 세 건을 모두 거부했습니다(`Target not allowed for this project`) | 설정 후 채팅 내 카드만(#35); UI에 대체 수단 유지 | 제안서; 설계 14 | `apps/web/app/_components/ink/link-step.tsx`; 카드의 `none` 상태 |
| D17 | 터치 포인트가 없는 Macintosh 사용자 에이전트는 `mac`입니다. 연결 화면은 QR 코드와 **Copy** 옆에 **Open Messages on this Mac**(iOS 딥링크 형태)을 제공하며, #35 카드는 그곳에 QR 코드를 유지합니다. Mac에서 미리 채워진 본문은 2026-10-23에 사용자의 Mac에서 확인했습니다 | Mac을 아무 데스크톱으로 취급 | 제안서; 설계 14 | `lib/contracts/imessage.ts`의 `messagesPlatform`과 `deepLinkFor` |
| D18 | (사용자, 2026-10-23.) 랜딩(두 시작 모두)과 연결 단계는 랜딩 리디자인의 잉크 팔레트, Big Shoulders와 Geist를 `.ink` 범위 아래에서 쓰며, `lang` 쿠키를 통해 영어와 한국어를 지원합니다. 체크하지 않은 Calendar 상자는 신원만으로 로그인합니다(`/auth/sign-in?calendar=0`). 에이전트 프롬프트는 보이는 에이전트 섹션이며 `/SKILL.md`로 연결됩니다. 앱의 나머지는 이전하기 전까지 Thyme 테마를 유지하며, 2026-10-29에 사용자가 잉크를 앱 전체에 대한 DESIGN.md의 방향으로 정했습니다 | 이 화면들에 Thyme 테마; 앱 전체에 잉크 디자인 | 제안서; 설계 14; DESIGN.md | `apps/web/app/_components/ink/`; `createGoogleSignInHandler` |
| D19 | (사용자, 2026-10-23.) iMessage 시작에서 온 코드에 대한 Thyme의 답장에는 `/imessage/continue?token={attempt}.{HMAC}`가 담기며, 시도가 확인을 기다리는 동안 어느 브라우저에서나 쓸 수 있습니다. 이는 Calendar와 함께 Google 로그인을 시작하고, 콜백은 다른 호스트가 쥐고 있지 않는 한 그 호스트에게 시도를 넘기며 확인 창을 다시 시작합니다. **Confirm and link**는 준비 상태와 Calendar에 따라 환영 메시지를 보냅니다. 준비되었으면 PR35의 문구, 아니면 Calendar 링크 `/auth/sign-in?consent=calendar&return=imessage` 또는 "How long should a typical meeting be?"입니다. 그 링크에서 로그인하면 사용된 코드를 키로 하는 "back from Google" 메시지 하나가 대기열에 들어갑니다. 2026-10-23의 기기 확인은 저장소 밖의 로컬 오버라이드를 사용했습니다 | 메시징 게이트에서 지정된 수신자 한 명에 한해 로컬 실행의 Spectrum 허용; 모든 호스트에 고정 환영 메시지 | 제안서; 설계 17 | `lib/server/imessage-continuation.ts`; `claimContinuedLink`; `lib/server/imessage-links.ts`의 `linkedText`와 `resumeImessageOnboarding` |
| D20 | (사용자, 2026-11-04, 이슈 #84, #80의 검토에서.) 연결된 호스트의 iMessage 텍스트는 채널이 처리하고 나면 최선 노력(best-effort) 아웃박스 `signal` 하나로 읽음 표시되며, 턴을 시작한 경우에만 입력 중 표시가 붙습니다. accepted 외의 모든 응답은 최종이며 재시도하지 않고 전달 문제로 보지 않으며, 게스트 라우팅과 카드 상태가 무시합니다 | 모든 메시지에 입력 중 표시(명령의 즉각적인 답장 뒤에 따라붙어 멈출 수 있음); 웹훅 수신기에서 읽음 표시; 아웃박스 옆의 signal | 제안서; 설계 18; `host-imessage-channel` 델타 | `lib/server/imessage-receipts.ts`의 `processReceipt`와 `recordSignal`; `lib/server/photon.ts`와 `lib/server/imessage-outbox.ts`의 `signal` 분기 |
| D21 | (사용자, 2026-11-04, 이슈 #84.) 영어나 한국어로 감사 인사뿐인 메시지에는 ❤️ 탭백을 보내고 턴은 시작하지 않습니다. "ok", "yes", 👍는 여전히 대화에 전달됩니다 | 에이전트 도구를 통해 모델이 고르는 탭백(나중에); 승인으로서의 탭백 | 제안서; 설계 18 | `lib/server/imessage-receipts.ts`의 `isOnlyThanks`와 `THANKS_TAPBACK` |
| D22 | (사용자, 2026-11-04, 이슈 #84.) **Confirm and link**는 iMessage에서 연락처 카드를 대기열에 넣고, 아웃박스의 새 `delaySeconds`를 통해 환영 메시지 뒤로 15초 보류합니다. **Add to contacts**는 유지됩니다 | 요청이 있을 때만 카드(처음 결정한 D13) | 제안서; 설계 18과 11 | `lib/server/imessage-links.ts`의 `bind`와 `CARD_AFTER_WELCOME_SECONDS` |
| D23 | (팀, 2026-11-04, 이슈 #88.) 연결된 호스트는 iMessage나 WhatsApp에서 합의된 현재 제안을 자신의 말로 승인할 수 있습니다. 어시스턴트의 `approve_proposal` 도구는 턴이 `[iMessage] ` 또는 `[WhatsApp] `이 붙은 메시지에 답하는 동안에만, 그리고 그것이 지정한 현재 버전에 대해서만, 버튼과 같은 `approveCommand`를 통해 승인합니다. 승인 대기 요약은 해당 요청을 선택하고 말로 승인하도록 안내하며, 거절, 공유, 확인은 정확한 명령으로 유지됩니다 | 승인 전 되읽기 확인; 고정된 긍정 단어; 정확한 명령만 유지(이전 규칙) | 제안서; 설계 19; `host-imessage-channel` 델타; PRD FR-27, AC-17, 10절 | `lib/server/host-review-tools.ts`의 `approveProposalForTool`; `agent/tools/request.ts`의 도구; `agent/instructions/host-imessage.ts`; `requestSummary`와 알림 작업 |
| D24 | (사용자, 2026-11-04, 이슈 #118.) 연결 카드는 **Confirm and link** 전과 연결된 카드, 호스트의 카드, iMessage 시작 페이지, 대체 번호, 게스트의 예약 페이지 카드에서 발신자를 전부 보여 줍니다. 번호 전체, 더하기 기호가 붙은 WhatsApp 연락처 ID, 또는 Apple ID 이메일 전체입니다. 게스트 카드는 예약 링크로 접근하므로 링크를 전달받은 누구든 이제 게스트의 전체 번호를 봅니다 | 마지막 네 자리(`•••• 2625`) 또는 가린 이메일(처음 결정한 대로, D2와 카드 상태 결정) | 제안서 D2; 설계 3과 4; PRD 및 UX 문서 | `lib/contracts/imessage.ts`의 `displaySender` |

### 구현 결정

| 결정 | 선택 | 대안 | 기록된 위치 | 바꾸는 방법 |
|---|---|---|---|---|
| Spectrum SDK 패키지 | `@spectrum-ts/core`와 `@spectrum-ts/imessage` 12.14.0을 정확히 고정하고, `lib/server/photon.ts`에서만 동적 import로 불러오며, SDK가 Photon에 OpenTelemetry 데이터를 보내지 않도록 `telemetry: false`로 둡니다. 이들이 `^5 \|\| ^6` 피어를 선언하므로 패키지 수준의 `overrides` 항목으로 TypeScript 7을 받아들이게 합니다. `npm audit`는 이들의 `@photon-ai/otel` OpenTelemetry 체인에서 중간 등급 권고를 보고하며, 텔레메트리를 끄면 이는 사용되지 않습니다 | `spectrum-ts` 메타패키지(Slack, Telegram, WhatsApp 제공자도 포함); eve가 번들한 사본(내보내지 않음); 전체 트리에 `--legacy-peer-deps` | `package.json`; 설계 1 | `lib/server/photon.ts`의 `spectrumTransport`; `overrides` 항목 |
| 불확실한 발송 | 이후 시도에서 `dispatching`으로 발견된 행, 또는 응답을 잃었거나 20초 뒤 시간 초과된 발송은 즉시 `uncertain`이 되며 다시 보내지 않습니다. `unavailable`(연결 거부, 클라이언트 없음)만 행을 `queued`로 되돌립니다 | 7단계의 23시간 동안 같은 키 재전송(제공자 멱등성 키가 필요) | 설계 3 | `lib/server/imessage-outbox.ts`의 `createImessageSendHandler` |
| 발송 작업 배치와 시도 | 워커 배치당 발송 네 건; 메시지는 5회 시도, 턴 답장은 8회(약 40분)이며, 턴 답장의 텍스트는 무엇이든 잠그기 전에 세션의 기록된 이벤트에서 읽습니다 | 기본 배치 | `lib/server/job-handlers.ts`; `lib/server/imessage-outbox.ts` | `JOB_BATCH_LIMITS`; `SEND_ATTEMPTS`와 `TURN_REPLY_ATTEMPTS` |
| 카드 상태 순서 | 열린 연결 시도(대기 중인 코드, 수신된 발신자 또는 대체 수단)는 활성 바인딩보다 먼저 표시되므로, 이를 끝내면 연결이 새 발신자로 옮겨집니다. 상태에는 대체 코드가 담기지 않으며, 발신자는 D24(#118)까지 마지막 네 자리 또는 이메일의 첫 문자와 도메인으로 가렸으나 이제 전부 보여 줍니다 | 연결되어 있는 동안 시도 숨김 | 설계 4 | `lib/server/imessage-links.ts`의 `readImessageStatus` |
| 잘못된 대체 수단 입력 | 잘못된 코드는 오류가 아니라 결과(남은 시도 횟수가 있는 `wrong`)로 답하므로 횟수가 명령의 트랜잭션에 저장되며, 다섯 번째는 코드의 해시를 지웁니다 | 오류로 거부(횟수가 롤백됨) | 설계 6 | `lib/server/imessage-links.ts`의 `verifyImessageCodeCommand` |
| 다른 곳에 연결된 번호 | 다른 호스트가 연결한 번호에 대한 `send_code`는 발송처럼 답하지만 아무것도 대기열에 넣지 않으므로, 카드로 이 제품에서 누가 iMessage를 쓰는지 알아낼 수 없습니다 | 눈에 보이게 거부 | 설계 6 | `sendImessageCodeCommand` |
| 카드 배치 | Connect iMessage 카드는 설정이 준비되면 공유 링크 뒤에 오며, 호스트가 연결하거나 **Maybe later**(이 브라우저의 저장소에 기억됨)를 탭할 때까지 표시됩니다. 메뉴의 새 **iMessage** 항목은 어느 단계에서든 이를 열고, 연결된 호스트의 카드는 전달 실패, **Add to contacts**, **Unlink**를 보여 주기 위해 남습니다 | 설정 대화상자; 설정이 준비되기 전에 표시 | 설계 5; 호스트 온보딩 H11 | `apps/web/app/_components/host-workspace.tsx`의 `SetupWorkspace` |
| Messages 열기 | **Connect iMessage**는 코드를 기다린 뒤 플랫폼의 딥링크로 `window.location.assign`을 호출합니다. 카드는 **Open Messages**를 일반 링크로 유지하고, QR 코드는 `uqr` 0.1.2로 클라이언트에서 렌더링한 SVG입니다. iOS Safari가 기다린 요청 뒤에 Messages를 여는지는 실제 기기에서만 확인합니다 | 탭하면 Messages가 동기적으로 열리도록 페이지 로드 시 코드를 미리 가져오기(탭하지 않는 호스트에게도 코드가 발급됨) | 설계 5 | `apps/web/app/_components/imessage/imessage-card.tsx`의 `connect` |
| 대체 수단 재전송 | 재전송은 번호가 아니라 열린 시도(`{ resend: true }`)를 지정합니다. 이를 결정할 때(D24 이전) 카드는 번호를 가려진 상태로만 알았기 때문입니다 | 번호를 브라우저에 돌려줌 | 설계 6 | `sendImessageCodeCommand` |
| 결정 리비전 | `approve`, `decline`, `share`, `dismiss`는 참조와 함께 읽은 요청 리비전을 명령의 예상 리비전으로 넘기고, `confirm`은 초안 리비전을 넘기므로, 읽기와 결정 사이의 변경은 결정을 거부시킵니다 | 리비전을 넘기지 않음(명령이 이를 거부함) | 설계 8 | `lib/server/imessage-commands.ts`의 `decide`, `changes`, `confirmSettings` |
| 채널 트랜잭션 | 명령과 전달은 바인딩 업데이트와 답장을 위해 수신 확인 작업의 트랜잭션 안에서 실행되므로 답장이 수신 확인의 결과와 함께 커밋됩니다. 결정과 대화 입력은 각자의 연결에서 자체 트랜잭션으로 커밋되며, 재시도 키와 클라이언트 입력 ID가 반복을 안전하게 만듭니다 | 모든 쓰기를 각자의 연결에서(바인딩에 대한 작업의 행 잠금이 선택 업데이트를 막음) | 설계 8 | `lib/server/imessage-receipts.ts`의 `ChannelProcessor` |
| 접수 보류 | 접수 예산이 거부한 수신 확인은 결과 `deferred`로 작업을 완료하고 60초 뒤가 기한인 새 수신 확인 작업을 게시합니다(최대 240회, 이후 수신 확인은 무시됨). 작업 자체의 백오프가 20초에서 시작하고 chat-workspaces 계약이 1분보다 이르지 않아야 한다고 하기 때문이며, 대화의 이후 메시지는 그 뒤에서 계속 기다립니다 | 예외를 던져 20초 백오프를 적용 | 설계 7 | `lib/server/imessage-receipts.ts`의 `ADMISSION_RETRY_SECONDS`와 `ADMISSION_DEFERRALS` |
| 선택된 요청이 사라짐 | 더 이상 호스트의 것이 아니거나 초안인 선택된 요청에 대한 자유 텍스트는 선택을 지우고, 설정으로 가며, 알림 하나를 받습니다 | 메시지 거부 | 설계 9 | `lib/server/imessage-receipts.ts`의 `forward` |
| 턴 답장 길이 | 턴 답장은 비식별화되고 2,000자로 제한되며 나머지는 `/app`을 가리킵니다. 최종 텍스트가 없는 턴이나 실패한 세션은 고정된 대체 문구를 보내고, 30분 안에 끝나지 않은 턴의 답장은 억제됩니다 | 긴 답장을 여러 메시지로 분할 | 설계 9 | `lib/server/imessage-outbox.ts`의 `imessageTurnText`와 `TURN_REPLY_WAIT_MINUTES` |
| 안정적인 설정 프로바이더 | `/app` 대화는 항상 설정 프로바이더로 감싸이므로(설정이 로드되기 전에는 null 값) 설정 로딩이 끝나도 그 항목이 다시 마운트되지 않습니다. Connect iMessage 카드가 부하 상태에서 입력한 번호와 단계를 잃던 문제를 이렇게 해결했습니다 | 카드의 상태를 워크스페이스로 끌어올림 | `apps/web/app/_components/host-workspace.tsx` | `ConversationSetup`과 `SetupProvider` |
| 장애 이후 턴 답장(검토) | Photon을 사용할 수 없던 턴 답장은 고정된 텍스트와 함께 `queued`로 돌아가고, 다음 시도가 그 텍스트를 보냅니다 | 턴을 다시 읽기(이전 코드는 대기열에 있는 행에서는 이를 건너뛰어 답장이 절대 발송되지 않았음) | 설계 3 | `lib/server/imessage-outbox.ts`의 `createImessageSendHandler` |
| 그룹 대화의 코드(검토) | 연결 코드는 그룹 확인보다 먼저 처리되므로, 그룹에 올라온 코드는 그룹에 답장 없이 그 코드가 가리키는 시도를 무효화합니다 | 그룹 메시지를 먼저 무시(유출된 코드가 15분간 사용 가능했음) | 설계 4와 7 | `lib/server/imessage-receipts.ts`의 `processReceipt` |
| 다른 곳에 연결된 번호, 기록(검토) | 다른 호스트가 연결한 번호에 대한 억제된 발송은 범주 `foreign_binding`의 `suppressed` 아웃박스 행으로 기록되므로 한도에 포함되고 카드는 이를 발송된 것으로 보여 줍니다 | 행을 쓰지 않음(카드의 상태와 한도가 이를 구별할 수 있음) | 설계 6 | `sendImessageCodeCommand`; `recordOutbound`의 `suppressedAs` |
| 재생된 결정 답장(검토) | 결정 명령은 먼저 재시도 키로 저장된 결과를 조회해 그것으로 답하므로, 재시도된 수신 확인은 요청이 이미 넘어간 뒤에도 첫 시도와 같이 답합니다 | 요청을 다시 읽기("변경 없음" 또는 재시도 충돌로 답함) | 설계 8 | `lib/server/imessage-commands.ts`의 `savedDecisionReply` |
| 순서 대기(검토) | 처리되지 않은 이전 수신 확인 뒤에 있는 수신 확인은 결과 `waiting`으로 작업을 완료하고 30초 뒤 새 작업을 게시하며(최대 600회), 어떤 수신 확인의 결과를 기록하면 대화의 대기 중인 작업이 앞당겨집니다 | 시도를 실패시킴(수신 확인의 시도를 소진하고 긴 보류 뒤로 밀려 누락될 수 있음) | 설계 7 | `lib/server/imessage-receipts.ts`의 `ORDER_RETRY_SECONDS`, `ORDER_WAITS`, `record` |
| 처리 중 연결 해제(검토) | 수신 확인 작업은 처리하는 내내 발신자의 바인딩을 행 잠금하며, 연결 명령의 바인딩 쓰기는 잠금을 최대 5초 기다립니다 | 잠금 없는 읽기(호스트가 연결 해제한 뒤에 결정이 실행될 수 있음) | 설계 7 | `lib/server/imessage-links.ts`의 `lockActiveBindingOfSender` |
| 소소한 검토 수정(검토) | 발송 전의 Spectrum 실패는 최종 거부가 아니라 `unavailable`입니다. 연락처 카드는 명령의 재시도 키를 키로 쓰고, 같은 발신자가 코드를 다시 보내는 것은 아무 동작도 하지 않으며, Apple ID 이메일은 처음 두 문자와 마지막 문자로 가렸습니다(D24 이후 전부 표시). 회선당 하루 고정 거부는 최대 200건이고, 정지된 호스트도 연결 해제할 수 있으며, 재시도된 전달은 첫 시도가 쓴 대화를 재사용하고, 워커 배치당 발송은 두 건이며, 카드는 연락처 카드가 대기열에 있는 동안 폴링하고 확인 창이 닫히면 새로 고칩니다 | — | 설계 3~9 | 명시된 모듈 |
| 계획의 목록을 넘어선 명령 | 계획은 `request`, `review`, `changes`, approve, decline, `setup`을 명시하며, 이 변경은 `help`, `requests`(참조를 알아내기 위해), `share`와 `dismiss`(AC-16이 요구하듯 텍스트로 수정된 세부 정보를 공유할 수 있도록), `confirm`(온보딩 흐름이 요구하는 설정 확인)을 추가합니다 | 웹에서만 변경 공유 | 설계 8 | `lib/server/imessage-commands.ts`의 `parseCommand` |

### 운영 결정

| 결정 | 선택 | 대안 | 기록된 위치 | 바꾸는 방법 |
|---|---|---|---|---|
| 로컬 스택 | 이 브랜치의 체인으로 리셋한 기본 로컬 Supabase 스택. 다른 단계의 세션이 그것을 대상으로 실행되고 있지 않았기 때문입니다(5단계와 7단계는 병합됨) | 7단계가 썼던 별도 스택 | 인수 기록 | — (로컬 전용) |
| 따른 참조 | personal-agent 템플릿(`1c444386`의 `vercel-labs/personal-agent-template`): `agent/channels/photon.ts`(핸들은 번호 또는 Apple ID이며 D2가 이를 유지; 메시지 텍스트가 실행 제목이 되지 않도록 고정된 실행 제목; 알 수 없는 번호에 대한 낯선 사람 세션은 채택하지 않음: 세션을 아예 만들지 않음)와 `app/components/profile/PhoneInput.vue`(마스크가 있는 국가 선택기; 우리의 대체 입력란은 E.164 번호를 직접 받고 공백과 문장부호를 제거함). OpenInstinct(`0c2a7c6e`의 `Merit-Systems/OpenInstinct`): `agent/channels/linq.ts`와 `agent/lib/linq/transport.ts`(채널 뒤의 전송 모듈 하나, `lib/server/photon.ts`가 이를 따름), 그리고 지금은 `db/services/auth/tests/linq.test.ts`, `db/services/auth/tests/linq-delivery.test.ts`, `tests/agent/channels/linq-inbound-auth.test.ts`에 있는 테스트(결과마다 테스트 하나: 거부된 전달자, 버려진 연결되지 않은 핸들, 검증된 핸들의 범위 한정)로, 우리의 수신기, 채널, 아웃박스 테스트가 그 구성을 따릅니다. `e3c01d2`의 폐기된 반복 1 설계(아웃박스, 확인 응답 이전 내구성 웹훅, 불확실 발송 잠금)와 eve 0.80.1이 번들한 `@photon-ai/chat-adapter-imessage`(서명 방식, 네이티브 채널 동작). 2026-10-23에 읽었으며 코드는 복사하지 않았습니다 | — | 풀 리퀘스트 | — |
| 독립 검토 | 별도의 검토 에이전트가 풀 리퀘스트 전에 브랜치를 읽었습니다. 연결되지 않은 발신자, 그룹, 다른 호스트, 위조된 웹훅이 권한을 얻을 방법은 찾지 못했고, 중간 등급 여섯 건과 낮은 등급 아홉 건을 발견했으며, 여섯 건의 중간 등급과 위에 표시된 낮은 등급 항목은 모두 회귀 테스트와 함께 하나의 커밋에서 수정했습니다. 바꾸지 않은 것: 열린 질문으로 제기된 연결 간 잠금 대기는 재구성하지 않고 5초 잠금 시간 제한으로 제한하며, iOS Safari가 기다린 요청 뒤에 Messages를 여는지는 기기 확인에 맡깁니다 | 풀 리퀘스트를 먼저 열기 | 이 기록("검토"로 표시된 행); 수정 커밋 | — |
| 회선 없는 스파이크 | 회선 프로비저닝과 번호로 문자 보내기가 사용자에게 막혀 있었으므로, 스파이크는 eve 0.80.1이 번들한 Photon 어댑터 소스, Photon의 웹훅 문서, Spectrum SDK 12.14.0 타입 선언, PR #23에서 어댑터를 비교했습니다. 기기에 의존하는 사실(딥링크 동작, 실제 iPhone의 발신자 형식, 발송 경로)은 조인에 맡깁니다 | 선택 전에 회선을 기다리기 | 설계 1; 이 기록 | — |
| 마이그레이션 경로 | `20261023024435_imessage_channel.sql`은 2026-10-23에 사용자의 요청에 따라, 그 프로젝트에 연결된 `873804b`의 `origin/main` 임시 분리 워크트리에서 Supabase CLI 2.119.0으로 `supabase db push --linked`를 통해 `anelszynxtvxoxqvzgqt`에 반영했습니다. 이전 드라이 런은 그것만 나열했으므로 5단계와 7단계의 마이그레이션은 이미 적용되어 있었고, 이후의 드라이 런은 원격 데이터베이스가 최신이며 마이그레이션 27개가 모두 적용되었다고 보고했습니다. `mriseqztcwmezvtawnbo`에 연결된 메인 체크아웃은 사용하지 않았습니다 | 시크릿이 아직 설정되지 않은 `Deploy shared Supabase` 워크플로 | [인수 기록](07_acceptance_record.md#phase-6--host-imessage-channel) | 이후 마이그레이션이 CI를 거치도록 워크플로의 저장소 시크릿을 설정 |

### 사용자 대기 항목

다음 단계는 되돌려도 취소할 수 없거나, 제공자 콘솔이 필요하거나, 사람들에게 문자를 보내므로 진행하지 않았습니다.

- **Photon 회선:** 프로비저닝된 회선이 없고 프로젝트 자격 증명도 설정되지 않았습니다.
- **Photon 웹훅:** `{origin}/photon/webhook`에 등록된 웹훅이 없습니다.
- 스파이크 중을 포함해 **실제 번호로 문자 보내기.** 통제된 iPhone을 가진 사용자가 함께 있어야 합니다.
- 이 브랜치의 **프로덕션 배포:** `findmeatime-release`는 병합 이후 다시 배포되지 않았습니다. 마이그레이션은 2026-10-23에 적용되었습니다(운영 결정).
- 통제된 iPhone에서의 **실제 기기 확인**(AC-16~AC-18, 딥링크와 QR 코드, 발신자 식별자).
- D1–D14에 대한 **팀원 검토**, 그다음 변경의 `openspec archive`.

## 7단계 — `requester-email-channel`

[제안서](../../openspec/changes/archive/2026-11-24-requester-email-channel/proposal.md#decisions)가 D1–D11을 기록합니다. 계획은 D1–D4를 이 단계에 배정하고 설계가 D5–D11을 제기했습니다. 구현 세션은 모든 결정을 기록하고 바꿀 수 있게 유지하라는 사용자의 지시에 따라 2026-10-22에 이를 결정했으며, 아직 팀원 검토를 받은 것은 없습니다.

### 제품 결정

| # | 선택 | 대안 | 기록된 위치 | 바꾸는 방법 |
|---|---|---|---|---|
| D1 | 사용자 지정 eve 채널 `agent/channels/agentmail.ts`는 서명된 수신기만 호스팅합니다. 애플리케이션 작업이 검증된 텍스트를 요청의 기존 요청자 대화에 수락된 입력으로 전달하므로 이메일과 웹이 하나의 세션을 공유합니다 | Chat SDK 브리지(Gmail 어댑터는 있으나 AgentMail 어댑터는 없음); 스레드마다 채널이 소유하는 eve 세션 | 제안서; 설계 1; 에이전트 구성 | 제안서와 설계 1, 그다음 채널과 `lib/server/email-receipts.ts` |
| D2 | 모든 호스트와 요청에 제품 받은편지함 하나, `findmeatime@agentmail.to`. 새 스레드는 제목의 `@handle`로 호스트를 지정하며, 공개 호스트 페이지는 미리 채워진 `mailto:` 링크를 제공합니다 | 호스트당 받은편지함(최대 세 개, 호스트당 되돌릴 수 없음); 요청당 받은편지함; 플러스 주소 지정(문서화되지 않음) | 제안서; 설계 2; 제공자 설정 | `AGENTMAIL_INBOX_ID`, 그리고 `lib/server/email-receipts.ts`의 핸들 파싱 |
| D3 | 연결 코드는 만료 전에 확인된 연락처로부터 인증된 발신자 증거와 함께 온 새 스레드의 첫 메시지로서만 바인딩되며, 그 밖의 도착은 조용히 코드를 무효화합니다. 바인딩된 스레드는 바인딩된 주소만 전달합니다. 예약 링크와 코드는 모델 앞에서 비식별화됩니다 | From 주소만으로 바인딩 | 제안서; 설계 5; `requester-email-threads` 델타 | 제안서, 그다음 `lib/server/email-receipts.ts`와 `lib/server/redaction.ts` |
| D4 | 수신 확인은 로케이터와 페이로드 해시만 담아 30일 보관합니다. 바인딩은 종료 시 중단되고 요청 생성 30일 뒤 삭제되며, 최종 답장에는 텍스트도 시크릿도 담기지 않습니다. 제공자 쪽 스레드는 8단계까지 AgentMail에 남습니다 | 수신 확인을 무기한 보관; 제공자 스레드를 지금 삭제 | 제안서; 설계 9; `requester-email-threads` 델타 | 스키마의 `app.cleanup_email_records`와 새 마이그레이션 |
| D5 | 메시지는 `unauthenticated` 또는 `spam` 라벨이 없고 `authentication_results`가 `dmarc: pass`를 보이거나, `dkim_domain`이 From 도메인과 같은 `dkim: pass`를 보이는 `message.received`일 때만 인정됩니다 | From 헤더 신뢰; AgentMail의 라벨만 | 제안서; 설계 5; `requester-email-threads` 델타 | `lib/server/agentmail.ts`의 `senderAuthenticated` |
| D6 | 준비된 호스트를 지정한 인증된 새 스레드는 신원이 확인된 요청을 만듭니다. 발신자의 이름과 주소는 확인되지 않은 연락처로, 호스트의 시간대, 텍스트에 한글이 있으면 한국어로 설정하며, 3단계의 생성 이메일이 뒤따릅니다. 생성 한도는 키 해시된 발신자별로 셉니다 | 신원을 기다리는 초안(이메일로는 수집할 수 없음) | 제안서; 설계 3; `meeting-requests` 델타 | `lib/server/email-receipts.ts`의 `startByEmail` |
| D7 | **Continue by email**에는 확인된 연락처가 필요합니다. 코드는 `FMAT-`에 Crockford base32 문자 열 개, 30분간 유효, 해시되고 봉인되며, 요청당 시간당 최대 5개이고, 바인딩은 이전 스레드를 대체하며, 연결 메시지는 절대 모델에 도달하지 않습니다 | 확인된 연락처 없는 코드; 더 긴 유효 기간 | 제안서; 설계 4; `meeting-requests` 델타 | `lib/server/email-links.ts`의 `EMAIL_LINK_LIMITS` |
| D8 | 전달된 메시지마다 턴이 끝난 뒤 턴의 최종 텍스트를 담은 일반 텍스트 답장 하나를 먼저 고정하고, 답장 ID와 같은 `Idempotency-Key`로 발송합니다. 불확실한 발송은 같은 키로 23시간 동안 재시도한 뒤 불확실로 기록합니다 | 부분 답장 스트리밍; 멱등성 키 없이 답장 | 제안서; 설계 6; `email-delivery` 델타 | `lib/server/email-replies.ts`의 `REPLY_RETRY_HOURS` |
| D9 | **Unlink email**은 데이터베이스에서만 바인딩을 끝내므로 AgentMail 장애 중에도 작동합니다 | 연결 해제 시 스레드에 알림 | 제안서; 설계 4 | `lib/server/email-links.ts`의 `request.email_link.unlink` |
| D10 | 운영자 CLI는 시크릿의 지문과 함께 수신기를 등록하고 받은편지함의 이전 수신기를 비활성화합니다. 웹훅 URL은 수신기 ID를 담으며, AgentMail에서 웹훅을 만드는 것은 운영자 단계로 남습니다 | 버전이 없는 웹훅 URL 하나 | 제안서; 설계 1; `requester-email-ingress` 델타 | `lib/server/operator.ts`의 `email-receiver` 명령 |
| D11 | 너무 긴 메시지와 종료된 요청은 고정 답장을 한 번 받으며, 첨부 파일은 절대 가져오지 않고, 우리 자신의 메시지는 무시하며, 접수 한도는 수신 확인을 버리지 않고 지연시킵니다 | 긴 메시지 자르기; 한도에서 메일 버리기 | 제안서; 설계 5 | `lib/server/email-receipts.ts` |

### 구현 결정

| 결정 | 선택 | 대안 | 기록된 위치 | 바꾸는 방법 |
|---|---|---|---|---|
| 서명 검증 | `lib/server/svix.ts`에 작성한 Svix 방식(`{id}.{timestamp}.{body}`에 대한 HMAC-SHA256, 나열된 `v1` 서명 중 아무거나, 5분 창) | 함수 하나를 위한 새 의존성인 `svix` 패키지 | 설계 1 | `lib/server/svix.ts`의 `verifySvixSignature` |
| 수신기가 실행되는 곳 | 사용자 지정 채널의 경로로서 에이전트 서비스. `vercel.ts`는 `^/agentmail/(.*)$`를 웹의 포괄 경로 앞에서 생성된 `eve` 서비스로 보냅니다 | 웹 서비스의 Next.js 경로 | 설계 1 | `vercel.ts`와 `agent/channels/agentmail.ts` |
| 거부 코드 | 알 수 없거나, 비활성화되었거나, 대체되었거나, 키가 바뀐 수신기, 구성되지 않은 배포, 다른 받은편지함의 메시지는 `404`; 잘못되었거나 오래된 서명은 `401`; 너무 큰 본문(256 KiB)은 `413`; 변경된 재시도는 `409`; 다른 이벤트 유형은 `204`로 답합니다 | 비활성화된 수신기와 알 수 없는 수신기를 구별 | `lib/server/agentmail-receiver.ts` | 그곳의 `receiveAgentMailWebhook` |
| 수신 확인 식별 | 제공자의 `event_id`이며, 전달 ID와 메시지 ID도 고유합니다. 중복은 이벤트, 받은편지함, 스레드, 메시지, 페이로드 해시가 모두 일치해야 하므로, 같은 이벤트에 대한 두 번째 구독의 전달도 여전히 중복입니다 | 구독마다 다른 Svix ID를 키로 사용 | `email_receipts` 스키마 | `lib/server/agentmail-receiver.ts`의 `storeReceipt` |
| 수신 확인 작업 시도 | 10회. 접수 창이나 AgentMail 장애가 작업이 소진되어 보이는 상태로 남기 전까지 메시지를 최대 약 세 시간의 백오프만큼 지연시킵니다 | 기본 5회 | `lib/server/agentmail-receiver.ts` | `EMAIL_RECEIPT_ATTEMPTS` |
| 수신기 감사 | 수신기 행 자체가 누가 각각을 등록하고 비활성화했는지, 어느 환경인지를 기록하며, 등록은 받은편지함별 어드바이저리 잠금을 겁니다 | 별도의 감사 테이블 | `email_receivers` 스키마; `app.operator_register_email_receiver` | 스키마와 새 마이그레이션 |
| 전달 경로 | 수신 확인 작업은 수신 확인 ID를 클라이언트 입력 ID로 하여 `acceptGuestMessage`를 통해 전달하므로, 비식별화, 접수, 세션 인덱스, 모델 한도가 웹처럼 적용되고 재시도된 작업은 같은 입력을 찾습니다 | 별도의 이메일 입력 경로 | `lib/server/email-receipts.ts` | 그곳의 `forward` |
| 바인딩과 생성이 먼저 | 이메일로 시작하면 메시지가 전달되기 전에 스레드별 어드바이저리 잠금 아래 하나의 커밋된 트랜잭션에서 만들고, 신원을 확인하고, 바인딩합니다. 재시도는 `bound_by_receipt_id`로 자신의 바인딩을 알아봅니다 | 작업의 트랜잭션 안에서 요청 생성(대화 경로 자신의 연결에서는 보이지 않음) | `email_threads` 스키마 | `lib/server/email-receipts.ts`의 `start` |
| 이메일 요청 기본값 | 호스트의 시간대(설정되지 않으면 UTC)와, 제목이나 텍스트에 한글이 있으면 한국어, 아니면 영어; 이름은 From 표시 이름이며 없으면 주소의 로컬 파트입니다 | 먼저 이메일로 시간대를 묻기 | 설계 3 | `lib/server/email-receipts.ts`의 `start`와 `messageLanguage` |
| 첫 메시지 텍스트 | 추출된 새 텍스트 앞에 `Subject: …`와 빈 줄을 두어 제목의 의미가 어시스턴트에 도달합니다 | 제목 제외 | `lib/server/email-receipts.ts` | 그곳의 `forward` |
| 턴 답장 시점 | 답장 작업은 전달 30초 뒤가 기한이며 턴이 실행되는 동안 재시도합니다. 세션 소유자 훅이 턴이 끝나면 이를 앞당기고 분당 스윕이 발송합니다. 12회 시도 후 대기 중인 답장은 억제됩니다 | 훅 자체에서 답장 발송(에이전트 서비스에서 실행되므로 턴을 실패시킬 수 없음) | 설계 6 | `lib/server/email-replies.ts`의 `TURN_REPLY_DELAY_SECONDS`와 `REPLY_ATTEMPTS`; `agent/hooks/session-owner.ts` |
| 답장 텍스트 | 도구 호출로 끝나지 않는 턴의 `message.completed` 텍스트를 이어 붙이고, 이메일로 보낸 예약 링크를 가리키는 두 줄 푸터를 붙이며, 최대 20,000자입니다 | 모든 중간 메시지 스트리밍 | 설계 6 | `lib/server/email-replies.ts`의 `turnReplyText`와 `withFooter` |
| 답장 응답 | 메시지 ID가 있는 `200`은 수락됨; `409`(다른 텍스트로 키 재사용)는 즉시 불확실로 기록; `429`, `5xx`, 시간 초과, 잃어버린 응답은 같은 키로 재시도; 그 밖의 `4xx`는 거부됨 | `429`를 거부로 처리 | `lib/server/agentmail.ts` | 그곳의 `classifyReplyResponse` |
| 게이트 위치 | 두 이메일 작업 모두 수신 확인이나 답장을 읽기 전에, 그리고 워커의 클레임과 모든 전송 호출에서도 메시징 접수를 확인합니다 | 전송에서만 확인 | `lib/server/email-receipts.ts`, `lib/server/email-replies.ts` | 핸들러 |
| 텍스트의 연결 코드 | 비식별화는 호스트와 요청자 모두의 모든 대화 입력에서 `FMAT-` 코드를 제거합니다 | 이메일에서만 비식별화 | `lib/server/redaction.ts` | 그곳의 `LINK_CODE` |
| 지침 | 요청자 지침 한 줄: 이메일 답장에는 카드가 표시되지 않으므로 어시스턴트는 카드를 지목하며 예약 페이지에 있다고 말하되 링크는 절대 쓰지 않습니다 | 별도의 이메일 대상 | `agent/instructions/requester.ts` | 해당 조각 |
| 연결 명령 | `request.email_link.create`와 `request.email_link.unlink`는 예약 페이지의 기존 명령 경로에서 실행되며, `GET /api/requests/{bookingId}/email-link`는 상태만 제공합니다. 저장된 명령 결과는 연결 ID를 담고 코드는 절대 담지 않습니다 | 동작마다 별도의 POST 경로 | 설계 4 | `lib/server/requester-routes.ts`의 `requesterCommands`와 `createEmailLinkStatusHandler` |
| 연결 전 대기 | 다른 스레드가 연결되어 있는 동안에도 대기 중인 코드가 표시되므로 이를 보내면 대화가 옮겨집니다. 코드의 **Cancel**은 `pendingOnly`를 넘기고 연결된 스레드를 유지합니다 | 연결되어 있는 동안 코드 숨김 | 설계 4 | `lib/server/email-links.ts`의 `readEmailLinkStatus`와 `unlinkEmailCommand` |
| 확인되지 않은 연락처 | 코드를 만들면 `invalid_input`으로 답하며, 카드는 먼저 주소를 확인하라고 안내하고 버튼을 표시하지 않습니다 | 새 오류 범주 | 설계 4 | `lib/server/email-links.ts`의 `createEmailLinkCommand`; `apps/web/app/_components/requester/cards.tsx`의 `EmailLinkLine` |
| 카드 배치 | **Continue by email**은 상태 줄 아래의 조용한 한 줄입니다. 대기 중인 코드는 **Open email**, **Copy**, **Check email link**, **Cancel**이 있는 하나의 대화 카드로 열리며, 잃어버린 명령 응답은 같은 재시도 키로 **Retry same linking action**을 보여 줍니다 | 상시 설정 패널 | 설계 4; DESIGN.md 대화 카드 | `EmailLinkLine` |
| 공개 페이지의 이메일 시작 | 제목이 `Meeting with @{handle}`인 `mailto:`가 있는 "Prefer email? Write to {inbox}"는 `AGENTMAIL_INBOX_ID`가 설정된 경우에만 표시됩니다 | 항상 표시 | 설계 2 | `apps/web/app/[handle]/page.tsx` |
| 연결 확인 텍스트 | 요청의 언어로 "This thread is now linked to your request with {host}. Reply here to continue." | 코드를 그대로 되돌림 | `lib/server/email-links.ts` | 그곳의 `CONFIRMATION` |
| 스레드 알림 문구 | `enqueueStatusNotice`는 알림과 바인딩마다 이메일의 템플릿과 매개변수로 스레드 답장 하나를 기록하며 바인딩의 최신 메시지에 답하고, 예약 링크는 발송 때까지 봉인됩니다. 확인 이메일은 Cloudflare 전용으로 남습니다 | 확인 이메일도 스레드로 발송 | 설계 7 | `lib/server/booking-notices.ts`의 `enqueueStatusNotice` |
| 알림의 최신성 | 스레드 알림은 발송 시 이메일과 같은 규칙(`noticeStillCurrent`)으로 확인하며, 바인딩이 더 이상 활성이 아니면 억제됩니다 | 바인딩만 확인 | 설계 7 | `lib/server/email-delivery.ts`의 `noticeStillCurrent`; `createEmailReplyHandler` |
| 바인딩된 스레드의 코드(검토) | 코드는 바인딩되지 않은 스레드만 바인딩합니다. 답장의 `Re:` 제목이나 인용 텍스트가 연결 코드를 반복하는 바인딩된 스레드에서는 아직 대기 중인 코드를 무효화하고 코드를 비식별화한 채 메시지를 전달하며, 바인딩 메시지 자체는 재시도 시 절대 전달되지 않습니다 | 모든 코드를 연결 시도로 취급(연결 후의 모든 답장이 버려짐) | 설계 5 | `lib/server/email-receipts.ts`의 `processReceivedMessage` |
| 저장 상태의 알림 텍스트(검토) | 알림은 발송 중에 렌더링된 텍스트를 저장하지 않으며, 각 발송은 봉인된 매개변수에서 다시 렌더링하여 같은 키에 같은 페이로드를 냅니다 | 렌더링된 텍스트를 고정(쓸 수 있는 예약 링크를 최대 23시간 보관했음) | 설계 6 | `lib/server/email-replies.ts`의 `renderNotice` |
| 실패한 세션과 비식별화(검토) | 세션이 영구 실패한 턴 답장은 대체 문구를 즉시 보내며(훅이 깨움), 턴 텍스트는 발송 전에 비식별화됩니다 | 시도를 모두 기다린 뒤 억제 | 설계 6 | `lib/server/email-replies.ts`의 `turnText`와 `wakeTurnReplies` |
| 소진된 수신 확인과 순서(검토) | 소진된 수신 확인은 무시됨으로 기록되며, 그 메시지가 시작한 스레드는 고정 답장을 한 번 받습니다. 스레드의 처리되지 않은 첫 메시지를 앞지르는 답장은 재시도하고, 재시도할 수 없는 입력 거부는 무시됩니다 | 결과를 비워 둠 | 설계 5 | `lib/server/email-receipts.ts`의 `createEmailReceiptHandler` |
| 자동 응답과 DMARC 정렬(검토) | `Auto-Submitted`, `Precedence: bulk/junk/list/auto_reply`, `X-Autoreply`는 무시됩니다. DMARC 통과는 주어진 경우 `dmarc_domain`이 From 도메인일 때만 인정됩니다 | 답장 루프에 대해 접수 한도에 의존 | 설계 5 | `lib/server/email-receipts.ts`의 `autoSubmitted`; `lib/server/agentmail.ts`의 `senderAuthenticated` |
| 보존 완전성(검토) | 정리는 만료된 대기 코드도 무효화하고, 30일이 지난 최종이 아닌 답장과 모든 상태의 링크를 삭제합니다 | 최종 상태의 행만 | 설계 9; 마이그레이션 `20261023010200_email_review_fixes.sql` | `app.cleanup_email_records` |
| 연결 잠금 순서(검토) | 연결은 카드의 명령과 같이 링크 행보다 요청을 먼저 잠급니다 | 링크 행을 먼저(**Continue by email**이나 **Cancel**과 교착될 수 있음) | `lib/server/email-links.ts` | `bindByCode` |
| 수신기 입력(검토) | 웹훅 본문은 256 KiB 상한을 두고 스트림으로 읽으며, 받은편지함 ID는 대소문자를 구분하지 않고 비교합니다 | `Content-Length` 신뢰 | `lib/server/agentmail-receiver.ts` | `readBody`와 `receiverConfigFromEnvironment` |

### 운영 결정

| 결정 | 선택 | 대안 | 기록된 위치 | 바꾸는 방법 |
|---|---|---|---|---|
| 로컬 스택 | 이 브랜치의 테스트는 별도의 로컬 Supabase 스택(`project_id` `fmat-phase7`, 포트 553xx, `SUPABASE_WORKDIR`과 `TEST_DATABASE_URL`로 선택)에서 실행했습니다. 5단계 세션이 기본 로컬 스택을 공유하므로 이 브랜치의 마이그레이션으로 `db reset`하면 그쪽 실행이 깨지기 때문입니다 | 공유된 기본 스택 리셋 | 이 기록; 인수 기록 | — (로컬 전용) |
| 따른 참조 | `7fa24384`의 eve memory 에이전트 템플릿: `agent/lib/integrations/slack/{channel,identity}.ts`와 그 테스트, `agent/lib/testing/slack.ts`(어떤 턴보다 먼저 애플리케이션 코드에서 신원을 해석, 대체 주체 없이 검증되지 않았거나 자신이 쓴 메시지는 버림, 테스트용 타입이 있는 픽스처). `3c25e62d`의 eve chat 템플릿: `agent/channels/slack.ts`(파일 하나에 기본 내보내기 채널) | — | 풀 리퀘스트 | — |
| 레인 A 테스트 수정 | 수신기의 `environment` 열보다 먼저 작성된 레인 A pgTAP 테스트는 첫 레인 B 커밋에서 수정했습니다 | 레인 A 커밋 수정(기록을 다시 씀) | 레인 B 커밋 메시지 | — |
| 독립 검토 | 별도의 검토 에이전트가 풀 리퀘스트 전에 브랜치를 읽었으며, 그 높은 등급 발견(연결 후 답장 누락)과 확인된 중간 및 낮은 등급 발견은 회귀 테스트와 새 마이그레이션 하나와 함께 하나의 커밋에서 수정했습니다 | 풀 리퀘스트를 먼저 열기 | 이 기록("검토"로 표시된 행); 수정 커밋 | — |
| 5단계 이후 마이그레이션 순서 | 5단계가 먼저 병합되었을 때 7단계 마이그레이션 세 개는 `20261022132708_agent_access.sql` 뒤에 오도록 `20261023010000_email_ingress.sql`, `20261023010100_email_threads.sql`, `20261023010200_email_review_fixes.sql`로 이름을 바꾸었습니다. 내용은 바뀌지 않았고, 브랜치는 이미 푸시된 병합을 담고 있었으므로 리베이스하지 않고 `main`을 병합했습니다 | 5단계의 것과 섞이는 이전 타임스탬프 유지 | 이 기록; 병합 커밋 | — |

### 사용자 대기 항목

다음 단계는 되돌려도 취소할 수 없거나, 제공자 콘솔이 필요하거나, 팀 외부 사람에게 발송되므로 진행하지 않았습니다.

- **AgentMail 받은편지함:** `findmeatime@agentmail.to`는 만들어지지 않았습니다. 계정이 받은편지함 세 개 한도에 있으며, 받은편지함을 비우거나 만드는 것은 되돌릴 수 없습니다. *2026-12-11 갱신([`host-email-cc`](../../openspec/changes/host-email-cc/tasks.md) 작업 1.2): 받은편지함이 존재합니다(2026-10-22 생성, 2026-12-11 소유자가 확인). [공급자 설정](03_provider_setup.md#state-on-2026-12-11)을 참고하십시오.*
- **AgentMail 웹훅:** AgentMail에 등록된 웹훅이 없고, 공유 프로젝트에 등록된 수신기도 없습니다. *2026-12-11 갱신: `message.received` 웹훅이 등록되어 있고 Production이 수신하여 답장합니다. 공유 프로젝트가 가진 수신기 ID는 운영자 권한으로 읽어야 합니다([공급자 설정](03_provider_setup.md#state-on-2026-12-11)).*
- 이 브랜치의 **공유 프로젝트 마이그레이션과 프로덕션 배포.**
- 팀이 통제하는 주소로의 **실제 다중 턴 받은편지함 전달**(7단계 증거). 받은편지함, 웹훅, 배포가 필요합니다.
- D1–D11에 대한 **팀원 검토**, 그다음 변경의 `openspec archive`.

## 8단계 — `operations-and-release`

[제안서](../../openspec/changes/archive/2026-11-24-operations-and-release/proposal.md#decisions)가 D1–D14를 기록합니다. 계획은 D1–D4와 보존 및 삭제 규칙을 이 단계에 배정하고 설계가 나머지를 제기했습니다. 구현 세션은 모든 결정을 기록하고 바꿀 수 있게 유지하라는 사용자의 지시에 따라 2026-10-23에 이를 결정했으며, 아직 팀원 검토를 받은 것은 없습니다.

### 제품 결정

| # | 선택 | 대안 | 기록된 위치 | 바꾸는 방법 |
|---|---|---|---|---|
| D1 | 측정 기간: 팀 외부의 첫 호스트가 릴리스 환경에 합류한 날부터 8주, 매주 보고 | 고정된 달력 분기; 첫 배포부터 측정 | 제안서; 설계 1; PRD 2절 | PRD와 설계 1 |
| D2 | 목표: 예약된 요청당 호스트 행동 중앙값 최대 2; 유효한 요청의 최소 50 %가 예약됨; 제출부터 예약까지 중앙값 최대 24시간, p90 최대 72시간; 코드로 확인한 제약에서 실현 불가능한 제안 0건; 신뢰 사고 0건. 전환율이나 속도 미달은 롤백이 아니라 검토를 엽니다 | 성숙한 일정 관리 제품에서 가져온 목표; 데이터가 생기기 전까지 목표 없음 | 제안서; 설계 1; PRD 2절 | PRD와 설계 1 |
| D3 | 주 단위로 순번을 도는 운영자 한 명이 매일 스냅샷을 읽고, 영업일 이틀 안에 지원에 답하며, 자신의 토큰으로 복구를 실행합니다. 저장소 소유자는 배포, 릴리스 마이그레이션, DNS, 콘솔을 맡습니다. 지원은 `support@findmeatime.com`(2026-11-02에 만든 Cloudflare Email Routing 규칙으로, 순번이 시작될 때까지 저장소 소유자에게 전달) | 공유 개인 받은편지함; GitHub 이슈; 대기 호출 | 제안서; 설계 2; PRD 10절 | 설계 2와 `apps/web/app/privacy/`의 안내문 |
| D4 | `npm run perf:check`: 순차 샘플 20개에 대해 공개 경로별 p50 최대 800 ms, p95 최대 2,000 ms; 승인에서 확정까지 2분 이내, 첫 스트리밍 답장 p95 10초 이내이며 도구가 생기기 전까지는 미측정으로 보고 | 프로덕션에 대한 부하 테스트; 릴리스 전 목표 없음 | 제안서; 설계 3; PRD 10절 | `scripts/perf-check.ts`의 `TARGETS` |
| D5 | 고정된 열 개의 스냅샷 범주, 오래된 것부터, 식별자 최대 20개, 페이로드나 실패 텍스트 없음 | 종류별 분석; 제공자 읽기 | 제안서; 설계 4; `operational-diagnostics` 델타 | `app.operator_diagnostics_snapshot`과 새 마이그레이션 |
| D6 | `DIAGNOSTICS_REJECTIONS=1`일 때 명령 파이프라인에서 거부(`unauthenticated`, `forbidden`; `stale_revision`, `request_closed`)를 세며, 500 ms 한도, 10,000에서 포화하는 시간별 버킷 24개 | 애플리케이션에 없는 데이터베이스 RPC 세기; 메모리 내 카운터 | 제안서; 설계 5; `operational-diagnostics` 델타 | `lib/server/diagnostics.ts`의 `REJECTION_CATEGORIES` |
| D7 | `recover job`은 소진된 작업에만(새 시도 1~10회); `recover booking`은 살아 있는 작업이 없는 발송 중 예약에만 쓰며 조정 작업 하나를 게시합니다. 불확실한 메시지는 절대 재전송하지 않으며, `operator_operations`에 감사됩니다 | 예약의 수동 확정 또는 실패; 불확실한 메시지 재전송 | 제안서; 설계 6; `operational-recovery` 델타 | `lib/server/recovery-operations.ts`와 운영자 함수 |
| D8 | 합성 데이터로 채운 별도의 로컬 데이터베이스에 `pg_dump`와 `pg_restore`로 복원 훈련을 하며, 호스팅된 백업은 새 프로젝트에만 복원합니다 | 공유 프로젝트의 사본으로 훈련 | 제안서; 설계 7; `data-stewardship` 델타 | `scripts/restore-drill.ts` |
| D9 | 종료된 요청은 종료 90일 뒤; 완료된 작업, 명령 결과, 시도 기록은 30일; 소진된 작업과 모델 예약은 90일; 운영자 감사는 1년; pg_cron의 실행 기록은 7일; 매시간 실행 | 요청은 1년; 종료 시 삭제 | 제안서; 설계 8; PRD 8절 | `app.cleanup_retained_records`, `app-cron-history` 작업, 새 마이그레이션 |
| D10 | `delete-host`와 `delete-request`를 통한 요청 시 삭제. 삭제된 호스트는 핸들 이력과 함께 정지된 이름 없는 계정 행을 유지하며 복원할 수 없습니다 | 플래그를 쓰는 소프트 삭제; 핸들 이력 삭제 | 제안서; 설계 9; `data-stewardship` 델타 | `app.operator_delete_host`와 `app.operator_delete_request` |
| D11 | 저장을 끈 OpenAI 직접 사용; API 데이터로 학습하지 않음; 최대 30일의 남용 모니터링 로그; 제로 보존 주장 없음; 런타임 자체의 세션 사본은 정리 대상 밖이라고 공개 | 제로 보존 주장; 게이트웨이 경유 | 제안서; 설계 10; PRD 8절 | 안내문 |
| D12 | 영어와 한국어의 `/privacy`를 `/`, 호스트 페이지, 예약 페이지, **Continue with Google** 카드에서 연결하며 동의 체크박스는 없습니다. 2026-11-02 추가: Google의 Limited Use 문구가 있는 같은 안내문을 `/privacy-policy`에, 두 언어의 `/terms-of-service`를 `/`에서 연결 | 접수의 동의 체크박스; 영어만; `/privacy-policy`에서의 리디렉션; 팀 결정 없이 준거법이나 최소 연령 명시 | 제안서; 설계 11; 페이지 목록 P11 및 P12 | `apps/web/app/privacy/`, `apps/web/app/privacy-policy/`, `apps/web/app/terms-of-service/` |
| D13 | 릴리스: `findmeatime-release` 뒤의 `mriseqztcwmezvtawnbo`; 스테이징: `dev.findmeatime.com`의 `findmeatime-dev` 뒤의 공유 프로젝트; 릴리스 마이그레이션은 수동으로, 환경 승인을 거치는 워크플로를 통해 | 환경 하나 유지; 릴리스용 두 번째 Vercel 프로젝트 | 제안서; 설계 12; 제공자 설정 | `.github/workflows/deploy-release.yml`과 제공자 설정 |
| D14 | 릴리스 출처가 아닌 `APP_ORIGIN`이 설정된 프로덕션 배포는 스테이징이며 메시징이 거부됩니다 | 릴리스 프로젝트의 새 옵트인 변수(설정될 때까지 프로덕션 메일이 중단됨) | 제안서; 설계 12; `messaging-environments` 델타 | `lib/server/messaging.ts`의 `RELEASE_ORIGINS` |

### 구현 결정

| 결정 | 선택 | 대안 | 기록된 위치 | 바꾸는 방법 |
|---|---|---|---|---|
| 스냅샷 형태 | `app.operator_diagnostics_snapshot`의 `jsonb` 객체 하나로, 상수 쿼리 열 개로부터 `app.diagnostics_category`가 만듭니다. 세션은 런타임 세션 ID가 아니라 저장된 해시로 식별합니다 | 범주별 뷰; CLI에서 범주별 쿼리 | `supabase/schemas/app/functions/operator_diagnostics.sql` | 함수와 새 마이그레이션 |
| 버킷 정렬 | 세션 시간대에 의존하지 않는 `date_bin('1 hour', …, '2000-01-01 00:00:00+00')`, 테이블의 검사에도 동일하게 사용 | 세션의 `TimeZone`을 따르는 `date_trunc('hour', …)` | `rejection_observations` 스키마 | 테이블, 함수, 새 마이그레이션 |
| 수집 지점 | `runCommand`의 `commandFailure` 이후, 롤백된 명령 트랜잭션이 카운트를 잃지 않도록 `deps.db`(풀)에서 `deps.env`로 수행하며 테스트의 환경이 결정합니다 | 명령 트랜잭션 안; 경로마다 | `lib/server/commands.ts` | `lib/server/diagnostics.ts`의 `observeRejection` |
| CLI 구성 | 공유 헬퍼는 `lib/server/operator-shared.ts`로 옮겼고, 진단은 `lib/server/diagnostics-admin.ts`에 있으며, `operator.ts`는 첫 단어로 분기합니다 | 계속 커지는 하나의 `operator.ts` | 해당 모듈 | — |
| 출력 | 기본은 읽기 쉬운 줄이며, 환경을 추가한 데이터베이스의 객체는 `--json`입니다. 모두 0인 스냅샷은 건강하다는 증거가 아니라고 출력합니다 | JSON만 | `lib/server/diagnostics-admin.ts` | 그곳의 `printSnapshot`과 `printRejections` |
| 재큐 시도 | 기본 3회, 복구당 최대 10회이며 테이블의 총 한도 100을 넘기지 않습니다 | 시도 카운터 리셋(작업이 얼마나 자주 실패했는지 숨김) | `app.operator_requeue_job` | 함수와 `lib/server/recovery-operations.ts` |
| 조정 작업 | 종류 `booking`, `bookingId` 페이로드, 승인 작업처럼 8회 시도, 감사 행을 가리키는 중복 제거 키, 그리고 알맞은 워커가 가져가도록 `--project`에는 프로듀서 환경 `production`, `--local`에는 `local` | CLI에서 예약 핸들러 호출(운영자 컴퓨터에 호스트의 Calendar 자격 증명이 필요) | `app.operator_reconcile_booking` | 함수와 `lib/server/recovery-operations.ts`의 `producerFor` |
| 복구 감사 | 외래 키 없는 `operator_operations`이며 레인 B의 삭제에도 쓰입니다. 정지 감사는 `operator_actions`에 남습니다 | 모든 운영자 동작에 감사 테이블 하나(2단계의 테이블이 바뀜) | `operator_operations` 스키마 | 테이블과 새 마이그레이션 |
| 확인 | 공유 `confirmChange`는 환경과 동작을 출력하고 입력한 ID를 대소문자 구분 없이 비교합니다 | 명령마다 자체 프롬프트 | `lib/server/operator-shared.ts` | 그곳의 `confirmChange` |
| 훈련 데이터베이스 | 로컬 스택의 컨테이너 안에 있는 데이터베이스 둘을 훈련이 `auth` 스키마를 읽을 수 있는 `supabase_admin`으로 만들고 삭제합니다. 덤프 파일은 컨테이너 안에 두었다가 제거됩니다 | 두 번째 Postgres 컨테이너; 호스트 디스크의 덤프 | `scripts/restore-drill.ts` | 그곳의 `SOURCE`, `RESTORED`, `DUMP` |
| 훈련 비교 | `app`, `auth`, `supabase_migrations`에 대해 테이블별 행 수와 정렬된 순서의 모든 행 텍스트 형태에 대한 MD5, 그리고 마이그레이션 기록과 `pg_constraint.convalidated` | 행 수만 비교 | `scripts/restore-drill.ts` | 그곳의 `tableFingerprints` |
| 요청 삭제 순서 | `app.delete_request_records`는 먼저 요청의 대화(호스트 검토, 요청자의 대화, 공개 페이지 접수의 대화)를 삭제하며 `deleteDraft`처럼 모델 지출을 세션에서 분리하고, 그다음 요청을 삭제하면 외래 키가 나머지에 연쇄됩니다 | 제한적인 외래 키를 cascade로 변경 | `supabase/schemas/app/functions/data_deletion.sql` | 함수와 새 마이그레이션 |
| 호스트 삭제 범위 | `host_handles`, `handle_assignments`, `operator_actions`를 제외하고 `host_accounts`를 가리키는 외래 키가 있는 모든 테이블을 `pg_constraint`에서 읽으며, 호스트의 대화와 명령 결과, `auth.users` 행도 포함합니다. `host_accounts.deleted_at`에는 삭제된 행이 정지되고 이름이 없어야 한다는 검사가 있습니다 | 고정된 테이블 목록(나중의 테이블이 빠져나감) | `app.operator_delete_host`; `host_accounts` 스키마 | 함수와 새 마이그레이션 |
| 예약 쓰기 중 삭제 | `dispatching` 예약이 있는 요청이나 호스트에 대해서는 거부하며 `recover booking`을 안내합니다 | 어쨌든 삭제(예약이 더 이상 없는 일정이 남을 수 있음) | `app.operator_delete_request`, `app.operator_delete_host` | 함수 |
| 보존 한도와 시각 | 실행당 규칙마다 1,000행, 15분 단위 정리와 겹치지 않도록 매시 17분 | 하루에 한 번 무제한 실행 | `supabase/schemas/app/cron/retention.sql` | 일정과 새 마이그레이션 |
| 안내 링크 | 공개 페이지 첫 문장 아래의 한 줄(호스트 페이지와 예약 페이지에 표시), **Continue with Google** 카드 버튼 아래의 "How we use your calendar", 그리고 `/`의 푸터 링크 | 루트 레이아웃의 사이트 전체 푸터(전체 높이 대화 페이지가 숨겨야 함) | `apps/web/app/_components/guest/guest-workspace.tsx`, `apps/web/app/page.tsx` | 해당 파일 |
| 안내 언어 | `?lang=ko`를 쓰는 페이지 하나이며, 주장이 파일 하나 옆에 있도록 텍스트는 페이지 모듈에 둡니다 | 언어별 별도 경로; CMS | `apps/web/app/privacy/page.tsx` | 해당 페이지 |
| 스테이징 판정 | `isStagingOrigin`은 `APP_ORIGIN`의 파싱된 출처를 `RELEASE_ORIGINS`와 정확히 비교하므로, 비슷하게 생긴 호스트나 `http://`는 스테이징이고 읽을 수 없는 값도 그렇습니다. 작업 워커는 `messagingAdmitted`를 통해 이를 상속하며 스테이징에서는 어떤 전달 종류도 가져가지 않습니다 | 부분 문자열 또는 접미사 일치 | `lib/server/messaging.ts` | 그곳의 `RELEASE_ORIGINS`와 `isStagingOrigin` |
| 릴리스 워크플로 보호 | `workflow_dispatch`만, GitHub 환경 `release`, `main`이 아니면 실패하는 단계, 드라이 런 전에 `fmat` 스키마가 있으면 실패하는 단계 | 공유 워크플로처럼 병합 시 푸시 | `.github/workflows/deploy-release.yml` | 워크플로 |
| 호스트 삭제 잠금(검토) | `operator_delete_host`는 발송 중인 예약을 확인하기 전에 호스트의 모든 요청을 잠급니다. 예약 워커가 호스트 행을 건드리지 않고 요청 잠금 아래에서 발송을 커밋하기 때문입니다 | 요청 잠금 없이 확인(그 사이에 커밋되는 발송이 통과함) | 마이그레이션 `20261023070353_operations_review_fixes.sql` | `app.operator_delete_host` |
| 대기 중인 턴 답장(검토) | 대화를 삭제하면 먼저 그 입력을 기다리는 이메일 답장과 iMessage 메시지를 삭제합니다. 더 이상 보낼 수 없고 아웃박스의 턴 입력 검사를 깨뜨리기 때문입니다 | cascade가 `input_id`를 null로 설정하게 둠(삭제와 모든 보존 실행이 중단됨) | `app.delete_discussion_records` | 함수 |
| 보존 보호(검토) | 발송 중인 예약이 있는 종료된 요청은 조정될 때까지 유지하며, 각각 넓게 연쇄되므로 실행당 종료된 요청은 최대 100건만 삭제합니다 | 요청과 행 모두에 하나의 `row_limit` | `app.cleanup_retained_records` | 함수 |
| 예약 재큐(검토) | `recover job`은 `recover booking`처럼 같은 예약의 다른 작업이 살아 있는 동안 예약 작업을 거부합니다 | 한 예약에 대한 두 번의 조정 | `app.operator_requeue_job` | 함수 |
| 훈련 격리(검토) | 훈련 중 로컬 데이터베이스의 변경은 경고입니다. 로컬 스택의 일정이나 개발 서버가 쓸 수 있기 때문입니다 | 훈련 실패 | `scripts/restore-drill.ts` | 그곳의 최종 확인 |
| 훈련 픽스처 | 생성된 호스트, 신원, 핸들, 설정, 다섯 상태의 요청, 예약 링크, 전달, 작업, 명령 결과, 운영자 동작, 거부 버킷의 일반 SQL 파일이며 모두 `example.test` 주소를 쓰고, `supabase test db`가 `supabase/tests/` 아래의 모든 SQL 파일을 실행하므로 `scripts/fixtures/` 아래에 둡니다 | 통합 스위트를 소스에 실행 | `scripts/fixtures/restore-drill.sql` | 픽스처 |

### 운영 결정

| 결정 | 선택 | 대안 | 기록된 위치 | 바꾸는 방법 |
|---|---|---|---|---|
| 릴리스 프로젝트 점검 | 저장소를 연결하지 않고 2026-10-23에 `supabase db query --linked --project-ref mriseqztcwmezvtawnbo`로 읽기 전용 쿼리를 실행했으며, CLI가 프로젝트에 임시 `cli_login_postgres` 로그인 역할을 만들었습니다 | 체크아웃을 프로젝트에 연결 | 설계 12; 제공자 설정 | — |
| 공유 프로젝트 상태 | 2026-10-23의 읽기 전용 쿼리는 6단계의 `20261023024435_imessage_channel.sql`까지의 모든 마이그레이션이 `anelszynxtvxoxqvzgqt`에 적용되어 있음을 확인했습니다(그날 사용자의 요청으로 푸시; 6단계 운영 결정). 다만 `Deploy shared Supabase` 워크플로는 시크릿이 없어 여전히 모든 푸시에서 실패합니다. 이 단계는 마이그레이션 하나를 더 추가하며 아직 적용되지 않았습니다 | 6단계와 7단계의 마이그레이션이 없다고 가정 | 이 기록 | — |
| 독립 검토 | 별도의 검토 에이전트가 풀 리퀘스트 전에 브랜치의 코드를 읽었습니다. 높은 등급 발견(호스트 삭제가 예약 발송과 경합할 수 있음), 두 건의 중간 등급 발견, 세 건의 낮은 등급 발견은 회귀 테스트와 마이그레이션 하나와 함께 하나의 커밋에서 수정했으며, 경합 자체에는 자동화된 테스트가 없습니다 | 풀 리퀘스트를 먼저 열기 | 이 기록("검토"로 표시된 행); 수정 커밋 | — |
| 워크플로 린트 | GitHub 릴리스에서 세션의 임시 디렉터리로 내려받은 `actionlint` 1.7.7이 두 배포 워크플로를 확인했으며, 저장소나 CI에는 추가하지 않습니다 | 이 변경에서 CI에 추가 | 이 기록 | — |
| 루트 도메인 | 반복하지 않음: `findmeatime.com`과 `release.findmeatime.com`은 2026-10-19부터 `findmeatime-release`에 있었으며, 2026-10-23에 읽기 전용으로 확인했습니다 | 도메인 다시 연결 | 설계 12; 인수 기록 | — |

### 사용자 대기 항목

다음 단계는 되돌려도 취소할 수 없거나, 제공자 콘솔이 필요하거나, 공유 또는 릴리스 환경을 바꾸므로 진행하지 않았습니다. 릴리스에 필요한 순서대로의 릴리스 체크리스트이며, 각 단계는 무엇에 의존하는지 명시합니다.

1. D1–D14와 풀 리퀘스트에 대한 **팀원 검토**, 그다음 일반 병합(관리자 우회 없음).
2. `Deploy shared Supabase`용 **저장소 시크릿과 변수**: 시크릿 `SUPABASE_ACCESS_TOKEN`, `SUPABASE_DB_PASSWORD`, `WORKER_URL`, `WORKER_SECRET`, `GOOGLE_CLIENT_SECRET`과 변수 `SUPABASE_AUTH_SITE_URL`, `SUPABASE_AUTH_ADDITIONAL_REDIRECT_URLS`, `GOOGLE_CLIENT_ID`. 이를 설정하기 전까지 워크플로는 `main`에 대한 모든 푸시에서 실패합니다.
3. **공유 프로젝트의 이 단계 마이그레이션**(`20261023062139_operational_diagnostics.sql`, `20261023063140_operator_recovery.sql`, `20261023063957_data_stewardship.sql`, `20261023070353_operations_review_fixes.sql`): 2단계가 끝나면 워크플로를 통해, 또는 사용자의 승인을 받아 `supabase db push --linked --dry-run` 후 직접. 이전 마이그레이션은 모두 이미 적용되어 있습니다.
4. `findmeatime-release`에 **`main`의 프로덕션 배포**(깨끗한 체크아웃에서 `vercel deploy --prod`)로, `/privacy`를 포함해 6, 7, 8단계가 반영됩니다. 그다음 두 출처에 대해 `npm run perf:check`와 `npm run admin -- diagnostics snapshot --operator <name> --project anelszynxtvxoxqvzgqt`를 실행합니다.
5. 팀이 거부 횟수를 원한다면 Vercel Production에 **`DIAGNOSTICS_REJECTIONS=1`**.
6. Cloudflare Email Routing 규칙으로 **지원 별칭** `support@findmeatime.com`. `/privacy`가 이미 이를 명시합니다. 2026-11-02에 완료: `support` 규칙은 순번이 시작될 때까지 저장소 소유자의 확인된 주소로, 그 후에는 순번인 운영자에게 전달합니다.
7. **Google**: OAuth 앱을 **In production**으로 옮기고 홈페이지 `https://findmeatime.com`, 개인정보 처리방침 `https://findmeatime.com/privacy-policy`(`/privacy` 안내문), 서비스 약관 `https://findmeatime.com/terms-of-service`로 Calendar 범위의 검증을 제출합니다(4단계 필요). 코드가 요청하는 범위만 정확히 선언합니다. 호스트용 `calendar.calendarlist.readonly`와 `calendar.events`, 요청자용 `calendar.events.readonly`, 그리고 `openid`, `email`, `profile`입니다. 프로토타입에서 남은 다른 범위는, 보안 평가가 필요한 제한된 범위인 Gmail의 것을 포함해 모두 제거합니다.
8. 프로덕션이 사용하는 프로젝트에서 `no-reply@findmeatime.com`으로 보내는 해당 Supabase Auth 알림용 **Cloudflare 사용자 지정 SMTP**.
9. **릴리스 프로젝트 비우기** `mriseqztcwmezvtawnbo`: 반복 1 프로토타입의 `fmat` 스키마, 그 17개의 `pg_cron` 작업, 5개의 Vault 시크릿, 2명의 Auth 사용자, 143개의 마이그레이션 기록, 그리고 CLI의 `cli_login_postgres` 역할. 파괴적이며, `fmat` 스키마가 없어질 때까지 워크플로는 이 프로젝트를 거부합니다.
10. 필수 검토자와 릴리스 프로젝트의 시크릿 및 변수가 있는 **GitHub 환경 `release`**(새 `WORKER_SECRET`과 함께 2단계와 같음). Google OAuth 클라이언트에 `https://mriseqztcwmezvtawnbo.supabase.co/auth/v1/callback`을 추가하고, `main`에서 `Deploy release Supabase`를 실행합니다.
11. **프로덕션을 릴리스 프로젝트로 전환**: `findmeatime-release` Production의 `DATABASE_URL`, `SUPABASE_URL`, 키를 그쪽으로 지정하고 새 `TOKEN_ENCRYPTION_KEY`, `EVE_INTERNAL_SIGNING_KEY`, `AGENT_TOKEN_SIGNING_KEY`를 설정해 다시 배포하며, 실제 데이터가 생기면 [제공자 설정](03_provider_setup.md#backup-restoration)이 설명하는 대로 호스팅된 백업을 새 프로젝트에 복원합니다. 공유 프로젝트의 데이터는 옮겨지지 않습니다.
12. **스테이징**: `findmeatime-dev`에 공유 프로젝트의 값과 `APP_ORIGIN=https://dev.findmeatime.com`, 자체 키를 주고 배포하며, 공유 워크플로의 `WORKER_URL`과 Auth 사이트 URL을 `dev.findmeatime.com`으로 옮깁니다.
13. **Photon**: 회선을 프로비저닝하고, `https://findmeatime.com/photon/webhook`에 웹훅을 등록하며, 프로덕션에 `PHOTON_*` 변수를 설정합니다(6단계).
14. **AgentMail**: `findmeatime@agentmail.to`(2026-10-22부터 존재하며 2026-12-11에 확인됨; [공급자 설정](03_provider_setup.md#state-on-2026-12-11) 참고), 그 웹훅, `AGENTMAIL_*` 변수, `npm run admin -- email-receiver register … --project <release ref>`를 만듭니다(7단계).
15. `findmeatime-release`의 **오래된 프로토타입 변수 제거**.
16. **프로덕션 인수**: [개인 에이전트 클라이언트](09_agent_clients.md)의 이름이 있는 클라이언트 확인, 통제된 iPhone 실행, 실제 받은편지함 전달, 게스트의 받은편지함 확인, 로그인된 설정을 [릴리스 요약](07_acceptance_record.md#release-summary)에 기록한 뒤 `openspec archive operations-and-release`.
## 9단계 — `host-whatsapp-channel`

[제안서](../../openspec/changes/archive/2026-11-24-host-whatsapp-channel/proposal.md#decisions)가 D1–D13을 기록합니다. 팀은 2026-11-02에 WhatsApp Business를 프로덕션 Photon 프로젝트에 연결한 뒤 앞으로 Android 호스트를 WhatsApp으로 지원하기로 결정했습니다. 변경을 작성한 세션은 그 결정에 따라 같은 날 D1–D13을 결정했습니다. 이는 팀원 검토를 기다리는 제안이며 아직 이를 구현한 코드는 없습니다. 추적 이슈: #66.

**이전 경위.** 2026-11-02에 이슈 #62와 PR #63은 iMessage 수신기가 플랫폼이 iMessage가 아닌 모든 이벤트를 버리게 했습니다. 이 변경이 구현되기 전까지 회선으로 오는 WhatsApp 메시지는 확인 응답만 하고 무시됩니다.

### 제품 결정

| # | 선택 | 대안 | 기록된 위치 | 바꾸는 방법 |
|---|---|---|---|---|
| — | (팀, 2026-11-02.) 옵트인 WhatsApp 채널로 Android 호스트를 지원합니다. 호스트의 채널만 다루며, 요청자는 웹과 이메일을 유지합니다. SMS, RCS, KakaoTalk, 개인 WhatsApp, WhatsApp 그룹, 요청자 메시징은 범위 밖입니다 | Android 보류 유지(2026-10-07 결정); Photon을 통한 SMS 또는 RCS; 한국 호스트를 위한 KakaoTalk | PRD 1, 3, 6, 9, 10절 | PRD 먼저, 그다음 제안서. WhatsApp을 통한 요청자 메시징은 2026-11-04에 [`guest-whatsapp-link`](#guest-whatsapp-link)로 들어왔습니다. SMS는 2026-11-26에 다시 들어왔습니다([SMS 채널 범위](#sms-채널-범위)) |
| D5 | iMessage와 WhatsApp을 통틀어 호스트당 활성 메시징 바인딩 하나. 다른 채널을 확인하면 카드의 알림 뒤에 이전 것을 대체합니다 | 두 채널 동시(요약이 두 배가 되고 두 대화가 한 결정을 두고 경합함) | 제안서; 설계 5; PRD FR-37 | PRD의 FR-37 먼저, 그다음 `imessage_bindings_active_host_key`와 `confirmImessageLinkCommand` |
| D7 | Android는 WhatsApp만 받습니다. iPhone, iPad, Mac은 **Use WhatsApp instead**가 있는 iMessage를 받습니다. 그 밖의 컴퓨터는 호스트가 어떤 앱을 쓰는지 묻습니다 | 모든 호스트에게 묻기; 둘을 나란히 제공(한 번에 두 가지, 설계 원칙에 어긋남) | 제안서; 설계 6 | `lib/contracts/messaging-channel.ts` |
| D9 | 창 밖에서는 `en_US` 유틸리티 템플릿 세 개를 씁니다. 유일한 매개변수는 요청 참조이며 요청자 이름, 시간, 장소는 없습니다. 호스트당 12시간에 최대 하나, 회선당 하루 최대 50개입니다 | 모든 세부 정보가 있는 요약별 템플릿(비공개 텍스트가 Meta의 검토와 알림을 거침); 일반 템플릿 하나; 알림 전혀 없음(조용한 유실) | 제안서; 설계 8 | 설계 8, 그다음 `lib/server/whatsapp.ts`와 WhatsApp Manager의 템플릿 이름 |
| D12 | 호스트 본인의 메시지와 카드의 문장이 있는 **Confirm and link**가 옵트인입니다. `stop`은 연결을 해제합니다 | 별도의 옵트인 체크박스 | 제안서; 설계 8 | 설계 8과 카드의 문구 |

### 구현 결정

| # | 선택 | 대안 | 기록된 위치 | 바꾸는 방법 |
|---|---|---|---|---|
| D1 | 클라우드 모드의 Spectrum `whatsapp_business` 제공자(`@spectrum-ts/whatsapp-business` 12.14.0, MIT)로, 기존 `PHOTON_PROJECT_ID`와 `PHOTON_PROJECT_SECRET`을 쓰며 `PHOTON_WHATSAPP_NUMBER`에 WhatsApp 회선 하나를 둡니다 | 우리 환경에 Meta 토큰을 두는 직접 모드; 네이티브 eve 채널(없으며 iMessage D1의 이유가 적용됨) | 제안서; 설계 1; 제공자 설정 | `lib/server/photon.ts` |
| D2 | 웹훅 하나와 서명 확인 하나, 그다음 플랫폼별 라우팅. `inboundMessage`는 iMessage 전용으로 두고, `inboundWhatsAppMessage`는 모든 플랫폼 필드가 `whatsappbusiness`로 정규화될 것을 요구합니다 | iMessage 확인 확대; WhatsApp용 두 번째 웹훅(Photon은 등록된 웹훅 모두에 모든 플랫폼을 보냄) | 제안서; 설계 2 | `receivePhotonWebhook`과 `inboundWhatsAppMessage` |
| D3 | 발신자는 `message.sender.id`이며 `+` 없는 숫자(8~15자리, 앞자리 0 없음)입니다. 스페이스 ID는 이와 같아야 하고 `space.type`은 없거나 `dm`이어야 합니다. 해시는 iMessage와 별개의 네임스페이스인 `whatsapp:<digits>`입니다 | iMessage 해시 재사용(한 번호의 iMessage 바인딩이 그 WhatsApp 메시지와 일치하게 됨); `+` 형태를 별개의 발신자로 인정 | 제안서; 설계 3 | `normalizeWhatsAppSender` |
| D4 | 네 개의 `imessage_*` 테이블에 `channel` 열을 추가합니다. 이름은 유지하고 이름 변경은 미룹니다 | 네 개의 `whatsapp_*` 테이블; 지금 pg-delta로 이름 변경(프로덕션 테이블의 삭제와 생성) | 제안서; 설계 4 | `supabase/schemas/app/tables/imessage_*.sql` |
| D6 | 채널을 기록한 `FMAT-` 코드; `https://wa.me/<digits>?text=<message>`. 다른 채널의 코드는 시도를 무효화하며, 서비스가 보내는 대체 코드는 제공하지 않습니다 | WhatsApp 전용 코드 계열; `api.whatsapp.com/send` 링크; 인증 템플릿을 통한 대체 수단 | 제안서; 설계 6 | `imessage.link.create`; `whatsAppLinkFor` |
| D8 | 호스트의 마지막 메시지가 발송 시점에 최대 23시간 50분 이내일 때만 자유 형식 텍스트를 보냅니다. 그렇지 않거나 Meta 오류 131047이면 행은 `window_closed`로 최종이 되며 `/app`에 표시됩니다 | 보내고 Meta가 거부하게 두기; 호스트가 다시 쓸 때까지 메시지 보류 | 제안서; 설계 7 | `createImessageSendHandler`의 창 확인 |
| D10 | Meta 오류 매핑: 131047은 `window_closed`; 131026은 거부; 132xxx는 `template_unavailable`; 130429와 131056은 unavailable로 재시도. 불확실한 발송은 절대 재전송하지 않습니다 | 모든 오류 재시도 | 제안서; 설계 9 | `lib/server/whatsapp.ts`의 오류 맵 |
| D11 | 명령, 참조, 전달(`[WhatsApp] …`), 요약, 설정, 접수, 순서, 보존은 6단계와 같습니다. WhatsApp에는 **Add to contacts**가 없습니다 | WhatsApp 전용 명령 집합; 결정용 대화형 버튼 | 제안서; 설계 10 | 6단계 모듈, 채널별 |
| D13 | 식별된 프로덕션 배포에서만 메시징; stand-in이 WhatsApp 발송, 템플릿, 131047에 답합니다 | — | 제안서; 설계 10 | `lib/server/messaging.ts`; stand-in |
| D14 | (팀, 2026-11-04, 이슈 #88.) 호스트 본인의 말로 하는 승인이 iMessage처럼 WhatsApp에서도 작동합니다(6단계 D23) | WhatsApp에서는 정확한 명령만 | 제안서; `host-whatsapp-channel` 델타 | 6단계 D23 |
| D15–D17 | (사용자, 2026-11-04.) `@photon-ai/whatsapp-business`의 `markRead(messageId, { typingIndicator })` 호출 하나로 입력 중 표시와 함께 WhatsApp 읽음 표시; 감사 인사에는 ❤️ 반응; 창 안의 결정 요약에는 우리가 정하고 제목에서 읽지 않는 ID(`a:<ref>-<version>` …)를 가진 최대 세 개의 답장 버튼이며, 웹훅에 ID가 없으면 `WHATSAPP_BUTTONS`로 꺼집니다 | Spectrum의 `typing` 콘텐츠(WhatsApp에서는 아무 동작도 하지 않음); Spectrum의 `poll` 버튼(메모리에 있는 `opt_N` ID); 템플릿 안의 버튼(새로운 Meta 검토) | 제안서; 설계 11 | 설계 11 |
| 템플릿과 대체 수단 제약 (2.1) | 스키마는 강제할 수 있는 채널 규칙을 강제합니다. 대체 수단 시도는 iMessage 전용이고, `template` 아웃박스 행은 WhatsApp이며 템플릿 이름을 가지며, 템플릿 행만 이름을 가집니다. 기존 행의 기본값은 `imessage`입니다 | 애플리케이션 코드에 맡기기 | `supabase/schemas/app/tables/imessage_{links,outbox}.sql`; `supabase/tests/whatsapp_channel.test.sql` | 해당 파일, 그다음 새 마이그레이션 |
| 수신기의 WhatsApp 그룹 (2.2) | 대화가 그룹이거나 발신자와 같지 않은 WhatsApp 이벤트는 수신기가 수신 확인 없이 버리는 반면, iMessage 그룹 메시지는 그곳에 올라온 코드가 시도를 무효화하도록 저장합니다. WhatsApp 제공자는 일대일 대화만 지원하므로 그런 이벤트에는 답장할 대화가 없습니다 | iMessage처럼 그룹 수신 확인으로 저장 | `lib/server/whatsapp.ts`의 `inboundWhatsAppMessage` | 그 함수와 설계 3 |
| 채널이 답하기 전의 저장 (2.2) | 작업 2.2부터 수신기는 WhatsApp 수신 확인을 저장하며, 채널이 완성되기 전까지 수신 확인 작업은 이를 `ignored`로 기록하므로 WhatsApp 메시지가 iMessage 경로에 도달하는 일은 없습니다 | 채널이 있기 전에 라우팅; 끝날 때까지 아무것도 저장하지 않음 | `createImessageReceiptHandler` | WhatsApp 수신 확인을 처리하는 커밋에서 제거 |
| Meta 오류 코드 (2.3) | `whatsAppSendFailure`는 오류, 그 원인, 메시지, 세부 정보, 컨텍스트에서 Meta 코드(`130xxx`–`132xxx`)를 읽고, 그렇지 않으면 SDK 오류 클래스로 대체합니다. `RateLimitError`는 unavailable, `AuthenticationError`는 rejected, 그 밖은 uncertain입니다 | 제공자 패키지가 문서화하지 않은 한 필드를 신뢰; 모든 SDK 오류를 unavailable로 처리(이미 나간 메시지를 재전송할 수 있음) | `lib/server/whatsapp.ts` | 조인에서 Photon이 코드를 어디에 두는지 확인한 뒤 그 함수 |
| Meta가 나중에 보고하는 거부 (2.3) | Cloud API는 발송을 수락하고 나중에 상태 이벤트로 131047을 보고할 수 있으며 Photon은 이를 웹훅으로 전달하지 않으므로 그런 행은 `accepted`로 남습니다. 창이 닫힌 텍스트가 발송되지 않게 하는 것은 이 매핑이 아니라 발송 시점의 창 확인(D8)입니다 | 웹훅 설계 밖에서 SDK 스트림으로 상태 이벤트 구독 | 설계 9; 이 기록 | Photon이 상태 이벤트를 전달하기 시작하면 설계 9 |
| 제공자 패키지 (2.3) | `@spectrum-ts/whatsapp-business` 12.14.0을 정확히 고정하며 다른 Spectrum 패키지와 같은 TypeScript `overrides` 항목을 두고 `lib/server/photon.ts`에서만 동적 import로 불러오며, 발송마다 WhatsApp 제공자만 있고 `telemetry: false`인 Spectrum 인스턴스를 씁니다. `npm audit`는 iMessage 패키지와 같은 `@photon-ai/otel` 권고를 통해 중간 등급으로 보고합니다 | 두 제공자가 하나의 인스턴스 공유 | `package.json`; `lib/server/photon.ts` | `sendWhatsApp` |
| 카드 계약 (3.1) | `GET /api/host/imessage`와 `/api/imessage/start`의 모든 상태는 `channels`(iMessage 회선과 WhatsApp 번호, 구성되지 않은 곳은 `null`)를 명시하며, 시도나 바인딩은 자신의 `channel`을 명시합니다. `lineNumber`는 그 채널의 번호입니다. `received`에는 설계 5의 알림을 위해 바인딩 확인이 끝낼 다른 채널인 `replaces`가 추가됩니다. 카드는 두 채널 모두 구성되지 않은 경우에만 사용할 수 없습니다 | WhatsApp용 두 번째 엔드포인트와 카드 | `lib/contracts/imessage.ts`; `readImessageStatus` | 해당 파일, 그리고 이를 읽는 카드 |
| 대체된 바인딩의 대기열 (3.1) | 발신자를 확인하면 어느 채널이든 호스트의 이전 바인딩을 끝내고, 연결 해제가 `unlinked`로 하듯 아직 기다리거나 대기열에 있던 것을 발송 작업에 맡기지 않고 즉시 범주 `replaced`의 `suppressed`로 표시합니다 | 발송 시점에만 억제 | `lib/server/imessage-links.ts`의 `bind`와 `suppressQueued` | `suppressQueued` |
| 채널별 거부 한도 (3.1) | 발신자당 하루 한 번의 거부와 회선당 하루 200건은 각 채널이 자신의 회선을 가지므로 채널별로 셉니다 | 두 회선에 걸친 하나의 카운트 | `refusalSentRecently` | 그 함수 |
| 연결 시 창 시작 (4.1) | 새 바인딩의 `last_inbound_at`은 연결 메시지의 도착 시각이므로, 연결된 메시지와 환영 메시지는 그 메시지가 연 창 안에 듭니다 | 호스트가 다시 쓸 때까지 비워 둠(환영 메시지에서 창이 닫힘) | `lib/server/imessage-links.ts`의 `bind` | 그 삽입 |
| 바인딩 없는 답장 (4.1) | 바인딩 없이 기록된 WhatsApp 답장(연결 답장 또는 연결되지 않은 발신자의 답장)은 그것이 답하는 메시지를 처리할 때 기록되므로 23시간 50분 이내에 기록되었으면 창 안으로 셉니다 | 그것이 답하는 수신 확인 조회 | `createImessageSendHandler` | 그 select의 `fresh` 열 |
| 템플릿 한도 (4.1) | 호스트별 12시간 확인은 발송 여부와 관계없이 모든 템플릿 행을 세고, 회선별 카운트는 지난 24시간의 모든 템플릿을 다루며, 둘 다 하나의 어드바이저리 잠금 아래에서 읽으므로 동시에 닫히는 두 요약은 템플릿 하나를 대기열에 넣습니다 | 수락된 템플릿만 세기 | `lib/server/imessage-outbox.ts`의 `queueTemplate` | `TEMPLATE_HOST_HOURS`, `TEMPLATE_DAILY_LIMIT` |
| 요청 참조 (4.1) | 아웃박스는 명령을 가져오지 않고 `lib/server/request-ref.ts`의 `requestRef`로 템플릿에서 요청을 지칭합니다(이 변경이 열려 있는 동안 PR #75가 `main`에서 그곳으로 옮겼으며, 이 변경은 잠시 자체 사본을 두었음) | 요약을 기록할 때 참조를 계산 | `lib/server/request-ref.ts` | — |
| 두 채널의 `stop` (4.2) | `stop`과 `unlink`는 WhatsApp처럼 iMessage에서도 정확한 명령이므로 파서는 하나로 유지됩니다. 이는 수신 확인의 트랜잭션 안에서 바인딩을 끝내고, 그 바인딩 앞으로 대기열에 있던 것을 억제하며, 바인딩에 묶이지 않은 확인 하나를 대기열에 넣어 여전히 발송됩니다 | WhatsApp 전용 명령; "stop"을 어시스턴트에 전달 | `lib/server/imessage-commands.ts`의 `executeCommand` | `parseCommand`와 그 케이스 |
| 지침 (4.2) | 호스트 채널 조각은 두 접두사를 모두 다루며 WhatsApp에 규칙 하나를 추가합니다. 창이 닫힐 수 있으므로 호스트에게 나중에 쓰겠다고 절대 약속하지 않습니다 | WhatsApp용 두 번째 지침 파일 | `agent/instructions/host-imessage.ts` | 그 파일 |
| 상태의 전달 사유 (4.2) | 바인딩에 보낸 최신 메시지가 창이나 Meta에 의해 중단되었을 때 연결된 카드의 `delivery`가 `reason`(`window_closed`, `template_unavailable`)을 명시하며, 억제된 행을 실패한 전달로 셉니다 | 실패로만 표시 | `readImessageStatus`; `ImessageDelivery` | 해당 함수, 그리고 카드 |
| 되돌아가기 (3.2) | Android 외의 어떤 기기에서든 iPhone의 iMessage 화면이 **Use WhatsApp instead**를 제공하듯 WhatsApp 화면은 **Use iMessage instead**를 제공합니다. 전환은 "none" 상태와 코드가 대기 중일 때 표시되며, 전환하면 새 코드를 만들고 대기 중이던 코드를 무효화합니다 | 한 방향 전환 | `lib/contracts/messaging-channel.ts`의 `otherChannel`; 카드와 연결 단계 | `otherChannel` |
| 랜딩의 시작 (3.2) | `/?flow=whatsapp`만이 기기 규칙을 적용하지 않는 랜딩에서 WhatsApp을 고릅니다. 이 브라우저에 이미 있는 시도는 자신의 채널을 유지하며, 작은 글씨는 "By sending, you agree to get WhatsApp messages from Thyme about your meetings. Reply STOP to stop anytime."입니다 | 랜딩에 기기 규칙 적용(설계 10의 열린 질문) | `apps/web/app/_components/ink/imessage-start.tsx`, `copy.ts` | 해당 파일 |
| 화면 문구 (3.2) | 앱 질문은 "Which app do you use on your phone?"("휴대폰에서 어떤 앱을 쓰나요?"), 전환은 "Use {app} instead"("대신 {app} 쓰기"), 대체 줄은 "This replaces your {app} link."("기존 {app} 연결을 대신해요."), 컴퓨터의 WhatsApp 패널은 "Open WhatsApp here"(WhatsApp Web 또는 데스크톱 앱)를 제공하며, 카드의 사용 불가 오류는 채널 중립이고, `/app` 메뉴 항목은 "iMessage"로 유지됩니다 | 다른 문구 | `apps/web/app/_components/ink/copy.ts`; `imessage-card.tsx` | 해당 파일 |
| 전달 알림 (3.2) | 연결된 카드는 `window_closed`에는 "Not sent on WhatsApp: you haven't written for a day. Send Thyme any message to pick up here, or check your requests below."를, `template_unavailable`에는 "A WhatsApp notice couldn't be sent. Your requests are all here in Find Me a Time."를 보여 주며, 다른 실패는 자신의 문구를 유지하고 채널 이름을 명시합니다 | 일반 실패 문구 하나 | `imessage-card.tsx`의 `deliveryNotice` | 그 함수 |
| WhatsApp 색상 (3.2) | 잉크 화면은 iMessage 파랑 옆에 WhatsApp을 글리프와 초록 말풍선(`#008069`)으로 표시합니다 | Thyme 색상만 | `apps/web/app/_components/ink/ink.css`, `icons.tsx` | 해당 파일 |
| iMessage e2e 사용자 에이전트 (3.2) | iMessage 브라우저 시나리오는 Mac 사용자 에이전트로 실행합니다. WhatsApp이 구성되면 Playwright의 기본 Windows 에이전트가 먼저 앱 질문을 받기 때문입니다 | 해당 스위트에서 WhatsApp 번호 해제 | `tests/e2e/imessage-link.test.ts` | 그 파일 |
| 게스트 시도는 iMessage 유지 (병합) | PR #75(게스트 iMessage) 병합 후, 요청의 시도(게스트의 것)는 요청자 WhatsApp 메시징이 범위 밖이므로 제약에 따라 iMessage여야 하며, WhatsApp 해시는 자신의 네임스페이스를 가지므로 게스트 바인딩은 WhatsApp 발신자와 절대 일치하지 않습니다 | 애플리케이션 코드에 맡기기 | `supabase/schemas/app/tables/imessage_links.sql`의 `imessage_links_request_channel` | 요청자 WhatsApp을 추가하는 변경과 함께 그 제약. 2026-11-04에 게스트의 시도에 `whatsapp`을 허용하는 [`guest-whatsapp-link`](#guest-whatsapp-link) D1이 대체했습니다 |

### 운영 결정

| 결정 | 선택 | 대안 | 기록된 위치 | 바꾸는 방법 |
|---|---|---|---|---|
| 회선 없는 출처 | 설계는 2026-11-02에 npm tarball의 `@spectrum-ts/whatsapp-business` 12.14.0과 Photon의 문서를 읽었습니다. WhatsApp 메시지는 보내거나 받지 않았으므로 플랫폼 철자와 발신자 형식은 조인에서만 확인됩니다 | 테스트 메시지 발송(사용자에게 막혀 있음) | 설계 맥락 | — |
| 계획만 | 이 풀 리퀘스트는 문서와 OpenSpec 변경만 바꾸며 코드, 스키마, 구성은 없습니다 | 레인 A를 즉시 구현 | 계획 9단계 | — |
| Supabase CLI | 마이그레이션은 AGENTS.md가 명시한 2.119.0이 아니라 이 컴퓨터에 설치된 버전인 Supabase CLI 2.122.0으로 생성하고 체인을 다시 만들었습니다. 생성된 SQL은 열과 제약만 추가하며 재구성된 스택에서 `supabase test db`가 통과합니다 | 마이그레이션 하나를 위해 CLI 다운그레이드 | 이 기록 | 팀이 고정된 버전으로 생성하기를 원하면 2.119.0으로 다시 생성 |
| 한국어 미러 불일치 | 네 개의 미러(`03_provider_setup`, `04_page_list`, `05_host_onboarding_flow`, `08_decision_log`)는 이 변경 이전에 이미 영어 원본과 몇 줄 어긋나 있었습니다. WhatsApp 줄은 내용에 따라 배치했으며 이전의 차이는 별도의 작업으로 남깁니다 | 여기서 이전의 차이 수정 | 이 기록 | 해당 파일에 대한 미러 작업 |
| `main`과 병합 | `fdd09ac6`의 `origin/main`(PR #75, 게스트 예약)을 일반 병합으로 이 브랜치에 병합했습니다. iMessage 테이블, 아웃박스, 링크, 명령의 충돌은 양쪽을 모두 유지했고, 마이그레이션은 병합된 체인에 맞춰 `main`의 모든 마이그레이션보다 늦은 `20261103150235_whatsapp_channel.sql`로 다시 생성했으므로 단순한 `supabase db push`로 적용됩니다. 병합된 체인에서 `supabase db reset --local`과 `supabase test db`가 통과합니다 | 리베이스(작업 규칙이 배제함) | 이 기록 | — |
| WhatsApp 번호와 등급 | 사용자는 2026-11-04에 WhatsApp Business 번호가 +1 711-454-9153(`PHOTON_WHATSAPP_NUMBER=17114549153`)이며 메시징 한도가 24시간당 고객 250명이라고 알렸습니다. `PHOTON_WHATSAPP_TEMPLATE_DAILY_LIMIT`은 템플릿이 비즈니스가 먼저 보내는 유일한 메시지이므로 그 한도보다 낮은 기본값 50을 유지합니다 | 템플릿 한도를 등급까지 올림 | 제공자 설정, WhatsApp Business | Vercel Production의 `PHOTON_WHATSAPP_TEMPLATE_DAILY_LIMIT` |
| 템플릿 문구 (2026-11-04) | 각 템플릿 본문은 WhatsApp Manager가 변수가 반복되는 본문을 제출받지 않으므로 참조를 한 번만("Reply request {{1}} …") 명시합니다. 매개변수 하나를 보내므로 코드는 그대로입니다 | 같은 값의 매개변수 둘(발송 코드가 바뀜) | 설계 8 | 설계 8과 WhatsApp Manager, 매개변수가 바뀌면 `lib/server/imessage-outbox.ts`의 `contentOf` |
| 두 번째 WhatsApp 회선 제거 (2026-11-04) | 사용자가 Photon 프로젝트에 연결해 두었던 +1 555-701-1140은 설계 1이 요구하듯 제공자가 발송할 회선을 하나만 갖도록 사용자의 요청에 따라 `photon spectrum lines rm`으로 제거했습니다 | 둘 다 유지(답장이 다른 번호에서 나갈 수 있음) | 설계 1 | — |

### 사용자 대기 항목

다음 단계는 제공자 콘솔을 바꾸거나, 사람에게 메시지를 보내거나, 공유 또는 릴리스 환경을 바꾸므로 진행하지 않았습니다.

- **Meta WhatsApp Manager**: 설계 8의 템플릿 세 개를 사용자의 요청에 따라 2026-11-04에 샘플 `K7Q2MX`와 함께 영어(US) 유틸리티로 제출했으며 **검토 중**입니다. Meta는 `{{1}}`을 반복하는 본문을 거부했으므로 각 본문은 이를 한 번만 씁니다(설계 8). 번호에는 여전히 표시 이름 **Astia**가 보입니다. Meta는 2026-11-03 16:21 UTC에 "Find Me a Time"을 승인했지만 적용하려면 번호를 다시 등록해야 하며 이는 사용자가 Photon에 요청했고, 비즈니스 인증도 열려 있습니다.
- 조인에서의 이벤트 하나 캡처와 Android 인수 실행을 포함한 **WhatsApp 메시지 발송.**
- AC-31에 템플릿이 필요한 **Android 프로덕션 확인**(AC-29~AC-31).
- **2026-11-04에 사용자의 요청으로 완료:** `Deploy shared Supabase` 워크플로가 병합 시(`44c71257`, 성공) `20261103150235_whatsapp_channel.sql`을 `anelszynxtvxoxqvzgqt`에 적용했고, `PHOTON_WHATSAPP_NUMBER=17114549153`을 `findmeatime-release` Production에 추가했으며, `44c71257`의 `main`을 깨끗한 분리 체크아웃에서 `vercel deploy --prod`로 배포하고 `https://findmeatime.com`에 별칭을 걸었습니다. 이후 읽기 전용 확인: `/`와 `/?flow=whatsapp`는 200으로 답하고, `GET /api/imessage/start`는 두 채널을 명시하며(`"whatsapp":"17114549153"`), 서명되지 않은 `POST /photon/webhook`은 거부됩니다. Photon 프로젝트는 읽기만 했으며(`photon projects ls`: `imessage, whatsapp_business`) 그 안의 어떤 것도 바꾸지 않았습니다.
- **병합**: PR #79는 사용자의 요청에 따라 팀원 승인 없이 관리자 우회로 스쿼시 병합했습니다.
- D1–D13과 설계의 열린 질문에 대한 **팀원 검토**.

## 10단계 — `host-telegram-channel`

> 나중에 제거됨: Telegram 채널은 2026-12-04에 폐기되었습니다([`remove-telegram-channel`](../../openspec/changes/archive/2026-12-08-remove-telegram-channel/proposal.md), #653; [Telegram 채널 폐기](#telegram-channel-dropped) 참조). 이 절은 당시에 내린 결정을 기록합니다.

[제안서](../../openspec/changes/archive/2026-11-24-host-telegram-channel/proposal.md#decisions)가 D1–D13을 기록합니다. 2026-11-04에 사용자가 봇 `@findmeatime_bot`을 만들고 호스트 채널을 Telegram에 설정해 달라고 요청했습니다. 변경을 작성한 세션은 같은 날 D1–D13을 결정했습니다. 이는 팀원 검토를 기다리는 제안입니다. 레인 A(작업 2.1~2.4)는 그 검토 전에 사용자의 요청으로 웹훅, 기록, Bot API 전송을 구현하고, 레인 B(작업 3.1과 3.2)는 카드, 연결 단계, `/?flow=telegram`에서 Telegram 발신자를 연결하며, 레인 C(작업 4.1~4.3)는 버튼, Telegram 부가 기능, 채널의 동작을 다룹니다. 추적 이슈: #111.

**이전 경위.** 2026-11-03에 Meta는 9단계의 WhatsApp Business 계정을 메시지를 하나도 보내기 전에 "허용 가능한 사용 약관 위반"으로 비활성화했고, 2026-11-04에 사용자의 요청으로 프로덕션에서 `PHOTON_WHATSAPP_NUMBER`를 제거하여 카드는 iMessage만 제공합니다([제공자 설정](03_provider_setup.md#whatsapp-business), PR #110).

### 제품 결정

| # | 선택 | 대안 | 기록된 위치 | 바꾸는 방법 |
|---|---|---|---|---|
| — | (사용자, 2026-11-04.) 봇과의 옵트인 Telegram 채팅을 모든 기기의 호스트 채널로 추가합니다. 호스트의 채널만 다루며, 요청자는 웹과 이메일을 유지합니다. 그룹, 채널, Mini App, Telegram Login, 결제는 범위 밖입니다 | Meta의 검토 대기; 새 WhatsApp 포트폴리오(제재 회피) | PRD 1, 3, 10절 | PRD 1절 |
| D5 | 9단계 D5처럼 iMessage, WhatsApp, Telegram을 통틀어 호스트당 활성 메시징 바인딩 하나 | 여러 채널 동시 | 제안서; 설계 5 | 바인딩 인덱스 |
| D7 | 모든 기기에서 Telegram: Android는 구성되어 있으면 **Use Telegram instead**가 있는 WhatsApp을, 아니면 Telegram을 받고, Apple 기기는 **Use Telegram instead**가 있는 iMessage를 받으며, 그 밖의 컴퓨터는 구성된 채널 중에서 묻습니다 | Android에서만 Telegram; 어디서나 Telegram 우선 | 제안서; 설계 6 | `lib/contracts/messaging-channel.ts` |
| D8 | `callback_data`가 요청과 제안 버전을 명시하는 **Approve**, **Decline**, **Show details** 인라인 버튼. 탭은 정확한 명령이며 바인딩된 발신자에게서만 수락되고, 오래된 버전은 아무것도 결정하지 않습니다 | 입력한 명령만; 요청은 명시하지만 버전은 명시하지 않는 버튼 | 제안서; 설계 7; PRD 10절 | 설계 7 |
| D10 | 명령 메뉴, 입력 중 표시, 아무것도 필요하지 않은 알림의 무음 전달, 일반 텍스트를 사용합니다. 사용하지 않음: Mini App, Telegram Login, 그룹, 연락처 요청, 결제, `protect_content` | Markdown 또는 HTML 서식; 결정용 Mini App | 제안서; 설계 8 | 설계 8 |
| D13 | 카드는 **Confirm and link** 전에 Telegram이 봇 채팅을 자사 서버에 보관한다고 알리며, 개인정보 처리방침은 Telegram을 명시합니다 | 안내 없음 | 제안서; 설계 11 | 카드의 문구; `/privacy` |

### 구현 결정

| # | 선택 | 대안 | 기록된 위치 | 바꾸는 방법 |
|---|---|---|---|---|
| D1 | `lib/server/telegram.ts`의 `fetch` 기반 Bot API이며, stand-in용 `TELEGRAM_BOT_TOKEN`, `TELEGRAM_BOT_USERNAME`, `TELEGRAM_API_URL`을 쓰고 SDK는 쓰지 않습니다 | 업데이트가 Vercel Function이 유지할 수 없는 지속적인 Fusor WebSocket(`wss://fusor-ws.spectrum.photon.codes/v1/subscribe`)으로 도착하는 `@spectrum-ts/telegram` 12.14.0; 오래 실행되는 워커 | 제안서; 설계 1 | 설계 1 |
| D2 | 에이전트 서비스의 `POST /telegram/webhook`; `X-Telegram-Bot-Api-Secret-Token`은 `TELEGRAM_WEBHOOK_SECRET`과 같아야 하며, `200` 이전에 `update_id`를 키로 하는 수신 확인을 저장하고, `message`, `callback_query`, 차단하는 `my_chat_member`만 처리하며, `npm run telegram:webhook`이 이를 등록합니다 | Photon 웹훅으로 Telegram 라우팅; 시크릿 없음 | 제안서; 설계 2 | `agent/channels/telegram.ts` |
| D3 | 발신자는 `from.id`이며, ID가 발신자와 같은 비공개 채팅만, 봇은 제외하고, `telegram:<id>`로 해시하며, 확인을 위해 이름과 `@username`을 보여 주고 전화번호는 쓰지 않습니다 | `request_contact`로 전화번호 요청 | 제안서; 설계 3 | `lib/server/telegram.ts` |
| D4 | 네 개의 `channel` 검사에 `telegram` 추가; 수신 확인 메시지 ID는 `update:<update_id>`; 테이블 이름은 유지 | `telegram_*` 테이블 | 제안서; 설계 4 | 스키마 파일 |
| D6 | `https://telegram.me/findmeatime_bot?start=<code>`; `/start <code>` 또는 코드만 보내면 Telegram 시도가 완료되고, `/start`만 보내면 연결되지 않은 발신자 답장을 받으며, 컴퓨터에서는 QR과 **Copy** | 봇이 먼저 보내는 코드 | 제안서; 설계 6 | `lib/contracts/messaging-channel.ts` |
| D9 | 결정되었거나 철회되었거나 대체된 제안의 버튼은 Telegram의 48시간 편집 한도 안에서 `editMessageReplyMarkup`으로 제거하며, 텍스트는 유지합니다 | 텍스트 편집; 버튼 유지 | 제안서; 설계 7 | 아웃박스 |
| D11 | Bot API 결과: `403`은 rejected `blocked`이며 바인딩이 끝나고, `400`은 rejected, `429`는 `retry_after` 뒤 unavailable, 쓰기 후 `5xx`나 시간 초과는 uncertain이며 재전송하지 않고, 한 채팅에 대한 발송 사이 1초, 4,096자를 넘는 텍스트는 분할 | 모든 오류 재시도 | 제안서; 설계 9 | 전송 |
| D12 | 명령, 참조, 호스트 본인의 말로 하는 승인, 전달(`[Telegram] …`), 요약, 설정, 접수, 순서, 보존은 6단계와 같고, 창과 템플릿은 없습니다 | Telegram 전용 명령 집합 | 제안서; 설계 10 | 6단계 D8~D14 |

### 운영 결정

| 결정 | 선택 | 대안 | 기록된 위치 | 바꾸는 방법 |
|---|---|---|---|---|
| 봇 업데이트 없는 출처 | 설계는 2026-11-04에 Photon의 Telegram 페이지, npm의 `@spectrum-ts/telegram` 12.14.0과 `@spectrum-ts/core` 12.14.0, Telegram Bot API 레퍼런스를 읽었습니다. 서비스에 도달한 업데이트가 없으므로 픽스처는 조인에서 확인됩니다 | 실제 업데이트 대기 | 설계 맥락 | 작업 5.1 |
| 봇 자격 증명 | 사용자는 2026-11-04에 메인 체크아웃의 `.env`에 `TELEGRAM_BOT_TOKEN`과 `TELEGRAM_BOT_USERNAME`(`findmeatime_bot`)을 넣었습니다. 에이전트 세션은 토큰을 읽거나 출력하거나 복사하지 않으며, 사용자가 Vercel Production에 설정합니다 | 에이전트가 설정 | 제공자 설정 | — |
| 계획만 | 이 풀 리퀘스트는 문서와 OpenSpec 변경만 바꾸며 코드, 스키마, 구성은 없습니다 | 레인 A를 즉시 구현 | 계획 10단계 | — |

### 레인 A 구현 결정

2026-11-04에 사용자의 요청으로 D1–D13의 팀원 검토 전에 작업 2.1~2.4를 구현하며 결정했습니다. 아직 팀원 검토를 받은 것은 없습니다.

| 결정 | 선택 | 대안 | 기록된 위치 | 바꾸는 방법 |
|---|---|---|---|---|
| 스키마 변경 (작업 2.1) | 네 개의 `channel` 검사만 바뀌며, pg-delta가 각 검사를 삭제하고 다시 추가하고 테이블, 열, 행은 건드리지 않습니다. `edit_markup`과 레인 C의 다른 아웃박스 종류는 레인 C를 기다립니다. 로컬 컴퓨터에 있는 Supabase CLI 2.122.0으로 생성했으며(저장소는 2.119.0을 명시), 출력은 단순한 제약 SQL입니다 | 레인 C의 아웃박스 종류를 지금 추가; 직접 작성한 마이그레이션 | `supabase/migrations/20261104050046_telegram_channel.sql`, `supabase/tests/telegram_channel.test.sql` | 새 마이그레이션 |
| 업데이트 세부 정보가 있는 곳 (작업 2.2) | Telegram 수신 확인은 `text_ciphertext`에 JSON 봉투 하나를 봉인합니다. 텍스트(또는 콜백 데이터), 발신자의 이름과 `@username`, 그리고 `answerCallbackQuery`와 버튼 제거에 필요한 콜백의 ID와 메시지 ID입니다. `openTelegramText`가 이를 다시 읽습니다 | `imessage_receipts`의 새 봉인 열; 텍스트만 유지하고 콜백 ID를 잃음 | `lib/server/telegram.ts` | `sealedTelegramText`와 마이그레이션 |
| 콘텐츠 유형 (작업 2.2) | `text`, `command`(앞의 `/`), `callback`, `blocked`(`my_chat_member` 강퇴), `attachment`(미디어), `other`(둘 다 아닌 메시지) | 웹훅에서 텍스트가 아닌 메시지 버림 | `lib/server/telegram.ts` | `inboundTelegramUpdate` |
| 수신기 모듈과 응답 (작업 2.2) | `photon-receiver.ts` 옆의 `lib/server/telegram-receiver.ts`가 웹훅 ID `telegram`으로 `storeReceipt`를 공유합니다. 설정되지 않은 시크릿은 잘못된 시크릿처럼 `401`로 답합니다. 256 KB를 넘거나 JSON이 아니거나 숫자 `update_id`가 없는 본문은 `400`으로 답합니다. 다시 전달된 `update_id`는 페이로드와 관계없이 `200`으로 답하며(`409`는 Telegram이 하루 동안 재시도하게 만듦) 새로 저장하는 것은 없습니다. 저장 실패는 `500`으로 답합니다 | Photon처럼 구성되지 않으면 `404`; 페이로드가 바뀌면 `409` | `lib/server/telegram-receiver.ts` | 그 파일 |
| 채널 타입 (작업 2.2) | 수신 확인과 해시용 `StoredChannel` 타입(`MessagingChannel`에 `telegram` 추가)이며, `MessagingChannel`, `isMessagingChannel`, 기기 규칙은 레인 B가 Telegram을 제공할 때까지 iMessage와 WhatsApp으로 유지되므로 레인 A에서는 화면이 바뀌지 않습니다 | 지금 `MessagingChannel` 확대(연결 화면과 `imessage.link.create`에 영향) | `lib/contracts/messaging-channel.ts` | 레인 B(작업 3.2) |
| 레인 B와 C 이전의 수신 확인 (작업 2.2) | 수신 확인 작업은 9단계가 작업 2.2에서 WhatsApp에 했듯 Telegram 수신 확인을 `ignored`로 기록하고 지우며 아무것도 답하지 않습니다 | Telegram 텍스트를 iMessage 경로로 즉시 처리 | `lib/server/imessage-receipts.ts` | 작업 3.1과 4.1 |
| 클라이언트와 전송 (작업 2.3) | `botApiClient`는 메시징 게이트 뒤에서 10초 시간 제한으로 `{endpoint}/bot{token}/{method}`에 게시하며, `TELEGRAM_API_URL`은 `PHOTON_API_URL`처럼 프로덕션 밖에서만 적용됩니다. `telegramTransport`는 아웃박스의 기존 발송 인터페이스를 따르므로 Telegram 행은 같은 클레임, 고정, 네 가지 결과를 거치며, 아웃박스는 행의 채널로 이를 고릅니다. 401 또는 404(잘못된 토큰)는 rejected `provider_authentication`, 그 밖의 4xx는 `provider_rejected`입니다 | 별도의 Telegram 아웃박스; 프로덕션에서 stand-in URL 적용 | `lib/server/telegram.ts`, `lib/server/imessage-outbox.ts` | 해당 파일 |
| 긴 텍스트 분할 (작업 2.3) | 4,096자를 넘는 텍스트는 한 아웃박스 행 안에서 문단 나눔, 줄바꿈, 공백 순으로 끊어 1초 간격의 순서 있는 `sendMessage` 호출로 분할합니다. 한 부분이 수락된 뒤의 이후 실패는 `uncertain`이므로 어떤 부분도 반복되지 않습니다. 설계 9는 "순서 있는 행으로"라고 했으나, 한 행이 행 간 순서 지정 없이 순서를 유지하며 턴 답장은 어차피 2,000자로 제한됩니다 | 부분마다 한 행(별도의 작업이 순서 없이 발송할 수 있음) | `splitTelegramText`, `telegramTransport` | 설계 9 |
| 채팅 간격과 속도 제한 (작업 2.3) | 클레임은 채팅별 어드바이저리 잠금을 걸고 마지막 이후 최소 1초 뒤인 채팅의 다음 슬롯을 `dispatched_at`에 예약하며, 작업은 발송 전에 이를 기다립니다. `429`는 행을 `queued`(`rate_limited`)로 되돌리고 `retry_after` 뒤가 기한인 새 작업을 게시하며 시도를 소모하지 않고, 일반 실패 시도가 되기 전까지 최대 10회입니다 | 예약 없이 대기(동시 작업 둘이 모두 건너뜀); 작업 자체의 백오프(`retry_after`를 무시함) | `lib/server/imessage-outbox.ts` | `telegramSlot`, `RATE_LIMIT_RETRIES` |
| 차단된 발송 (작업 2.3) | `403`은 행을 `blocked`로 실패시키고, 바인딩을 끝내며(`unlinked`, 봉인된 값 삭제), 바인딩의 대기 중이거나 대기열에 있는 행을 범주 `blocked`로 억제합니다. 사용자가 봇을 차단했으므로 확인은 보내지 않습니다. `my_chat_member` 강퇴 수신 확인은 레인 C부터 바인딩을 끝냅니다 | 중지 확인 발송 | `lib/server/imessage-outbox.ts`의 `endBlockedBinding` | 작업 4.2 |
| Stand-in (작업 2.3) | 형제 파일 `tests/integration/support/fake-telegram.ts`가 `/bot<token>/<method>`의 일곱 가지 메서드와 이슈 #211 이후 `sendPhoto`(멀티파트, 사진의 이름, 유형, 바이트를 기록)에 답하고, 각 호출을 토큰과 함께 기록하며, `403`(호출별 또는 차단된 채팅별), `retry_after`가 있는 `429`, `400`, `5xx`, 버려진 응답에 대한 스위치가 있습니다 | `fake-photon.ts`의 Telegram 분기 | `tests/integration/support/fake-telegram.ts` | 그 파일 |
| 웹훅 스크립트 (작업 2.4) | `scripts/telegram-webhook.mjs`(`npm run telegram:webhook`, `npm run admin`처럼 `.env` 다음 `.env.local`을 로드)는 아무것도 호출하기 전에 `https://findmeatime.com` 외의 출처, `A–Z a–z 0–9 _ -`의 32~256자를 벗어난 시크릿, 없는 토큰, 루프백이 아닌 `TELEGRAM_API_URL`을 거부합니다. `getWebhookInfo`의 URL, 업데이트 유형, 연결, 대기 건수, 마지막 오류를 출력하고 모든 메시지에서 토큰을 지웁니다 | 다른 호스트용 `--force`; CI에서 등록 | `scripts/telegram-webhook.mjs` | 그 파일 |

### 레인 B 구현 결정

2026-11-04에 사용자의 요청으로 D1–D13의 팀원 검토 전에 작업 3.1과 3.2를 구현하며 결정했습니다. 아직 팀원 검토를 받은 것은 없습니다.

| 결정 | 선택 | 대안 | 기록된 위치 | 바꾸는 방법 |
|---|---|---|---|---|
| Telegram 이름이 있는 곳 (작업 3.1) | `imessage_links`와 `imessage_bindings`의 null 허용 `sender_name_ciphertext`가 같은 컨텍스트로 발신자와 함께 봉인되어 Confirm and link와 연결된 카드를 위한 "First (@username)"을 담습니다. `BEFORE INSERT OR UPDATE` 트리거(`app.clear_sender_name`)가 `sender_ciphertext`가 지워질 때마다 이를 지우고, 검사가 발신자 없는 이름을 거부하므로 종료, 연결 해제, `stop`, 차단된 봇, 정리는 바꿀 필요가 없습니다 | 아웃박스가 채팅 ID로 읽는 봉인된 발신자 안의 이름; 답장이 읽는 `space_ciphertext` 안의 이름; 바인딩에 이름 없음(연결된 카드가 사용자 ID의 네 자리를 보여 줌) | `supabase/migrations/20261104054324_telegram_sender_name.sql`, `supabase/tests/telegram_sender_name.test.sql` | 새 마이그레이션 |
| 컴퓨터에서 Telegram 열기 (이슈 #369, 2026-11-23) | 컴퓨터에서 **Open Telegram**은 시작 링크를 새 탭(`target="_blank"`)에서 열고, 휴대폰에서는 같은 탭을 유지합니다. `telegram.me`는 Telegram의 실행 페이지로, 같은 탭에서는 Start를 기다리는 페이지를 대체해 **Is this you?**가 나타나지 않았습니다 | 코드가 도착하면 봇의 답장(봇의 첫 메시지가 환영 메시지가 아니게 됨, D6); 모든 앱 링크를 새 탭에서 열기(여기서 WhatsApp과 Messages에는 필요 없음) | 설계 6 | `lib/contracts/messaging-channel.ts`의 `appLinkTarget` |
| Telegram으로 연결되는 것 (작업 3.1) | iMessage처럼 텍스트나 명령 메시지의 어디에나 있는 `FMAT-` 코드: 시작 링크의 `/start <code>`, `/start@bot <code>`, 코드만 입력한 경우. 코드는 Telegram 시도만 완료하고 그것이 가리키는 다른 시도는 무효화합니다. 버튼 탭이나 차단 업데이트는 연결이 아닙니다 | 정확한 `/start <code>`만 | `lib/server/imessage-receipts.ts`의 `telegramLinking` | 그 함수 |
| 코드 없는 `/start` (작업 3.1) | 활성 Telegram 바인딩이 없는 발신자의 페이로드가 없거나 코드가 아닌 `/start`는 Telegram의 다른 거부와 함께 세어 발신자당 하루 최대 한 번 `CHANNEL_TEXTS.unlinkedTelegram`(findmeatime.com/app을 안내)을 받습니다. 연결된 호스트의 `/start`는 레인 C에 맡깁니다 | 모든 `/start`에 답장; 침묵 | `telegramLinking` | 그 함수 |
| 코드가 도착할 때 답장 없음 (작업 3.1) | 발신자를 기록하는 Telegram 코드는 `/?flow=telegram` 시작의 시도에서도 아무것도 대기열에 넣지 않습니다. **Confirm and link** 뒤의 환영 메시지가 봇의 첫 메시지입니다(설계 6, 명세의 "Link from a phone"). 시작 페이지와 카드가 폴링하므로 답장에 담긴 iMessage 시작의 로그인 링크는 필요 없습니다. 거부된 코드는 `LINK_TEXTS.refusedTelegram`을 받습니다 | iMessage의 "Got it" 답장 | `lib/server/imessage-links.ts`의 `receiveLinkCode` | 그 함수 |
| 상태의 Telegram 시도 (작업 3.1) | `lineNumber`는 봇의 사용자 이름이고 `message`는 코드 그대로이며, 화면은 이로부터 `telegram.me` 링크를 만듭니다. 발신자는 Telegram 이름이며, Telegram이 이름도 사용자 이름도 주지 않으면 "your Telegram account"입니다. `LinkChannels`에 `telegram`(`TELEGRAM_BOT_USERNAME`의 사용자 이름)이 추가됩니다 | 별도의 Telegram 상태 형태 | `lib/contracts/imessage.ts`, `imessage-links.ts`의 `attemptMessage`와 `shownSender` | 해당 파일 |
| 레인 C를 위한 라우팅 훅 (작업 3.1) | `processReceipt`는 Telegram 수신 확인을 먼저 `telegramLinking`으로 보내고, 레인 C가 그 줄을 대체하기 전까지 그 밖의 것은 `ignored`로 기록합니다. `openReceipt`는 Telegram 봉투를 `text`와 `OpenedReceipt.telegram`으로 엽니다. `MessagingChannel`에 `telegram`이 포함되며 `StoredChannel`은 그 별칭으로 남습니다 | 별도의 Telegram 수신 확인 작업 | `lib/server/imessage-receipts.ts`, `lib/contracts/messaging-channel.ts` | 작업 4.1과 4.2 |
| 마이그레이션 생성 (작업 3.1) | 레인 A처럼 Supabase CLI 2.122.0; 출력은 열 두 개, 함수 하나, 트리거 두 개, 검사 두 개를 추가합니다 | 직접 작성한 마이그레이션 | 마이그레이션 | — |
| 기기 규칙의 형태 (작업 3.2) | `deviceKind`(`android`, `apple`, `other`)가 `channelOffer`를 대체하고, `shownChannel`은 구성된 채널과 호스트의 선택을 받으며, `switchChannels`는 기기가 할 수 있는 모든 전환을 돌려주므로 iPhone은 **Use Telegram instead**와 **Use WhatsApp instead**를 조용한 동작으로 나란히 보여 주고, `askChannels`는 질문을 위해 구성된 채널을 나열합니다. 기기가 제공받지 못할 채널만 있는 배포도 이전처럼 그것을 보여 줍니다 | 기기당 "다른 채널" 하나 유지(전환 둘을 제공할 수 없음) | `lib/contracts/messaging-channel.ts` | 그 파일 |
| 화면의 Telegram 코드 (작업 3.2) | 카드에는 자체 Telegram 상태가 있습니다. 봇, 코드, 모든 기기의 **Open Telegram**(컴퓨터에서는 Telegram Desktop 또는 Telegram Web), `telegram.me` 링크의 **Copy**, 그리고 컴퓨터에서는 그 QR 코드입니다. 잉크 패널의 미리 보기는 **Start**가 보내는 `/start <code>`를 보여 주고, 복사 행은 링크와 코드를 담으며, 중간 경로는 모든 컴퓨터에서 Telegram을 엽니다 | 코드만 복사(호스트가 먼저 봇을 찾아야 함) | `imessage-card.tsx`, `ink/send.tsx` | 해당 파일 |
| 문구 (작업 3.2) | `ink/copy.ts`에서 `wa` 옆의 `tg` 오버레이로 영어와 한국어를 지원하며, 설계 11의 개인정보 문장과 "This replaces your Telegram link."는 기본 문구에 있고, Telegram 파랑의 Telegram 글리프를 씁니다 | WhatsApp 문구 재사용 | `apps/web/app/_components/ink/copy.ts`, `icons.tsx` | 해당 파일 |
| "WhatsApp 없이" 테스트 (작업 3.2) | Playwright는 `TELEGRAM_BOT_USERNAME`을 설정하며, WhatsApp 없는 실행은 웹 서비스 하나가 전체 실행을 제공하므로 브라우저가 읽는 상태에서 WhatsApp 번호를 숨깁니다(`channels.whatsapp`을 다시 쓰는 경로). WhatsApp 스위트는 이제 Android에서 **Use Telegram instead**를 기대합니다 | `PHOTON_WHATSAPP_NUMBER`가 없는 두 번째 웹 서비스 | `tests/e2e/telegram-link.test.ts`, `playwright.config.ts` | 해당 파일 |

### 레인 C 구현 결정

2026-11-04에 사용자의 요청으로 D1–D13의 팀원 검토 전에 작업 4.1~4.3을 구현하며 결정했습니다. 아직 팀원 검토를 받은 것은 없습니다. 레인 B가 동시에 실행되었으며, 레인 C가 레인 B가 확대하는 타입에서 Telegram을 필요로 한 곳은 호출 지점에서 캐스트하고 타입은 레인 B에 맡겼습니다. 레인 B(#127)를 병합하면서 그 캐스트와, 다른 Telegram 수신 확인을 `ignored`로 기록하던 레인 B의 자리 표시자가 제거되었으므로, 연결이 아닌 Telegram 수신 확인은 레인 C의 분기에 도달합니다.

| 결정 | 선택 | 대안 | 기록된 위치 | 바꾸는 방법 |
|---|---|---|---|---|
| 버튼이 보관되는 곳 (작업 4.1) | `imessage_outbox`의 `buttons` 열이 Telegram 행이 어떤 키보드로 발송되었는지를 `{"kind":"decision","ref","version"}` 또는 `{"kind":"settings","ref"}`로 명시합니다. 요청 참조와 버전이라 비밀이 아니며 행이 최종이 된 뒤에도 남으므로 제거를 위해 행의 Telegram `message_id`를 찾을 수 있습니다. 새 종류 둘: `edit_markup`(중복 제거 키 `edit:<row>`가 메시지의 행을, 봉인된 텍스트가 메시지 ID를 명시)과 `callback_answer`(봉인된 텍스트가 콜백 ID와 응답). 둘 다 Telegram 전용입니다. 마이그레이션 `20261104054627_telegram_buttons` | 최종 상태에서 지워지는 텍스트와 함께 키보드를 봉인; 발송된 키보드의 별도 테이블 | `supabase/schemas/app/tables/imessage_outbox.sql` | 새 마이그레이션 |
| 버튼이 붙는 메시지 (작업 4.1) | **Approve**, **Decline**, **Show details**는 승인 대기 요약 아래, 그리고 해당 요청에 승인 대기 중인 합의된 제안이 있는 동안의 `request <ref>`, `review`, **Show details**에 대한 답장 아래에 붙습니다. **Confirm settings**는 확인 명령으로 끝나는 설정 검토 아래에 붙습니다. 텍스트는 여전히 정확한 명령을 명시하므로 버튼 없이도 같게 읽힙니다 WhatsApp 버튼(#126) 이후 명령은 두 채널을 위한 버튼 한 세트(`decisionButtons`, `settingsButtons`)를 만들며, 그 ID가 이 변경의 콜백 데이터입니다. 아웃박스는 `telegramButtonsOf`로 이로부터 Telegram의 키보드를 만들고, 일반 읽음 표시와 ❤️ 탭백은 Telegram에서는 끕니다. | 승인 대기 요약에만 버튼 | `lib/server/imessage-commands.ts`의 `decisionButtons`; `lib/server/imessage-notice-job.ts` | `decisionButtons` |
| 탭 수락 (작업 4.1) | 콜백 수신 확인은 메시지처럼 연결 및 게스트 확인을 통과한 뒤 발신자의 활성 Telegram 바인딩이 필요합니다. 그 데이터는 `parseCallbackData`가 정확한 명령으로 파싱하며 수신 확인을 재시도 키로 하여 `executeCommand`를 통해 실행됩니다. 어떤 명령도 명시하지 않는 데이터는 응답만 하고 아무것도 하지 않습니다. 다른 발신자의 탭은 "Not linked"로 응답하고 연결되지 않은 발신자 메시지를 받지 않으므로 일일 거부 한도에 포함되지 않습니다 | 탭에 연결되지 않은 발신자 텍스트 발송; 알 수 없는 데이터를 조용히 버림 | `lib/server/imessage-receipts.ts`의 `processReceipt` | 그 함수 |
| 탭에 응답 (작업 4.1) | 모든 탭은 `receipt:<id>:answer`를 키로 하는 `callback_answer` 행 하나를 받습니다. 명령이 실행되었거나 거부되었거나 재생된 경우 비어 있고, 승인이나 거절이 현재가 아닌 버전을 명시한 경우 "This proposal has changed. Here is the current one."이며 이어서 버튼이 있는 현재 요약이 옵니다. 행은 signal처럼 최선 노력이며 채팅의 1초 간격에 슬롯을 차지하지 않고, Telegram이 늦은 응답을 어차피 거부하므로 거부 후 재시도하지 않습니다 | 수신 확인 작업의 트랜잭션 안에서 직접 API 호출로 응답(롤백된 작업이 반복함) | `lib/server/imessage-commands.ts`의 `answerCallback`과 `CALLBACK_TEXTS`; `lib/server/imessage-outbox.ts` | 해당 파일 |
| 버튼을 제거하는 때 (작업 4.1) | `enqueueButtonRetirement(tx, requestId)`는 버튼이 가리키는 것을 끝내거나 대체하는 각 변경의 트랜잭션에서 실행됩니다. 승인(요청이 `booking`이 됨), `closeRequest`(거절, 철회, 만료), 요청자의 **Change**, 공유된 변경, 새로운 합의 버전입니다. 요청에 버튼이 붙은 Telegram 행이 있을 때만 `telegram_buttons` 작업 하나를 게시합니다. 작업은 결정 버튼이 지금 승인을 기다리는 것이 아닌 버전을 가리키는 수락된 메시지마다 `edit_markup` 행을 대기열에 넣습니다. 설정을 저장하면 호스트의 **Confirm settings** 버튼도 같은 방식으로 제거합니다 | 작업을 SQL에서 게시하는 `app.requests`의 트리거(채팅 ID를 봉인할 수 없고 프로듀서 환경이 없음); 호스트 알림에서만 제거(웹 거절, 철회, **Change**를 놓침) | `lib/server/imessage-notices.ts`, `lib/server/telegram-jobs.ts` | 해당 파일 |
| 편집 한도 (작업 4.1) | `edit_markup` 행은 메시지가 수락된 지 48시간이 넘어 클레임되면 `edit_expired`로 억제되며, 제거 작업은 그런 메시지에 대해서는 행을 대기열에 넣지 않습니다. 편집은 메시지가 발송된 바인딩이 활성인 동안 그곳에만 갑니다. 메시지 텍스트는 절대 편집하지 않습니다 | Telegram이 거부할 때까지 재시도 | `lib/server/imessage-outbox.ts`의 `createImessageSendHandler` | `lib/server/telegram.ts`의 `TELEGRAM_EDIT_HOURS` |
| 메뉴의 명령 (작업 4.2) | 첫 단어는 `/name` 또는 `/name@<bot>`일 수 있으며, 멘션은 모든 봇 사용자 이름처럼 `bot`으로 끝나야 합니다. 멘션이 붙은 단어만 있는 것은 명령이 아닙니다. 연결된 호스트의 `/start`만 있는 것은 `help`이고, `/start <code>`는 연결이며 어떤 명령보다 먼저 읽습니다. 명령 메뉴 자체는 `npm run telegram:webhook`(레인 A)이 설정합니다 | 모든 `@mention` 허용; 멘션을 `TELEGRAM_BOT_USERNAME`과 대조(파서에 이를 넘겨야 함) | `lib/server/imessage-commands.ts`의 `parseCommand` | 그 함수 |
| Thyme이 작업하는 동안의 입력 중 표시 (작업 4.2) | 전달된 Telegram 메시지는 입력 중 signal을 즉시 하나 기록하고 `telegram_typing` 작업을 시작하며, 이 작업은 턴이 끝나지 않은 동안 5초마다 하나씩 총 최대 12개를 기록합니다. 턴의 입력이 완료되거나 세션이 실패하면 답장이 발송되기 전이라도 멈춥니다. 각각이 최선 노력 signal 행이므로 채팅의 간격에 슬롯을 차지하지 않습니다 | 수신 확인 작업 안의 루프; iMessage처럼 턴당 signal 하나(Telegram은 5초 뒤 숨김) | `lib/server/telegram-jobs.ts`의 `startTypingRepeats`와 `createTelegramTypingHandler` | `TYPING_INTERVAL_SECONDS`, `TYPING_MAX` |
| 반응 (작업 4.2) | iMessage 탭백에 해당하는 Telegram의 것은 감사 인사뿐인 메시지에 대한 👍 `setMessageReaction`이며, 같은 signal 행을 통하고 그 메시지는 턴을 시작하지 않습니다. 다른 메시지는 반응을 받지 않습니다. 봇은 메시지를 읽음으로 표시할 수 없고 모든 메시지에 반응하면 소음이 됩니다. ❤️가 아닌 👍인 것은 Telegram의 기본 반응 세트에 있기 때문입니다 | 읽음 표시로서 모든 메시지에 👍; 반응 없음 | `lib/server/imessage-receipts.ts`의 `processReceipt`, `telegramTransport` | `lib/server/telegram.ts`의 `THANKS_REACTION` |
| 무음 전달 (작업 4.2) | 예약 확인과 아직 진행 중인 예약은 `disable_notification`으로 나갑니다. 새 요청, 승인 대기 요약, 실패한 예약, 호스트 본인의 메시지에 대한 모든 답장은 알립니다 | 새 요청도 무음 | `lib/server/imessage-outbox.ts`의 `contentOf` | `SILENT_NOTICES` |
| Telegram 고유 문구 (작업 4.2) | 연결 안 됨: "This Telegram account isn't linked …, choose Connect Telegram." 중지: "Unlinked. You won't get Telegram messages from Find Me a Time." 텍스트만: 사진, 스티커, 음성 메시지를 명시합니다. 도움말은 "Or tap Approve, Decline or Show details under a proposal."을 추가합니다. 연결되지 않은 계정의 탭은 "Not linked" 응답만 받습니다 | 번호와 iMessage를 명시하는 iMessage 문구 | `CHANNEL_TEXTS`, `STOP_TEXTS`, `TELEGRAM_HELP_TEXT` | 해당 상수 |
| 차단과 게스트 (작업 4.2) | 바인딩된 호스트의 `blocked` 수신 확인은 `403`이 쓰는 것과 같은 `endBlockedBinding`으로 결과 `command`와 답장 없이 바인딩을 끝내며, 다른 누구의 것이든 `ignored`이고 아무것도 발송되지 않습니다. 게스트는 iMessage로만 쓰므로 Telegram 발신자는 게스트 경로를 건너뜁니다 | 중지 확인 발송(Telegram이 거부함) | `processReceipt` | 그 함수 |
| 대화 기록 접두사와 지침 (작업 4.2) | `[Telegram] `이 `lib/contracts/messaging-channel.ts`의 두 접두사에 합류하므로 `cameFromMessagingChannel`이 호스트가 Telegram에서도 말로 승인하게 합니다. 호스트 채널 조각은 Telegram을 명시하고, 요약에는 서비스가 추가하는 버튼이 붙으며 답장에는 절대 붙지 않는다고 말합니다 | 별도의 Telegram 조각 | `agent/instructions/host-imessage.ts`, `agent/instructions/host-review.ts`, `agent/tools/request.ts` | 해당 파일 |

### 사용자 대기 항목

다음 단계는 제공자 콘솔을 바꾸거나, 사람에게 메시지를 보내거나, 공유 또는 릴리스 환경을 바꾸므로 진행하지 않았습니다.

- **@BotFather**: 봇의 이름, 설명, 소개 텍스트, 사진.
- **Vercel Production**: `TELEGRAM_BOT_TOKEN`, `TELEGRAM_BOT_USERNAME`, 새 `TELEGRAM_WEBHOOK_SECRET`.
- 배포 후 프로덕션에 대해 `npm run telegram:webhook`으로 **웹훅 등록**.
- 검토 후의 **공유 프로젝트 마이그레이션과 배포**.
- 업데이트 하나 캡처와 AC-32~AC-34 실행을 포함한 **Telegram 메시지 발송**.
- D1–D13과 설계의 열린 질문에 대한 **팀원 검토**.

## `guest-flow-completion`

[제안서](../../openspec/changes/guest-flow-completion/proposal.md#decisions)가 사용자와 팀이 2026-10-29와 2026-10-30에 합의한 U1–U5와 D1–D10을 기록하며, [설계](../../openspec/changes/guest-flow-completion/design.md)가 그 근거를 기록합니다. 아래 결정은 2026-10-30에 풀 리퀘스트 1(작업 그룹 1–5a)을 구현하며 결정했으며, 아직 팀원 검토를 받은 것은 없습니다.

### 제품 결정 (사용자 검토, 2026-11-01)

사용자는 2026-11-01에 D1–D10과 O1–O4를 하나씩 검토했습니다(작업 0.1).

| # | 선택 | 대안 | 기록된 위치 | 바꾸는 방법 |
|---|---|---|---|---|
| D1–D3, D7–D9 | 작성된 대로 승인 | — | 제안서 | — |
| 요청 Calendar가 있는 게스트 호스트 캘린더 (D8) | 게스트 호스트의 충돌 캘린더와 요청에 연결된 Calendar의 바쁜 시간을 합칩니다(사용자, 2026-11-02) | 요청에 묶인 권한 부여가 호스트 캘린더를 대체(Calendar가 있는 Google 동의 후 항목이 쓰이지 않게 됨) | 제안서 D8; 설계 6 | `lib/server/requester-host-profiles.ts`의 `readGuestHostSource`, `lib/server/evaluation.ts`의 요청자 바쁜 시간 읽기 |
| 호스트 쪽 분리 (U2, U16, U17, D9) | 호스트 쪽 코드는 이 변경에 포함되지 않습니다(사용자, 2026-11-02). **Decline** 옆의 호스트의 날(#58), 호스트의 보기에서 철회된 출처(#59), 엔진의 순서에서의 소프트 선호(#60), 호스트 프로필 iMessage 항목(#61)은 이슈입니다 | 여기서 호스트 화면, 호스트 iMessage 명령, 엔진의 순서 변경 | 제안서 U2, U17, D9 | — |
| U15 (D4, O2) | 게스트는 iMessage, 이메일, 웹 채팅에서 말로 결정합니다. 세부 정보 적용, 시간 선택, 합의, **Change**, 철회이며, 호스트가 승인한 뒤에는 호스트에게 연락합니다. 상태 알림에는 예약 링크가 없고, 모두 제품 받은편지함에서 요청의 스레드나 그에 바인딩된 새 스레드로 나갑니다(iMessage 부분은 2026-10-30의 팀 결정) | 예약 페이지 카드에서만 결정; 링크를 담은 회신 불가 알림 | 제안서 U15; `meeting-requests` 및 `email-delivery` 델타 | `lib/server/request-tools.ts`, `agent/instructions/requester.ts`, `lib/server/booking-notices.ts`, `lib/server/email-replies.ts` |
| U16 (O4) | 철회된 요청은 거절되었거나 만료된 요청처럼 수정된 요청으로 이어집니다 | 철회 후 수정 없음 | 제안서 U16; 설계 5 | `lib/server/revised-requests.ts`의 `isRevisable` |
| U17 (D5, D6) | 수정된 요청은 게스트의 아직 남은 기간과 제외된 시간을 담습니다. 거절된 시간과 종료된 요청 자체의 제외된 시간이며 사유는 절대 담지 않고, 그 첫 요약에는 이전에 제안된 시간이 나열됩니다. 호스트가 거절할 때 지정한 날은 호스트 쪽이며 #58에 맡깁니다 | 시간을 담지 않음 | 제안서 U17; `meeting-requests` 델타 | `lib/server/evaluation.ts`의 `excludedBusy`, `lib/server/revised-requests.ts`, `lib/server/request-reviews.ts`의 `excludedWindowProblem`(그 안에 완전히 들어가는 작성된 시간은 사유 없이 거부됨) |
| U18 (O1) | 예약 후 대화는 회의에 대한 질문을 위해 읽기 전용으로 열려 있습니다 | 종료 안내 | 제안서 U18 | `lib/server/request-tools.ts`의 `fenced`, `lib/server/conversations.ts`의 `withPrincipalAuthority` |
| U19 (O3) | 수정된 요청에 호스트 차단 없음; 10의 체인과 생성 한도는 유지됩니다 | 호스트의 "이 게스트로부터 더 받지 않기" | 제안서 U19 | `REVISED_CHAIN_LIMIT` |
| U13 재개 (#53) | `read_request`는 게스트의 어시스턴트에게 Thyme을 위한 호스트의 노트도 제안을 구성하는 용도로만 인용된 데이터로 제공합니다. U13의 나머지는 그대로입니다(저장소 소유자, 2026-11-23) | `read_request`를 호스트가 모든 게스트에게 제공하는 것으로 한정 | [`host-preference-notes`](#host-preference-notes) | `lib/server/host-notes.ts`의 `guestNotesView`, `lib/server/request-tools.ts`의 `readRequestForTool` |

### 구현 결정

| 결정 | 선택 | 대안 | 기록된 위치 | 바꾸는 방법 |
|---|---|---|---|---|
| 제외된 시간 | `requests.details.excludedTimes`, 모든 평가에서 종일 호스트 바쁜 시간으로 추가되는 구간 | 새 테이블이나 열(마이그레이션이 필요) | 제안서 U17 | `lib/server/evaluation.ts`의 `excludedBusy` |
| 알림용 스레드 | `email_replies.reply_to_message_id`가 null이면 AgentMail의 `messages/send`로 새 메시지를 보내며, 수락되면 스레드는 바인딩 수신 확인 없이 `email_threads.origin = 'notified'`로 바인딩됩니다. 발송 전에 스레드가 생긴 요청은 대신 그곳에 답장을 받습니다 | 스레드가 없는 요청에는 회신 불가 이메일 유지 | 제안서 U15; 마이그레이션 `20261101120000_notified_email_threads` | `lib/server/email-replies.ts` |
| 게스트 바인딩이 끝나는 방식 | 네 가지 상태: `active`, `unlinked`(게스트의 **Unlink iMessage**로, 게스트의 발송되지 않은 메시지를 억제), `ended`(정리가 30일 뒤), `moved`(수정된 요청으로). 2026-11-01부터 종료가 끝내지 않습니다. 철회된 요청은 수정된 요청으로 이어지고(U16) 예약된 요청은 질문에 답하기 때문입니다(U18). 발송 시점에는 `unlinked`만 억제합니다 | 철회와 예약 시 끝내기(풀 리퀘스트 1의 동작) | 설계 2; `requester_imessage_bindings` 스키마 | `lib/server/request-lifecycle.ts`의 `closeRequest`; `lib/server/imessage-notice-job.ts` |
| 라우팅이 읽는 것 | `imessage_outbox.requester_binding_id`가 게스트 메시지를 명시하며, 두 바인딩 중 어느 쪽이든 발신자에게 나간 마지막 아웃바운드 행이 경로를 결정합니다 | 별도의 라우팅 테이블 | 설계 3; `imessage_outbox` 스키마 | `lib/server/imessage-receipts.ts`의 `guestRoute` |
| 연결된 호스트의 명령 | 호스트 바인딩이 있는 발신자의 정확한 명령은 마지막 메시지가 게스트의 것이었더라도 호스트 경로를 타며, 자신의 게스트 요청 중 하나를 명시하는 `request <ref>`는 예외입니다 | 게스트 알림 이후의 모든 메시지를 게스트의 어시스턴트에게 보냄 | 설계 3 | `lib/server/imessage-receipts.ts`의 `guestRoute` |
| 카드 엔드포인트 | 상태는 `GET /api/requests/{bookingId}/imessage`, `request.imessage_link.*` 명령은 **Continue by email**처럼 요청자 명령 경로에서 처리합니다 | 별도의 `POST` 경로 | 작업 3.2 | `lib/server/requester-routes.ts` |
| 이메일 스레드 이동 | 활성 `email_threads` 행은 제자리에서 다시 바인딩되므로(`request_id`가 바뀜) 활성 스레드 유일성이 유지되고, 재시도된 수신 확인은 `bound_by_receipt_id`로 이를 알아봅니다 | 행을 끝내고 새 행 삽입 | 설계 5 | `lib/server/revised-requests.ts`의 `moveChannel` |
| 수정된 요약 | 수정된 대화의 첫 입력이며, 수정된 요청의 ID를 키로 하고 `REVISED_SUMMARY_PREFIX`로 시작하며, 게스트 스레드가 조용한 메모로 보여 줍니다. 게스트의 메시지가 다음 입력이므로 어시스턴트는 두 턴을 갖습니다 | 요약을 게스트의 메시지에 병합(게스트의 말이 메모 뒤에 숨음) | 설계 5 (D6) | `lib/server/revised-requests.ts`의 `revisedSummary` |
| **Change**가 있는 곳 | 승인을 기다리는 동안 합의된 시간의 영수증(제안 영수증)에 있으며, 이후 대기 줄은 다시 열린 것으로 표시됩니다 | 시간 영수증(요청이 승인을 기다리면 더 이상 최신이 아님) | 설계 10 | `apps/web/app/_components/guest/guest-workspace.tsx`의 `threadEntries` |
| 요청 참조 | `requestRef`를 `lib/server/request-ref.ts`로 옮겨(`imessage-commands.ts`에서 다시 내보냄) 호스트 보기가 import 순환 없이 이전 요청을 지칭할 수 있게 했습니다 | `imessage-commands.ts`에서 가져오기 | 작업 5.3 | `lib/server/request-ref.ts` |
| 게스트의 긴 답장 | 호스트의 것처럼 제한하되 `/app` 대신 "your booking page, linked in your email"을 안내합니다 | 호스트의 `/app` 안내 | 설계 4 | `lib/server/imessage-outbox.ts`의 `imessageTurnText` |

## `imessage-number-registration`

[제안서](../../openspec/changes/archive/2026-11-24-imessage-number-registration/proposal.md#decisions)가 사용자가 2026-11-04에 이슈 #94가 Photon의 공유 회선이 등록된 사용자의 메시지만 전달한다는 것을 발견한 뒤 결정한 D1–D3을 기록합니다.

| # | 선택 | 대안 | 기록된 위치 | 바꾸는 방법 |
|---|---|---|---|---|
| D1 | 모든 iMessage 연결 시작은 먼저 번호를 묻고 공유 Photon 사용자로 등록하며, 메시지 후 확인 흐름이 뒤따릅니다 | Business 요금제의 전용 회선; 수동 등록된 테스터만 iMessage | 제안서; 설계 1 | `lib/server/imessage-links.ts`의 `registeredLineNumber`; `lib/server/photon.ts`의 `photonRegistrar` |
| D2 | 코드는 Photon이 배정한 번호로 보내며 `imessage_links.line_number`로 보관합니다 | 항상 `PHOTON_LINE_NUMBER` | 제안서; 설계 2 | `imessage-links.ts`, `imessage-start.ts`, `requester-imessage-links.ts`의 상태 리더 |
| D3 | 랜딩 리디자인의 전화번호 입력란(d3ca3be8)을 잉크 화면에서는 잉크 모양으로, 카드에서는 PR #23의 카드 모양으로 | 새 입력란 | 제안서; 설계 3 | `apps/web/app/_components/ink/number-form.tsx` |
| 2026-10-20 스파이크, 다시 읽음 | `Target not allowed for this project`는 수신자가 먼저 쓰지 않았다는 것만이 아니라 등록된 사용자가 아니라는 뜻이었으며, 공유 회선에서는 먼저 쓰는 것이 필요하지만 충분하지는 않습니다 | — | 이슈 #94 | — |

## `guest-whatsapp-link`

[제안서](../../openspec/changes/archive/2026-11-24-guest-whatsapp-link/proposal.md#decisions)가 이슈 #117에 대한 사용자의 요청에 따라 변경을 작성한 세션에서 2026-11-04에 결정한 D1–D4를 기록합니다. 이는 `host-whatsapp-channel`이 범위에서 뺐던(그 비목표와 위의 2026-11-02 Android 결정) WhatsApp을 통한 요청자 메시징을 범위에 넣고, `imessage-number-registration` 설계 1의 "WhatsApp 시도는 번호를 받지 않는다"를 뒤집습니다. 아직 팀원 검토를 받지 않았습니다.

| # | 선택 | 대안 | 기록된 위치 | 바꾸는 방법 |
|---|---|---|---|---|
| D1 | `requester_imessage_bindings`에 `channel` 열(기본 `imessage`, `whatsapp`)을 추가합니다. `imessage_links_request_channel`은 게스트의 시도에 `whatsapp`을 허용하고, `imessage_links_line_number_channel`은 `line_number`를 iMessage 시도에 유지합니다 | `requester_whatsapp_bindings` 테이블(라우팅, 연결 해제, 수정된 요청으로의 이동, 정리가 중복됨) | 제안서; 설계 1 | `supabase/schemas/app/tables/requester_imessage_bindings.sql`, `imessage_links.sql`; `lib/server/imessage-outbox.ts`의 `ownerChannel` |
| D2 | 게스트의 WhatsApp 행은 게스트의 마지막 메시지(연결 메시지 포함)로부터 23시간 50분 이내에만 일반 텍스트로 발송되며, 그 밖에는 `window_closed`로 억제되고 다른 것은 발송되지 않습니다. 게스트용 템플릿도 답장 버튼도 없습니다 | 게스트용 템플릿(Meta 검토가 필요하고 예약 이메일이 담는 것을 반복함) | 제안서; 설계 3 | `lib/server/imessage-outbox.ts`의 `createImessageSendHandler`에 있는 요청자 바인딩 창 확인 |
| D3 | 모든 WhatsApp 연결 시작(호스트 연결 단계, Connect WhatsApp 카드, `/?flow=whatsapp`, 게스트 카드)은 번호를 묻고 `photonRegistrar`로 등록합니다. 배정된 번호는 저장하지 않으며 코드는 `PHOTON_WHATSAPP_NUMBER`로 보냅니다 | `imessage-number-registration` D1이 남겨 둔 대로 번호 없는 WhatsApp | 제안서; 설계 4 | `lib/server/imessage-links.ts`의 `attemptLineNumber` |
| D4 | 각각이 구성된 곳에서 **Get updates in iMessage**와 **Get updates in WhatsApp**이 있는 게스트 카드 하나; 요청당 한 번에 하나의 링크; WhatsApp에는 연락처 카드 없음; Telegram은 호스트 전용으로 유지 | 다른 컴퓨터에서 호스트의 카드가 묻듯 채널 질문 먼저 | 제안서; 설계 2 | `apps/web/app/_components/requester/cards.tsx`의 `ImessageUpdates` |

### 구현 결정

| 결정 | 선택 | 대안 | 기록된 위치 | 바꾸는 방법 |
|---|---|---|---|---|
| 게스트 창의 시작 | 확인하면 호스트 바인딩처럼 바인딩의 `last_inbound_at`을 연결 메시지의 수신 시각으로 설정합니다. 수정된 요청으로 옮겨진 바인딩은 채널을 유지하며 이동 시점에 창이 시작되는데, 이는 게스트의 메시지가 일으킵니다 | 게스트가 다시 쓸 때까지 null로 둠(환영 메시지가 억제됨) | 설계 3 | `lib/server/requester-imessage-bindings.ts`의 `bindRequester`; `lib/server/revised-requests.ts`의 `moveChannel` |
| 채널별로 보관되는 번호 | 연결 단계와 Connect 카드는 방문 동안 입력한 번호를 채널별로 유지하므로 채널을 전환하면 다시 묻습니다 | 두 채널에 번호 하나 | 설계 4 | `apps/web/app/_components/ink/link-step.tsx`, `imessage/imessage-card.tsx` |
| 모호한 발신자 답장 | 대화가 여러 개인 발신자에게 선택하라고 묻는 답장은 수신 확인의 채널로 나갑니다 | 기본 iMessage 채널(WhatsApp 발신자는 절대 받지 못함) | 설계 1 | `lib/server/imessage-receipts.ts`의 `processReceipt` |

## `channel-actions-in-words`

[제안서](../../openspec/changes/channel-actions-in-words/proposal.md#decisions)가 자연어가 모든 곳에서 모든 것에 작동해야 한다는 사용자의 결정(이슈 #148, #137과 #138을 포함)에 따라 변경을 작성한 세션에서 2026-11-04에 결정한 D1–D5를 기록합니다. 이는 `host-imessage-channel` D23(말로 하는 승인)과 D26(말로 하는 전환)을 확장하며 아직 팀원 검토를 받지 않았습니다.

| # | 선택 | 대안 | 기록된 위치 | 바꾸는 방법 |
|---|---|---|---|---|
| D1 | `decline_request`, `share_changes`, `dismiss_changes`, `confirm_settings`는 각각 입력이 채널 수신 확인에서 와서 그 접두사를 가진 턴에 대해서만, 현재 버전, 대기 중인 제안 또는 설정 검토에 대해서만, 열린 요청에 대해서만, 한 번만 동작합니다. 설정의 `list_host_requests`는 웹에서도 동작합니다 | 결정마다 되읽기 확인(D23이 승인에 대해 거부함) | 제안서; 설계 1 | `lib/server/host-review-tools.ts`, `lib/server/setup-channel-tools.ts`, `agent/tools/request.ts`와 `setup.ts`, `agent/instructions/host-imessage.ts` |
| D2 | 정확한 명령은 어떤 모델 턴보다 먼저 광고 없이 계속 작동합니다 | 입력한 명령어를 Thyme에 전달(답장 버튼, Telegram 메뉴, `setup`과 `request <ref>`가 기록하는 선택을 깨뜨림) | 제안서; 설계 2 | `lib/server/imessage-commands.ts`의 `parseCommand`와 `executeCommand` |
| D3 | 고정된 답장, 도움말, 요약, 설정 검토 중 명령을 명시하는 것은 없습니다. 각각 Thyme에게 무엇을 말할지 알려 주거나 브라우저를 안내하며, 연결 해제는 `/app`의 **Unlink**를 안내하되 `stop`은 여전히 작동합니다 | 말 옆에 명령을 답장에 유지 | 제안서; 설계 3 | `lib/server/channel-texts.ts` |
| D4 | 영어와 한국어의 고정된 답장, 호스트 알림, 버튼 제목: 한글은 한국어, 다른 글자는 영어이며, 명령, 탭, 알림은 호스트가 Thyme에 보낸 최신 메시지를 따릅니다 | 모든 고정 답장을 Thyme에 넘김(버튼을 담을 수 없는 탭당 모델 턴) | 제안서; 설계 4 | `lib/server/channel-language.ts`, `channel-texts.ts` |
| 요청의 대화에서의 설정 (이슈 #367, 2026-11-23) | 호스트 검토 도구의 `read_settings`와 `change_settings`는 연결된 대화에서 온 턴에 대해 `read_setup_state`와 `draft_settings`를 실행하므로, 선호 장소 같은 저장된 설정을 요청을 떠나지 않고 바꿀 수 있습니다. 준비된 호스트의 변경은 즉시 저장됩니다 | Thyme에게 먼저 설정으로 전환하라고 안내(호스트가 변경을 두 번 써야 함) | 설계 1 | `lib/server/setup-tools.ts`의 `authorizeSetupTool`과 `changeSettingsFromRequestForTool`, `agent/tools/request.ts`, `agent/instructions/host-imessage.ts` |
| D5 | 대화가 여러 개이고 현재 선택이 없는 발신자는 자신의 말이 지칭하는 대화에 도달합니다(자신이 호스트라고 말함, 또는 게스트 요청의 참조나 호스트의 이름을 한 단어로). 지나가듯 언급한 역할은 아무것도 지칭하지 않으며, 그렇지 않으면 질문이 메시지의 언어로 각 대화를 명시합니다 | 기본적으로 호스트 자신의 대화로 전달; 라우팅 전에 메시지를 분류하는 모델 호출 | 제안서; 설계 5 | `lib/server/imessage-receipts.ts`의 `namedConversation`과 `processReceipt` |

## `agent-decisions-in-words`

[제안서](../../openspec/changes/archive/2026-11-24-agent-decisions-in-words/proposal.md#decisions)가 자연어가 에이전트를 포함해 모든 곳에서 작동한다는 사용자의 결정(이슈 #149)에 따라 변경을 작성한 세션에서 2026-11-04에 결정한 D1–D4를 기록합니다. 이는 `agent-access` D9를 뒤집고 `host:decide`에 대한 그 D3의 문구를 수정합니다. 아직 팀원 검토를 받지 않았습니다.

| # | 선택 | 대안 | 기록된 위치 | 바꾸는 방법 |
|---|---|---|---|---|
| D1 | `approve_proposal`과 `decline_request`가 `request_host_decision`을 대체하며, 명령의 보호 장치(현재의 합의된 버전, 열린 요청, 예상 리비전, 승인된 버전당 예약 하나)와 함께 `runAsGrant`를 통해 웹 버튼의 `request.approve`와 `request.decline`을 실행합니다 | `request_host_decision`을 그 옆에 유지; `decision` 필드가 있는 하나의 `decide` 도구 | 제안서; 설계 1; `agent-interfaces` 델타 "Host decisions in the host's words" | `lib/server/agent-host-tools.ts`의 `HOST_TOOLS` |
| D2 | 필수 `hostInstruction`(다듬은 뒤 1~500자, 저장하지 않음)이 호스트의 말을 담습니다. 두 도구 모두 `expectedRevision`이 필수이며, 설명, 서버 지침, `/SKILL.md`는 호스트가 분명히 말할 때만, 에이전트의 판단이나 요청자의 말로는 절대, 조건을 붙여서는 절대 하지 않는다고 말합니다 | MCP elicitation; 말 저장; 불리언 `confirmed` | 제안서; 설계 2 | `agent-host-tools.ts`의 `hostInstructionSchema`; `lib/server/agent-mcp.ts`의 `INSTRUCTIONS`; `lib/server/entry-documents.ts`의 `hostEntryDocument` |
| D3 | `host:decide`는 두 도구를 허용하며, 그 동의 문구는 "Approve and decline requests when you tell the agent to"가 되고, 이를 가진 기존 권한 부여도 이를 얻습니다 | 새 범위; 변경 이후에 만든 권한 부여만 | 제안서; 설계 3; `agent-client-authorization` 델타 "Role-bound permission scopes" | `lib/contracts/agent-access.ts`의 `SCOPE_DESCRIPTIONS`, 동의 페이지, `connected-agents.tsx` |
| D4 | CLI는 `fmat call approve_proposal`과 `fmat call decline_request`로 이에 도달하며, 새 하위 명령은 없습니다 | `fmat approve`와 `fmat decline` | 제안서; 설계 4 | `cli/src/app.ts` |

## `guest-time-place-pairs`

[설계](../../openspec/changes/archive/2026-11-23-guest-time-place-pairs/design.md)가 반복 4 킥오프(2026-11-08)의 이슈 #182에 대해 변경을 작성한 세션에서 2026-11-14에 결정한 이 선택들을 기록합니다. 아직 팀원 검토를 받지 않았습니다.

| # | 선택 | 대안 | 기록된 위치 | 바꾸는 방법 |
|---|---|---|---|---|
| D1 | 장소가 없는 대면 요청은 호스트가 확정한 장소, 그다음 지역(최대 여섯 개)과 짝지어집니다. 요청된 장소, Decide per meeting, 온라인 회의는 장소 하나 또는 없음을 유지합니다 | 게스트의 장소도 호스트의 것과 짝짓기; 캘린더 분석에서 가져온 장소 | 설계 1 | `lib/server/evaluation.ts`의 `hostPlaces` |
| D2 | 각 빈 시간은 바쁜 시간에 대해 한 번, 이동에 대해 장소마다 한 번 확인합니다. 후보 40개 제한은 짝을 세며 시작 시각, 그다음 장소 순으로 정렬합니다. 같은 날 이동 순위는 짝에 적용되지 않습니다 | 40개 시간에 모든 장소 확인; 장소 우선 순서 | 설계 2 | `lib/server/feasibility.ts`의 `plan()` |
| D3 | 짝 ID는 장소 인덱스(`-p<index>`)를 덧붙이며, 게스트는 어떤 시간의 두 번째 짝보다 먼저 각 시간의 첫 번째 짝을 봅니다 | 시간과 장소의 별도 선택; 시간당 짝 하나만 | 설계 3과 4 | `candidateId`, `requesterProjection` |
| D4 | 다른 지역은 검토 카드를 통해 요청의 장소가 됩니다. 실현 가능한 것이 없으면 메시지가 장소를 명시하고 사유는 주지 않으며, 기존의 시간당 10건 평가 한도가 이를 포괄합니다 | 지역별 별도 한도; 게스트의 장소 옆에 호스트의 장소 제시 | 설계 5와 6 | `lib/contracts/feasibility.ts`의 `noMatchMessage`, `agent/instructions/requester.ts` |
| D5 | 합의의 재확인과 예약 재검증은 제안 자신의 장소를 확인합니다 | 그 시간에 호스트의 모든 장소 재확인 | 설계 7 | `EvaluateOptions.place`; `agreeCommand`, 예약 작업 |

## `same-day-trips`

[설계](../../openspec/changes/archive/2026-11-23-same-day-trips/design.md)가 이슈 #103에 대한 이 선택들을 기록합니다. 엔진 결정(1–5)은 PR #106에서 출시되었고, 설정 결정(6–7)은 이를 구현한 세션에서 2026-11-14에 결정했으며 아직 팀원 검토를 받지 않았습니다.

| # | 선택 | 대안 | 기록된 위치 | 바꾸는 방법 |
|---|---|---|---|---|
| D1 | **Group trips by day**는 호스트의 선호이며 기본적으로 꺼져 있고 그것이 생기기 전에 확정된 모든 정책에서도 꺼져 있습니다. 대면 후보의 순서를 정하며 후보를 제거하지는 않습니다 | 먼 날을 걸러내는 필터; 기본적으로 켜기 | 제안서; 설계 1; `meeting-feasibility` 델타 "Same-day trip preference" | `lib/contracts/setup.ts`의 `groupTripsOf` |
| D2 | 멀다는 것은 선호 지역에서 30분을 넘는 것이고 가깝다는 것은 15분 이내이며, 이는 이동 확인의 Routes 추정치와 캐시를 호스트의 이동 수단으로 사용해 판단합니다. 추정치가 없으면 날의 순위를 매기지 않습니다 | 직선 거리(이동 확인과 달라지고 좌표가 필요함); 위치를 절대 보지 못하는 모델 순위 신호 | 설계 2 | `lib/server/feasibility.ts`의 `TRIP_FAR_MINUTES`, `TRIP_NEAR_MINUTES` |
| D3 | 이동 순위는 주간 한도 뒤, 요청자의 선호와 날짜 분산 앞에 옵니다 | 주간 한도 앞; 요청자의 선호 뒤 | 설계 3 | `plan()`의 가중 정렬 |
| D4 | `groupTrips`는 선택적 설정 필드로, 대면 또는 둘 다 모드에서만 저장되고, 장소를 회의마다 정하는 경우가 아니면 이동 버퍼 뒤의 별도 단계로 웹에서 묻고, 웹 검토와 연결된 채팅의 설정 검토에 표시되며, 채팅 설정에서는 묻지 않습니다 | 필수 대면 답변; 위치에 장소가 있을 때만 저장 | 설계 6; `host-setup` 델타 "Same-day trip setting" | `lib/contracts/setup.ts`의 `IN_PERSON_OPTIONAL_FIELDS`; `apps/web/app/_components/setup/steps.ts`의 `setupSteps` |
| D5 | 스캔은 가장 자주 나오는 장소가 아닌 다른 날에도 나타나는 장소에서 대면 일정이 있었던 날이 최소 이틀일 때 이를 켜라고 제안하며, 장소 텍스트로 판단하고 횟수로만 저장합니다. 호스트가 확인한 뒤에야 정책이 됩니다 | 선호 지역이 생기기 전 스캔 중의 경로 추정; 호스트의 위치 답변과 비교 | 설계 7; `host-setup` 델타 "Same-day trip suggestion" | `lib/server/analysis.ts`의 `tripEvidence`와 `suggestFromEvidence` |

## 제품 언어

Dohyeon Park이 2026-11-16에 이를 결정하여, 2026-11-14 UAT 회의가 [이슈 #200](https://github.com/snuhcs-course/swpp-2026-project-team-01/issues/200)에 열어 둔 질문, 즉 고정 문구가 영어가 되면 어시스턴트의 답장도 영어가 되는지를 마무리했습니다. 아직 팀원 검토를 받지 않았습니다.

| # | 선택 | 대안 | 기록된 위치 | 바꾸는 방법 |
|---|---|---|---|---|
| — | 고정된 제품 문구와 이메일은 영어만 씁니다. 페이지, 카드, 영수증, 고정된 채팅 답장, 알림, 버튼 제목입니다. 어시스턴트(웹의 Thyme, 연결된 iMessage, WhatsApp, Telegram 채팅, MCP나 CLI를 통한 에이전트)는 사람이 쓰는 언어로 답합니다. 이는 이슈 #178과 #179에서 요청한 "영어와 한국어 사본"과 `channel-actions-in-words` D4의 한국어 고정 답장을 대체합니다 | 어시스턴트의 답장도 영어(대화가 언어를 바꾸지 않음); 요청의 언어를 따르는 고정 문구(한 스레드에서 언어가 섞임, 이슈 #200) | PRD FR-27과 10절 "Supported languages"; 이슈 #200 | PRD 먼저. 고정 문구: `lib/server/booking-emails.ts`, `lib/server/email-templates.ts`, `apps/web/app/_components/guest/guest-workspace.tsx`, `lib/server/channel-language.ts`, `channel-texts.ts`. 어시스턴트 답장: `agent/instructions/base.md`, `host-setup.ts`, `host-imessage.ts`, `requester.ts` |

2026-11-16 현황: PR #217이 랜딩과 호스트 설정을 영어 전용으로 만들었습니다. 게스트 이메일, 게스트 워크스페이스의 고정 메시지, 연결된 채팅의 고정 답장은 여전히 요청 또는 호스트의 언어를 따릅니다. 이슈 #200이 그 작업을 추적하며 `email-delivery`와 `meeting-requests` 명세, 에이전트 구성, 호스트 온보딩 흐름이 함께 바뀝니다. 어시스턴트는 이미 사람의 언어로 답하며 `agent/instructions/base.md`는 영어 또는 한국어를 명시합니다.

## `guest-email-and-agree-notices`

[제안서](../../openspec/changes/archive/2026-11-23-guest-email-and-agree-notices/proposal.md#decisions)가 저장소 소유자가 [이슈 #332](https://github.com/snuhcs-course/swpp-2026-project-team-01/issues/332)에서 반송 후 주소 변경, 확인 이메일에 대한 답장이 Thyme에 도달하는 것, 채팅에서의 재전송을 구축하기로 결정한 뒤, 그리고 [이슈 #179](https://github.com/snuhcs-course/swpp-2026-project-team-01/issues/179)로부터 변경을 작성한 세션에서 2026-11-23에 결정한 D1–D4를 기록합니다. 이는 배포에 대화형 받은편지함이 있는 곳에서 `host-review-and-booking` D10의 요청자 확인 이메일에 대한 Reply-To를 대체합니다. 아직 팀원 검토를 받지 않았습니다.

| # | 선택 | 대안 | 기록된 위치 | 바꾸는 방법 |
|---|---|---|---|---|
| D1 | **Change email**은 연락처가 확인되지 않았고 가장 최근의 생성 이메일이 거부되었거나 억제된 경우에만 가능합니다 | 페이지에서 언제든 변경 | 제안서; 설계 1 | `lib/server/contact-confirmation.ts`의 `changeEmailCommand`와 `contactChangeAllowed`; `apps/web/app/_components/requester/cards.tsx`의 `SentLine` |
| D2 | 게스트의 확인 이메일은 제품 받은편지함으로 답장하며, 답장은 발신자가 전달의 수신자이자 요청의 연락처인 것으로 매칭되고, In-Reply-To나 References가 확인 이메일을 고릅니다 | 요청별 답장 주소(AgentMail 받은편지함은 제공하지 않음); 제목으로 매칭 | 제안서; 설계 2 | `lib/server/booking-notices.ts`의 `enqueueConfirmations`; `lib/server/email-receipts.ts`의 `confirmationReply` |
| D3 | 어시스턴트의 재전송은 확인된 주소로만 갑니다 | 확인되지 않은 연락처에 생성 이메일 재전송 | 제안서; 설계 3 | `lib/server/link-resend.ts`의 `resendLinkCommand`; `agent/tools/request.ts`의 `resend_booking_link` |
| D4 | 합의된 버전과 게스트 바인딩마다 합의 알림 하나, 영어만 | 버전마다 하나(합의 후에 연결한 게스트가 놓침) | 제안서; 설계 4 | `lib/server/imessage-notices.ts`의 `enqueueAgreementNotice`; `lib/server/agreement-notice.ts` |

## `guest-telegram-link`

> 나중에 제거됨: Telegram 채널은 2026-12-04에 폐기되었습니다([`remove-telegram-channel`](../../openspec/changes/archive/2026-12-08-remove-telegram-channel/proposal.md), #653; [Telegram 채널 폐기](#telegram-channel-dropped) 참조). 이 절은 당시에 내린 결정을 기록합니다.

[제안서](../../openspec/changes/archive/2026-11-24-guest-telegram-link/proposal.md#decisions)가 WhatsApp이 숨겨진 뒤 게스트가 Telegram에서 업데이트를 받게 해 달라는 사용자의 요청(#221; 추적 이슈 #227)에 따라 변경을 작성한 세션에서 2026-11-16에 결정한 D1–D6을 기록합니다. 이는 `host-telegram-channel`이 범위에서 뺐던 Telegram을 통한 요청자 메시징을 범위에 넣고 `guest-whatsapp-link` D4의 "Telegram은 호스트 전용으로 유지"를 대체합니다. 아직 팀원 검토를 받지 않았습니다.

| # | 선택 | 대안 | 기록된 위치 | 바꾸는 방법 |
|---|---|---|---|---|
| D1 | `requester_imessage_bindings.channel`이 `telegram`을 받아들이고 바인딩은 `sender_name_ciphertext`에 봉인된 Telegram 이름을 유지하며 `clear_sender_name`이 발신자와 함께 이를 지웁니다. 모든 채널이 허용되므로 `imessage_links_request_channel`은 삭제됩니다 | `requester_telegram_bindings` 테이블 | 제안서; 설계 1 | `supabase/schemas/app/tables/requester_imessage_bindings.sql`, `imessage_links.sql`, `triggers/imessage_clear_sender_name.sql` |
| D2 | `TELEGRAM_BOT_USERNAME`이 설정된 곳의 **Get updates in Telegram**은 번호도 등록도 없으며, 대기 중인 카드는 봇과 코드만 명시합니다 | 번호 요청(Telegram은 봇에 번호를 절대 알려 주지 않음) | 제안서; 설계 2 | `apps/web/app/_components/requester/cards.tsx`의 `ImessageUpdates`; `createRequesterImessageLinkCommand` |
| D3 | 비공개 채팅의 `/start <code>` 또는 코드만 보내면 요청의 Telegram 시도가 완료되며, **Confirm and link**까지 답장은 없습니다 | 수신 확인 답장(게스트가 확인하기 전에 봇이 쓰게 됨) | 제안서; 설계 3 | `lib/server/imessage-links.ts`의 `receiveLinkCode` |
| D4 | 게스트와 연결된 발신자의 Telegram 텍스트와 `/` 명령은 `[Telegram] ` 표시와 함께 게스트 iMessage처럼 라우팅되며, 버튼 탭은 게스트에게 절대 도달하지 않고, 연결된 게스트의 `/start`만 있는 것은 무시됩니다 | Telegram을 호스트 전용으로 유지 | 제안서; 설계 4 | `lib/server/imessage-receipts.ts`의 `processReceipt`와 `telegramLinking` |
| D5 | 차단 업데이트는 발신자의 Telegram 게스트 바인딩을 끝내고, `blocked`로 거부된 발송은 그것이 향한 바인딩을 끝내며 대기열에 있던 것을 억제합니다 | 게스트가 연결 해제할 때까지 바인딩 유지 | 제안서; 설계 5 | `lib/server/imessage-outbox.ts`의 `endBlockedRequesterBindings` |
| D6 | Telegram의 게스트에게는 버튼, 입력 중 표시, 반응, 연락처 카드, 창이 없습니다 | 게스트에게 호스트의 Telegram 부가 기능 제공 | 제안서; 설계 6 | `lib/server/imessage-outbox.ts`, `imessage-receipts.ts` |

## `post-booking-changes`

[제안서](../../openspec/changes/post-booking-changes/proposal.md#decisions)와 [설계](../../openspec/changes/post-booking-changes/design.md)가 이슈 #234(예약 후 재협상, #169)에 대한 이 선택들을 기록합니다. 사용자는 2026-11-16에 제품이 예약된 회의의 취소와 변경을 지원하며 취소가 먼저라고 결정했습니다. 변경을 작성한 세션이 같은 날 D1–D6을, 이를 마무리한 세션이 2026-11-24에 D7을 결정했으며, 아직 팀원 검토를 받지 않았습니다. PRD의 비목표 "예약 후 자동 일정 재조정과 취소"는 FR-43으로 대체됩니다.

| # | 선택 | 대안 | 기록된 위치 | 바꾸는 방법 |
|---|---|---|---|---|
| D1 | 어느 쪽이든 예약된 회의를 시작 시각까지 취소할 수 있습니다. 게스트는 어시스턴트에게 말로 또는 자신의 에이전트를 통해, 호스트는 `/app`의 **Cancel meeting**으로, 연결된 채팅에서 말로, 또는 `hostInstruction`이 있는 자신의 에이전트를 통해서입니다 | 시작 몇 시간 전의 마감; 호스트만 | 설계 1; `meeting-requests` 델타 "Cancelling a booked meeting" | `lib/server/booking-cancellation.ts`의 `cancelBookingCommand`; `lib/server/request-tools.ts`, `host-review-tools.ts`, `agent-requester-tools.ts`, `agent-host-tools.ts`의 도구 |
| D2 | 새로운 종료된 요청 상태 `cancelled`; 예약은 `host_cancelled` 또는 `requester_cancelled`로 취소되며 `confirmed_at`과 증거를 유지합니다 | 요청을 `booked`로 유지; 다시 열기 | 설계 2; `requests.sql`, `bookings.sql` | 스키마 파일과 새 마이그레이션; `lib/contracts/`의 `REQUEST_STATES`와 `BOOKING_FAILURES` |
| D3 | 명령이 커밋되고, `booking_cancel` 작업이 일정을 삭제하며(`sendUpdates=all`), 불확실한 결과는 최대 8회 재시도하고, 거부되거나 권한 부여를 잃으면 호스트에게 직접 삭제하라고 알립니다 | 명령 안에서 삭제; `cancelling` 상태 | 설계 3 | `createBookingCancelHandler`, `BOOKING_CANCEL_ATTEMPTS` |
| D4 | 취소하지 않은 쪽만 우리의 알림을 받습니다. 게스트는 `status_cancelled` 이메일과 채팅 메시지를, 호스트는 `booking_cancelled` 이메일과 채팅 메시지를 받으며, Google의 취소는 어느 쪽이든 게스트에게 도달합니다. 취소된 요청은 게스트가 이메일이나 iMessage로 다시 쓰면 새 요청으로 이어집니다 | 양쪽에 알림 | 설계 4; `email-delivery` 델타 | `lib/server/booking-notices.ts`, `booking-emails.ts`, `imessage-notice-job.ts`; `revised-requests.ts`의 `isRevisable` |
| D5 | 예약 후의 변경은 예약된 회의가 유지되는 동안 제안 흐름을 다시 열고 승인 시 같은 일정을 패치합니다 | 취소 후 다시 예약; 별도의 일정 재조정 흐름 | 설계 5; `meeting-requests` 델타 "Changing a booked meeting" | `lib/server/booking-cancellation.ts`의 `changeBookingCommand`; `lib/server/bookings.ts`의 `patchChange`와 `confirm` |
| D6 | 변경은 요청을 `negotiating`으로 다시 열며(기한: 7일 또는 회의 시작), 유지되는 확정 예약으로 인식합니다. `replaces_booking_id`가 있는 두 번째 예약 행이 일정 ID를 공유하고, 회의 자신의 일정은 바쁜 시간이 아니며, 철회, 거절, 만료는 회의를 유지합니다 | `rebooking` 요청 상태; 확정된 예약 행 편집 | 설계 5 | `lib/server/request-lifecycle.ts`의 `standingBookingOf`와 `dropChange`; `lib/server/evaluation.ts`의 `notOwnEvent`; `bookings.sql` |
| D7 | Google Meet을 더 이상 쓰지 않는 변경(대면 또는 게스트 자신의 링크)은 `conferenceData: null`로 일정을 패치해 Meet을 제거하고, 장소가 없는 변경은 일정의 위치를 비우며, Meet을 유지하는 변경은 기존 Meet을 유지하고, 게스트 자신의 링크를 쓰는 회의는 항상 그 링크를 보여 줍니다 | 일정에 Meet 유지(첫 구현); 일정을 삭제하고 다시 생성 | 제안서; 설계 5; `meeting-requests` 델타 "Online meeting changes to in person" | `lib/server/bookings.ts`의 `changePatchBody`; `lib/contracts/booking.ts`의 `bookingJoinUrl` |

## `self-service-account-deletion`

[설계](../../openspec/changes/archive/2026-11-24-self-service-account-deletion/design.md)가 이슈 #228에 대한 이 선택들을, 그 이슈의 제안 댓글에서 이를 구현한 세션에서 2026-11-16에 결정한 대로 기록합니다. 유예 기간과 예약된 회의의 처리는 그곳에서 열린 질문이었으며 이슈 소유자의 동의를 기다립니다.

| # | 선택 | 대안 | 기록된 위치 | 바꾸는 방법 |
|---|---|---|---|---|
| D1 | 호스트는 Settings에서 핸들(핸들이 없으면 Google 주소)을 입력해 삭제를 예약하며, Google로 로그인하면 취소되지 않는 한 7일 뒤에 실행됩니다 | 즉시 삭제; 채팅에서 삭제; 다른 유예 기간 | 제안서; 설계 1–3; `host-account-deletion` 델타 | `lib/server/account-deletion.ts`의 `DELETION_GRACE_DAYS` |
| D2 | 일정은 `host_accounts.deletion_due_at`과, 기한이 여전히 계정의 것일 때만 실행되는 지연된 `host_deletion` 작업 하나입니다 | pg_cron 스윕; 모든 자격 확인이 읽어야 하는 `pending_deletion` 상태 | 설계 1 | 열, `createHostDeletionHandler`, 새 마이그레이션 |
| D3 | 작업은 `self-service`로 감사되는 `app.operator_delete_host`를 실행하며, 그 함수는 이제 일정을 지웁니다 | 두 번째 삭제 함수 | 설계 4 | `supabase/schemas/app/functions/data_deletion.sql` |
| D4 | 예약된 회의는 취소되지 않습니다. 열린 요청은 종료되고 그 게스트는 이메일을 받으며, 호스트는 예약, 취소, 실행 시 이메일을 받고, 계정 이메일에는 요청이 없으며 끝난 뒤 30일에 삭제됩니다 | 호스트를 위해 캘린더 일정 취소; 채팅의 게스트에게 알림 | 제안서; 설계 5 | `lib/server/account-emails.ts`, `accountEmailCurrent`, `account_emails` 보존 규칙 |
| D5 | 예약하면 Supabase의 전역 범위로 모든 세션에서 로그아웃합니다 | 세션을 유지하고 취소 버튼 제공 | 설계 2 | `createAccountDeletionHandler` |
| D6 | 채팅과 MCP 서버는 절대 삭제하지 않으며 `/app?settings=account`를 보냅니다 | 확인 뒤의 삭제 도구 | 설계 6 | `agent/instructions/base.md`, `host-imessage.ts`, `lib/server/agent-mcp.ts` |

## `host-preference-notes`

저장소 소유자가 2026-11-23에 [이슈 #53](https://github.com/snuhcs-course/swpp-2026-project-team-01/issues/53)을 결정했습니다. 구축하기로 했습니다. [제안서](../../openspec/changes/archive/2026-11-23-host-preference-notes/proposal.md)와 [설계](../../openspec/changes/archive/2026-11-23-host-preference-notes/design.md)가 나머지를 기록하며, 아래의 구현 선택은 아직 팀원 검토를 받지 않았습니다.

| # | 선택 | 대안 | 기록된 위치 | 바꾸는 방법 |
|---|---|---|---|---|
| 범위(소유자) | 호스트는 설정, Settings, 메신저의 말로 지정하는 Thyme용 자유 텍스트 노트를 가집니다. 게스트의 어시스턴트는 이를 제안을 구성하는 데에만 사용하며, 절대 인용하지 않고, 설정을 넘어서는 규칙으로 취급하지 않으며, 제안이 보여 주는 것 이상을 드러내지 않습니다. 이는 `guest-flow-completion`의 U13을 다시 엽니다 | `read_request`를 호스트가 모든 게스트에게 제공하는 것으로 한정 | 제안서 | — |
| 저장 | `host_accounts.assistant_notes`와 `assistant_notes_updated_at`을 `setup.save_assistant_notes`가 즉시 저장합니다. 답하기 전까지 null이고 없음이면 빈 값이며, 계정이 삭제로 표시되면 트리거가 지웁니다 | 설정 초안 필드(아무것도 일정에 반영하지 않는 텍스트에 확인과 캘린더 재확인이 필요함); 첫 확인 전에는 없는 `host_settings` 열; `app.operator_delete_host` 편집 | 설계 1–2; 마이그레이션 `20261123064947_host_assistant_notes` | `lib/server/host-notes.ts`, `supabase/schemas/app/tables/host_accounts.sql` |
| 게스트 보기 | 요청자 `read_request`만, `host.notes: { quoted, use }`로 제공하며 카드, 이메일, 호스트 검토 어시스턴트, MCP나 CLI를 통한 에이전트에는 제공하지 않습니다 | 모든 게스트 쪽 화면에 제공 | 설계 3 | `guestNotesView`, `agent/instructions/requester.ts` |
| 설정 단계 | 마지막 단계이며 선택 사항으로, **No notes**와 **Skip for now**가 있고 최신 저장에 대한 영수증 하나가 있습니다 | 회의 모드 앞의 단계 | 설계 4 | `apps/web/app/_components/setup/steps.ts`, `assistant-notes-card.tsx` |

## `guest-account-history`

[설계](../../openspec/changes/archive/2026-11-23-guest-account-history/design.md)가 이슈 #48과 #233, 그리고 #228의 게스트 부분에 대한 이 선택들을 #48과 #233에 대한 저장소 소유자의 결정에 따라 2026-11-23에 결정한 대로 기록합니다.

| # | 선택 | 대안 | 기록된 위치 | 바꾸는 방법 |
|---|---|---|---|---|
| D1 | 삭제되지 않은 계정과 매칭된 종료된 요청은 계정이 존재하는 동안 유지됩니다. 계정을 삭제하면 매칭이 제거되고 90일 규칙이 다시 적용됩니다 | 요청의 `retain_until` 열; 대화를 계정 테이블로 복사 | 설계 1; `guest-account-history` "Account-owned request history" | `supabase/schemas/app/functions/cleanup_retained_records.sql`과 새 마이그레이션 |
| D2 | 열려 있지 않은 보낸 요청은 계정을 확인하는 경로에서 Requests에 읽기 전용으로 대화를 보여 주며, 에이전트는 활성 계정이 요청을 소유하는 동안에만 그 읽기를 제공합니다 | 요청별 링크를 살려 둠; 별도의 이력 페이지 | 설계 2 | `lib/server/host-request-routes.ts`의 `createSentRequestConversationHandler`; `lib/server/eve-auth.ts`의 `guestMayUse` |
| D3 | `app.operator_delete_host`는 `account_requests_close` 작업 하나를 게시하며, 이 작업은 계정의 열린 보낸 요청을 철회하고 앞으로의 예약된 회의를 요청자로서 취소합니다 | SQL에서 종료; Settings 작업에서만 종료 | 설계 3 | `supabase/schemas/app/functions/data_deletion.sql`; `lib/server/account-requests-close.ts` |
| D4 | 계정 자체의 Google 권한 부여는 연결을 끊거나 삭제될 때까지 지속되며, 요청 종료는 그 요청의 선택만 지웁니다 | 계정 권한 부여의 만료 | 설계 4 | `lib/server/request-lifecycle.ts`의 `closeRequest` |
| D5 | `delete-host`는 핸들이 없는 계정에 대해 Google 주소를 받아들입니다 | 별도의 `delete-guest` 명령 | 설계 5 | `lib/server/data-deletion.ts` |

## `link-on-code`

[제안서](../../openspec/changes/link-on-code/proposal.md#decisions)와 [설계](../../openspec/changes/link-on-code/design.md)가 이슈 #412(호스트 연결)와 #383(게스트의 Telegram 연결)에 대한 이 선택들을 기록합니다. 저장소 소유자가 2026-11-23에 D1을 결정했고, D2~D5는 그 결정으로부터 변경을 작성한 세션에서 구체화했습니다. 이들은 `host-imessage-channel` D3, D15, D19, `host-whatsapp-channel` D12, `host-telegram-channel` D13, `guest-flow-completion` D1, `guest-telegram-link` D3의 브라우저 확인을 대체합니다.

| # | 선택 | 대안 | 기록된 위치 | 바꾸는 방법 |
|---|---|---|---|---|
| D1 | 시도의 채널에서 직접 대화로 온 대기 중이고 만료되지 않은 코드는 iMessage, WhatsApp, Telegram의 호스트와 게스트 시도 모두에서 도착하는 즉시 발신자를 바인딩하며, 메신저는 연결됨 메시지(설정 중인 호스트에게는 설정으로 이어지는 환영 메시지)를 받고 코드를 보여 준 페이지는 스스로 **Linked**로 넘어갑니다. **Is this you?**, **Is this your Telegram?**, **Confirm and link**, **This isn't me**, 확인 명령은 사라졌고, 에이전트가 이끄는 `/connect/link` 페이지는 연결되었다고만 말합니다 | **Confirm and link**(브라우저로 돌아가는 추가 이동) 유지; "브라우저로 돌아가세요"라고만 말하는 답장(#398도 거부함) | 제안서; 설계 1 | `lib/server/imessage-links.ts`, `lib/server/requester-imessage-links.ts`의 `receiveLinkCode` |
| D2 | 복구: 연결된 화면은 발신자를 명시하고 호스트에게 **Not my number — unlink**(Telegram에서는 **Not my Telegram — unlink**)를, 게스트에게 기존 **Unlink …**를 제공하며, 이는 `imessage.unlink` 또는 `request.imessage_link.unlink`를 실행하고, 그 뒤 사람이 새 코드를 만듭니다 | 모든 연결마다 게스트에게 이메일(#383의 제안), 나중으로 미룸 | 제안서; 설계 2 | `apps/web/app/_components/ink/link-step.tsx`, `imessage/imessage-card.tsx`, `requester/cards.tsx` |
| D3 | 확인을 대신하는 것: 코드는 일회용(사용되었거나 무효화되었거나 대체된 코드는 다시 연결되지 않음)이고, 15분간 유효하며, 그것을 보여 준 로그인한 계정, 요청 또는 시작의 브라우저가 소유하고, 소유자당 시간당 5개로 제한되며, 그룹, 다른 채널, 다른 호스트가 쥔 발신자에게서 오면 무효화됩니다 | 더 짧은 만료(앱을 전환하는 사람에게 시간이 필요하고 위험 구간은 사람이 자신의 코드를 보내기 전의 시간뿐임) | 제안서; 설계 3 | `lib/server/imessage-links.ts`의 `IMESSAGE_LINK_LIMITS` |
| D4 | 연결된 화면은 번호를 `•••• 1234`로, Apple ID 이메일은 전체로, Telegram 발신자는 이름과 @username으로 보여 줍니다. 로그인 전 iMessage 시작 화면은 여전히 발신자를 전부 보여 줍니다 | 번호 전체(#118이 원한 것은 사람이 확인 전에 점검할 수 있게 하는 것뿐이었음) | 제안서; 설계 4 | `lib/contracts/imessage.ts`의 `maskedSender` |
| D5 | 아직 호스트가 없는 랜딩의 iMessage 시작에서 온 코드는 `received`로 기록되며, 그 브라우저의 Google 로그인(`claimStartedLink`) 또는 Thyme의 로그인 링크(`claimContinuedLink`)가 `bindReceivedAttempt`를 통해 이를 바인딩하고, 코드가 도착하지 않았던 시작은 호스트의 대기 중인 시도가 됩니다 | 아직 계정이 없을 때 호스트 없이 바인딩 | 제안서; 설계 5 | `lib/server/imessage-start.ts`, `lib/server/imessage-links.ts`의 `bindReceivedAttempt` |

D1과 D3과 함께 받아들인 남은 위험: 소유자가 보내기 전에 유출된 코드(어깨너머로 본 화면, 전달된 스크린샷, 복사된 시작 링크나 QR 코드)는 먼저 보내는 누구든 연결합니다. 게스트의 경우 그 발신자는 요청의 업데이트를 받고 게스트로서 답장할 수 있는데, 이는 예약 링크를 가진 사람이 이미 웹에서 할 수 있는 일입니다. 호스트의 경우 그 번호는 호스트가 연결을 해제할 때까지 회의 승인을 포함해 메신저에서 호스트를 대신해 행동할 수 있습니다. 페이지는 잘못된 발신자의 마지막 네 자리나 이름을 즉시 보여 주고, **Not my number — unlink**가 바인딩을 끝내며, 호스트 자신의 이전 코드가 담긴 메시지는 거부를 받고, 새 코드가 올바른 번호를 연결합니다.

## `imessage-onboarding-calendar-consent`

[제안서](../../openspec/changes/imessage-onboarding-calendar-consent/proposal.md#decisions)가 이슈 #407에 대해 이슈가 제안한 수정을 바탕으로 이를 구현한 세션에서 구체화한 이 선택들을 기록합니다.

| # | 선택 | 대안 | 기록된 위치 | 바꾸는 방법 |
|---|---|---|---|---|
| D1 | iMessage 대화를 연결하는 Google 로그인(iMessage 시작 쿠키, Thyme의 로그인 링크에서 온 이어가기 쿠키, 또는 `return=imessage`)은 `prompt=consent`와 `include_granted_scopes=true`를 보내므로 Google은 이전에 클라이언트를 승인한 계정에도 리프레시 토큰을 돌려주며, 이미 쓸 수 있는 권한 부여가 있던 호스트는 동의 화면을 한 번 더 봅니다 | 환영 메시지 전에 콜백에서 두 번째 Calendar 동의로 리디렉션(바인딩이 미뤄지고 시작 쿠키를 두 번째 왕복 동안 유지해야 함); 콜백 전까지 알 수 없는, 쓸 수 있는 권한 부여가 없는 호스트로 프롬프트를 한정 | 제안서 D1; `host-imessage-channel` "Calendar consent on the onboarding sign-in" | `lib/server/google-sign-in.ts`의 `createGoogleSignInHandler` |
| D3 | 동의 화면 없이 Calendar를 요청한 일반 로그인은 `fmat_auth_consent=asked`를 기록하며, 모든 Calendar 범위가 부여되었으나 권한 부여를 쓸 수 없을 때 그 콜백은 (기록된 복귀를 유지하며) `/auth/sign-in?consent=calendar`로 리디렉션하므로, 돌아오는 Google 계정은 `/app`이나 메신저에서 다시 묻지 않고 리프레시 토큰을 얻습니다. 갱신된 로그인은 다시 리디렉션하지 않으며, 체크 해제된 범위는 다시 묻지 않습니다 | 모든 로그인에 `prompt=consent`(돌아오는 모든 호스트에게 동의 화면을 보여 줌); 콜백 URL의 쿼리 표식(Supabase의 리디렉션 허용 목록이 일치시키지 못할 수 있음) | 제안서 D3; `chat-workspaces` "Renewed consent when sign-in gives no lasting Calendar access" | `lib/server/google-sign-in.ts`의 `createGoogleCallbackHandler`와 `CONSENT_COOKIE` |
| D2 | Google 권한 부여가 있는 호스트에게 Calendar 링크를 보내는 환영 메시지는 저장된 권한 부여로부터 원인을 명시합니다. 종료됨(`invalidated_at`), 지속적인 접근 없음(리프레시 토큰 없음), 또는 Google이 권한을 확인하지 않음(Calendar 범위가 없거나 읽을 수 없음); 권한 부여가 없는 호스트는 원인 줄을 받지 않습니다 | 일반적인 사유 하나 | 제안서 D2 | `lib/server/imessage-links.ts`의 `linkedText`와 `CALENDAR_ASK_CAUSES` |

## `place-settles-in-person`

[제안서](../../openspec/changes/archive/2026-11-24-place-settles-in-person/proposal.md)가 이슈 #378에 대한 이 선택을 기록합니다. 저장소 소유자가 2026-11-23에 이슈에서 이를 결정하여, `guest-assistant-story-fixes`(PR #357)가 #280을 위해 추가한 규칙을 뒤집었습니다.

| # | 선택 | 대안 | 기록된 위치 | 바꾸는 방법 |
|---|---|---|---|---|
| D1 | 호스트가 온라인 또는 대면을 제안하는데 게스트가 만날 장소를 말하면("어디서 만날까요?"에 "역삼역으로요"), 게스트 어시스턴트는 검토 카드에 그 장소가 있는 대면으로 작성하며, 장소가 지나가듯 나오거나 같은 답이 온라인 쪽으로 기울 때만 형태를 묻습니다 | 어떤 장소든 말하면 형태를 묻기(#280 규칙); 언급된 모든 장소를 대면으로 간주 | `meeting-requests` 델타 "Guest assistant answers within its scope"; 문서 13의 GU-50, GU-A04, GU-A08, GU-A09 | `agent/instructions/requester.ts`의 장소와 형태 규칙, `evals/requester/story-cases.ts`의 해당 케이스 |

## `host-decisions-in-one-message`

[제안서](../../openspec/changes/host-decisions-in-one-message/proposal.md#decisions)가 이슈 #382에 대한 이 선택들을 이슈의 예상 동작으로부터 변경을 구현한 세션에서 2026-11-24에 결정한 대로 기록합니다. 이는 `host-imessage-channel` D23과 D26, `channel-actions-in-words` D1을 확장하며 아직 팀원 검토를 받지 않았습니다.

| # | 선택 | 대안 | 기록된 위치 | 바꾸는 방법 |
|---|---|---|---|---|
| D1 | `approve_proposal`과 `decline_request`는 선택적 `request`(호스트가 쓴 대로의 참조 또는 요청자의 이름)를 받으며 메시지가 결정하는 요청마다 한 번씩 호출됩니다. 대화는 자신의 요청에 머뭅니다 | 결정 목록을 받는 일괄 도구; 호출 사이에 대화 전환 | 제안서; `host-imessage-channel` 델타 "Several decisions in one message" | `lib/server/host-review-tools.ts`의 `requestReferenceInput`과 `decisionTarget`, `agent/tools/request.ts`, `agent/instructions/host-imessage.ts` |
| D2 | 참조는 호스트 자신의 요청 중에서 참조 또는 소유격을 뗀 요청자의 정확한 이름으로 해석됩니다. 승인의 경우 여러 일치는 승인을 기다리는 유일한 것으로 좁혀지며, 여러 개이거나 없으면 그 요청에 대해 아무것도 결정하지 않고 어시스턴트가 그것만 따로 묻습니다 | `switch_conversation`의 느슨한 일치("Lee"가 Eunwoo Lee와 일치함); 최신 또는 첫 일치 선택 | 제안서 | `lib/server/channel-selection.ts`의 `matchHostRequests`, `host-review-tools.ts`의 `chooseDecisionTarget` |
| D3 | 지정된 요청의 결정은 `list_host_requests`의 `proposalVersion`에 답하며, 대화 자신의 요청처럼 확인됩니다 | 지정된 요청에 버전 없음 | 제안서 | `host-review-tools.ts`의 `hostRequestsForModel` |

## SMS 채널 범위

Dohyeon Park이 2026-11-25에 Photon의 10DLC 캠페인 등록을 시작한 뒤 2026-11-26에 [이슈 #489](https://github.com/snuhcs-course/swpp-2026-project-team-01/issues/489)에서 이를 결정했습니다. 아직 팀원 검토를 받지 않았습니다.

| # | 선택 | 대안 | 기록된 위치 | 바꾸는 방법 |
|---|---|---|---|---|
| — | SMS가 옵트인 메시징 채널로 다시 범위에 들어옵니다. 이는 "Photon을 통한 SMS 또는 RCS"를 거부한 2026-11-02 제품 결정([9단계](#9단계--host-whatsapp-channel))과 이슈 #90을 계획 없음으로 닫은 것을 뒤집습니다. 동의는 선택 사항이며 체크되지 않은 SMS 체크박스([이슈 #488](https://github.com/snuhcs-course/swpp-2026-project-team-01/issues/488))로, SMS 연결 코드를 제어하며 SMS에는 번호를 입력하지 않습니다([`sms-channel`](../../openspec/changes/sms-channel/proposal.md) D6). 누구를 대상으로 하는지, 무엇을 담는지, 미국 외 번호, 비용과 한도는 그 OpenSpec 변경에 맡깁니다 | SMS를 범위 밖에 두고 Android는 WhatsApp과 Telegram에 의존(2026-11-04의 입장); RCS | PRD 1과 3절; 이슈 #488, #489 | PRD 먼저, 그다음 SMS 채널의 OpenSpec 변경 |
| — | (사용자, 2026-11-26.) SMS는 종단 간 암호화를 쓰는 클라우드 모드에서 SMS Gate(capcom6/android-sms-gateway)를 실행하는 한국 SIM의 Android 폰을 거칩니다. 서비스는 HELP, START, STOP에 직접 답합니다. iPhone, iPad, Mac은 iMessage를, 그 밖의 모든 기기는 SMS를 받습니다. 채널은 어떤 국가 코드든 다른 채팅과 같은 내용으로 호스트와 게스트를 모두 지원합니다([`sms-channel`](../../openspec/changes/sms-channel/proposal.md) D1, D2, D7, D8, D11) | Photon SMS(미국 번호만, 10DLC 캠페인이 승인될 때까지 막혀 있으며, [스파이크](03_provider_setup.md#photon-sms)에서 `+82` 발송이 거부됨); 한국 SMS API(수신 문자 없음); TextBee; httpSMS | `sms-channel` 제안서와 설계; PRD 1절 | PRD 먼저, 그다음 `sms-channel` |

## `sms-channel`

[제안서](../../openspec/changes/sms-channel/proposal.md#decisions)와 [설계](../../openspec/changes/sms-channel/design.md)는 변경을 작성한 세션에서 2026-11-26에 내린 D1~D16을 기록하며, 사용자가 D1, D2, D7, D8, D11을 확정했습니다. 아직 팀원 검토를 받은 것은 없습니다(작업 1.1). 아래 행은 각 선택이 코드의 어디에 있는지 알려 주며, 전체 문구와 거절된 선택지는 제안서에 있습니다.

| # | 선택 | 대안 | 기록된 위치 | 바꾸는 방법 |
|---|---|---|---|---|
| D1 | 한국 SIM이 있는 Android 폰 한 대에서 클라우드 모드로 실행하는 SMS Gate; 전송은 아웃박스 행 ID를 싣고 전달 보고서를 요청하며, `npm run sms:webhooks`가 일곱 이벤트를 등록함 | Photon SMS; 한국 SMS API; TextBee; httpSMS; SMS Gate의 로컬 모드 | 제안서; 설계 1 | `lib/server/sms-gate.ts`, `scripts/sms-webhooks.mjs` |
| D3 | `POST /sms/webhook`은 원본 본문에 대한 `X-Signature`와 300초 안의 `X-Timestamp`를 확인하며, 수신 문자(`sms:received`, `mms:downloaded`)는 `200`을 보내기 전에 `sms:<event id>` 키의 수신 기록으로 저장됨 | 두 MMS 이벤트에서 서로 다른 `payload.messageId`를 키로 쓰는 것 | 제안서; 설계 2 | `lib/server/sms-receiver.ts`, `agent/channels/sms.ts` |
| D4 | 발신자는 E.164로 정규화하고(국내 번호는 한국 번호로 해석) `sms:<E.164>`로 해시하며, 다른 SIM의 이벤트는 버림 | 같은 숫자에 대해 iMessage 해시를 공유하는 것 | 제안서; 설계 3 | `lib/server/sms-gate.ts`의 `normalizeSmsNumber` |
| D6, D15 | 동의 체크박스가 **Get my code**를 열어 줌; 시도에는 `SMS_CONSENT_VERSION`(동의 문구 SHA-256의 앞 12개 16진수)이 필요하고 시각과 함께 기록하며, `app.sms_consents`는 발신자 해시, 역할, 버전, 시각, 종료 사유를 바인딩이 끝난 뒤 4년간 보관함 | 번호 입력 폼; 서비스가 보내는 대체 코드; 30일짜리 연결 시도에만 동의를 보관하는 것 | 제안서; 설계 4와 5 | `lib/contracts/sms-consent.ts`, `supabase/schemas/app/tables/sms_consents.sql` |
| D8 | iPhone, iPad, Mac에는 iMessage를 먼저 제공하고, 그 밖의 모든 기기에는 SMS가 구성되었고 게이트웨이가 정상인 동안 SMS를 먼저 제공함 | 이전 규칙(WhatsApp, 그다음 Android의 Telegram) | 제안서; 설계 6 | `lib/contracts/messaging-channel.ts` |
| D9 | 서비스는 `STOP`, `STOPALL`, `UNSUBSCRIBE`, `CANCEL`, `END`, `QUIT`, `unlink`, `중지`, `수신거부`, `해지`(그 번호의 모든 SMS 바인딩을 끝냄), `HELP`/`도움말`, `START`에 명령이나 모델 턴보다 먼저, 발신자와 키워드당 하루에 한 번 답함 | 키워드를 공급자에게 맡기는 것(SMS Gate는 답하지 않음) | 제안서; 설계 7 | `lib/server/sms-keywords.ts` |
| D10, D12, D16 | 일반 텍스트만; 수신자 상한은 하루 `SMS_DAILY_LIMIT`(40)이며 제한 안내는 한 번, 폰 상한은 시간당 `SMS_PHONE_HOURLY_LIMIT`(100); 게이트웨이가 정체되었거나, 폰 상한에 도달했거나, SMS Gate가 `429`로 답하면 전송은 시도를 소모하지 않고 보류되어 기다림 | 폰이 꺼진 동안 시도를 소모하는 것(한 시간 뒤 메시지를 잃음) | 제안서; 설계 8, 9, 11 | `lib/server/sms.ts`, `lib/server/imessage-outbox.ts`의 SMS 부분 |
| D11 | 구현(2026-11-30): 종단 간 암호화는 D11이 말하는 기기 키가 아니라 스파이크의 설정인 `SMSGATE_ENCRYPTION_PASSPHRASE`와 SMS Gate의 암호문 모드를 사용함; 선택 사항이며 실제 폰에서는 아직 확인되지 않음(작업 7.2) | 서버가 키를 배포하는 기기 키 암호화 | `lib/server/sms-gate.ts` | 아카이브 전에 제안서의 D11을 갱신 |
| D14 | SMS로 하는 결정은 텍스트에 정확한 현재 참조 번호가 있을 때만 효력을 가짐; 캘린더 연결 해제, 접수 일시 중지, 캘린더 역할은 SMS로 거부됨 | 다른 채널처럼 말로 하는 동작; 결정마다 일회용 PIN | 제안서; 설계 10 | `lib/server/channel-selection.ts`의 `smsReferenceProblem`과 호스트 도구의 호출부 |

## `host-kakaotalk-channel`

[제안서](../../openspec/changes/host-kakaotalk-channel/proposal.md#decisions)가 이 선택들을 기록합니다. 이는 eve에 연결된 KakaoTalk 호스트 채널을 원한 사용자의 요청에 따라 변경을 작성한 세션에서 2026-11-26에 제안되었습니다. **보류 중**입니다. 팀원의 풀 리퀘스트 승인이 열린 질문 Q1~Q5와 함께 이를 결정합니다. 그때까지 [PRD](../02_product_requirements.md#outside-the-initial-release)는 KakaoTalk을 범위 밖으로 둡니다.

| # | 선택 | 대안 | 기록된 위치 | 바꾸는 방법 |
|---|---|---|---|---|
| D1 | 팀이 소유하는 Android 릴레이 폰. 알림은 리스너를 통해 들어옵니다. 비공개 콘텐츠는 연결된 방의 알림의 답장 동작을 통해서만 나갑니다. 고정된 넛지는 접근성을 통해 나갈 수 있습니다. [`host-kakaotalk-mac-relay`](#host-kakaotalk-mac-relay) D1은 Mac 릴레이를 주 릴레이로, 이 폰을 대기용으로 제안합니다 | 먼저 쓸 수 없는 KakaoTalk 채널 챗봇; 리셀러와 템플릿 검토가 필요한 알림톡과 친구톡; 시간 초과된 Mac의 `openkakao-cli`; 채팅 이름으로 비공개 콘텐츠 | 제안서; 설계 1 | 설계 1, 그다음 `apps/kakaotalk-relay/` |
| D2 | 메서드, 경로, 타임스탬프, 논스, 본문에 대한 HMAC-SHA256이며, 각각 교체 가능한 별도의 인바운드와 아웃박스 시크릿을 씁니다 | 공유 시크릿 하나; 본문만 서명 | 제안서; 설계 2 | `lib/server/kakaotalk.ts`와 릴레이의 서명기 |
| D3 | 1:1 방 ID가 발신자를 대신합니다. 그룹과 오픈채팅 텍스트는 폰을 절대 떠나지 않으며, 그곳에서 본 코드는 그 시도를 무효화합니다 | 표시 이름을 신원으로 사용 | 제안서; 설계 3 | 설계 3 |
| D5 | 토큰이 있는 120초 임대. 결과는 `accepted`, `failed`, `uncertain`과, 다시 대기열에 넣는 `not_started`로 매핑됩니다 | 폰으로 푸시; 불확실한 메시지 재전송 | 제안서; 설계 5 | 설계 5와 아웃박스 클레임 |
| D6 | KakaoTalk은 모든 기기에서 `/app` 앱 질문의 선택지 중 하나로 다른 메신저와 나란히 나오고, 다른 모든 채널의 화면에는 **Use KakaoTalk instead**로 남습니다. 브라우저의 첫 언어가 한국어이면 KakaoTalk을 맨 앞에 두고 추천합니다(오너, 2026-12-09, [#666](https://github.com/snuhcs-course/swpp-2026-project-team-01/issues/666)) | 각 기기의 기본 채널 옆에 **Use KakaoTalk instead**만 제공(2026-12-09까지의 첫 D6); 모든 기기에서 KakaoTalk을 기본값으로; Android에서만 | 제안서; 설계 6 | `lib/contracts/messaging-channel.ts`의 `prefersKorean`, `askChannels`, `shownChannel` |
| D7 | 매분 하트비트로 보는 릴레이 상태. 5분 동안 응답이 없으면 클레임하지 않고, 폰이 잠겨 있는 동안에는 넛지를 보내지 않습니다 | 하트비트 없음 | 제안서; 설계 7 | 설계 7 |



## `host-kakaotalk-mac-relay`

[제안서](../../openspec/changes/host-kakaotalk-mac-relay/proposal.md#decisions)가 이 선택들을 기록합니다. 이는 제품의 KakaoTalk 계정에 로그인한 Mac mini에서 `kakaocli`가 읽고 보낸 뒤 2026-11-26에 제안되었습니다. [`host-kakaotalk-channel`](#host-kakaotalk-channel)과 함께 **보류 중**입니다. 같은 풀 리퀘스트와 같은 팀원 승인이 Q1~Q3과 함께 이를 결정합니다.

| # | 선택 | 대안 | 기록된 위치 | 바꾸는 방법 |
|---|---|---|---|---|
| D1 | `kakaocli`가 구동하는 Mac mini의 KakaoTalk for Mac이 주 릴레이입니다. Android 폰은 대기용입니다 | 둘을 동시에 실행 | 제안서; 설계 1 | 설계 1, 그다음 `apps/kakaotalk-mac-relay/` |
| D2 | `KAKAOTALK_ACTIVE_RELAY`가 릴레이를 고르며 기본은 `android`입니다. 모든 Mac 본문은 서명 안에 `"relay": "mac"`을 담고, 다른 릴레이는 `409`로 답합니다 | 하트비트에 따른 자동 장애 조치; 릴레이별 별도 시크릿 | 제안서; 설계 1 | 설계 1과 `lib/server/kakaotalk.ts` |
| D3 | 데이터베이스의 `chatId`는 폰과 같은 방 ID입니다. 발신자의 Kakao 사용자 ID는 보내되 저장하지 않습니다 | Mac 발신자를 위한 새 신원 | 제안서; 설계 2 | 설계 2 |
| D4 | 2초마다 `kakaocli query`, 텍스트로서의 ID, 저장된 방별 로그 ID 표시 | JSON이 19자리 ID를 잃는 `kakaocli sync`; Node의 SQLCipher | 제안서; 설계 3 | 설계 3 |
| D5 | 비공개 콘텐츠는 이름을 다른 방이 포함하지 않는 방으로만, 발송 전에 데이터베이스와 채팅 목록에서, 발송 후에 데이터베이스에서 확인합니다. 다른 곳에서 발견된 메시지는 사유 `wrong_room`과 알림이 있는 `uncertain`입니다 | `kakaocli`의 이름 일치 신뢰 | 제안서; 설계 5 | 설계 5 |
| D6 | 첫 1:1 메시지 없음: 방은 상대방이 쓴 뒤에만 발송 가능하며 Mac에서는 넛지를 보내지 않습니다 | 계정을 추가한 친구에게 먼저 쓰기 | 제안서; 설계 6 | 설계 6 |
| D7 | 아웃박스 종류 `leave_room`, 클레임 모드 `leave`, Mac 릴레이에만 해당 | 직접 나가기 | 제안서; 설계 7 | 설계 7 |
| D8 | LaunchAgent가 접근성을 쥐고 데몬을 자식으로 실행하는 `kakao-ax` 헬퍼를 시작합니다 | `node`에 접근성 부여; SSH로 실행 | 제안서; 설계 9 | 설계 9 |

## `kakaotalk-group-conversations`

[제안서](../../openspec/changes/kakaotalk-group-conversations/proposal.md#decisions)가 Mac 릴레이의 기기 확인 뒤 2026-11-26의 사용자 답변으로 내린 이 선택들을 기록합니다. [`host-kakaotalk-channel`](#host-kakaotalk-channel) 및 [`host-kakaotalk-mac-relay`](#host-kakaotalk-mac-relay)와 같은 풀 리퀘스트에서 Q1~Q3과 함께 **보류 중**입니다. 이는 Mac 릴레이의 KakaoTalk 그룹에 대해 그룹 텍스트가 릴레이를 절대 떠나지 않는다는 규칙을 대체합니다.

| # | 선택 | 대안 | 기록된 위치 | 바꾸는 방법 |
|---|---|---|---|---|
| D1 | 계정이 속한 모든 그룹, 모든 구성원의 텍스트 | 코드로 바인딩된 그룹만; 연결된 호스트의 메시지만 | 제안서; 설계 1 | 설계 1 |
| D2 | `group_chat` 대화가 있고 도구가 없는 `kakaotalk_group` 주체 | 구성원 호스트의 세션에서 그룹 메시지 실행 | 제안서; 설계 2 | 설계 2와 `lib/server/kakaotalk-groups.ts` |
| D3 | 계정이나 어시스턴트를 지칭하는 메시지에만 답하고, 나머지는 24시간 동안 맥락이 됩니다 | 모든 메시지에 답; `@`로 시작하는 모든 메시지 | 제안서; 설계 3 | 설계 3 |
| D4 | 이름 규칙이 고른 제목이 있는 그룹에만 Mac 릴레이를 통해서만 답합니다 | 구성원 이름으로 제목 없는 그룹에 발송 | 제안서; 설계 4 | 설계 4 |
| D5 | 24시간당 그룹별 30회, 총 300회 호출; 그룹 자체의 모델 허용량; `group` 접수 범위 | 익명 모델 풀 | 제안서; 설계 5 | 설계 5 |
| D6 | 도구 없이 확인이나 예약했다는 주장 없는 평범하고 짧은 답 | 그룹에 일정 도구 제공 | 제안서; 설계 6 | 설계 6과 `agent/instructions/group-chat.ts` |

## `group-chat-scheduling`

[제안서](../../openspec/changes/group-chat-scheduling/proposal.md#decisions)가 이 선택들을 기록합니다. 변경을 작성한 세션이 2026-11-26에 사용자의 답변으로부터 이를 제안했습니다. 저장소 소유자는 2026-11-30에 그 열린 질문에 답했습니다. 주최자의 KakaoTalk 사용자 ID로 방에서 확정, 종료, 취소하는 것은 받아들여졌고(Q1), enu3379가 [`group-scheduling`](../../openspec/specs/group-scheduling/spec.md)의 확장에 동의했으며 이 기록은 이를 소유자의 보고로 남기고(Q2), 제품이 보유하는 일정 캘린더와 그 기본 시간은 클레임 링크로 대체됩니다(Q3). 그날 늦게 소유자가 실제 방에서 클레임 링크를 시험한 뒤, 새 시작에서는 호스트 없이 회의를 시작하는 것으로 이를 대체했습니다(D17). 어떤 팀원도 이 변경을 검토하지 않았습니다. 제안됨으로 표시된 선택은 소유자의 답변이 제품 선택을 열어 둔 곳에서 변경이 그 답변을 해석한 것입니다. 변경은 팀원 검토가 아직 남은 [`host-kakaotalk-channel`](#host-kakaotalk-channel)과 함께만 출시되며, KakaoTalk 그룹에 대해 [`kakaotalk-group-conversations`](#kakaotalk-group-conversations) D2와 D6을 바꿉니다. 호출은 회의를 시작하는 도구를 받고, 고정된 명령이 모델보다 먼저 실행됩니다.

| # | 선택 | 대안 | 기록된 위치 | 바꾸는 방법 |
|---|---|---|---|---|
| D1 | `group-scheduling` 위의 KakaoTalk 방 계층으로, 자체 투표 페이지, 참가자 테이블, 검색은 없습니다 | 자체 투표, 참가자 기록, 검색(이전 초안) | 제안서; 설계 1 | 설계 1 |
| D2 | 호출자의 해시된 KakaoTalk 사용자 ID가 주최자입니다. 호스트는 연결된 신원(Mac 릴레이에서 바인딩된 1:1 방)이나 클레임된 신원(클레임, D14)으로 인식됩니다. 프로필 이름은 절대 인정되지 않습니다 | 프로필 이름; 방을 연결하는 `FMAT-G` 코드 | 제안서; 설계 2 | 설계 2 |
| D3 | 어떤 구성원의 호출이든 시작할 수 있으며 호출한 메시지만으로 확인합니다. 요청을 받을 수 있는 인식된 호스트는 회의를 즉시 얻으며, 그 밖의 누구든 D17 전까지 클레임 링크를 받았습니다. 방당 라이브 시작 또는 회의는 하나, 호출자당 셋입니다 | 연결된 호스트만 시작하고 다른 사람은 가입 안내 답장을 받음 | 제안서; 설계 3 | 설계 3과 12 |
| D4, D15 | 방 참가자는 두 번의 탭으로 끝내거나, Google 없이 자신의 시간을 칠해 권한 부여 없는 참가자 요청이 되며, 이는 회의를 절대 닫지 않고(D27 이후, 끝낸 사람의 수가 인원수에 이르면 닫음) 초대를 받지 않습니다(D24 이후, 이메일을 남긴 경우는 받음). 답은 종료까지 바꿀 수 있습니다 | `group-scheduling`의 전체 흐름; Google 필수 | 제안서; 설계 4; `group-scheduling` 델타 | 설계 4 |
| D4 (#552, 2026-11-30, 저장소 소유자) | Google 멤버의 그리드에서: 이미 브라우저에서 Google로 계속한 적이 있으면 Google 화면을 건너뛰고 그 사실을 알려 줍니다. 멤버는 읽을 캘린더를 고를 수 있고(그때까지는 주 캘린더), 첫 전송 전에 개별 이벤트를 한가함으로 표시할 수 있습니다. 어느 것도 필수 단계가 아닙니다 | 주 캘린더만 읽고 바쁜 시간을 고정하기(작업 2.5의 구현); 로그인한 호스트 본인의 부여 읽기; 제목이 있는 이벤트 목록 | 설계 4 "구현 결과 (#552)"; 작업 2.7 | 설계 4 |
| D4 (2026-12-02, 저장소 소유자) | Google 멤버의 그리드에서 캘린더 이벤트 블록마다 제목을 그 멤버에게만, 첫 전송 전에, 그 브라우저에서 본인이 Google로 로그인한 뒤 두 시간 동안만 보여 주고(60일짜리 표시 옆의 제목 쿠키를 씁니다. 공용 브라우저에서는 다음 사람이 그 멤버의 그리드로 이어집니다), 제목은 저장하거나 기록하거나 보고하지 않습니다. 이벤트를 바쁨과 한가함 사이에서 전환하는 블록 탭은 그대로이고, 상태 줄은 바뀐 이벤트의 이름을 알려 주며, 소개와 페이지는 멤버의 이벤트가 그 멤버에게만 보인다고 말합니다 | 제목을 페이지에서 빼서 이벤트를 시간으로만 알아보게 하기(#552); 그리드 옆에 제목이 있는 이벤트 목록을 따로 두기 | 설계 4 "구현 결과 (2026-12-02)"; 작업 2.8; `requester-calendar-access` 델타 | 설계 4 |
| D4 (2026-12-02, 저장소 소유자, 로그아웃) | 제목 쿠키는 두 시간 대신 표시와 같은 기간(60일) 동안 유지되고, 멤버 본인의 페이지는 **이 브라우저에서 로그아웃**을 제공합니다. 이를 누르면 그 브라우저의 두 방 쿠키가 모두 만료되고 공유 링크가 열리며, 답은 그대로 남습니다 | 두 시간 제한(멤버가 자기 휴대폰에서 다시 로그인해야 했습니다) | 설계 4 "두 시간 제한 대신 브라우저에서 로그아웃"; 두 번 탭 델타와 `requester-calendar-access` 델타 | 설계 4 |
| D5, D6 | 방은 호스트의 이름, 조건, 링크, 완료 수, 완료한 참가자 세 명부터의 횟수가 있는 번호 매긴 선택지, 확정을 봅니다. 이름, 일정, 장소, 이메일은 절대 보지 않습니다 | 각 선택지에 누가 올 수 없는지 표시 | 제안서; 설계 5와 6 | 설계 5 |
| D7 | 주최자는 모델보다 먼저 사용자 ID로 확인하는 고정 명령으로 방에서 확정, 종료, 취소합니다(Q1, 2026-11-30 수락) | 어느 구성원이든 확정; 모델이 예약 | 제안서; 설계 6과 7 | 설계 6, 그다음 그룹 대화 전의 명령 |
| D9 | `stop`은 방을 분리하며 절대 취소하지 않습니다. 제안됨: `group-scheduling`에 취소가 없으므로 주최자의 방 `취소`만 취소합니다 | `stop`이 취소; 말로 하는 호스트 취소 | 제안서; 설계 8 | 설계 8 |
| D14 | 모든 방 회의는 호스트 계정에 속합니다. 서비스가 모르는 호출자는 방에서 클레임 링크를 받으며, 그 링크의 첫 로그인이 호스트가 됩니다(Q3, 소유자, 2026-11-30). 제안됨: 해시로 저장되는 일회용 `/g/claim/<token>` 링크로 24시간 유효, 방에는 클레임한 계정의 Google 이름을 알리고, 회의는 호스트가 일반 설정 뒤에 요청을 받을 수 있을 때만 생성되며, 클레임된 시작은 7일 뒤 소멸하고, 클레임된 신원은 이후 호출을 위해 유지되며 연결된 신원으로 대체되고 주최자의 취소로 제거됩니다 | 09:00~22:00 시간이 있는 제품 보유 일정 캘린더(소유자가 거부); 클레임하는 사람이 방에 다시 보내는 코드; 호스트가 설정되기 전에 구성원이 답함 | 제안서; 설계 3a | 설계 3a, 그다음 클레임 페이지와 방 시작 |
| D10 to D13 | `/kickout`은 `leave_room`을 통해 나갑니다. Mac 릴레이만; 헬퍼는 메시지를 보여 주는 창에서만 동작; 계정은 1:1 채팅에서 먼저 쓰지 않음 | 스스로 나감; 폰 릴레이; 채팅 목록 이름만으로 게시 | 제안서; 설계 9와 10 | 설계 9와 10 |
| D17 | 호출은 회의를 즉시 시작하고 방은 그 한 번의 답장으로 링크를 받습니다(소유자, 2026-11-30, 실제 방 이후). 빠진 조건은 줄에 명시된 기본값을 받으며(60분, 내일부터 14일, 방의 인원에서 계정을 뺀 수, "모임"), 주최자는 누구도 답하기 전에 다시 호출해 회의를 교체합니다. 요청을 받을 수 있는 인식된 호스트는 호스팅된 회의를 유지하고, 그 밖의 누구든 호스트 없는 회의(회의와 그 참가자 요청의 null 호스트)를 얻으며, 그 선택지는 답변만으로 08:00~자정 사이에 장소 없는 시간으로 만들어 방에만 게시되고, 확정은 일정을 예약하지 않으며 초대를 보내지 않습니다(D24로 변경: 주소당 초대 이메일 한 통). 호스트별로 유지되던 한도는 이를 위해 주최자별로 셉니다. 구성원은 이메일을 받지 않고 첫 발송 때 캘린더 권한 부여를 잃으며, 누구의 호출이든 답이 없는 하루 뒤 이를 대체하고, 범위가 예약 없이 지나가면 끝나고 30일 뒤 삭제됩니다. 날짜는 60일 안에 시작해야 합니다. 새 클레임 링크는 없으며, 이미 게시된 것은 소멸할 때까지 계속 작동합니다 | D14의 클레임 링크(실제 방에서 너무 느림); 서비스 또는 합성 호스트 계정(소유자가 배제); 호스트 없는 회의를 위한 별도의 참가자 테이블; 빠진 조건 묻기 | 제안서; 설계 12 | 설계 12, 그다음 `startFromCall`과 `group-close.ts`의 호스트 없는 분기 |
| D18 | 살아 있는 미팅이 없는 방에서는 고정 명령이 아닌 모든 호출이 그룹 대화보다 먼저 미팅을 시작하고, 방은 그 답장으로 링크를 받습니다(소유자, 2026-11-30, `@Thyme(dev) hi`가 채팅 응답만 받은 뒤). 호출 메시지가 말한 조건이 우선하며, 말하지 않은 조건은 호출 이전에 보관된 방의 메시지에서 데이터로서, 한도가 있는 조건 필드를 통해 읽고, 시작이 그 메시지를 소비합니다. 그곳에서 읽은 조건이 한도를 어기면 버리고 기본값을 씁니다. 미팅이 있는 방은 모델 경로를 유지하며, 교체는 호출 메시지가 말한 조건만 비교합니다. 문구는 계정을 Thyme이라고 부르며, `Thyme`, `TimeRabbit`, `타임래빗` 모두 기본으로 계정을 호출하고, 접미사가 붙은 계정 이름은 `KAKAOTALK_GROUP_NAMES`에 나열합니다. 검토 뒤: 메시지 맨 앞에서 또는 `@`로 계정의 이름을 부르는 호출만 시작하며, 거절, 문장 속 이름, 예약 뒤 12시간 안의 감사 인사는 대화로 넘어가고, 중단, `/kickout` 또는 호출자의 `취소`는 대기 중인 호출을 철회하며, 주최자당 하루 다섯 번 시작합니다 | 시작을 모델의 도구 경로에 두고 항상 시작하라고 지시하기; 방에서 읽은 잘못된 조건 때문에 시작을 거절하기 | 제안서; 설계 13 | 설계 13, 그다음 `handleRoomMessage`와 `kakaotalk-room-call.ts` |
| D20 | 새 방 미팅의 날짜에는 기본값이 없으며, 다른 것을 묻는 질문은 아무것도 시작하지 않습니다(소유자, 2026-12-03, 실제 방에서 계정에게 무엇을 할 수 있는지 물었다가 앞으로 14일 동안의 미팅을 받은 뒤). 검색할 수 있는 날짜를 그 메시지에도 방의 보관된 메시지에도 주지 않은 호출은 날짜를 요청하는 고정된 한 줄을 받고 아무것도 시작하지 않으며(`startFromCall`의 `no_dates`, 호출 경로, 도구 경로, 인수 모두 해당), 호출 경로에서는 이 호출이 최대 24시간 동안 맥락으로 남아, 날짜를 주는 호출이 앞서 말한 목적이나 길이로 미팅을 시작합니다. 읽을 수 없는 호출 메시지는 아무것도 시작하지 않고 아무것도 시작되지 않았다는 줄을 받습니다. 첫 번째 읽기의 `asksSomethingElse`는 다른 것을 묻고 조건을 하나도 말하지 않는 호출을 그룹 대화로 넘깁니다. 길이, 목적, 인원 수는 D17의 기본값을 유지합니다. D17의 기본 날짜와 모든 호출에서 시작한다는 D18을 대체합니다. 추측한 범위는 모두에게 어느 날을 물을지 정하므로 틀리면 모든 답이 낭비되고, 아무도 요청하지 않은 미팅이 방의 단 하나뿐인 미팅 자리를 차지합니다. | 내일부터 14일이나 더 짧은 기본값 유지하기; 호출자에게 묶인 대기 중 질문(다른 호출은 새 상태가 필요 없고 누구나 날짜를 줄 수 있는데 새 상태가 필요함); 빠진 모든 조건을 묻기(소유자가 2026-11-30에 너무 느리다고 판단함) | 제안서; 설계 15 | 설계 15, 그다음 `kakaotalk-room-meetings.ts`와 `kakaotalk-room-call.ts`의 `freshTerms` |
| D21 | 한 주최자의 진행 중인 방 미팅 수에는 제한이 없습니다(소유자, 2026-12-04, 새 방에서의 호출이 아직 답을 모으는 이전 미팅 세 개 때문에 거절된 뒤: "모임 개수 제한 없애줘"). 한 호출자의 진행 중인 시작과 미팅을 세 개로 묶던 제한과 그 `limit` 결과, 그 줄이 사라집니다. 방은 여전히 미팅 하나만 가지며, 한 주최자는 여전히 24시간 동안 최대 다섯 번까지 시작할 수 있습니다 | 제한을 올리기(나중에 똑같이 거절됨); 거절하면서 열려 있는 미팅을 알려주기(소유자가 원하지 않는 제한이 그대로 남음); 24시간 다섯 번의 시작 제한도 없애기(새 링크에 남은 유일한 한도임) | 제안서; 설계 16 | 설계 16, 그다음 `kakaotalk-room-meetings.ts`의 `startFromCall` |
| D22 | 계정이 들어 있는 상태로 만들어진 그룹은 첫 메시지에서 인사를 받습니다(소유자, 2026-12-04, 그런 방이 인사를 받지 못한 뒤). Mac용 KakaoTalk은 새 방의 초대 줄을 방의 창이 열릴 때, 즉 첫 메시지 뒤에야 저장하므로 릴레이의 감시가 이를 결코 보고하지 못합니다. 릴레이는 자신에게 새로운 방의 가장 오래된 행인 그룹 메시지에 표시(`firstInRoom`)를 달고, 서비스는 기록이 없는 방에 그 메시지에서, 그 메시지가 계정을 부르는 경우가 아니라면, D19의 조건 아래 인사합니다 | 방의 표시 아래에 나타나는 피드 줄을 보고하기(무언가 창을 열어야만 인사하는데, 여기서는 계정 자신의 첫 답장이 그 역할을 함); 서비스가 모르는 모든 그룹에 첫 메시지에서 인사하기(서비스의 데이터가 지워진 뒤에 오래된 방에 인사하게 됨) | 제안서; 설계 17 | 설계 17, 그다음 Mac 릴레이의 `events.ts`와 `relay.ts`, 그리고 `kakaotalk-receiver.ts` |
| D23 | 방 미팅의 주최자는 말로 선택지를 고릅니다(소유자, 2026-12-04, 계정이 다른 말로 한 선택에 보내야 할 정확한 명령으로 답한 뒤: "정확하게 보내지 않아도 확정하게 해줘"). 선택지가 올라온 뒤 주최자의 짧은 메시지가 선택지뿐이거나 결정하는 말 몇 마디 이하이면 그것으로 예약되며, 모델에 앞서 텍스트만으로 읽습니다(`chosenOption`). 질문, 바람, 더 긴 문장은 아무것도 예약하지 않으며, 그룹 대화는 더 이상 누구에게도 정확한 메시지를 보내라고 안내하지 않습니다 | 주최자 메시지에 대한 모델의 해석(오타는 읽지만 채팅 메시지와 캘린더 이벤트 사이에 모델의 판단과 유료 호출이 끼게 됨); 그룹 대화용 예약 도구(입력에 다른 멤버들의 메시지가 들어감) | 제안서; 설계 18 | 설계 18, 그다음 `kakaotalk-room-commands.ts`와 그룹 지침 |
| D24 | 확정 시 이메일로 보내는 초대장(소유자, 2026-12-04: "구글 로그인하거나 이메일 입력했으면 초대장 알아서 보내줘"). 주최자가 호스트 없는 방 미팅을 확정하면, 서비스는 끝낸 구성원 중 Google로 답했거나 주소를 입력한 각자에게 `METHOD:REQUEST` 캘린더 부분(방 파일의 UID, 발신 전용 주소가 주최자)이 담긴 `group_invitation` 한 통을 주소당 미팅마다 최대 한 통, 입력된 주소에는 하루 세 통까지 이메일로 보내며, 미팅이 예약된 상태이고 그 주소가 여전히 그 참여의 것일 때만 보냅니다. 칠하기 양식은 선택 주소 하나를 받아 칠한 답에 확인하지 않은 채로 보관하고 다른 누구에게도 보이지 않으며 다른 용도로는 쓰지 않고, 호스트가 있는 미팅에서는 호스트 이벤트의 게스트가 결코 되지 않고 대신 서비스 자체의 초대장을 그 이벤트의 UID와 함께 받습니다. 칠한 답은 `requests_group_email_idx`와 Google 및 호스트 합류 중복 검사에서 제외되고, 중복은 초대장을 보낼 때 제거되며 칠하지 않은 참여를 남깁니다 | 겹치는 입력 주소를 그대로 저장하기(다시 불러올 때 그 주소가 답했는지가 새어 나가고 사실대로 안내할 수 없으며, 입력된 주소가 여전히 그 주인의 Google 로그인을 막음); 확인된 Google 주소가 입력된 주소를 지우게 하기(이것도 다시 불러올 때 드러남); 입력된 주소를 호스트 이벤트의 게스트로 넣기(확인되지 않은 낯선 사람에게 모든 Google 구성원의 이름과 주소를, 그 주소의 주인에게는 입력된 이름을 보여 줌); 입력된 주소를 먼저 확인하기(초대장 한 통에 두 번째 단계); 캘린더 부분 없는 단순 알림 이메일 | 제안서; 설계 20 | 설계 20, 그다음 `group-invitations.ts`, `group-close.ts`의 `bookWithNoHost`와 `invitees()`, `group-room-answers.ts`의 `savePaintedAnswer`, 그리고 `requests.sql` |
| D27 | 칠한 답변이 인원수에 이르면 선택지를 바로 게시합니다(소유자, 2026-12-11: "바로 올리기", 주최자만 계속 확정할 수 있다는 점, 가짜로 칠한 답변이 선택지를 일찍 나타나게 할 수 있다는 점, 늦게 온 구성원은 선택지를 다시 찾아야 한다는 점을 안내받은 뒤). 묶인 미팅의 끝낸 사람 수가 칠한 답변을 포함해 인원수에 이르면, `roomMemberFinished`가 `Thyme 마감`처럼 `closeGroup`으로 미팅을 닫고, 호스트가 있든 없든, 닫기 작업 자체가 선택지를 게시합니다. "모두 답했습니다" 줄과 그 작업은 없어집니다. 이후 링크는 답을 받지 않으며, 주최자는 취소하고 다시 부를 수 있습니다 | 미팅이 답을 계속 받는 동안 선택지를 게시하는 방식, 확정이 한 단계에서 닫고 예약하는 방식, 늦은 답이 바뀐 선택지를 다시 게시하는 방식(선택지는 닫기의 번호 매긴 행에 있으며 모든 확정, `Thyme 더`, 호스트의 선택이 이를 읽음); "모두 답했습니다" 줄과 주최자의 `마감`을 유지하는 방식 | 제안서; 설계 28 | 설계 28, 그다음 `kakaotalk-room-progress.ts`의 `roomMemberFinished` |

## `thyme-mood-cats`

[제안서](../../openspec/changes/thyme-mood-cats/proposal.md#decisions)가 소유자와 함께 2026-11-27에 내린 이 선택들을 기록합니다. 팀원이 변경을 검토하기 전까지 **보류 중**입니다.

| # | 선택 | 대안 | 기록된 위치 | 바꾸는 방법 |
|---|---|---|---|---|
| D1 | 말풍선의 오른쪽 아래 모서리에 8° 기울인 48px 고양이 스티커 | 마지막 단어 뒤의 인라인 표시; 마지막 줄 끝의 도장; 텍스트 아래 구분선의 표시; 아바타의 얼굴 변경 | 제안서; `DESIGN.md` | 제안서, 그다음 `apps/web/components/chat/message.tsx`의 `ThymeCatSticker` |
| D2 | 게스트의 웹 대화에서 결정은 기록된 합의, `read_booking_status`가 보고하는 예약, 또는 예약됨 알림입니다 | 확정된 예약만 | 제안서; `chat-workspaces` 델타 | 제안서, 그다음 `lib/contracts/thyme-cat.ts` |
| D3 | 행복한 고양이는 메시지의 도구 부분에 있는 기록에서 오며, `show_cat`은 게스트가 요청할 때만 쓰입니다 | 모델이 스스로 결정 | 제안서; 두 델타 모두 | 제안서, 그다음 `lib/contracts/thyme-cat.ts`와 `agent/instructions/requester.ts` |
| D4 | 모델은 도구 추적에서 숨겨진, 부작용 없는 `show_cat` 도구로 신호합니다 | 답장 텍스트의 숨겨진 표식(모든 채널 경로에서 제거) | 제안서; `meeting-requests` 델타 | 제안서, 그다음 `agent/tools/request.ts` |
| D5 | `output-error` 상태의 도구 부분은 미안한 고양이를 가져오며, 출력으로 반환된 거부는 가져오지 않습니다 | 모든 `recorded: false` | 제안서 | 제안서, 그다음 `lib/contracts/thyme-cat.ts` |
| D6 | 메시지당 고양이 한 마리: 요청된 행복한 고양이, 그다음 미안한 고양이, 그다음 기록된 행복한 고양이이며, 요청되지 않는 한 이전 Thyme 메시지의 고양이를 다시 쓰지 않습니다 | 여러 마리; 반복 규칙 없음 | 제안서; `chat-workspaces` 델타 | 제안서, 그다음 `catsOfThread` |
| D7 | 웹과 게스트의 Telegram 답장: 턴의 기록된 도구 결과에서 고른, 답장의 마지막 텍스트 뒤에 URL로 보내는 최선 노력 `sendSticker`(소유자, 2026-11-28) | 답장 텍스트의 이모지; 별도의 아웃박스 행; 호스트의 Telegram 답장; iMessage, WhatsApp, KakaoTalk | 제안서 | `lib/server/thyme-cat-turns.ts`, `lib/server/telegram.ts` |

## Telegram 채널 폐기

저장소 소유자가 2026-12-04에 Telegram 채널을 폐기했으며, 기록은 2026-12-08에 했습니다. 제품의 메신저는 iMessage, SMS, WhatsApp, KakaoTalk입니다. [`remove-telegram-channel`](../../openspec/changes/archive/2026-12-08-remove-telegram-channel/proposal.md) 변경(#653)이 이를 제거합니다. 이 결정은 [`host-telegram-channel`](#phase-10--host-telegram-channel)과 [`guest-telegram-link`](#guest-telegram-link) 절의 Telegram 결정, 그리고 [`thyme-mood-cats`](#thyme-mood-cats)의 D7을 대체하며, 이들은 당시에 결정된 내용의 기록으로 남습니다. 이 항목은 팀원이 변경을 검토하기 전까지 **보류 중**입니다.

| # | 선택 | 대안 | 기록된 위치 | 바꾸는 방법 |
|---|---|---|---|---|
| D1 | Telegram을 완전히 폐기(소유자, 2026-12-04). 제품은 iMessage, SMS, WhatsApp, KakaoTalk만 유지하며, 게이트웨이 전화를 통한 SMS가 이제 앱 없이 비 Apple 기기를 지원합니다 | 호스트에게만 Telegram 유지; WhatsApp처럼 숨기기 | `remove-telegram-channel` 제안서 | 채널을 추가하는 새 변경; 기존 변경은 보관함에 남음 |

## `host-email-cc`

[제안서](../../openspec/changes/host-email-cc/proposal.md#decisions)는 저장소 소유자의 요청("호스트가 CC로 Thyme 넣는 기능 기획해줘")에 따라 2026-12-11에 제안된 이 선택들을 기록합니다. 추적 이슈는 [#697](https://github.com/snuhcs-course/swpp-2026-project-team-01/issues/697)입니다. 소유자는 2026-12-11에 D5를 선택했습니다. D1~D4와 D6~D8은 팀원이 변경을 검토할 때까지 **보류**입니다.

| # | 선택 | 대안 | 기록된 위치 | 바꾸는 방법 |
|---|---|---|---|---|
| D1 | 호스트는 활성 상태이고 설정을 마친 호스트의 Google 로그인 주소와 같으면서 기존 DMARC 또는 정렬된 DKIM 규칙을 통과하는 From 주소이며, 키 해시(`google_identities.email_hash`)로 찾습니다 | 호스트가 설정에 입력하는 임의의 주소로, 자체 검증이 필요합니다(Q2) | 제안서; 설계 2 | 설계 2, 그다음 `lib/server/email-meetings.ts`의 `findDelegatingHost` |
| D2 | To 수신자는 참석자이고, Cc 수신자와 나중에 추가된 사람은 참조 대상이며, 호스트가 말로 사람을 승격하거나 뺍니다 | 스레드의 모든 사람이 동의해야 함 | 제안서; 설계 3 | 설계 3 |
| D3 | 호스트의 캘린더에서 평가의 분산 순서대로 세 시간대를 제시하며, 호스트의 시간대와 각 사람이 언급한 시간대로 표시합니다 | 그룹 링크 `/g/<token>` 보내기 | 제안서; 설계 4 | 설계 4 |
| D4 | 전용 레코드: `email_meetings`, `email_meeting_people`, `email_meeting_offers`, `email_meeting_agreements`; 미팅은 `group_meetings`처럼 자신의 스레드와 자신의 일정을 가집니다 | 참석자마다 요청 하나; 둘 다 요청이 필요한 `email_threads` 행과 `app.bookings` 행 | 제안서; 설계 6 | 설계 6, 그다음 `supabase/schemas/app/tables/email_meeting*.sql` |
| D5 | **소유자, 2026-12-11:** 호스트의 위임 이메일이 예약 지시입니다. 모든 참석자가 하나의 제안에 동의하거나 호스트가 시간을 정하면 추가 승인 없이 예약하며, 먼저 확인해 달라는 첫 이메일이면 전원 동의 후에도 호스트를 기다립니다 | 모든 예약마다 메신저에서 두 번째 승인 | 제안서; 설계 5 | 설계 5 |
| D6 | 모든 답장은 수신자를 명시적으로 지정하며, 수락된 최신 메시지에서 만들어 텍스트와 함께 고정합니다 | `reply-all`, 마지막으로 쓴 사람이 호스트의 빈 시간을 누가 받을지 고르게 됩니다 | 제안서; 설계 7 | 설계 7, 그다음 `lib/server/email-replies.ts` |
| D7 | 미팅당 참석자 최대 10명과 사람 최대 20명, 호스트당 하루 새 위임 20건, 예약 없이 14일이 지나면 만료 | 한도 없음; 더 짧은 만료 | 제안서; 설계 8 | 설계 8 |
| D8 | 모델은 각 발신자를 주소가 아닌 역할과 표시 이름으로 보며, 도구는 입력이 속한 미팅에만 작용합니다 | 원본 메시지 전달 | 제안서; 설계 7 | 설계 7 |

### 구현 결정

| 결정 | 선택 | 대안 | 기록된 위치 | 바꾸는 방법 |
|---|---|---|---|---|
| 입력을 쓴 사람 | 다섯 번째 테이블 `email_meeting_inputs`가 각 대화 입력의 작성자와 공급자 메시지를 기록하고, 도구는 세션의 현재 입력의 작성자를 여기서 읽습니다 | 공유 `conversation_inputs`의 열; 모델의 주장을 신뢰 | 설계 6(구현 기준); `email_meeting_inputs.sql` | 해당 테이블과 도구 |
| 답장 주체 점검 | `email_replies`는 `request_id`와 `email_meeting_id` 중 정확히 하나가 아니라 최대 하나만 가지며, 시작 거절과 위임 거절은 둘 중 어느 쪽도 지정하지 않기 때문입니다 | 정확히 하나, 기존 시작 거절이 이를 깨뜨립니다 | `email_replies.sql` | 새 마이그레이션 |
| 고정된 수신자 | 미팅 답장은 `{to, cc}`를 `recipients_ciphertext`에 봉인하며, 모든 최종 상태에서 텍스트와 함께 지웁니다 | 전송할 때마다 수신자를 다시 만들기, 재시도가 새 사람에게 닿게 됩니다 | `email_replies.sql`; 설계 7 | 해당 테이블과 `lib/server/email-replies.ts` |
| 로컬 스택 | 변경의 점검은 별도의 로컬 스택(`project_id` `fmat-hecc`, 포트 571xx)에서 실행하여 543xx의 다른 세션 스택이 초기화되지 않았으며, `supabase/config.toml`은 작업 트리에서만 변경했습니다 | 공유 로컬 스택 초기화 | 이 기록 | — |
