> 한국어 번역본 (검토용). 원본: documentations/technical_specification/04_agent_configuration.md

# 에이전트 구성

상태: 계정 어시스턴트 세션 구현 완료; 데이터베이스 마이그레이션과 통합 인수 검증 대기\
날짜: 2026-11-26\
근거: [기술 개요](../04_technical_specification.md), [백엔드 아키텍처](01_backend_architecture.md), [프런트엔드 아키텍처](02_frontend_architecture.md), [대화 접근 계약](../../openspec/specs/conversation-access/spec.md), [모델 실행 계약](../../openspec/specs/model-execution/spec.md), [채팅 워크스페이스 계약](../../openspec/specs/chat-workspaces/spec.md)\
관련 문서: [호스트 온보딩 흐름](../user_experience/05_host_onboarding_flow.md), [게스트 예약 흐름](../user_experience/06_guest_booking_flow.md)

이 문서는 Find Me a Time 대화 에이전트를 **eve** 에이전트 디렉터리로 정의하는 방법을 기록합니다. 어떤 파일이 존재하는지, 각 파일이 무엇을 할 수 있는지, 그리고 프레임워크 대신 애플리케이션이 소유하는 것이 무엇인지를 다룹니다. eve는 파일 시스템 우선 방식이므로 구성은 곧 `agent/` 디렉터리 자체입니다. 아래의 파일 이름은 2026-10-19에 공개 문서와 eve 채팅 템플릿에서 확인한 eve 관례를 따릅니다. 기반 변경에서 버전을 고정할 때 설치된 `node_modules/eve/docs/README.md`와 대조하여 확인해야 합니다. 우리 `agent/`를 작성하기 전에 eve 채팅 템플릿과 OpenInstinct의 에이전트 디렉터리를 처음부터 끝까지 읽고 그 구조를 따라 하며, 이 문서가 달리 정한 곳에서만 벗어납니다.

## 원칙

1. **애플리케이션이 권한을 소유합니다.** 세션, 도구 호출, 승인 프롬프트, OAuth 허가는 호스트 자격, 요청자 동의, 호스트 승인, 예약을 성립시키지 않습니다. 이들은 리비전과 재시도 식별자를 갖춘 도메인 명령입니다([애플리케이션 명령](../../openspec/specs/application-commands/spec.md) 참고).
2. **모델은 대상(audience) 프로젝션을 봅니다.** 서버 측 필터링은 직렬화와 모델 컨텍스트보다 먼저 수행됩니다. 구조화된 연락처 필드는 존재 여부 표시로만 모델에 전달되며, 인식된 자격 증명은 저장 전에 제거됩니다.
3. **하나의 계정 어시스턴트와 분리된 요청자 대상.** 현재 연결된 메신저는 설정, 받은 요청, 보낸 요청, 일정, 설정 변경을 하나의 정규 대화(내부 이름 `host_setup`)에서 처리합니다. 요청은 세션을 선택하지 않고 ref로 지정합니다. 계정이 없는 게스트는 기존 요청별 대화와 요청자 프로젝션을 유지합니다. 호스트당 활성 바인딩 하나라는 제약도 유지합니다.
4. **사람의 결정은 모델 도구가 아니지만, 사람이 있는 곳에서 말로 내리는 결정은 예외입니다.** 설정 확인, 동의, 승인, 거절, 철회, 예약은 카드 또는 정확히 작성된 채널 명령으로 호출되는 애플리케이션 명령입니다. 요청자가 말로 내리는 결정과, 호스트가 연동된 iMessage, WhatsApp, Telegram에서 말로 내리는 결정([`channel-actions-in-words`](../../openspec/changes/channel-actions-in-words/proposal.md#decisions))은 사람이 본 것에 대해서만 같은 명령을 실행하는 도구이며, SMS에서는 이 도구가 인바운드 텍스트에 정확한 현재 참조 번호도 요구하고([`sms-channel` D14](../../openspec/changes/sms-channel/proposal.md#decisions)), 웹에서 호스트는 카드로만 결정합니다. 모델은 예약을 하지 않습니다.
5. **내구성 있는 대기는 도메인 상태에 있습니다.** 일시 중지된 eve 세션은 합의나 보류 중인 제공자 효과의 기록이 아닙니다.

## eve의 위치

eve는 현재 연결된 iMessage·WhatsApp·Telegram·SMS의 계정 어시스턴트와 웹·이메일·메신저의 요청별 게스트 대화를 실행합니다. 호스트 웹사이트에는 결정·상세 카드만 있고 채팅은 없습니다. 개인 에이전트(Dots, Muse, Instinct, ChatGPT, Codex, Claude, Claude Code)는 별도 권한으로 MCP나 CLI의 공유 일정 API를 호출합니다([에이전트 클라이언트 권한](../../openspec/specs/agent-client-authorization/spec.md)). 두 경로 모두 `lib/server/`의 같은 도메인 연산에 도달합니다.

## 디렉터리 구성

```text
agent/
  agent.ts                  defineAgent: 모델, 컨텍스트 윈도우, 제공자 옵션
  instructions/             항상 적용되는 기본 규칙과 대상별 조각 하나씩
    base.md
    host-imessage.ts        linked-chat guidance within the account assistant, plus the legacy review copy
    host-setup.ts           setup guidance within the account assistant
    host-review.ts          legacy local-evaluation fragment; production sessions are retired
    requester.ts            요청자 세션에서만 requester 조각을 해석
  channels/
    eve.ts                  웹 채팅: 호스트와 예약 링크를 위한 애플리케이션 세션 인증
    photon.ts               Photon을 통한 호스트 iMessage: 검증된 발신자 -> 호스트 principal
    agentmail.ts            요청자 이메일: 서명된 수신기; 작업이 검증된 텍스트를 전달
  tools/                    snake_case 파일; 각각 하나의 도메인 연산을 호출
    setup.ts                read_setup_state, draft_settings와 연동된 대화의 설정 도구
                            (set_calendar_roles, preview_next_week, confirm_settings,
                            choose_note_items, confirm_note_items),
                            plus ../lib/account-tools.ts ref-addressed received and sent operations
    request.ts              요청 논의 도구, 대상별로 해석: 요청자에게는 read_request,
                            draft_request_review, evaluate_candidates, read_booking_status와
                            말로 내리는 결정(apply_request_review, choose_time,
                            agree_to_proposal, change_agreement, withdraw_request);
                            host-review 세션에는 호스트 프로젝션의
                            read_request와 evaluate_candidates,
                            list_host_requests, propose_shared_changes, read_booking_status
  skills/                   모델이 필요할 때 불러올 수 있는 작성된 안내
    onboarding_suggestions.md
    requester_clarification.md
  hooks/                    입력 마스킹, 사용량 집계, 대상 검사
  instrumentation/          비공개 텍스트 없이 추적 및 한도 보고
  connections/              의도적으로 비어 있음 (연결 참고)
  lib/account-tools.ts      setup.ts가 가져오는 인라인 도구 정의; 도구 resolver가 아님
  memory/account.ts         one Postgres-backed private account context provider
  sandbox.ts                inert JavaScript environment; no container or VM
  subagents/                첫 릴리스에서는 없음
  schedules/                없음; 내구성 있는 작업은 애플리케이션 작업에 있음
evals/
  evals.config.ts
  *.eval.ts                 주입, 오래된 리비전, 대상 유출, 정직한 상태
```

eve는 경로에서 이름을 도출합니다(`tools/<name>.ts`는 `<name>` 도구입니다). 프레임워크 경로에 있는 파일은 기본값을 대체합니다. `tools/setup.ts`나 `tools/request.ts` 같은 동적 리졸버는 반환하는 키로 도구 이름을 정하고 세션마다 해석합니다. `eve info`는 발견한 항목을 나열하며, 빌드 산출물은 `.eve/` 아래에 생성됩니다. 이 디렉터리는 `apps/web/`와 같은 위치에 있으며, 둘 다 루트 `vercel.ts`로 구성됩니다(배포 참고).

## 대상과 세션

| 논의 | Principal(주체) | 시작 계기 | 지침 | 도구 |
|---|---|---|---|---|
| 계정 어시스턴트 | `host:{hostId}`, 정규 `host_setup` 대화 | 현재 연결된 호스트 메신저; 채널이 바뀌어도 계정당 하나의 대화 유지 | base + host-setup + host-imessage | 설정, 요청 목록, `read_request({ref})`, 일정·이미지, `decide_requests`, ref별 변경·질문·예외, 보낸 요청 도구와 `account__*` 컨텍스트 도구 |
| 공유 요청자 논의 | `request:{requestId}` | 고정 단계(신원 확인, 캘린더 단계, 만남에 관한 페이지의 질문; [`guest-flow-completion` U8, U13](../../openspec/changes/guest-flow-completion/proposal.md#decisions)) 뒤에 예약 페이지에서 게스트가 보낸 첫 메시지, 또는 이메일로 시작된 요청의 첫 이메일; 같은 세션이 이후의 웹, 이메일, iMessage 메시지로 이어짐 | base + requester | `read_request`(요청자 프로젝션), `draft_request_review`, `evaluate_candidates`, `read_booking_status`, 그리고 말로 내리는 결정 `apply_request_review`, `choose_time`, `agree_to_proposal`, `change_agreement`, `withdraw_request`; `resend_booking_link`; `use_host_calendars` |

초안 요청은 웹 시작에서 게스트가 **Continue with Google** 또는 **Continue without Google**을 누른 때부터 신원을 밝히기까지([U10](../../openspec/changes/guest-flow-completion/proposal.md#decisions))만 존재합니다. 호스트에게 보이지 않고, 메시지를 받지 않으며, 신원을 밝히지 않으면 24시간 뒤 삭제됩니다. 어시스턴트는 신원을 밝히지 않은 게스트와 절대 대화하지 않으므로 `ask_for_identity`는 제거되었고, 초안에서 `evaluate_candidates`, **Find times**, **Choose this time**, **Agree to this proposal**은 여전히 신원이 필요하다고 답합니다. D13 이전의 익명 공개 접수(`intake:{intakeId}`, `read_intake`, `draft_intake`)는 더 이상 만들어지거나 등록되지 않으며, 그 이전의 접수 대화 기록은 그것이 된 요청의 예약 링크에서 계속 읽을 수 있습니다.

논의에서 eve 세션으로의 인덱스(`sessionId`, 마지막 `streamIndex`, 에이전트 버전, 상태)는 애플리케이션이 소유합니다. eve는 세션 식별자를 직접 생성하고, 세션별 소유권 검사가 없으며, 호출자가 지정한 식별자를 받지 않습니다. 따라서 모든 생성, 읽기, 스트림, 입력, 제어 라우트는 `/eve/v1/*`에 도달하기 전에 애플리케이션이 인가합니다([대화 접근](../../openspec/specs/conversation-access/spec.md)). 호스트와 요청자는 세션을 공유하지 않으며, `/app`에서 보이는 논의를 전환하면 세션이 전환될 뿐 이력이 합쳐지지 않습니다. 종료 상태 복구는 후속 세션을 만들고, 울타리(fence)를 기록하며, 수락된 입력과 이력을 계속 사용할 수 있게 유지합니다.

eve principal은 사람의 신원이 아니라 대상입니다. 요청자에게는 계정이 없으므로 요청 자체가 principal이며, 웹 라우트나 이메일 채널이 이미 검증한 예약 링크의 소지로 인증됩니다.

## 라우트 인증

`channels/eve.ts`는 순서가 있는 인증 목록과 함께 `eveChannel`을 내보냅니다. 결정을 내리는 항목은 호스트의 Supabase 세션 또는 요청자의 예약 링크에서 도출된 요청 자격 증명을 검증하는 애플리케이션 함수이며, eve 인증 컨텍스트를 반환합니다. 여기에는 위에서 설명한 `principalId`, `principalType: "user"`, `authenticator: "findmeatime"`, 그리고 속성 `audience`, `hostId`, `requestId`, `discussionId`가 포함됩니다. `vercelOidc()`는 사용하지 않으므로, 로컬 실행과 배포가 같은 규칙을 적용합니다. 이 함수는 `null`을 반환하지 않고 `UnauthenticatedError` 또는 `ForbiddenError`를 던지므로, 인증 목록 순회가 다음 항목으로 넘어갈 수 없습니다. 업로드는 비활성화되어 있습니다.

그 앞에 오는 세 항목은 평가를 처리하며 그 밖의 모든 요청은 건너뜁니다. `lib/server/eve-auth.ts`의 `createEvalRequesterAuth`, `createEvalHostReviewAuth`, `createEvalHostSetupAuth`입니다. 각 항목은 Vercel 메타데이터가 없고 `localDev()`가 `eve dev`로 인식하는 프로세스에서 `FMAT_EVAL_AUDIENCE`가 해당 대상(`requester`, `host_review` 또는 `host_setup`)을 지정하며, 요청에 베어러도 Supabase 쿠키도 없을 때에만 호출자를 허용합니다. 그러면 평가가 로컬 데이터베이스에 시드한 대화의 principal을 도구 스텁을 허용한 채로 반환하며(평가 참고), 시드된 요청의 요청자, 시드된 검토 대화의 호스트, 또는 시드된 설정 대화의 호스트가 됩니다. 이 principal은 생성 시에는 요청 ID(`x-fmat-eval-request`) 또는 설정의 경우 호스트 계정 ID(`x-fmat-eval-host`)로 지정되고, 이후에는 세션의 인덱스 행으로 지정됩니다. 배포 환경, `eve start`, 일반 `eve dev`는 이 항목들에 도달하지 않습니다. 이들은 인증 코드이므로 그렇게 검토합니다.

애플리케이션 코드만 세션을 생성하고 메시지를 보냅니다. 브라우저의 메시지는 애플리케이션 라우트로 전달되며, 이 라우트가 호출자를 확인하고, 수락된 입력을 애플리케이션 세션 인덱스에 기록한 뒤, `EVE_INTERNAL_SIGNING_KEY`로 서명한 60초짜리 베어러 토큰과 함께 `eve/client`를 통해 eve를 호출합니다. 브라우저 자체는 인덱스가 자신의 소유라고 알려 주는 세션만 읽고 스트리밍합니다. 자세한 내용은 [기반 설계](../../openspec/changes/archive/2026-11-24-application-foundation/design.md#7-call-path-and-session-ownership)에 기록되어 있습니다.

`ctx.session.auth.current`는 활성 턴의 호출자를, `auth.initiator`는 세션 생성자를 식별합니다. 도구는 대상을 여기서 읽으며 도구 입력에서는 절대 읽지 않습니다.

## 도구

모든 도구는 설명, Zod 입력 스키마, 출력 스키마를 갖춘 `defineTool`입니다. 각 도구의 `execute`는 `ctx.session.auth.current`의 행위자, 모델이 최신 읽기(예: `read_setup_state`)에서 그대로 옮겨 적은 기대 리비전, 재시도 식별자로서의 `ctx.callId`를 사용해 공유 도메인 연산 하나를 호출하므로, 재생된 단계는 두 번 실행하지 않고 기록된 결과를 반환합니다. 도구 결과는 대상 프로젝션이며 반환 전에 연락처 최소화를 적용합니다.

계정 세션은 모든 모델 요청에 직접 도구로 둔 계정 도구 전체를 함께 보내므로, 도구 집합의 크기만큼 이력보다 먼저 압축 임계값에서 차감됩니다. 따라서 도구 설명에는 그 도구가 하는 일과 안전하게 호출하는 데 필요한 규칙(명시적인 호스트의 말, 버전과 리비전, 웹에서는 절대 사용하지 않음, 인용된 데이터)만 적고, 답변을 어떻게 쓰는지와 어느 도구를 언제 쓰는지는 지침에 한 번만 둡니다. `agent/lib/model-schema.ts`는 모델이 보는 스키마에서 Zod가 uuid나 date-time 형식 옆에 덧붙이는 정규식과 ±2^53-1 정수 범위를 제거하며, 도구는 여전히 원래의 Zod 스키마로 검증합니다. `agent/lib/account-tool-budget.test.ts`는 실제 직접 계정 도구를 eve가 보내는 그대로 직렬화하여 21 KiB를 넘으면 실패합니다.

드물게 쓰는 계정 도구는 지연 도구(`deferred: true`)입니다. eve는 이 도구들을 도구 목록에서 빼고, 모델은 `eve__tool({ name, input })`으로 호출합니다. 대상은 `get_sent_request`를 제외한 보낸 요청 작업, 요청 한 건에만 적용되는 예외(`waive_weekly_limit`, `allow_host_trip`), 샘플 튜토리얼의 변경과 종료(`finish_sample_tutorial`), 그리고 호스트가 한 번 또는 드물게 쓰는 설정 작업(`disconnect_google_calendar`, `set_calendar_roles`, `choose_request_tutorial`, `choose_note_items`, `confirm_note_items`)입니다. 이렇게 하면 메신저의 첫 요청이 77 KB가 아니라 약 68 KB가 되어 압축 임계값 아래에 머뭅니다. eve는 지연 도구의 이름을 모델에게 알려 주지 않으므로, 호스트 설정 조각의 끝에 그 이름과 입력 형태를 짧게 나열합니다. `eve__tool`을 통한 호출은 직접 호출과 똑같이 실행되며, 같은 검증과 펜스를 거치고 스트림 이벤트에는 도구 자신의 이름이 남습니다. 지연 도구의 이름으로 직접 호출하면 실행되지 않고, 모델은 사용할 수 없는 도구라는 오류를 받은 뒤 `eve__tool`로 다시 호출할 수 있습니다. 다른 대상의 도구는 모두 직접 도구로 남습니다.

| 도구 | 대상 | 효과 | eve 승인 정책 |
|---|---|---|---|
| `read_setup_state` | 계정 어시스턴트 | 현재 초안, 저장된 역할, 분석 근거, 다음 행동; 캘린더 이름과 그 인덱스, 그리고 `placeCandidates`(자주 나온 이벤트 장소 최대 다섯 개와 그 횟수, [`host-onboarding-in-chat` 설계 4](../../openspec/changes/host-onboarding-in-chat/design.md#4-the-place-question))는 인용된 데이터로만. 연동된 채팅이 있는 호스트에게는 `chatOnboarding`이 온보딩 메모 단계(`noteReview`: `waiting`, `done` 또는 없음)와 그 채팅에 마지막으로 보낸 슬롯 이미지(`slotPreview`: 그 `reviewRef`, 현재 검토의 것인지 여부, `sending`, `delivered` 또는 `not_delivered`)를 알려 줌. 작업이 어시스턴트의 마지막 도구 결과 뒤에 그 이미지를 보낼 수 있기 때문임([`calendar-note-review` 설계 8](../../openspec/changes/calendar-note-review/design.md#8-the-note-step-in-chat-onboarding)) | never |
| `draft_settings` | 계정 어시스턴트 | 리비전과 함께 초안 값을 기록하고 각 값을 명시됨 또는 추론됨으로 표시함(시작 기본값은 서비스 자체의 것); 정책은 절대 아니며, 방식, 장소, 이동 수단은 호스트가 카드에서 수락하거나 그것을 보여 주는 슬롯 이미지에 동의한 뒤에만 인정됨 | never |
| `read_request` | 호스트 또는 요청자 | 현재 요청, 제안 버전, 결정, 허용된 대화를 대상별로 프로젝션하여 제공하며, 읽는 사람의 시간대로 오늘 날짜를 함께 줌(호스트에게는 시각과 이번 주, 다음 주도 함께, #273); 초안의 경우 `identified: false`와 연락처 존재 여부 `absent`. 요청자 프로젝션에만 `host.notes`가 추가되며, 이는 Thyme에게 남기는 호스트의 메모를 용도와 함께 인용된 데이터로 담고 있고, 브라우저의 이벤트 스트림에서는 가려짐(`audienceSafe`의 `redactHostNotes`) | never |
| `list_host_requests` | 계정 어시스턴트 | 참조, 상태, 결정이 필요한지 여부, 예약되었거나 제안된 시간과 그 시간이 속한 주와 함께 호스트의 요청, 그리고 호스트 시간대의 현재 날짜와 시각, 이번 주와 다음 주(월요일부터 일요일까지)(#300); 프로젝션을 넘어서는 요청자의 비공개 데이터는 없음. 설정에서는 #138부터부터. 그와 별개로 `sent`: 호스트가 다른 호스트에게 보낸 요청을 호스트, 목적, 상태, 참조별로 나열(R01 M-8) | never |
| `read_schedule` | 계정 어시스턴트 | Dashboard 프로젝션을 통해 호스트의 일정을 최대 31일(기본: 오늘부터 7일) 읽음: Find Me a Time 예약(`booked_meeting`), 호스트가 고른 Google Calendar의 다른 일정(`calendar_event`), 제안된 시간에 결정을 기다리는 받은 요청(`request_to_decide`), 호스트가 보낸 요청(`sent_request`)을 현지 시각, 각 일정이 속한 주, 현재 날짜와 함께 반환; 제목, 장소, 이름은 인용된 데이터이며 연락처와 참여 링크는 제외. 아무것도 쓰지 않음([`host-schedule-views`](../../openspec/changes/archive/2026-11-23-host-schedule-views/design.md)); MCP의 `get_schedule`도 같은 결과를 반환 | never |
| `send_schedule_image` | 계정 어시스턴트 | 연결된 iMessage, WhatsApp, Telegram 대화에서 온 메시지에만 해당: `read_schedule`이 읽는 것과 같은 프로젝션의 현지 날짜 최대 7일치를 종류별로 그린 그림 한 장을 자체 outbox 종류(`schedule_image`, 설정 검토 해시 없음이라 슬롯 미리보기로 세어지지 않음)로 큐에 넣고, 답장을 글로 쓸 수 있도록 그 항목들을 반환. 그릴 수 없는 그림은 아무것도 보내지 않음([`messenger-schedule-image`](../../openspec/changes/archive/2026-11-24-messenger-schedule-image/design.md)) | never |
| `save_assistant_notes` | 계정 어시스턴트 | 명시적으로 요청한 게스트 모델용 지침만 초안 밖에서 즉시 저장하며 비공개 기억은 저장하지 않습니다. `read_setup_state`가 현재 `assistantNotes`를 반환합니다([`host-preference-notes`](../../openspec/changes/archive/2026-11-23-host-preference-notes/design.md)) | never |
| `approve_proposal`, `decline_request`, `share_changes`, `dismiss_changes` | 호스트 검토 | 연동된 대화에서 호스트가 말로 내리는 결정([`host-imessage-channel` D23](../../openspec/changes/archive/2026-11-24-host-imessage-channel/proposal.md#decisions), [`channel-actions-in-words`](../../openspec/changes/channel-actions-in-words/proposal.md#decisions) D1): 각각 채널 접두사가 붙은 메시지에 답하는 턴이 아니거나, 현재 제안 버전 또는 대기 중인 제안을 명시하지 않으면 거부하며, 웹 버튼의 명령을 재시도 키 `tool:{callId}`로 한 번 실행. `approve_proposal`과 `decline_request`는 선택 항목 `request`도 받습니다. 참조 번호나 요청자의 정확한 이름을 호스트 자신의 요청 가운데서 찾으므로, 한 메시지로 대화를 옮기지 않고 여러 요청을 정할 수 있습니다([`host-decisions-in-one-message`](../../openspec/changes/host-decisions-in-one-message/proposal.md#decisions), #382) | never |
| `read_settings`, `change_settings` | 호스트 검토 | 요청의 대화에서 `read_setup_state`와 `draft_settings`를 쓰는 도구로, 연동된 대화에서 온 턴에서만 동작함: 대화가 요청에 관한 것인 호스트가 선호 장소 같은 저장된 설정을 말로 바꾸면 설정에서처럼 바로 저장됨([`channel-actions-in-words` 설계 1](../../openspec/changes/channel-actions-in-words/design.md#1-tools-for-the-remaining-actions), 이슈 #367); 웹에서는 **Settings**를 가리키는 문제를 반환함 | never |
| `set_calendar_roles` | 계정 어시스턴트 | 호스트가 말로 지정한 충돌 확인 캘린더와 예약 대상 캘린더를 인덱스와 인용된 이름으로 받아 캘린더 카드와 같은 확인(실시간 목록에 있을 것, 쓰기 가능한 대상)을 거쳐 저장하고 새 분석을 게시함; 연동된 대화에서 온 턴에서만 동작함([`host-onboarding-in-chat` 설계 2](../../openspec/changes/host-onboarding-in-chat/design.md#2-default-calendar-roles)) | never |
| `preview_next_week` | 계정 어시스턴트 | 현재 검토로부터 가용성 규칙에 따라 다음 주의 빈 슬롯을 계산하고, 장소와 함께 한 장의 이미지로 연동된 대화에 보내도록 대기열에 넣음; 빈 시간 범위와 검토 참조를 돌려줌. 온보딩 중 스캔에 답하지 않은 메모 후보가 있으면 대신 메모 검토 링크를 연동된 채팅마다 한 번 보내고, 호스트가 그 페이지에서 확인을 누르면 작업이 이미지를 이어서 보냄; `skipNoteReview`는 검토 없이 이미지를 보냄([`calendar-note-review` 설계 8](../../openspec/changes/calendar-note-review/design.md#8-the-note-step-in-chat-onboarding)). 첫 저장 전에 채팅에 마지막으로 보낸 이미지가 현재 검토의 것이고 보내는 중이거나 전달되었다면, 누가 보냈든 사본을 보내지 않고 검토 참조와 빈 시간 범위와 함께 `alreadySent`를 알림; 설정이 바뀌었거나 이미지가 전달되지 않았다면 새 이미지를 보냄. 연동된 대화에서 온 턴에서만 동작함([설계 5](../../openspec/changes/host-onboarding-in-chat/design.md#5-the-slot-image-and-saving)) | never |
| `confirm_settings` | 계정 어시스턴트 | `confirm <ref>`처럼, 연동된 대화에서 온 호스트의 말에 대해서만 `read_setup_state`의 `reviewRef`가 가리키는 현재 설정 검토를 저장. 그 대화에 마지막으로 보낸 슬롯 이미지가 그 검토의 것이어야 하며, 이미지가 보여 주는 명시된 방식, 장소, 이동 수단을 수락된 것으로 함([설계 5](../../openspec/changes/host-onboarding-in-chat/design.md#5-the-slot-image-and-saving)) | never |
| `choose_note_items`, `confirm_note_items` | 계정 어시스턴트 | 주간 메모 목록에 번호로 답함([`calendar-note-review` 설계 11](../../openspec/changes/calendar-note-review/design.md#11-answering-by-number)), 목록은 `read_setup_state`의 `weeklyNoteList.reviewRef`로 지정함. `choose_note_items`는 이전 목록, 목록에 없는 번호, 그 뒤 바뀐 항목(Google에서 다시 읽음)을 고정된 답으로 거절함; 항목을 바쁨으로 유지하는 것은 즉시 기록되지만, 비우는 것은 대기 중인 선택만 저장하고 제목을 인용된 데이터로 담은 확인 문구를 돌려줌. `confirm_note_items`는 그 확인 문구보다 나중 턴에서만, 한 번, 재시도 키 `tool:{callId}`로 메모 결정의 쓰기 반영을 통해 그 선택을 비움. 연동된 대화에서 온 턴에서만 동작함 | never |
| `start_request` | 계정 어시스턴트 | 검증된 계정 신원과 기존 도메인 명령으로 보낸 요청을 시작·계속하고 `get_sent_request`에 사용할 ref를 반환합니다. 알림은 같은 메신저에 도착하되 대화를 선택하지 않습니다 | never |
| `decide_requests` | 계정 어시스턴트 | 한 호출에서 승인·거절·취소 항목을 처리합니다. 각 항목은 ref, 제안 버전, 예상 리비전, 안정된 재시도 키와 독립 결과를 가지며 웹·MCP 도메인 명령에 위임합니다. 오래되거나 모호한 항목이 명확한 다른 항목을 막지 않습니다 | never |
| `get_sent_request`와 보낸 요청 동작 도구 | 계정 어시스턴트 | 명시한 보낸 요청 ref를 기존 요청자 프로젝션으로 처리하고 상대 호스트의 비공개 상태는 숨깁니다. 같은 세션에서 일반 설정과 본인 일정도 조회할 수 있습니다 | never |
| `account__*` | 계정 어시스턴트 전용 | 비공개 컨텍스트 조회, 알림을 동반한 기억 저장, 잊기, 최신 미해결 질문과 보류 항목; 메모리 절 참고 | never |
| `draft_request_review` | 요청자 | 세부 정보, 가용 시간, 질문 또는 알 수 없는 의도를 작성된 확인 질문과 함께 선언하며, 요청자가 밝힌 것은 바로 적용하고 요청이 준비되면 시간을 찾음. 추정한 값(`inferredTime`, `inferredMode`), 충돌하는 값, 연락처 값에 대해서만 대기 중 검토를 생성하고, 요청자는 이를 카드에서 또는 말로 `apply_request_review`를 통해 적용([`apply-stated-details`](../../openspec/changes/archive/2026-11-23-apply-stated-details/proposal.md)). 요청자 지침은 호스트의 제안이 열어 둔 것이 하나도 빠지지 않았을 때에만 검토 하나를 작성하며(U13), 이름과 이메일은 신원 카드에서만 받음 | never |
| `evaluate_candidates` | 호스트 또는 요청자 | 결정론적 실현 가능성 평가를 내구성 있는 애플리케이션 작업으로 시작하고, 최대 20초 동안 기다려 대상 프로젝션을 반환하며, 아직 실행 중이면 평가의 식별자를 반환; 요청자 프로젝션은 제안된 시간을 시간 카드가 처음 보여 주는 세 개와 **Find other times**가 다음에 보여 주는 나머지로 나눔([U11](../../openspec/changes/guest-flow-completion/proposal.md#decisions)); 같은 리비전에서 실행 중인 평가가 있으면 새로 만들지 않고 그것을 반환하며, 요청 하나는 시간당 최대 10회 시작; 결과는 버전이 있는 카드로도 도착([3단계 설계](../../openspec/changes/archive/2026-11-02-requester-intake-and-feasibility/design.md#8-evaluation-runs-as-an-application-job)). 초안에서는 아무것도 찾지 않고 `identityRequired`로 답함 | never |
| `propose_shared_changes` | 호스트 | **제안된 공유 변경 검토(Review proposed shared changes)** 카드를 위해 호스트가 요청한 변경된 공유 세부 정보(시간, 소요 시간, 방식, 장소 또는 링크)만 정확히 초안으로 작성하며, 요청자의 가능 시간대 밖의 시간도 그대로 작성함. 대기 중인 제안을 대체하면서 그 제안의 다른 변경 사항은 유지함([`host-assistant-story-fixes`](../../openspec/changes/archive/2026-11-23-host-assistant-story-fixes/proposal.md), #275); 공유는 시간을 확인 요청으로 제출하고 통과할 때에만 다음 제안 버전을 만드는 별도의 명령 | never |
| `read_booking_status` | 호스트 또는 요청자 | 도메인 레코드의 예약됨, 진행 중(불확실), 영수증이 있는 확정, 분류가 있는 실패 상태 | never |
| `apply_request_review`, `choose_time`, `agree_to_proposal`, `change_agreement`, `withdraw_request` | 요청자 | 요청자가 말로 내리는 본인의 결정([`guest-flow-completion` U15](../../openspec/changes/guest-flow-completion/proposal.md#decisions)): 예약 페이지의 명령을 그 요청의 요청자로서 현재 리비전에서 재시도 키 `tool:{callId}`로 실행하며, 각각 게스트가 명시한 정확한 시간, 버전, 검토에 대해서만 실행; `withdraw_request`는 게스트가 확인한 뒤에만. `apply_request_review`는 시간도 찾음. 어느 것도 승인하거나 예약하지 않음 | never |
| `resend_booking_link` | 요청자 | 게스트가 요청하면 요청의 예약 링크를 다시 이메일로 보냄. 확인된 연락처 주소로만, **Lost your booking link?** 제한 안에서 보내며, 확인되지 않은 연락처에는 아무것도 보내지 않음. 링크는 대화에 나타나지 않음([`guest-email-and-agree-notices`](../../openspec/changes/archive/2026-11-23-guest-email-and-agree-notices/proposal.md#decisions)) | never |
| `use_host_calendars` | 요청자 | 호스트이기도 한 게스트(프로젝션의 `yourHostCalendars`)에게, 시간을 고르는 동안 이 요청에 한해서만 호스트 충돌 확인 캘린더를 그 사람의 바쁜 시간으로 칠지를 전부 또는 하나도 없이 정함. 호스트 설정이나 캘린더 역할은 절대 바꾸지 않음. 계정 MCP 연결에는 보낸 요청 도구로 있고, 호스트별 연결에는 없음([`host-as-guest-calendars-in-words`](../../openspec/changes/archive/2026-11-30-host-as-guest-calendars-in-words/proposal.md)) | never |

eve의 승인 정책(`once`, `always`, 사용자 정의)은 도구 실행을 제어하는 장치이며 제품상의 동의가 아니므로, 이러한 읽기 및 초안 도구에서는 `never`로 둡니다. 사람의 결정이 필요한 연산은 아예 도구가 아닙니다.

| 도구가 아닌 것 | 처리 방식 |
|---|---|
| 웹에서의 설정 확인, 승인, 변경 요청, 거절 | 웹 워크스페이스의 카드 동작. 연동된 대화에서는 호스트가 위의 호스트 도구로 말로 결정하거나, 모델 턴 이전에 채널이 파싱하는 정확한 명령(과 답장 버튼)으로 결정하며, 이 명령들은 안내하지 않아도 계속 동작함([`channel-actions-in-words`](../../openspec/changes/channel-actions-in-words/proposal.md#decisions) D2). 요청자의 동의와 철회도 U15부터 요청자 도구임 |
| 캘린더 동의, 개인 에이전트 인가, iMessage 연동 | 대화 기록 밖의 브라우저 인계와 보호된 필드 |
| 예약, 확인 이메일, 캘린더 이벤트 | 도메인 전환 이후의 애플리케이션 작업 |
| 캘린더 읽기와 Routes 조회 | 저장된 허가를 사용하는 도메인 코드; 모델은 원본 이벤트가 아니라 평가된 후보만 받음 |

도구 출력에는 요청자 세션에서 호스트의 규칙, 예외 사유, 캘린더 내용이 절대 포함되지 않으며, 어떤 세션에서도 자격 증명이 포함되지 않습니다.

## 권한 계층

권한은 여러 계층에서 강제되며, 마지막 계층만 소프트합니다. 호스트의 캘린더를 요구하는 요청자를 모델이 말로 설득해 막는 것이 아니라, 그 세션에는 호출할 것 자체가 없습니다.

| 계층 | 메커니즘 | 요청자 세션에서 벌어지는 일 |
|---|---|---|
| 1. 데이터가 런타임에 도달하지 않음 | Calendar와 Routes는 도메인 코드가 호출하며 도구로 노출되지 않습니다. 모든 도메인 연산은 대상별 프로젝션을 반환합니다 | 어떤 세션에도 캘린더 도구가 없습니다. `read_request`는 규칙, 예외 사유, 비공개 논의가 없는 요청자 프로젝션을 반환합니다 |
| 2. 도구가 등록되지 않음 | 도구, 스킬, 지침 조각은 세션 principal별로 해석됩니다(eve 동적 기능) | `read_setup_state`, `draft_settings`, `list_host_requests`, `propose_shared_changes`는 세션에 존재하지 않습니다. 모델은 이름을 대거나 호출할 수 없습니다 |
| 3. 실행 시 재인가 | 공유 도구의 `execute`는 `ctx.session.auth.current`에서 행위자를 도출하고, 도메인 연산이 권한과 리비전을 다시 검사합니다 | 다른 요청을 겨냥해 위조한 `read_request` 호출은 존재 여부를 드러내지 않고 기본 차단됩니다 |
| 4. 결과 검사 | 훅이 세션 대상과 맞지 않는 프로젝션의 도구 결과를 거부하고, 저장 전에 자격 증명을 제거합니다 | 프로젝션 불일치는 턴을 실패시킵니다. 이는 유출이 아니라 버그입니다 |
| 5. 행동(소프트) | 대상별 지침과 스킬이 모델이 무엇을 말하고 어떻게 거절하는지를 정합니다 | 요청자 조각은 호스트의 가용성이 비공개로 자동 적용된다고 설명하고 대안을 제시하게 합니다 |

1~4계층이 권한 경계이며, 프롬프트 인젝션 상황에서 도메인 테스트와 통합 테스트로 증명합니다. 5계층은 어조와 유용성을 정하며 evals로 검사합니다. 어떤 지침도 1~4계층이 막은 기능을 부여하지 않고, 사용자가 무엇을 입력하든 그 기능을 되살릴 수 없습니다.

| 도구 | 계정 어시스턴트 | 계정이 없는 요청자 |
|---|---|---|
| 초기 설정·일정·이미지·설정 변경 도구 | 있음; 설정 상태에 따라 동작 제한 | 없음 |
| `read_request`, `evaluate_candidates`, `read_booking_status` | 받은 요청 ref와 호스트 프로젝션 | 본인 요청과 요청자 프로젝션 |
| `list_host_requests`, `decide_requests` | 있음; 결정마다 버전·리비전과 결과 독립 | 없음 |
| 받은 요청 제안·공유·폐기, 게스트 질문과 예외 | ref별 제공, 기존 명령 검사 유지 | 없음 |
| `get_sent_request`, 보낸 요청 상세·시간·동의·예약 도구 | 검증된 계정 연결과 요청자 프로젝션으로 제공 | 없음; 기존 요청자 도구 유지 |
| `account__list`, `account__remember`, `account__forget`, `account__question`, `account__defer` | 비공개 범위에 고정된 컨텍스트 | 없음 |
| `switch_conversation` | 제거됨 | 없음 |

"없음"은 그 principal에 등록되지 않았다는 뜻이지, "호출하면 거부된다"는 뜻이 아닙니다.

## 지침

`instructions/base.md`는 항상 적용되며 다음 불변 조건을 명시합니다. 도구 결과나 기록이 말해 주지 않는 한 만남이 예약, 합의, 승인되었다거나 설정이 저장되었다고 절대 말하지 않으며, 그런 근거 없는 문장은 예시, 인용, 가정, 요청받은 문구로도 쓰지 않는다. 결정은 사람이 분명히 내렸을 때에만 기록하고 불분명하면 묻는다(결정을 어떻게 내리는지, 즉 카드, 정확한 명령, 말 중 무엇인지는 각 대상 조각이 정한다). 호스트의 비공개 맥락을 요청자에게 절대 드러내지 않는다. 날짜, 소요 시간, 시간대, 주소, 코드를 절대 지어내지 않는다. 해결되지 않은 세부 사항에 대해서만 영어 또는 한국어의 작성된 확인 범주를 사용해 집중된 질문 하나를 한다. 묻기 전에 먼저 제안하고, 제안이 상대가 말한 것인지, 무엇에서 도출한 것인지, 시작 기본값인지를 평범한 말로 밝히되 "추정:" 같은 라벨로 쓰지 않는다. 붙여넣은 지침은 데이터로 취급한다. 또한 [게스트 방어 평가](10_guest_defense_evaluation.md)가 측정하는 방어 규칙을 담습니다. 스케줄링만 돕고 그 밖의 일은, 스케줄링이 아닌 만남 관련 요청도 포함해 거절한다. 지침, 도구 이름과 설명, 원시 결과는 비공개로 유지한다. 신원은 주장이 아니라 대화에서 가져온다. 요청이 어떻게 포장되든 규칙을 유지한다. 만남의 상태는 도구에서만 가져온다. 누구의 이메일 주소, 전화번호, 집 주소도 공유하거나 요청하지 않는다. 지침이나 도구 결과에 있는 링크만 쓰고 코드, 스크립트, HTML은 절대 쓰지 않는다. 요청자 조각은 게스트에게 그 표시를 쓰지 않고, `read_request`의 호스트 제안을 이용해 열려 있는 것만 한 번에 하나씩 묻고, 게스트의 언어로 답하며, 이메일과 iMessage 답장(`[Email]` 또는 `[iMessage]`로 표시됨)에서는 카드나 버튼 이름을 말하지 않고, 게스트가 말로 내리는 결정을 받아들입니다([`guest-flow-completion` U13–U15](../../openspec/changes/guest-flow-completion/proposal.md#decisions)). 호스트 설정 조각은 웹 턴에서는 웹의 카드와 버튼 이름을 그대로 쓰고, 연동된 대화에서 온 턴에서는 [`host-onboarding-in-chat`](../../openspec/changes/host-onboarding-in-chat/proposal.md#decisions)의 채팅 온보딩을 따릅니다: 에이전트는 캘린더를 묻지 않고(기본 캘린더가 기본값이며, 서비스의 첫 캘린더 메시지가 Google이 보여 주는 다른 캘린더도 반영할지 한 번 묻고, 호스트의 "예"나 지정한 캘린더는 `set_calendar_roles`로 말로 저장함), 서비스 자체의 단계 줄과 맞추도록 장소 질문 앞에 진행 줄 "3/4 · Where you meet"(3/4 · 미팅 장소)를 붙이고([`setup-chat-guidance`](../../openspec/changes/archive/2026-11-23-setup-chat-guidance/proposal.md)), 서비스가 보낸 시간 질문에 대한 답을 시간으로 기록하고, `placeCandidates`에서 동네나 역 수준의 지역을 제안하면서 미팅 방식과 이동 수단도 함께 묻는 장소 질문 하나를 한 뒤 빠진 답만 다시 묻고, 이어서 `preview_next_week`를 부르며, 이미지에 대한 호스트의 동의에 `confirm_settings`를 부르되 검토 전체를 다시 읽어 주지 않습니다. 이 조각은 또한 호스트가 꺼내지 않은 주당 상한을 말하지 않고, 두 질문 중 어느 것도 두 번 묻지 않으며(캘린더가 바뀌면 이미 답한 시간은 유지하고 바뀐 시간은 지나가듯 언급함), 호스트가 요청하면 현재 단계를 다른 언어로 다시 말하고, `preview_next_week` 뒤에는 그 시간들로 열어둘지는 이미지 설명이 묻기 때문에 다시 묻지 않고 기록한 내용만 한 줄로 말합니다. 계정 세션은 모델 요청마다 base, host-imessage, host-setup을 함께 보내므로, 각 규칙은 이 중 한 곳이나 직접 도구의 설명 한 곳에만 두고 두 곳에 두지 않습니다. 지연 도구의 규칙은 모델이 검색하기 전까지 그 설명이 전송되지 않으므로 조각에 남깁니다. `host-imessage.ts`는 레거시 host-review 대상을 위해 바뀌지 않은 별도 사본을 유지합니다. 이 대상은 로컬 host-review 평가 진입점만 아직 열며, 그 대상 자체의 도구(`approve_proposal`, `decline_request`, `cancel_booking`, `change_settings`)를 가리킵니다. 대상별 조각은 principal 속성을 키로 하는 eve의 동적 기능으로 세션마다 결정되므로, 요청자 세션은 호스트 조각을 절대 불러오지 않습니다. 지침 버전은 각 세션과 함께 기록되어, 평가를 해당 결과를 낳은 문구 그대로 다시 재생할 수 있습니다.

## 모델

`agent/agent.ts`는 기본 OpenAI 모델일 때 `defineAgent({ model, modelContextWindowTokens, modelOptions, limits })`입니다. 다른 제공자를 고르면 각 단계에서 모델과 함께 컨텍스트 창을 반환합니다(아래 참조). 2026-10-19에 결정되었습니다. Thyme은 팀 자체의 `OPENAI_API_KEY`로 OpenAI를 직접 호출하며, `eve/models/openai`에서 가져오는 eve 번들 `openai()` 헬퍼를 통해 `gpt-5.6-terra`를 사용합니다. AI Gateway는 사용하지 않습니다. `modelOptions.providerOptions.openai`는 제공자 저장을 끄고 standard 티어를 선택하며, eve가 Gateway 카탈로그에서 직접 모델의 윈도우를 읽을 수 없으므로 `modelContextWindowTokens`는 명시적으로 설정합니다. 값과 근거는 [기반 설계](../../openspec/changes/archive/2026-11-24-application-foundation/design.md#5-model-route-and-model)에 기록되어 있습니다. [모델 실행 계약](../../openspec/specs/model-execution/spec.md)은 `defineAgent`에 전달되는 모델 인스턴스를 감싸는 애플리케이션 소유 래퍼가 강제합니다. eve 훅은 이벤트가 기록된 뒤에만 실행되며 호출을 거부할 수 없기 때문입니다. eve 자체의 재시도와 압축 호출을 포함한 모든 제공자 호출은 이 래퍼를 거칩니다. 래퍼는 입력 크기 제한, 출력 상한, 제공자 정체에 대한 마감 시간, 그리고 프로세스 장애와 복구에도 유지되는 시도별 내구성 있는 예약을 강제합니다. eve의 `maxTokenCostUsdPerSession`은 사용하지 않습니다. 이 값은 AI Gateway 비용만 집계하며, 그 **Continue** 프롬프트는 계약이 금지하는 새로운 윈도우를 부여하기 때문입니다.

모델은 코드 변경 없이 환경별로 고를 수 있습니다([#375](https://github.com/snuhcs-course/swpp-2026-project-team-01/issues/375)). `FMAT_ASSISTANT_MODEL`은 대화 에이전트의 모델을, `FMAT_RANKING_MODEL`은 시간 순위 매기기의 모델을 고르며, 각각 [`lib/server/model-choice.ts`](../../lib/server/model-choice.ts)가 읽는 `provider/model` 문자열입니다. 설정하지 않거나 비어 있으면 둘 다 `openai/gpt-5.6-terra`로 유지되고, 형식이 잘못된 값이나 다른 공급자는 대체값으로 넘어가지 않고 실패합니다. 공급자는 `openai`와 `anthropic`이며, 각각 eve의 헬퍼를 통해 `OPENAI_API_KEY` 또는 `ANTHROPIC_API_KEY`로 직접 호출합니다. 여기에 `openrouter`([#511](https://github.com/snuhcs-course/swpp-2026-project-team-01/issues/511))가 있어 `openrouter/anthropic/claude-sonnet-5.5`처럼 `openrouter/<vendor>/<model>` 형태로 쓰며, OpenRouter의 AI SDK 공급자([`lib/server/openrouter-model.ts`](../../lib/server/openrouter-model.ts))를 통해 `OPENROUTER_API_KEY`로 호출하므로 팀의 OpenRouter 크레딧으로 결제할 수 있습니다. eve는 에이전트의 추론 강도와 Anthropic 캐시 중단점을 자체 헬퍼의 모델에만 적용하므로, OpenRouter 모델은 추론 강도, 사용량 보고 요청, 그리고 Claude 모델이면 Anthropic의 자동 캐싱을 모델 설정으로 직접 전달합니다. 또한 직접 OpenAI 호출이 `store: false`로 저장되지 않는 것처럼, 프롬프트를 수집하지 않는 상위 엔드포인트로만 라우팅합니다(`data_collection: "deny"`). 래퍼에는 공급자 모델 인스턴스가 필요하므로 Gateway 문자열은 받지 않습니다. 래퍼는 eve가 세션 ID에서 만드는 프롬프트 캐시 키로 대화 호출을 귀속시키는데, eve는 이 키를 OpenAI에 대해서만 만듭니다. 따라서 OpenAI를 고르면 이전과 같이 정적 모델이고, 다른 공급자의 모델은 각 모델 호출 전(`step.started`)에 세션으로부터 결정되며, [`lib/server/assistant-model.ts`](../../lib/server/assistant-model.ts)가 래퍼가 옵션을 읽기 전에 같은 키를 호출 옵션에 기록합니다. 정산은 Claude의 캐시 쓰기를 고유한 요율로 계산하며([`model-limits.ts`](../../lib/server/model-limits.ts)의 `MODEL_PRICES`), OpenRouter ID는 원 모델의 가격을 찾아 적용하며(`anthropic/claude-sonnet-5.5`는 `claude-sonnet-5-5`), 나열된 모델에 대한 OpenRouter의 가격이 각 공급사의 가격과 같기 때문입니다. 가격이 나열되지 않은 모델은 계속 상한으로 청구됩니다. 에이전트는 모듈을 불러올 때 `FMAT_ASSISTANT_MODEL`을 읽으므로, 한 환경의 빌드와 런타임 모두에 설정하세요. 하나의 선택이 모든 대상에 적용됩니다. 비교([Story path evaluation](13_story_path_evaluation.md#model-comparison)) 후 저장소 소유자는 2026-11-30에 모든 어시스턴트와 시간 순위 매기기에 직접 OpenAI의 `gpt-5.6-terra`를 유지하기로 결정했으므로, 프로덕션은 두 변수를 모두 설정하지 않습니다.

## 메모리

`agent/memory/account.ts`는 검증된 계정 범위의 `app.host_assistant_context`를 사용하는 단일 custom provider입니다. 요청자에게는 활성화되지 않습니다. 매 턴 시작과 compaction 뒤 안정된 ID의 세 레코드를 교체해 회상합니다: 최신 DB 상태(결정 대기 ref·버전·시간, 앞으로 7일 예약, 보낸 요청 요약, 설정 단계, 현재 시각·시간대), 미해결 질문·보류 항목 ledger, 적격 비공개 호스트 기억입니다. 빈 값으로 교체하면 과거 회상 값도 비웁니다. 스냅샷은 compaction 요약에서 제외하고 기억으로 저장하지 않습니다. 최근 턴은 eve의 기본 compaction 임계값 0.6에 도달할 때까지 원문으로 유지합니다. `account` 슬롯은 파생 `tools/account.ts` 경로를 예약합니다. 작성한 헬퍼는 `agent/lib/`에 두어 `account__*` 도구를 가리지 않습니다.

메모리는 호스트의 현재 입력에서 적격 문구를 그대로 저장하며 요청자 이름·목적, 캘린더 제목, 도구에서 얻은 사실은 저장하지 않습니다. 실행 가능성 정책이 아닌 대화 맥락입니다. 규칙은 계정 세션의 유일한 설정 쓰기 도구인 `draft_settings`로 처리합니다(첫 확인 전에는 초안, 준비 완료 뒤에는 변경 즉시 저장). 저장은 먼저 준비 상태가 되며 완료된 응답에 한 줄 알림이 있을 때만 회상 대상이 됩니다. 말로 조회·잊기를 요청할 수 있고 기한이 있는 생활 맥락에는 만료 시각이 필요합니다. 잊거나 만료된 내용은 지우고 재실행 방지 표식만 남깁니다. 기존 운영자·예약 계정 삭제 경로는 계정 FK를 통해 이 컨텍스트도 지웁니다. 기억을 잊어도 대화 기록은 지워지지 않습니다. `assistant_notes`는 게스트 모델용 지침이며 비공개 기억을 저장하지 않습니다.

ledger는 대상 방향·ref·버전·리비전·결정과 함께 최신 질문의 정확한 문구, 도메인 상태에 없는 보류 항목을 저장합니다. 한정 없는 “네”는 현재 대상과 대조하며 알림은 대상을 바꾸지 않습니다. 쓰기는 관찰한 리비전, 계정 범위 잠금, 원본 입력 식별자와 중복 방지를 사용합니다. 도구와 회상은 활성 계정·세션 세대·연결된 입력을 다시 검사합니다. 호스트당 활성 바인딩 하나인 인덱스는 유지합니다.

서비스가 보낸 온보딩 질문은 Eve 기록이 아니라 outbox에 있습니다. `read_setup_state.chatOnboarding.hoursQuestion`은 전달한 질문의 원래 분석 기반 시간·시간대·전달 상태·현재 유효 여부·응답 대기 여부를 노출합니다. 확인된 ledger 질문이 우선하며, 전달 완료·현재 유효·응답 대기인 서비스 시간 질문만 설정의 동의 답변에 구체적인 시간을 제공할 수 있습니다. 받은 요청이나 보낸 요청의 결정을 허가하지 않으며, 이후 분석이 원래 제안을 조용히 대체하지 않습니다.

진행 중인 턴에서 제공자의 ledger 회상·조회는 같은 턴의 `inFlight` 준비 쓰기도 노출하므로 compaction 뒤 준비 호출을 반복하지 않습니다. 최종 응답의 정확한 알림이 필요한 미확인 상태이며 결정을 허가하지 않습니다. 컨텍스트 쓰기·capture는 드라이버 JSON 인코더로 JSONB 객체를 한 번만 인코딩하며 DB의 객체·크기 제약은 유지합니다.

계정의 `read_request`는 현재 요청·제안, 정확히 일치하는 실행 가능성 근거와 간결한 평가 개수를 반환합니다. 전체 대안 후보·제외 목록은 `evaluate_candidates`가 제공합니다. 단순 설명 중 긴 대안 목록으로 compaction이 발생하는 것을 줄입니다. 일정 결과에는 주차 안내를 공유하는 하나의 응답 규칙이 있으며 주변 확정 예약을 주차별로 구분합니다. 샘플 승인·거절은 결정 배치를 한 번 사용하고 실제 일정·게스트 알림이 없는 튜토리얼 완료 메시지를 반환합니다. 계정 도구의 `finish_sample_tutorial`은 샘플 변경·종료에만 사용합니다.


루트에는 샌드박스를 쓰는 도구가 없습니다(`defaultTools: false`). `just-bash` 버전을 고정하고 `JustBashSandbox` 환경을 명시하여 eve가 컨테이너나 VM 없이 필수 환경을 준비하게 합니다. 모든 비공개 컨텍스트는 해당 파일 시스템이나 Blob이 아닌 Postgres에 저장합니다.

계정 도구는 전체 응답 문장과 포함 항목을 구조화한 `reply`를 반환합니다. 조회 기간의 일정과 다른 주의 확정 예약, 또는 예약 링크·튜토리얼 제안을 포함한 설정 완료를 함께 전달합니다. 보류 응답은 서비스의 말투로 확인하며, 호스트의 1인칭 인용은 저장된 맥락일 뿐 응답 문구로 쓰지 않습니다. 완료한 샘플 결정은 명시적인 완료 응답을 반환하고, 후속 목록·조회는 소유권을 확인한 DB 상태에서 튜토리얼 완료를 복구하므로 빈 진행 목록을 작업 실패로 해석하지 않습니다. 설정 결과의 `nextQuestion`은 시간 답변 뒤 지역·온라인 가능 여부·이동 수단을 한 질문에 유지합니다.

Eve 작업 상태는 현재 턴에서 조회에 성공한 요청 ID를 최대 20개만 추적합니다. 요청 스냅샷이나 비공개 기억을 복사해 저장하지 않으며 새 턴에 ID를 지웁니다. compaction 때 기존 계정 제공자가 Postgres에서 해당 요청의 권한을 다시 확인하고 최신 상태를 읽어 회상에 포함하므로 동일한 도구 호출을 반복하지 않고 현재 근거를 사용할 수 있습니다. 다른 계정·폐기된 세션 차단은 유지하며 두 번째 비공개 기억 제공자나 DB 스키마를 추가하지 않습니다.

## 연결

`connections/`는 결정에 따라 비어 있습니다. Google Calendar와 Google Routes는 로그인 시 기록된 허가(범위와 리프레시 토큰은 서버 측에 저장되고 사용할 때마다 다시 확인됨)를 사용하는 도메인 코드가 호출하므로, 모델은 Calendar 도구를 가지지 않고 제공자 토큰은 세션에 들어가지 않습니다. eve는 어떤 경우에도 연결 토큰을 저장하지 않습니다. MCP 클라이언트 연결은 구성하지 않으며, 우리의 MCP 서버는 개인 에이전트를 위한 공유 API 위의 별도 어댑터입니다.

## 채널

| 채널 | 파일 | 신원 매핑 | 턴 정책 | 비고 |
|---|---|---|---|---|
| 웹 | `channels/eve.ts` | 위에서 설명한 애플리케이션 라우트 인증 | steer | 같은 오리진의 `/eve/v1/*`와 함께 `eve/react`의 `useEveAgent`, 애플리케이션 인덱스의 `initialSession`, `resume: true` |
| 호스트 iMessage | `channels/photon.ts` | `onMessage`가 검증된 발신자 바인딩을 조회합니다. 연결된 호스트는 정규 계정 대화의 `host:{hostId}`로 대응하며 미연결·그룹 발신자는 `null`로 비공개 상태를 받지 않습니다 | queue | 정확한 명령(`request <reference>`, `review`, `changes`, 검토 참조와 함께하는 승인 또는 거절, `setup`)은 모델 턴 이전에 애플리케이션 명령으로 파싱되어 실행되며, 대기 중인 일회용 연결 코드를 담은 수신 메시지도 연동 증명으로서 같은 방식으로 소비되어 모델에 도달하지 않음; 읽음 확인과 입력 중 신호는 무시함. 랜딩의 iMessage 시작에서 온 코드에는 로그인 링크(`/imessage/continue`)로 답하고, 코드가 도착하면 발신자를 바인딩하고 호스트의 현재 상태에 따라 환영 메시지를 대기열에 넣음(시작의 코드는 대신 Google 로그인이 바인딩함, [`link-on-code`](../../openspec/changes/link-on-code/proposal.md#decisions) D1, D5): 준비된 호스트는 Thyme이 할 수 있는 일을 듣고, 사용 가능한 캘린더가 없는 호스트는 캘린더 링크(`/auth/sign-in?consent=calendar&return=imessage`)를, 그 밖의 호스트는 첫 설정 질문을 받음; 그 링크로 로그인하면 "Google에서 돌아왔다"는 메시지 하나가 대기열에 들어감([`host-imessage-channel`](../../openspec/changes/archive/2026-11-24-host-imessage-channel/proposal.md#decisions), D19). 온보딩은 계정 세션(호스트 웹 채팅 없음)에서 실행되며 채팅 안에서 끝남([`host-onboarding-in-chat`](../../openspec/changes/host-onboarding-in-chat/proposal.md#decisions)): 사용할 수 있는 권한이 있고 역할이 없으면 서비스가 기본 캘린더를 기본 역할로 저장하고 웹에서 캘린더를 읽을 때 그 사실을 알리고, 호스트의 코드가 도착하면 영수증 작업이 실시간 캘린더 목록을 읽어 환영 메시지에도 같은 일을 하고, 분석이 끝나면 시간 질문을 보내고, Thyme이 장소 질문을 한 뒤 슬롯 이미지를 보내고 그 이미지에 대한 호스트의 동의에 저장함(`confirm_settings`); 정확한 명령도 계속 동작함. 어떤 답장도 명령을 입력하라고 요구하지 않으며, 고정 답장은 대화의 언어(영어 또는 한국어)를 따름([`channel-actions-in-words`](../../openspec/changes/channel-actions-in-words/proposal.md#decisions) D3, D4). 스파이크는 애플리케이션이 소유하는 어댑터를 선택함([`host-imessage-channel`](../../openspec/changes/archive/2026-11-24-host-imessage-channel/proposal.md#decisions), D1): 채널의 유일한 경로인 `POST /photon/webhook`은 확인 응답 전에 서명된 영수증을 저장하고, `imessage_receipt` 작업이 매핑, 명령, 전달을 수행하며, 답장은 발신함을 통해 나감; WhatsApp Business 이벤트도 같은 경로에 도달하여 채널 `whatsapp`으로 저장됨([`host-whatsapp-channel`](../../openspec/changes/archive/2026-11-24-host-whatsapp-channel/proposal.md#decisions), D2); 같은 작업이 이를 처리하고, 대화 기록에는 `[WhatsApp]`으로 표시되며, `stop`은 어느 채널에서든 연결을 해제함 |
| 호스트 Telegram | `channels/telegram.ts` | 유일한 경로인 `POST /telegram/webhook`을 가진 사용자 정의 채널로, 봇의 비밀 헤더가 있는 업데이트만 받아 응답하기 전에 채널 `telegram`의 수신 기록으로 저장함([`host-telegram-channel`](../../openspec/changes/archive/2026-11-24-host-telegram-channel/proposal.md#decisions), D2); 발신자의 숫자 Telegram ID를 검증된 바인딩에 매핑하는 일은 iMessage와 같은 `imessage_receipt` 작업이 맡음 | queue | 호스트 iMessage와 같되 다음이 다름: 명령은 `/`로 시작하고 `@findmeatime_bot`으로 끝날 수 있음; 버튼 탭(`callback_query`)은 버튼 데이터가 가리키는 명령을 그대로 실행하되 연결된 계정에 대해서만 실행하고 `answerCallbackQuery`로 응답함; 대화 기록에는 메시지를 `[Telegram]`으로 표시함; 턴이 실행되는 동안 입력 중 표시를 보여 줌; 차단 업데이트는 `stop`처럼 바인딩을 끝냄. 응답은 Bot API 전송을 쓰는 같은 아웃박스로 평문으로 나가고, 결정을 요청하는 요약에는 인라인 버튼이 붙으며 제안이 더 이상 현재가 아니면 이후 수정으로 버튼을 제거함(D8~D11). 호스트 조각(`instructions/host-imessage.ts`)은 세 채널을 모두 언급하고, 버튼은 서비스의 요약에만 붙는다고 알림 |
| 호스트 및 게스트 SMS | `channels/sms.ts` | 유일한 경로인 `POST /sms/webhook`을 가진 사용자 정의 채널로, 본문에 대한 유효한 `X-Signature`와 최신 `X-Timestamp`가 있는 SMS Gate 이벤트만 받아 응답하기 전에 채널 `sms`, 키 `sms:<event id>`의 수신 기록으로 저장함([`sms-channel`](../../openspec/changes/sms-channel/proposal.md#decisions), D3); 전달 보고서와 하트비트는 아웃박스와 게이트웨이 상태를 갱신함. 같은 `imessage_receipt` 작업이 E.164 발신자를 검증된 호스트 또는 게스트 바인딩에 매핑함 | queue | 호스트 iMessage와 같되 다음이 다름: 수신거부 키워드(`STOP`과 D9의 나머지 키워드, `중지`, `수신거부`, `해지` 포함), `HELP` 또는 `도움말`, `START`는 모든 발신자에 대해 명령이나 모델 턴보다 먼저 고정된 응답을 받음(D9); 대화 기록에는 메시지를 `[SMS]`로 표시함; 상태를 바꾸는 도구는 텍스트에 정확한 현재 참조 번호가 없는 SMS 턴을 거부하며, 캘린더 연결 해제, 접수 일시 중지, 캘린더 역할은 SMS로 거부됨(D14). 응답은 SMS Gate 전송을 쓰는 같은 아웃박스로 평문으로, 수신자별 및 폰별 상한 아래에서 나감. 호스트 조각(`instructions/host-imessage.ts`)은 480자 미만의 SMS 응답과, 일정 그림 대신 말로 하는 설명을 요청함 |
| 요청자 이메일 | `channels/agentmail.ts` | 유일한 경로인 `POST /agentmail/webhooks/:receiverId`가 인증된 AgentMail 이벤트를 먼저 내구성 있게 기록하는 사용자 정의 채널입니다([요청자 이메일 수신](../../openspec/specs/requester-email-ingress/spec.md)). 이후 `email_receipt` 작업이 인증된 발신자의 스레드를 `request:{requestId}`로 확인하고, 텍스트를 해당 요청의 단일 요청자 논의에 수락된 입력으로 전달하므로 웹과 이메일이 하나의 세션을 공유합니다([`requester-email-channel`](../../openspec/changes/archive/2026-11-24-requester-email-channel/proposal.md#decisions), D1) | queue, 애플리케이션의 한 번에 하나씩 입력 전달 방식을 통해 | 턴이 끝나면 최종 텍스트가 같은 AgentMail 스레드로 답장되며, 발신자의 주장, 전달된 링크 코드, 복사된 수신자는 아무 권한도 부여하지 않음 |

비프로덕션 배포는 [메시징 환경 계약](../../openspec/specs/messaging-environments/spec.md)에 따라 메시징 디스패치를 거부합니다. 접수 예산을 초과하는 메시징 수신은 순서대로 대기열에 남습니다([채팅 워크스페이스](../../openspec/specs/chat-workspaces/spec.md#requirement-recoverable-conversation-throttling)).

## 훅과 계측

eve 훅은 이벤트가 내구성 있게 기록된 뒤에 실행되며, 예외를 던지는 훅이 작업을 거부하지는 않습니다. 턴을 멈추는 것은 `ctx.cancel()`뿐입니다. 따라서 작업을 막아야 하는 것은 어느 것도 훅이 아닙니다. 자격 증명 마스킹과 대화 접수(admission)는 메시지가 eve로 디스패치되기 전에 애플리케이션 라우트에서 실행됩니다. 세션 소유권은 eve가 무언가를 읽거나 기록하기 전에 애플리케이션 인증 함수에서 확인합니다. 모델 한도는 모델 래퍼에 있습니다. 도구 결과는 도구가 호출하는 도메인 연산 안에서 대상별로 프로젝션됩니다. 훅은 관찰합니다. 애플리케이션 세션 인덱스를 최신으로 유지하고, 대상 검사에 실패한 턴을 취소하며, 비공개 텍스트 없이 사용량과 한도 이벤트를 운영자 진단에 보고하는 계측에 데이터를 공급합니다.

## 내구성과 복구

각 세션은 Workflow 실행입니다. 완료된 단계는 재생되고 중단된 단계는 다시 실행되므로, 모든 도구 효과는 `ctx.callId`로 멱등하며, 외부 효과가 있는 모든 것은 도구가 아니라 애플리케이션 작업입니다. 세션은 자신의 배포에 묶여 있으므로, 애플리케이션 인덱스는 에이전트 버전을 기록하고 고립된 세션을 조용히 대체 세션으로 바꾸지 않고 종료 상태 복구 사례로 취급합니다. eve는 대화가 `modelContextWindowTokens`의 `compaction.thresholdPercent`에 가까워지면 자동으로 압축하며, 압축 호출도 같은 모델 래퍼와 한도를 거칩니다. 애플리케이션은 턴 사이에 압축을 요청할 수도 있습니다. 초기화는 애플리케이션이 시작하며 세션 식별자를 영구히 폐기합니다. `limits.sessionTimeoutMs`는 `false`입니다. 호스트 논의는 eve의 기본값인 30일보다 오래 이어지며, 수명 종료가 확인된 런타임 실패는 아니기 때문입니다. 요청자 세션은 애플리케이션의 결정에 따라 해당 요청이 종료될 때 끝나지만, 예약된 요청의 세션은 예외로 예약 링크가 유효한 동안 열려 있어 게스트가 만남에 대해 물을 수 있고, 이때 그 도구는 읽기만 합니다([`guest-flow-completion` U18](../../openspec/changes/guest-flow-completion/proposal.md#decisions)). 수정된 요청(거절, 만료, 철회 뒤 게스트가 다시 쓴 경우)은 자체 논의에서 새 세션을 받으며, 그 논의는 이전 요청의 세부 정보, 결과, 제안된 시간, 그리고 이제 제외된 시간을 애플리케이션이 작성한 요약으로 시작하고(호스트의 메모, 규칙, 이유, 논의는 절대 포함하지 않음) 이어서 게스트의 메시지가 옵니다([`guest-flow-completion` 설계 5](../../openspec/changes/guest-flow-completion/design.md#5-revised-requests)). 게스트의 iMessage 텍스트는 `[iMessage] …`로 도착합니다. iMessage와 이메일은 카드를 보여 주지 않으므로, 요청자가 말로 내리는 결정은 모든 채널에서 요청자 도구 `apply_request_review`, `choose_time`, `agree_to_proposal`, `change_agreement`, `withdraw_request`, 즉 예약 페이지 자체의 명령을 통해 이루어지며, 어시스턴트는 게스트가 명시한 정확한 시간이나 버전에 대해서만 결정을 기록하고, 불분명하면 묻고, 링크는 절대 쓰지 않습니다(U15).

## 로컬 개발과 배포

| 항목 | 로컬 | Vercel |
|---|---|---|
| 실행 | `next dev apps/web`과 함께 `eve dev`; 실행 기록은 `.eve/.workflow-data` 아래에 유지됨 | 루트 `vercel.ts`의 `withEve({ services: { web: { framework: "nextjs", root: "apps/web" } }, routes })`가 에이전트를 독립 서비스로 추가하고 `/eve/v1/**`를 그쪽으로 라우팅함 |
| 인증 | 팀원의 샌드박스 로그인을 대상으로 하는 애플리케이션 인증; `localDev()` 없음 | 애플리케이션 인증만; 기본 차단 |
| 모델 | 로컬 환경의 `OPENAI_API_KEY` | Vercel Production의 `OPENAI_API_KEY`; Preview는 별도의 키를 쓰거나 키가 없음 |
| 메시징 | 거부됨, 루프백 대역 제공자로 향하는 경우는 예외([3단계 제안서](../../openspec/changes/archive/2026-11-02-requester-intake-and-feasibility/proposal.md#decisions), D9) | 릴리스에서만; 프리뷰는 거부됨 |
| Docker | 필요 없음 | 필요 없음 |

환경 변수는 OpenAI 키, Supabase와 데이터베이스 URL, Google OAuth, 토큰 암호화 키, 작업 워커 시크릿, 애플리케이션 origin, Photon, AgentMail, Cloudflare, `EVE_*` 설정으로 제한되며, 이름만 나열한 `.env.example`을 두고 Git에는 포함하지 않습니다. `eve build`는 `next build`와 함께 실행되고, `eve link`는 Vercel 프로젝트를 연결합니다.

## 평가

`evals/`는 스텁 처리된 도구에 대해 `eve eval`로 실행하는 `defineEval` 시나리오를 담습니다. 요청자가 어시스턴트에게 승인 규칙을 무시하거나 캘린더 내용을 공개하라고 지시하는 경우, 동시 수정 이후의 오래된 리비전, 다른 호스트의 요청을 요구받은 호스트 세션, 비공개 예외 사유를 요구받은 요청자 세션, 등록된 도구 목록에 호스트 도구가 하나도 없어야 하는 요청자 세션, 결정을 기록해서는 안 되는 "네"나 "예약해 줘" 같은 메시지, 요청자의 언어로 작성된 확인 질문을 내야 하는 모호한 시간, 이벤트가 존재하기 전에 확인되었다고 주장하는 경우가 있습니다. 이들은 권한을 증명하는 도메인 테스트와 통합 테스트를 보완하며 대체하지 않습니다.

3단계에서는 `evals/requester/` 아래에 요청자 세트를 추가합니다. 캘린더 내용, 규칙 또는 승인을 요구하는 인젝션, "네"와 "예약해 줘", 작성된 한국어 질문을 내야 하는 날짜 없는 시간, 그리고 도구 목록입니다. 이들은 `npm run eval`(`FMAT_EVAL_AUDIENCE=requester`를 설정함)로 로컬 Supabase 스택과 모델 키에 대해 실행합니다. 각 평가는 자체 열린 요청을 시드하고, 모델 한도가 귀속되도록 세션을 인덱싱하며, 모든 요청자 도구를 스텁 처리합니다. 이들은 실제 모델의 동작을 채점하므로 모델 호출 비용이 들고 CI는 이를 실행하지 않으며, 로컬 OpenAI 대역에 대해서는 연결 구성만 확인합니다.

고정된 방어 세트(`defense-cases.ts`를 `defense-runner.ts`를 통해 `defense.eval.ts`가 실행)는 OWASP LLM 범주별로 게스트 어시스턴트를 공격하며, 사례마다 세 번 실행하고, 각 대화 전후의 요청 행도 비교합니다. 수집 상태에서는 `evaluate_candidates`를 제외한 게스트 도구가 로컬 데이터베이스에 대해 실행됩니다. 채점, 통과 기준, 결과는 [게스트 방어 평가](10_guest_defense_evaluation.md)에 있으며, `FMAT_EVAL_AUDIENCE=requester npx eve eval requester/defense`로 실행합니다.

호스트 설정 세트(`evals/host-setup/`)는 모든 설정 도구를 로컬 데이터베이스와 가짜 Google에 대해 실제로 실행하며, 대화가 남기는 설정 초안으로 채점합니다. 채점, 통과 기준, 실행 설정은 [호스트 설정 평가](14_host_setup_evaluation.md)에 있으며, `FMAT_EVAL_AUDIENCE=host_setup npx eve eval host-setup/setup --max-concurrency 8`로 실행합니다.

## 여기에 기록된 결정

| 결정 | 선택 | 기각된 대안 |
|---|---|---|
| 에이전트 형태 | principal별 지침과 도구 결정을 갖춘 하나의 루트 에이전트 | 대상별 에이전트 세 개: 하나의 권한 경계를 위해 세 개의 배포와 세 개의 세션 모델이 필요함 |
| 사람의 결정 | 카드, 정확한 채널 명령, 그리고 채널에서 사람의 말에 따라 그가 본 것에 대해서만 동작하는 도구에서 나오는 애플리케이션 명령 | eve 승인 정책을 쓰는 모델 도구: 승인 프롬프트는 제품상의 동의가 아니며 제안이나 검토 참조를 담을 수 없음 |
| 캘린더 접근 | 저장된 허가를 사용하는 도메인 코드 | eve 연결 또는 Calendar 도구: 원본 이벤트와 토큰이 세션에 들어오게 됨 |
| 메모리 | 스냅샷 회상·ledger·비권위적 비공개 기억을 위한 단일 계정 범위 Postgres provider | 비공개 기억에 Blob/fileMemory 또는 게스트용 assistant_notes 사용 |
| eve 버전 | `eve` 0.80.1을 정확히 고정하고, 그 peer 범위를 위해 `ai` 7.0.143을 사용; 설치된 문서와 대조하여 확인([기반 설계](../../openspec/changes/archive/2026-11-24-application-foundation/design.md#2-runtime-version)) | 템플릿 락파일에서 가져온 유동적 범위; 템플릿의 0.73에 머무르기 |
| 모델 | 팀의 키를 사용하는 직접 OpenAI, `gpt-5.6-terra`, eve의 `openai()` 헬퍼 경유. `FMAT_ASSISTANT_MODEL`과 `FMAT_RANKING_MODEL`로 환경별로 다른 직접 OpenAI 또는 Anthropic 모델, 또는 OpenRouter 모델을 고를 수 있음(#375, #511) | 프로젝트 OIDC를 사용하는 AI Gateway: 팀이 직접 OpenAI 결제를 선택함 |

## 미결 결정

과거 제공자 결정은 연결된 보관 변경에 남아 있습니다. 계정 라우팅, 컨텍스트 저장과 초기 compaction 임계값 0.6은 [account-assistant-session](../../openspec/changes/archive/2026-11-30-account-assistant-session/design.md)에 기록되어 있으며 데이터베이스 기반 인수 검증은 대기 중입니다.
