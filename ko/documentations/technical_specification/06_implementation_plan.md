# Find Me a Time — 구현 계획

> 한국어 번역본 (검토용). 원본: documentations/technical_specification/06_implementation_plan.md

상태: 팀 검토를 위한 계획. 1단계와 2단계 병합됨\
날짜: 2026-10-19\
근거: [PRD](../02_product_requirements.md), [기술 개요](../04_technical_specification.md), [백엔드](01_backend_architecture.md), [프런트엔드](02_frontend_architecture.md), [제공자 설정](03_provider_setup.md), [에이전트 구성](04_agent_configuration.md), [호스트 온보딩 흐름](../user_experience/05_host_onboarding_flow.md), [게스트 예약 흐름](../user_experience/06_guest_booking_flow.md), [기능 명세](../../openspec/specs/).

이 계획은 재구축을 범위가 정해진 OpenSpec 변경들로 순서화합니다. 요구사항을 추가하지 않습니다. 아래의 모든 동작은 PRD 또는 기능 명세가 소유하며, 이 계획은 순서, 범위 경계, 결정 기한, 각 조각이 만들어야 하는 증거만 정합니다. 이 계획과 소유 문서가 서로 다르면 소유 문서가 우선하며 이 계획을 바로잡습니다.

## 1. 고정된 기반

다음은 합의된 사항이며 이 계획에서 다시 논의하지 않습니다.

| 영역 | 결정 | 소유 문서 |
|---|---|---|
| 스택 | Next.js App Router, React, TypeScript, npm; 대화 런타임으로서 eve를 루트 `vercel.ts`를 통해 별도 서비스로 구성; shadcn/ui와 선별한 AI Elements; Thyme 시각 방향 | [프런트엔드](02_frontend_architecture.md), [DESIGN.md](../../DESIGN.md) |
| 기반 템플릿 | eve 채팅 템플릿을 복사한 뒤, 실제 호스트 데이터를 다루기 전에 템플릿의 신원과 영속성을 Supabase Auth와 우리의 내구성 있는 도메인 저장소로 교체 | [참조 저장소](02_frontend_architecture.md#reference-repositories) |
| 신원과 데이터 | Google 전용 호스트 로그인을 쓰는 Supabase Auth; 공유 프로젝트 `anelszynxtvxoxqvzgqt`의 PostgreSQL 17; 팀원별 개인 샌드박스; pg-delta 선언적 스키마 | [제공자 설정](03_provider_setup.md), [AGENTS.md](../../AGENTS.md#supabase-schema-changes) |
| 제공자 | Google Calendar와 Google Routes; `no-reply@findmeatime.com`에서 발송하는 Cloudflare Email Service; 요청자 이메일 대화를 위한 AgentMail; 호스트 iMessage를 위한 Photon Spectrum; Cloudflare DNS를 쓰는 Vercel 호스팅 | [기술 개요](../04_technical_specification.md) |
| 에이전트 접근 | 리소스에 바인딩된 OAuth를 쓰는 원격 MCP와 얇은 사용자 CLI; 별도의 관리자 CLI | [CLI 방향](05_cli.md), [설계 원칙](../03_design_principles.md) |
| 권한 | 애플리케이션이 호스트 자격, 제안 버전, 합의, 승인, 멱등성, 예약 조정을 소유합니다. 런타임 세션, 도구 승인, OAuth 허가는 미팅을 승인하지 않습니다 | [에이전트 구성](04_agent_configuration.md) |
| 라우트 | `/`, `/auth/sign-in`, `/app`, `/{handle}`, `/booking/[bookingId]`, `/connect/authorize`, `/SKILL.md`, `/{handle}/SKILL.md`, `llms.txt` | [페이지 목록](../user_experience/04_page_list.md) |
| 릴리스 오리진 | `https://release.findmeatime.com`; 2026-10-19부터 사용자의 요청으로 같은 배포가 `https://findmeatime.com`도 정식 오리진으로 제공 | [배포 오리진](03_provider_setup.md#deployment-origin) |

## 2. 작업 모델

- **하나의 변경, 하나의 브랜치, 하나의 풀 리퀘스트.** 아래 각 단계는 하나 이상의 OpenSpec 변경입니다. 브랜치 이름은 변경 이름을 재사용합니다(예: `feat/application-foundation`). AI 사용량이 올바르게 귀속되도록 모든 세션은 해당 작업 자신의 브랜치에서 시작합니다.
- **명세 먼저, 그다음 코드, 그다음 보관.** 변경은 델타 명세와 작업 목록과 함께 제안되고, 검토를 거쳐, 테스트와 함께 구현되고, 검증된 뒤에야 `openspec/specs/`로 보관됩니다. 보류 중인 델타는 주 명세 본문이 절대 일찍 되지 않습니다.
- **스키마 변경은 한 방향으로만 흐릅니다.** `supabase/schemas/` 아래의 원하는 SQL, 같은 풀 리퀘스트에서 Docker를 가진 팀원이 생성한 검토된 pg-delta 마이그레이션, `supabase db push`로 개인 샌드박스에 적용, 그리고 병합 시 CI만이 공유 프로젝트에 푸시합니다. Studio 편집은 금지됩니다.
- **증거는 인수 시나리오에 첨부됩니다.** 픽스처는 로직을 증명하고, 통제된 제공자, 기기, 명명된 클라이언트 확인은 연동을 증명합니다. 어느 쪽도 다른 쪽을 대체하지 않습니다. 토큰, 개인 텍스트, 원본 대화 기록은 추적되는 증거에 포함하지 않습니다.
- **프로덕션 외에서는 메시징이 거부됩니다.** 프리뷰와 로컬 배포는 이메일이나 iMessage를 보낼 수 없으므로, 채널 인수는 식별된 프로덕션 배포에서 허가된 수신자와 함께만 실행됩니다. 로컬 실행은 루프백 대역 제공자에만 닿을 수 있으며, [3단계 제안서](../../openspec/changes/archive/2026-11-02-requester-intake-and-feasibility/proposal.md#conflicts-resolved-here)가 메시징 환경 계약을 그렇게 바로잡습니다.
- **참조 저장소를 먼저.** 모듈을 설계하거나 구현하기 전에 5절에서 해당 단계에 나열된 파일을 읽고, 우리 계약이 달리 정하지 않은 곳에서는 그 아키텍처, 스타일, 테스트를 따릅니다. 따른 저장소와 리비전을 풀 리퀘스트에 명시합니다.

팀 병렬 작업: 0단계와 1단계는 모든 것이 이에 의존하므로 직렬입니다. 2단계부터는 4인 팀이 두세 개의 변경을 나란히 진행할 수 있으며, 4절의 의존성 표가 겹칠 수 있는 부분을 보여 줍니다.

## 3. 0단계 — 기준선 정리 (첫 변경 이전)

OpenSpec 변경은 필요하지 않습니다. 1단계를 막고 있는 유지보수 수정과 결정입니다. 모든 항목은 서로 독립적이어서 각각 다른 사람에게 맡길 수 있고, 한 풀 리퀘스트로 함께 반영할 수 있을 만큼 작습니다.

- [x] `DESIGN.md`에서 `documentations/03_design_principles.md`로 가는 깨진 링크를 수정합니다. 링크 검사기가 README 외의 루트 파일을 건너뛰어서 놓쳤습니다. 링크가 해석되면 완료입니다.
- [x] 같은 종류의 오류가 재발하지 않도록 `scripts/check-documentation.mjs`를 루트 Markdown 파일(`DESIGN.md`, `AGENTS.md`)까지 확장합니다. `npm run check:docs`가 이를 포함하면 완료입니다. 이제 검사기는 심볼릭 링크를 제외한 모든 루트 Markdown 파일을 읽으므로 `CLAUDE.md`가 두 번 집계되지 않습니다.
- [x] 1차 이터레이션의 iMessage 산출물을 정리합니다. `openspec validate --all --strict`가 `imessage-agent`의 자리표시자 Purpose에서 실패하여 Check 워크플로가 깨집니다. `host-imessage-assistant` 변경은 여기에 존재하지 않는 Drizzle 테이블과 `apps/web/src` 경로 위에 서비스가 보내는 환영 메시지를 설계하고 있으나, PRD는 이제 호스트가 보내는 연결 코드를 선택합니다. 결정이 기록되고(둘 다 폐기하고 6단계에서 iMessage를 다시 명세하거나, 지금 명세의 Purpose를 다시 작성) `npm run check`가 통과하면 완료입니다. 2026-10-19에 결정됨: 둘 다 폐기하며, [OpenSpec 상태](../../openspec/README.md)에 기록되어 있습니다. 6단계에서 대체본을 작성합니다.
- [x] 시작에 필요한 런타임 기반 결정을 기록합니다: eve 버전 고정과 검토한 템플릿 리비전, 모델 식별자와 컨텍스트 윈도우, 영속성과 워커 배치, 의존성 고정. 1단계 제안서에 나열되면 완료입니다. [`application-foundation` 설계](../../openspec/changes/archive/2026-11-24-application-foundation/design.md)에 기록됨: 템플릿 `8c55ea7c132f`, `eve` 0.80.1과 `ai` 7.0.143, 32,000토큰 압축 윈도우를 쓰는 직접 OpenAI `gpt-5.6-terra`, `pg_net`과 `pg_cron`이 깨우는 워커를 쓰는 Postgres 작업, 리전 `cle1`.
- [x] 각 팀원의 환경을 설정합니다: 훅(`git config core.hooksPath .githooks`), Supabase CLI 2.119.0, OpenSpec 1.14.0, 개인 Supabase 프로젝트, 로컬 및 샌드박스 콜백이 있는 Google OAuth 클라이언트. 각 팀원이 1단계 체크아웃을 로컬에서 실행할 수 있으면 완료입니다. 훅, CLI 버전, 개인 Supabase 프로젝트, OAuth 클라이언트에 대해서는 2026-10-19에 팀이 확인함. 체크아웃 실행 자체는 1단계 뼈대가 반영된 뒤에야 가능하며, 기반 변경의 작업 1.7이 이를 검증합니다.
- [x] 오래된 워크트리와 브랜치를 정리합니다. 열두 개의 Codex 워크트리와 `.claude/worktrees` 아래 두 개가 잘못 귀속된 사용량을 유발합니다. 남아 있는 모든 워크트리가 활성 상태이거나 다른 곳에 저장되지 않은 작업을 담고 있으면 완료입니다. 2026-10-19에 2026-10-10 이전부터 유휴 상태인 깨끗한 워크트리 다섯 개와 이미 `origin/main`에 병합된 로컬 브랜치 네 개를 제거함. 유지한 것: 커밋되지 않은 작업이나 참조되지 않는 커밋이 있는 워크트리, 정리 시점 기준 이틀 이내에 파일이 변경된 워크트리(Codex 워크트리 세 개, 마지막 변경 2026-10-17~2026-10-19), 병합되지 않았거나 푸시되지 않은 작업이 있는 모든 브랜치.

## 4. 단계

각 단계는 범위, 충족해야 하는 명세, 단계 안에서 확정해야 하는 결정, 단계를 닫는 증거를 나열합니다. 단계 번호는 우선순위가 아니라 전달 순서입니다.

범위 항목은 체크박스이므로 구현하는 에이전트나 팀원이 그 항목을 반영하는 풀 리퀘스트에서 완료로 표시할 수 있습니다. 단계 안에서 항목은 **레인(lane)**으로 묶입니다. 레인은 명시된 선행 조건과 합류 지점을 제외하면 다른 레인을 기다리지 않고 한 사람 또는 한 에이전트가 자신의 브랜치에서 수행할 수 있는 항목의 집합입니다. 레인은 범위를 바꾸지 않으며, 무엇이 나란히 진행될 수 있는지만 말해 줍니다.

### 1단계 — `application-foundation`

목표: 동작하고, 인가되며, 비어 있는 제품. 호스트가 Google로 로그인하고, `/app`에 도착하여, 아직 도구가 없는 설정 세션에서 Thyme와 대화할 수 있습니다. 예약 가능한 것은 아직 없습니다.

범위. 모든 레인의 선행 조건: 아래의 뼈대는 단계 초반 며칠 안에 한 사람이 완료하고, 레인이 갈라지기 전에 병합합니다.

**뼈대 (직렬, 가장 먼저)**

- [x] 검토한 리비전의 eve 채팅 템플릿을 복사합니다. `apps/web/`, `agent/`, `lib/contracts/`, `lib/server/`, `tests/`를 만들고, npm으로 전환하고, 의존성을 고정하고, 빌드, 린트, 타입 검사, 테스트 명령을 추가하여 Check 워크플로에 연결합니다.

**레인 A — 웹과 런타임** (실제 세션을 인가하려면 레인 B의 호스트 계정이 필요하며, 그때까지는 스텁 principal로 개발)

- [x] 대화 우선 레이아웃, 간결한 메뉴, 사이드바 없음을 갖추고 템플릿의 채팅 브리지를 렌더링하는 `/app` 셸.
- [x] 모든 `/eve/v1/*` 라우트에 대한 애플리케이션 소유의 인가. eve가 동작하기 전에 애플리케이션 세션 색인과 대조하여 세션 소유권을 확인하는 것을 포함합니다. `channels/eve.ts`에는 애플리케이션 인증 항목만 두고 `localDev()`와 `vercelOidc()`는 쓰지 않습니다. 브라우저 메시지는 애플리케이션 라우트를 통해서만 eve에 도달합니다. 기본 엔드포인트는 실패 시 닫히도록 합니다. 업로드는 비활성화합니다.
- [x] 재연결을 위한 저장된 스트림 이벤트와 세션 커서. 종료 상태 복구는 명시적인 전이로 처리합니다.
- [x] 템플릿의 스타일링을 대체하는 Thyme 테마 토큰, 글꼴, 종이 레이어, 공유 컴포넌트 레시피.

**레인 B — 데이터와 신원** (독립적; 스키마 기준선과 이를 푸시하는 CI 작업이 가장 먼저 단독으로 병합되며, 다른 레인은 그 이후에만 테이블을 추가)

- [ ] Supabase 스키마 기준선: 비공개 및 공개 네임스페이스, 역할 매트릭스, 명시적 grant와 revoke, 공개 테이블의 RLS, 그리고 일회용 로컬 데이터베이스와 각 샌드박스에서 검증된 첫 pg-delta 마이그레이션 체인. 미결: 배포 워크플로(작업 2.3)는 저장소 시크릿이 설정되지 않아 한 번도 실행된 적이 없습니다.
- [ ] 하나의 동의 화면에서 신원 및 Calendar 스코프를 받는 Google 전용 Supabase Auth 로그인. PKCE, 오프라인 접근, 부여된 스코프 기록과 암호화된 리프레시 토큰, `/app`으로만 돌아가는 `/auth/callback`, 이메일 로그인 비활성화를 포함합니다. OAuth 앱은 운영 중이며 캘린더 스코프를 포함해 Google의 검증을 받았습니다(2026-11-29 보고). 미결: 샌드박스 콜백이 기록되지 않았습니다(작업 2.8).
- [x] 공개 호스트 가입: Google 신원당 하나의 활성 호스트 계정; 공유되는 자격 및 준비 상태 가드.

**레인 C — 플랫폼 메커니즘** (독립적; 자체 테스트를 갖춘 순수 서버 모듈)

- [x] 애플리케이션 명령 파이프라인: 검증된 의도, 기대 리비전, 재시도 식별자, 대상별로 안전한 오류.
- [x] 내구성 있는 작업 기반: 도메인 전이와 함께하는 원자적 게시, 한정된 리스, 펜싱, 재전달에 안전한 완료, 반복 복구, 프로덕션에서 생산된 작업만 가져가는 프로덕션 전용 워커.
- [x] 모델 인스턴스를 감싸는 모델 한도 미들웨어. eve의 재시도와 압축을 포함한 모든 제공자 호출이 입력 크기, 출력 상한, 제공자 기한을 검사받고, 먼저 내구성 있는 허용량을 예약합니다. 기반 설계가 기록한 대로 팀의 키를 쓰는 직접 OpenAI를 사용합니다.
- [x] 프리뷰가 보낼 수 없도록 하는 메시징 환경 거부.

**합류** (모든 레인 이후): 로그인한 호스트가 `/app`에 도착하고, 인가된 빈 설정 세션을 열며, 프로덕션 배포가 릴리스 오리진에서 이를 제공합니다.

- [x] 레인 A의 세션 인가를 레인 B의 호스트 계정과 레인 C의 명령 파이프라인에 연결합니다.
- [x] 아래의 1단계 증거 목록을 실행합니다. [인수 기록](07_acceptance_record.md#phase-1--application-foundation)에 기록되어 있습니다.

명세: [chat-workspaces](../../openspec/specs/chat-workspaces/spec.md) (Google 전용 로그인, 단일 호스트 워크스페이스, 대화 우선 진입), [host-admission](../../openspec/specs/host-admission/spec.md) (공개 가입, 자격 가드), [conversation-access](../../openspec/specs/conversation-access/spec.md), [model-execution](../../openspec/specs/model-execution/spec.md), [application-commands](../../openspec/specs/application-commands/spec.md), [durable-jobs](../../openspec/specs/durable-jobs/spec.md), [messaging-environments](../../openspec/specs/messaging-environments/spec.md).

결정: 템플릿 리비전, eve 버전, 의존성 고정, 모델, 데이터 접근, 내구성 배치, 리전은 0단계에서 [기반 변경](../../openspec/changes/archive/2026-11-24-application-foundation/proposal.md)에 기록되었습니다. 이 단계는 실패 테스트로 내구성 배치를 확인하고 압축 임계값을 조정합니다. `evaluate_candidates`가 eve 워크플로 도구인지 애플리케이션 작업인지는 처음 사용되는 3단계로 넘어갑니다.

증거: 두 호스트 간 격리, 인가되지 않은 원시 런타임 라우트, 취소되고 재생된 로그인, 재연결 대 종료 상태 복구, 모델 한도 소진, 프리뷰 메시징 거부; `supabase db reset --local`이 체인을 다시 구축함; 프로덕션 배포가 릴리스 오리진에서 `/app`을 제공함. AC-26 전반부(로그인은 정확히 하나의 계정을 만들고, 반복해도 만들지 않음).

### 2단계 — `host-onboarding`

목표: 로그인한 호스트가 설정을 완료하고 공개 예약 링크와 스킬 문서를 얻습니다.

범위. 선행 조건: 1단계 합류. 세 레인은 최종 검토 카드 전까지 독립적이며, 검토 카드는 레인 B의 분석 결과와 레인 C의 핸들 규칙을 필요로 합니다.

**레인 A — 설정 대화와 카드**

- [x] 설정 세션 도구 `read_setup_state`와 `draft_settings`; 1단계의 최소 `base.md` 위에 얹는 `host-setup.md` 지침 조각; 한 번에 하나씩 보여 주는 작성된 온보딩 메시지.
- [x] 시간대, 심야 시간대를 포함한 주간 시간대, 주간 미팅 한도, 메모 형태의 제외 항목, 길이와 버퍼에 대한 제안 카드. 각각 명시됨, 추론됨, 시작 기본값 중 하나로 표시되며 **Use this**, **Adjust**, **Choose my own**을 갖습니다.
- [x] 명시적인 방식, 장소, 이동수단 질문 카드. 온라인 전용이면 장소와 이동수단은 건너뜁니다.
- [x] 최종 검토 카드와 트랜잭션 방식의 준비 상태 재확인을 거치는 **Confirm and save proposed settings**; 준비 상태에서 파생되는 공개 프로필; 공유 링크 카드.

**레인 B — Google Calendar와 분석**

- [x] 실제 캘린더와 이유로 만드는 캘린더 역할 카드; 쓰기 가능한 예약 대상 확인; 스코프가 거부되었을 때의 **Connect Google Calendar**; **Manage Google connection**.
- [x] 저장된 충돌 캘린더를 과거와 앞으로 4주에 걸쳐 내구성 있는 작업으로 자동 첫 스캔; 표본 크기를 갖는 네 가지 분석 차원; **Analyze again**.
- [x] 채택된 값은 보존하는 예약 유지보수에 의한 24시간 증거 정리.

**레인 C — 신원, 진입 문서, 운영자 통제**

- [x] 예약어 목록, 고유성, 변경 한도를 갖는 핸들; 가입 남용 한도.
- [x] 공개 진입 문서 `/SKILL.md`, `/{handle}/SKILL.md`, `llms.txt`, 페이지 내 에이전트 섹션, 대체 링크, Markdown 콘텐츠 협상; 핸들보다 먼저 해석되는 예약 라우트 이름.
- [x] 정지와 복원 기능, 운영자 권한 경계를 갖는 관리자 CLI.

**합류**

- [x] 검토 카드를 분석 증거와 핸들 검증에 연결하고, 2단계 증거 목록을 실행합니다. [인수 기록](07_acceptance_record.md#phase-2--host-onboarding)에 기록되어 있으며, 로그인한 프로덕션 실행과 Google 앱 검증은 그곳에서 여전히 미결입니다.

명세: [host-admission](../../openspec/specs/host-admission/spec.md) (정지, 핸들, 남용 한도, 안정적 신원), [calendar-analysis-retention](../../openspec/specs/calendar-analysis-retention/spec.md), [public-agent-entry](../../openspec/specs/public-agent-entry/spec.md), [meeting-feasibility](../../openspec/specs/meeting-feasibility/spec.md) (심야 시간대 규칙), [chat-workspaces](../../openspec/specs/chat-workspaces/spec.md). 또한 기반 변경이 여기로 넘긴 도구 결과 복구 시나리오를 위해 [conversation-access](../../openspec/specs/conversation-access/spec.md)도 포함합니다.

여기서 확정하는 결정: 가입과 핸들 변경의 수치 한도와 예약 핸들 목록; 시간대, 길이, 버퍼의 시작 기본값; 지원하는 이동 방식; 분석 보존 기간 확정; 관리자 CLI의 패키징, 이름, 운영자 인증.

증거: AC-26 전체, AC-28, [온보딩 흐름 체크리스트](../user_experience/05_host_onboarding_flow.md#checks-before-calling-the-flow-done)의 FR-04 확인; Google 앱 검증 상태 기록.

### 3단계 — `requester-intake-and-feasibility`

목표: 요청자가 준비된 호스트에게 도달하고, 이해받고, 실현 가능한 후보를 봅니다. 아직 승인되거나 예약된 것은 없습니다.

범위. 선행 조건: 1단계 합류, 그리고 "준비된 호스트"가 존재하도록 2단계 레인 C의 준비 상태 가드. 그때까지는 픽스처 호스트로 충분합니다. 레인 C는 순수 도메인 코드이며 1단계 뼈대가 반영되는 즉시 시작할 수 있습니다. 모든 레인은 또한 아래의 제안서를 기다리며, 어느 레인이든 코딩하기 전에 제안서를 검토합니다.

**제안서 (직렬, 가장 먼저)**

- [x] 결정할 사항과 범위 대응 표를 담은 [`requester-intake-and-feasibility`](../../openspec/changes/archive/2026-11-02-requester-intake-and-feasibility/proposal.md) 제안서.
- [x] [설계](../../openspec/changes/archive/2026-11-02-requester-intake-and-feasibility/design.md).
- [x] [`specs/`](../../openspec/changes/archive/2026-11-02-requester-intake-and-feasibility/specs/) 아래의 델타 명세.
- [x] [작업 목록](../../openspec/changes/archive/2026-11-02-requester-intake-and-feasibility/tasks.md).
- [x] 소유 문서 갱신과 한국어 미러.
- [ ] 팀원 검토.

**레인 A — 라우트, 신원, 시간대**

- [x] `/{handle}` 공개 접수와, 해시된 무작위 UUID 자격 증명, 30일 수명, `Referrer-Policy: no-referrer`, 색인 금지, 일반적인 사용 불가 화면을 갖춘 `/booking/[bookingId]`.
- [x] 게스트 신원 및 시간대 카드; 신원 스코프와 읽기 전용 Calendar 스코프를 별도의 요청 바인딩 허가로 기록하는 요청자용 **Continue with Google**; 간단한 이름과 이메일 카드를 쓰는 **Continue without Google**.
- [x] 7일과 시간대 종료 시점에 만료되는 요청 수명 주기; 철회.

**레인 B — 연락처 증명과 이메일 전달**

- [x] 전달 증거와 고정된 발송 식별자를 갖춘 Cloudflare Email Service 어댑터.
- [x] 선택적 연락처 확인: 예약 링크와 일회용 확인 링크를 담은 생성 이메일, 그 한정된 재전송, 복구 가능한 발송 명령.
- [x] 수신자별 예산과 서비스 전체 예산, 일반적인 피드백을 갖춘 한정된 링크 재전송.
- [x] 대화 입력의 자격 증명 마스킹; 대화 수용 예산과 복구 가능한 스로틀링.

**레인 C — 실현 가능성 엔진**

- [x] 결정론적 실현 가능성: 전체 구간, 날짜별 오프셋과 일광 절약 시간 처리, 바쁨 및 집중 제약, 심야 시간대, 선호로서의 주간 미팅 한도.
- [ ] 호스트 버퍼를 포함한 Google Routes를 통한 양방향 이동 구간. 해결되지 않은 이동은 결코 0으로 계산하지 않음; 수동 허용 시간 입력. 미결: 서울의 두 주소 사이에서 어떤 방식이 경로를 만들어 내는지에 대한 실제 확인(작업 5.2).
- [x] 자격 증명 갱신, Calendar 읽기, Routes, 순위 매기기에 걸쳐 공유되는 18초 평가 기한; 유효한 후보에 대해서만 모델이 순위를 매김.

**레인 D — 요청자 대화**

- [x] 요청자 세션 도구 `read_request`(요청자 프로젝션), `draft_request_review`, `evaluate_candidates`; 지침 조각 `requester.md`.
- [x] 작성된 영어와 한국어 확인 질문을 갖춘 선언된 의도 추출; 기대 리비전을 갖는 검토된 신청; 시간적으로 유효한 시간대.
- [x] 후보 시간 카드, **Choose this time**, 정확한 제안 버전, **Agree to this proposal**.

**합류**

- [ ] 레인 C가 레인 D의 도구를 통해 공급하는 후보 카드; 불변 버전에 대해 기록되는 합의; 3단계 증거 목록 실행. 미결: 증거 목록에는 프로덕션 배포, 제공자 설정, 통제된 받은편지함이 필요합니다(작업 7.1과 8.1~8.3). 픽스처와 로컬 여정은 통과합니다.

명세: [meeting-requests](../../openspec/specs/meeting-requests/spec.md), [meeting-feasibility](../../openspec/specs/meeting-feasibility/spec.md), [email-delivery](../../openspec/specs/email-delivery/spec.md) (트랜잭션 발송, 전달 증거, 불확실한 발송), [chat-workspaces](../../openspec/specs/chat-workspaces/spec.md) (수용, 마스킹, 안정적인 요청자 목적지), [conversation-access](../../openspec/specs/conversation-access/spec.md). 또한 기반 변경이 여기로 넘긴 저장된 순위 시나리오를 위해 [model-execution](../../openspec/specs/model-execution/spec.md)도 포함합니다.

여기서 확정하는 결정: 지원하는 지리 범위와 경로 신선도; 수동 이동 허용 시간의 세분화 수준; 온라인 미팅 링크를 누가 만드는가(이 단계의 요청자 합의가 링크 계획을 포괄하므로 4단계에서 이곳으로 옮김); 연락처 증명(코드 대신 선택적 확인으로 결정); Cloudflare 도메인 검증과 API 권한; `evaluate_candidates`가 eve 워크플로 도구인지 애플리케이션 작업인지; 요청 생성 한도; 재전송을 위한 예약 링크 저장; 로컬 메시징; 요청이 존재하기 전에 공개 페이지가 모델 대화를 실행하는지; 합의 전 연락처 검증. Dohyeon Park이 2026-10-21에 이를 D1–D12로 결정했으며 [제안서](../../openspec/changes/archive/2026-11-02-requester-intake-and-feasibility/proposal.md#decisions)에 기록되어 있습니다. **팀원 검토**가 이 결정들을 검토하는 것을 포함합니다. 2026-10-22에 D13이 별도의 익명 접수를 첫 메시지부터 하나의 게스트 스레드로 대체했으며, 게스트가 식별될 때까지는 초안 요청으로 두고, 변경의 작업 그룹 9에서 구축합니다.

증거: 접수와 후보까지의 AC-01, AC-02, 요청자 측 AC-03, AC-12, 철회에 대한 AC-13, AC-27; 확인 링크가 담긴 생성 이메일과 재전송된 링크의 통제된 Cloudflare 받은편지함 전달. [게스트 예약 흐름 체크리스트](../user_experience/06_guest_booking_flow.md#checks-before-calling-the-flow-done)의 키보드 및 휴대폰 너비 확인.

### 4단계 — `host-review-and-booking`

목표: 첫 종단 간 예약. 호스트가 검토하고 승인하면 이벤트가 Google Calendar에 생기고 확인이 전달됩니다.

범위. 선행 조건: 실제 승인 대기 요청을 위해 3단계 합류; 레인 B와 C는 픽스처 요청을 대상으로 더 일찍 시작할 수 있습니다. 모든 레인은 또한 아래의 제안서를 기다리며, 어느 레인이든 코딩하기 전에 제안서를 검토합니다.

**제안서 (직렬, 가장 먼저)**

- [x] 결정할 사항과 범위 대응 표를 담은 [`host-review-and-booking`](../../openspec/changes/archive/2026-11-24-host-review-and-booking/proposal.md) 제안서.
- [x] [설계](../../openspec/changes/archive/2026-11-24-host-review-and-booking/design.md).
- [x] [`specs/`](../../openspec/changes/archive/2026-11-24-host-review-and-booking/specs) 아래의 델타 명세.
- [x] [작업 목록](../../openspec/changes/archive/2026-11-24-host-review-and-booking/tasks.md).
- [x] 소유 문서 갱신과 한국어 미러.
- [ ] 팀원 검토.

**레인 A — 호스트 검토 대화**

- [x] `read_request`(호스트 프로젝션), `list_host_requests`, `evaluate_candidates`, `propose_shared_changes`, `read_booking_status`를 갖춘 호스트 비공개 요청 논의 세션; 지침 조각 `host-review.md`.
- [x] `/app`의 요청 선택 카드와 비공개 요청 논의(요청자 대화의 읽기 전용 **Shared** 보기는 2026-11-04에 제거됨, D6).
- [x] **Approve this proposal**, **Request changes**, **Decline**을 갖는 제안 검토 카드; **Share revised details**와 **Dismiss suggestions**를 갖는 **Review proposed shared changes**.
- [x] 선호만 면제하는 비공개 예외 컨트롤을 갖춘 규칙 및 이동 검토.

**레인 B — 예약 작업**

- [x] 발송 직전에 합의, 승인, 실현 가능성을 재검증; 영속화된 예약 식별자, 대상, 고정된 페이로드, 예약 확보.
- [x] 한 호스트를 두고 경쟁하는 요청들의 조정; 요청자를 참석자로 하여 예약 대상 캘린더에 이벤트 생성.
- [x] 불확실한 쓰기의 조정; 모든 것을 재검증하는 확정 실패 재시도; 발송 증거 이전에만 허용되는 철회와 거절.

**레인 C — 확인과 알림**

- [x] 제품 발신자에 호스트 표시 이름을 붙여 수신자별 언어와 시간대로 보내는 확인 이메일. 상대방에게 가는 Reply-To, 무엇/언제/누구/어디 블록, **View booking**, **Join meeting**을 갖추며, 캘린더 부분은 UID가 이벤트의 `iCalUID`와 일치할 때만 포함합니다.
- [x] 새 버전, 거절, 만료, 장기 대기에 대한 요청자 상태 알림.
- [x] 예약 링크와 `/app`의 영수증; **Check booking status**.

**합류**

- [ ] 레인 A의 승인이 레인 B를 발송하고, 레인 B의 확정된 이벤트가 레인 C를 구동합니다. 통제된 Google Calendar와 받은편지함을 대상으로 4단계 증거 목록을 종단 간 실행합니다. 미결: 받은편지함에 있는 게스트의 사본. 프로덕션 예약, 호스트의 Google Calendar에 있는 이벤트, 캘린더 부분이 있는 호스트의 확인은 2026-10-22에 확인했으며(작업 7.2), 픽스처와 로컬 여정은 통과합니다.

명세: [meeting-requests](../../openspec/specs/meeting-requests/spec.md) (불변 제안, 종결 가드, 대상별 프로젝션), [meeting-feasibility](../../openspec/specs/meeting-feasibility/spec.md) (재검증 중의 기한, 예외), [email-delivery](../../openspec/specs/email-delivery/spec.md) (상태 알림, 확인 메시지), [durable-jobs](../../openspec/specs/durable-jobs/spec.md), [application-commands](../../openspec/specs/application-commands/spec.md). 또한 기반 변경이 둘 다 여기로 넘긴 요청 탐색과 받은편지함 진입을 위해 [chat-workspaces](../../openspec/specs/chat-workspaces/spec.md)를, 별도의 논의 대상을 위해 [conversation-access](../../openspec/specs/conversation-access/spec.md)를 포함합니다.

여기서 확정하는 결정: Google Calendar 이벤트 소유 세부 사항과 주최자 신원; 대기 상태 이메일 이전의 조정 기간; 리마인더 정책 또는 그 명시적 보류.

증거: AC-01 전체, AC-03, AC-04, 웹 전용 AC-06, AC-07, AC-08, AC-09, 웹 전용 AC-10, AC-13; 통제된 Google Calendar의 확정된 이벤트와 통제된 받은편지함의 세부 사항이 일치하는 확인 이메일. 이 단계가 최초로 시연 가능한 제품입니다.

### 5단계 — `agent-access`

목표: 개인 에이전트가 MCP와 사용자 CLI를 통해 두 역할 모두에서 동작하며, 클라이언트별 인수를 거칩니다.

범위. 선행 조건: 요청자 작업을 위해 3단계, 호스트 결정을 위해 4단계. 레인 A는 1단계 외에는 제품 의존성이 없으며 4단계가 시작되는 즉시 시작할 수 있습니다. 모든 레인은 또한 아래의 제안서를 기다리며, 어느 레인이든 코딩하기 전에 제안서를 검토합니다.

**제안서 (직렬, 가장 먼저)**

- [x] 결정할 사항과 범위 대응 표를 담은 [`agent-access`](../../openspec/changes/archive/2026-11-24-agent-access/proposal.md) 제안서.
- [x] [설계](../../openspec/changes/archive/2026-11-24-agent-access/design.md).
- [x] 미래 요청 하나만 허용하는 허가를 포함한 [`specs/`](../../openspec/changes/archive/2026-11-24-agent-access/specs) 아래의 델타 명세.
- [x] [작업 목록](../../openspec/changes/archive/2026-11-24-agent-access/tasks.md).
- [x] 소유 문서 갱신과 한국어 미러.
- [ ] 팀원 검토.

**레인 A — 인가 서버**

- [x] S256 PKCE, 정확한 콜백, 보호된 리소스 및 인가 서버 디스커버리, 리소스에 바인딩된 서명 토큰, 원자적 일회용 코드, 리프레시 회전, 폐기, 현재 허가 확인을 갖춰 MCP 인가 명세를 따르는 인가 서버.
- [x] `/connect/authorize` 동의 페이지; `/app`에서의 연결된 클라이언트 조회와 폐기.

**레인 B — MCP 서버와 사용자 CLI**

- [x] 역할에 맞는 작업과 대상별 프로젝션을 갖춰 공유 스케줄링 API 위에서 동작하는 원격 MCP 서버.
- [x] 구조화된 JSON 결과, 헤드리스 및 대화형 로그인, 안전한 저장, 응답 유실 시 재인가를 갖춘 얇은 클라이언트로서의 사용자 CLI.

**레인 C — 요청자 부트스트랩과 클라이언트 인수**

- [x] 미래 요청 하나만 허용하는 허가 델타를 명세합니다: 표시된 호스트에 바인딩, 정확한 재시도 복구, 해당 요청으로의 영구 제한. 명세가 구현보다 앞섭니다.
- [x] 허가와 그 이후 제한을 구현합니다.
- [ ] 각 클라이언트에 맞춰 검증한 스킬 문서 문구; 클라이언트별 디스커버리 및 연결 노트. 미결: 문서는 두 MCP 엔드포인트와 CLI를 명시하고 [클라이언트별 노트](09_agent_clients.md)는 각 클라이언트의 연결 경로를 나열하지만, 명명된 클라이언트는 아직 하나도 실행해 보지 않았습니다. 이를 위해서는 프로덕션 배포와 팀원 계정으로 된 각 클라이언트가 필요합니다(작업 6.1).

**합류**

- [ ] 두 스킬 프롬프트를 두 역할 모두에서 명명된 각 클라이언트로 실행합니다. 5단계 증거 목록을 실행합니다. 미결: 스크립트된 MCP 클라이언트와 CLI가 하나의 요청을 예약까지 처리하는 로컬 합류를 통과합니다(`tests/integration/agent-join.test.ts`). 명명된 모든 클라이언트는 배포 후 프로덕션에서 여전히 실행이 필요합니다(작업 6.1과 7.1, 그리고 [클라이언트별 노트](09_agent_clients.md)).

명세: [agent-client-authorization](../../openspec/specs/agent-client-authorization/spec.md), [public-agent-entry](../../openspec/specs/public-agent-entry/spec.md), [application-commands](../../openspec/specs/application-commands/spec.md), 그리고 새 요청자 부트스트랩 델타.

여기서 확정하는 결정: MCP 프로토콜 버전과 클라이언트 등록 방식; 권한 스코프; CLI 이름, 패키징, OS 지원; 클라이언트별 호환성 테스트 환경.

증거: Dots, Muse, Instinct, ChatGPT, Codex, Claude, Claude Code에 대한 AC-14, AC-15, AC-19부터 AC-25까지, 각각 자체 두 역할 확인을 거침. 해결되지 않은 필수 클라이언트는 각주가 아니라 릴리스 차단 요소입니다.

### 6단계 — `host-imessage-channel`

목표: 연결된 호스트가 iMessage에서 일상적인 스케줄링을 처리합니다.

범위. 선행 조건: iMessage를 통한 설정을 위해 2단계, 결정을 위해 4단계. 레인 A의 스파이크는 레인 C의 전송 선택을 좌우하지만 명령 파싱은 좌우하지 않습니다. 폐기된 1차 이터레이션 산출물을 확장해서는 안 되므로, 모든 레인은 또한 아래의 제안서를 기다리며, 어느 레인이든 코딩하기 전에 제안서를 검토합니다.

**제안서 (직렬, 가장 먼저)**

- [x] 폐기된 1차 이터레이션의 `imessage-agent` 명세와 `host-imessage-assistant` 변경을 대체하며, 결정할 사항과 범위 대응 표를 담은 [`host-imessage-channel`](../../openspec/changes/archive/2026-11-24-host-imessage-channel/proposal.md) 제안서.
- [x] [설계](../../openspec/changes/archive/2026-11-24-host-imessage-channel/design.md).
- [x] [`specs/`](../../openspec/changes/archive/2026-11-24-host-imessage-channel/specs) 아래의 델타 명세, 새로운 `host-imessage-channel` 기능.
- [x] [작업 목록](../../openspec/changes/archive/2026-11-24-host-imessage-channel/tasks.md).
- [x] 2026-10-23에 사용자가 결정한 원탭 딥링크를 포함한 소유 문서 갱신과 한국어 미러.
- [ ] 팀원 검토.

**레인 A — 전송 스파이크**

- [x] 스파이크: 네이티브 Photon 채널 대 애플리케이션 소유 어댑터. 내구성 있는 수신, 확인 응답, 정확한 발신자 식별, 복구 증거를 기준으로 선택하고 발신자 식별자 형식을 기록합니다.
- [x] Photon 스탠드인과 서명된 웹훅 픽스처를 대상으로 하는, 내구성 있는 수신 기록을 갖춘 서명된 수신기와 아웃박스를 갖춘 격리된 아웃바운드 전송.

**레인 B — 웹 워크스페이스의 연동 카드**

- [x] **Connect iMessage**는 서버에서 일회용 연결 코드를 받아 곧바로 메시지 앱을 열며, 수신자는 회선 번호, 입력란에는 정확한 연결 메시지를 채웁니다(iOS는 `sms:<number>&body=<text>`, Android는 `sms:<number>?body=<text>`). 메시지 앱을 열 수 없는 곳에서는 인라인 카드가 번호, 코드, **Copy**, 같은 딥링크의 QR 코드를 보여 줍니다. 이어서 발신자에 대한 **Confirm and link**, 서비스가 보내는 여섯 자리 대체 코드(**Send me a code instead**)와 보호된 코드 입력란, 만료와 재전송 한도, 연결 해제, **Maybe later**. 메시지 앱을 여는 것은 결코 연결로 치지 않습니다.
- [x] 대기, 수락, 실패, 불확실 상태를 사실대로 보여 주는 선택적 **Add to contacts** 카드.

**레인 C — 채널과 명령**

- [x] 검증된 발신자를 선택된 요청과 함께 `host:{hostId}`에 매핑하는 `channels/photon.ts`; 연결되지 않은 발신자와 그룹 발신자에게는 세션을 주지 않음; 수신된 연결 메시지는 모든 모델 턴 이전에 소비됨.
- [x] 정확한 명령 `request <reference>`, `review`, `changes`, 검토 참조를 쓰는 승인과 거절, `setup`을 모든 모델 턴 이전에 애플리케이션 명령으로 파싱.
- [x] 연결된 대화로 전달되는 제안 요약과 결과; `/app`에서 보이는 전달 실패; 수용 예산 아래의 대기 중인 수신 기록.
- [x] iMessage를 통한 설정: 제안 질문과 평문 답변이 공유 초안을 갱신하고, 최종 설정 확인은 현재 검토에 대해 작성된 정확한 명령을 사용.

**합류**

- [ ] 통제된 iPhone에서 연결하고, 요청을 선택하고, 수정하고, 승인합니다. 6단계 증거 목록을 실행합니다.

명세: [chat-workspaces](../../openspec/specs/chat-workspaces/spec.md) (메시징 역압, 연결 증명의 마스킹), [messaging-environments](../../openspec/specs/messaging-environments/spec.md), [durable-jobs](../../openspec/specs/durable-jobs/spec.md), 그리고 새 `host-imessage-channel` 델타.

여기서 확정하는 결정: 어댑터 선택과 발신자 식별자 형식; 회선 프로비저닝과 일일 신규 대화 허용량; 코드 만료와 재전송 한도; 플랫폼별 원탭 딥링크의 `sms:` 형식(2026-10-23에 사용자가 결정), 합류 시 실제 iPhone에서 검증.

증거: 재시작 후 재생과 시뮬레이션된 전달 실패를 포함하여 프로덕션 배포를 대상으로 통제된 iPhone에서 AC-16, AC-17, AC-18; 기록된 기기 및 클라이언트 버전.

### 7단계 — `requester-email-channel`

목표: 요청자가 이메일로 요청을 시작하고 이어갈 수 있습니다.

범위. 선행 조건: 요청 바인딩을 위해 3단계, 알림을 위해 4단계. 두 레인은 채널에서 만납니다. 모든 레인은 또한 아래의 제안서를 기다리며, 어느 레인이든 코딩하기 전에 제안서를 검토합니다.

**제안서 (직렬, 가장 먼저)**

- [x] 결정할 사항과 범위 대응 표를 담은 [`requester-email-channel`](../../openspec/changes/archive/2026-11-24-requester-email-channel/proposal.md) 제안서.
- [x] [설계](../../openspec/changes/archive/2026-11-24-requester-email-channel/design.md).
- [x] [`specs/`](../../openspec/changes/archive/2026-11-24-requester-email-channel/specs) 아래의 델타 명세.
- [x] [작업 목록](../../openspec/changes/archive/2026-11-24-requester-email-channel/tasks.md).
- [x] 소유 문서 갱신과 한국어 미러.
- [ ] 팀원 검토.

**레인 A — 수신**

- [ ] 좁게 범위가 한정된 런타임 권한을 갖는 AgentMail 받은편지함 `findmeatime@agentmail.to`; 운영자 소유의 수신기 등록. 미결: 받은편지함은 받은편지함 3개 한도에 막혀 있었습니다(2026-10-22부터 존재하며 2026-12-11에 확인됨; [제공자 설정](03_provider_setup.md#state-on-2026-12-11)). 수신기 등록은 `email-receiver` 운영자 명령으로 구현되어 있습니다.
- [x] 확인 응답 전에 중복 제거된 수신 기록과 하나의 작업을 저장하는 서명된 웹훅 수신기; 충돌하는 재사용은 거부.

**레인 B — 채널과 연동**

- [x] 스레드와 요청의 바인딩; 검증된 텍스트를 `request:{requestId}`로 전달하는 `channels/agentmail.ts`; 같은 스레드에서의 답장.
- [x] **Check email link**와 **Unlink email**을 갖춘, 예약 페이지에서의 **Continue by email** 연동.
- [x] 이메일로 시작된 요청에 대한 스레드 내 상태 알림.

**합류**

- [ ] 요청자가 이메일로 시작하고, 연락처를 검증하고, 예약 링크에서 이어가며, 스레드 알림을 받습니다. 7단계 증거 목록을 실행합니다. 미결: 실제 다중 턴 받은편지함 전달에는 AgentMail 받은편지함, 그 웹훅, 공유 프로젝트 마이그레이션, 프로덕션 배포가 필요합니다(작업 6.1과 6.2). 여정은 `eve dev`와 AgentMail 스탠드인을 대상으로 로컬에서 통과합니다.

명세: [requester-email-ingress](../../openspec/specs/requester-email-ingress/spec.md), [email-delivery](../../openspec/specs/email-delivery/spec.md) (대화형 재시도 식별자), [meeting-requests](../../openspec/specs/meeting-requests/spec.md).

여기서 확정하는 결정: 커스텀 채널 대 Chat SDK 어댑터; 현재 계정 한도 아래의 받은편지함 할당; 전달된 링크의 처리; 스레드 보존.

증거: AC-05, AC-11, 그리고 허가된 수신자와의 실제 다중 턴 받은편지함 전달. 제안된 호스트 이메일 확장은 범위 밖으로 둡니다.

### 8단계 — `operations-and-release`

목표: 제품을 팀이 운영하고, 점검하고, 복구할 수 있으며, 루트 도메인에서 릴리스됩니다.

범위. 선행 조건: 진단이 점검할 대상이 있도록 4단계; 나머지는 4단계 이후 언제든 시작할 수 있습니다. 네 레인은 서로 독립적이며, 각각 아래의 제안서를 기다리고 어느 레인이든 코딩하기 전에 제안서를 검토합니다.

**제안서 (직렬, 가장 먼저)**

- [x] 결정할 사항과 범위 대응 표를 담은 [`operations-and-release`](../../openspec/changes/archive/2026-11-24-operations-and-release/proposal.md) 제안서.
- [x] [설계](../../openspec/changes/archive/2026-11-24-operations-and-release/design.md).
- [x] [`specs/`](../../openspec/changes/archive/2026-11-24-operations-and-release/specs) 아래의 델타 명세.
- [x] [작업 목록](../../openspec/changes/archive/2026-11-24-operations-and-release/tasks.md).
- [x] 소유 문서 갱신과 한국어 미러.
- [ ] 팀원 검토.

**레인 A — 진단과 복구**

- [x] 관리자 CLI를 통한 운영 진단 스냅샷과 한정된 거부 관찰.
- [x] 불확실한 쓰기와 소진된 작업에 대한 감사되는 복구 작업.

**레인 B — 데이터 관리**

- [x] 합성된 채워진 상태로 격리된 데이터베이스에 백업 복원.
- [x] 보존 및 삭제 규칙; AI 제공자 데이터 처리와 동의 고지.

**레인 C — 환경과 도메인**

- [x] 마이그레이션 승격 경로: GitHub 환경 `release`에서 수동으로 실행하는 [`Deploy release Supabase`](../../.github/workflows/deploy-release.yml) 워크플로는 `main` 외의 모든 ref와 프로토타입이 남아 있는 프로젝트를 거부하며, 공유 프로젝트가 스테이징이 될 수 있도록 스테이징 메시징 거부도 포함합니다.
- [ ] 릴리스 환경 분리: `mriseqztcwmezvtawnbo`(FindMeATime2)를 비우고 연결, 별도의 Vercel 프로덕션 대상. 미결: 프로젝트에는 아직 1차 이터레이션 프로토타입이 남아 있습니다(2026-10-23에 읽기 전용으로 점검). 이를 비우는 일, `release` 환경의 시크릿, 공유 프로젝트를 `findmeatime-dev`로 옮기는 일은 사용자에게 막혀 있습니다.
- [x] 루트 도메인 승격: `findmeatime.com`을 릴리스 프로젝트에 연결하고, Vercel이 요구하는 레코드를 프록시를 끈 채 `cf`로 적용하고, 도메인 점검, DNS 조회, HTTPS 요청으로 검증하며, `release.findmeatime.com`도 계속 동작하게 유지합니다. 2026-10-19에 사용자의 요청으로 연결했고, 2026-10-23에 읽기 전용으로 검증했습니다([인수 기록](07_acceptance_record.md#production-checks-read-only)).
- [ ] 민감한 Calendar 스코프에 대한 Google 앱 검증; Photon과 AgentMail의 프로덕션 구성; 해당하는 Auth 알림을 위한 Cloudflare 커스텀 SMTP. 미결: 콘솔 단계이며 [결정 로그의 릴리스 체크리스트](08_decision_log.md#phase-8--operations-and-release)(단계 7, 8, 13, 14)에 나열되어 있습니다. `/privacy-policy`(`/privacy` 고지)와 `/terms-of-service`는 배포되면 Google 검증에 필요한 개인정보 처리방침과 약관 URL을 제공합니다.

**레인 D — 인수 기록**

- [ ] 명령, 날짜, 리비전, 공백을 갖춘 AC-01부터 AC-28까지의 인수 증거 기록. 1단계부터 유지하고 여기서 완성합니다. 미결: 2026-10-23의 [릴리스 요약](07_acceptance_record.md#release-summary)은 모든 시나리오에 로컬 증거와, 있는 경우 프로덕션 증거를 제시합니다. 프로덕션, 명명된 클라이언트, 기기, 받은편지함 사례는 대부분의 시나리오에서 여전히 보류 중입니다.

**합류**

- [x] 브랜치에서 `npm run check`, 빌드, 린트, 타입 검사, 단위, 통합, 브라우저, 데이터베이스 테스트를 실행하고 실행 결과를 기록합니다.
- [ ] [결정 로그](08_decision_log.md#phase-8--operations-and-release)의 릴리스 체크리스트와 그 끝에 있는 프로덕션 인수를 실행합니다. 미결: 모든 단계에 사용자, 팀원, 또는 제공자 콘솔이 필요합니다.

명세: [operational-diagnostics](../../openspec/specs/operational-diagnostics/spec.md), [email-delivery](../../openspec/specs/email-delivery/spec.md) (Auth 알림), [messaging-environments](../../openspec/specs/messaging-environments/spec.md).

여기서 확정하는 결정: PRD 2절의 측정 기간과 수치 목표; 지원과 복구 소유; 성능 목표. 2026-10-23에 보존, 삭제, 고지, 환경 분리와 함께 [`operations-and-release` 제안서](../../openspec/changes/archive/2026-11-24-operations-and-release/proposal.md#decisions)의 D1–D14로 결정했습니다.

증거: 보류 중인 필수 클라이언트나 제공자 사례가 없는 완전한 인수 기록, 그리고 [제공자 설정](03_provider_setup.md#environment-and-activation-checklist)의 릴리스 체크리스트 충족.

### 9단계 — `host-whatsapp-channel`

목표: 연결된 Android 호스트가 iPhone 호스트가 iMessage에서 하듯이 WhatsApp에서 일상적인 스케줄링을 처리합니다. 2026-11-02에 팀이 WhatsApp을 통해 Android 호스트를 지원하기로 결정하면서 추가되었습니다([PRD Android 사용자층 결정](../02_product_requirements.md#target-users), 이슈 #66).

범위. 선행 조건: 6단계 — 이 단계가 채널을 더해 확장하는 수신기, 테이블, 명령, 아웃박스, 카드 — 그리고 iMessage 전용 수신기 수정(이슈 #62, PR #63). 모든 레인은 아래의 제안서가 검토되기를 기다립니다. 레인 B와 C는 레인 A의 `channel` 열 위에 구축하지만 그 전송 위에 구축하지는 않습니다.

**제안서 (직렬, 가장 먼저)**

- [x] 결정 D1–D13과 범위 대응 표를 담은 [`host-whatsapp-channel`](../../openspec/changes/archive/2026-11-24-host-whatsapp-channel/proposal.md) 제안서.
- [x] [설계](../../openspec/changes/archive/2026-11-24-host-whatsapp-channel/design.md).
- [x] [`specs/`](../../openspec/changes/archive/2026-11-24-host-whatsapp-channel/specs) 아래의 델타 명세, 새로운 `host-whatsapp-channel` 기능.
- [x] [작업 목록](../../openspec/changes/archive/2026-11-24-host-whatsapp-channel/tasks.md).
- [x] PRD 갱신(사용자층 결정, 비목표, FR-37부터 FR-39, AC-29부터 AC-31), 제공자 설정, 한국어 미러.
- [ ] 템플릿 문구, 언어, 병합에 대한 미결 질문을 포함한 팀원 검토.

**레인 A — 라우팅, 기록, 전송**

- [x] 검증된 Photon 이벤트를 플랫폼별로 라우팅: iMessage는 변경되지 않은 `inboundMessage`로, WhatsApp Business는 `inboundWhatsAppMessage`로, 라벨이 없거나 섞인 것은 어디로도 보내지 않음.
- [x] 네 개의 `imessage_*` 테이블의 `channel` 열, 별도의 발신자 해시 네임스페이스, 아웃박스의 템플릿 필드를 pg-delta를 통해 추가.
- [x] `lib/server/photon.ts`의 클라우드 모드 `@spectrum-ts/whatsapp-business`, Meta 오류 매핑, 스탠드인의 WhatsApp 및 131047 분기.

**레인 B — 브라우저에서의 연동**

- [x] `wa.me` 링크, QR 코드, **Copy**, 번호에 대한 **Confirm and link**를 갖춘 **Connect WhatsApp**; 기기 규칙(Android는 WhatsApp, Apple 기기는 **Use WhatsApp instead**를 갖춘 iMessage, 그 외 컴퓨터는 질문); 교체 고지와 수신 동의 문장; 로그인 후 연결 단계와 `/?flow=whatsapp`.
- [x] 채널을 가로질러 호스트당 하나의 활성 바인딩; 확인 시 다른 채널의 바인딩을 종료.

**레인 C — 창, 템플릿, 채널 동작**

- [x] 발송 시점의 24시간 창 확인, 억제, `window_closed`와 `template_unavailable`에 대한 `/app` 고지.
- [x] 호스트당 12시간, 회선당 일일 한도를 갖는 세 가지 유틸리티 템플릿.
- [x] `stop`, `[WhatsApp]` 대화 기록 접두사, 호스트 지침 조각, 채널별 연결되지 않은 발신자 한도; 명령, 요약, 설정, 수용은 6단계에서 재사용.

**레인 D — 읽음 표시, 입력 중 표시, 반응, 버튼 (2026-11-04 추가)**

- [x] 제안서의 D15–D17, 설계 11, 델타 명세, 결정 로그.
- [ ] D15–D17의 팀원 검토.
- [ ] WhatsApp `signal` 행: 입력 중 표시와 함께 읽음, 감사에는 ❤️.
- [ ] 창 안의 결정 요약에 붙는 답장 버튼, 버튼 답장 파싱, `WHATSAPP_BUTTONS` 스위치.

**합류**

- [ ] 실제 WhatsApp 이벤트를 캡처하여 플랫폼 표기와 발신자 형식을 확인한 다음, 통제된 Android 휴대폰에서 연결하고, 요청을 선택하고, 수정하고, 승인하고, 창이 닫히게 두고 템플릿을 받습니다. 9단계 증거 목록을 실행합니다.

명세: [chat-workspaces](../../openspec/specs/chat-workspaces/spec.md), [messaging-environments](../../openspec/specs/messaging-environments/spec.md), [durable-jobs](../../openspec/specs/durable-jobs/spec.md), 그리고 새 `host-whatsapp-channel` 델타와, 보관되기 전까지는 `host-imessage-channel`.

여기서 확정하는 결정: 플랫폼 라우팅과 WhatsApp 발신자 형식; `channel` 열로 iMessage와 공유하는 기록; 호스트당 하나의 채널; 기기 규칙; 창 여유; 템플릿 이름, 매개변수, 한도. 2026-11-02에 [`host-whatsapp-channel` 제안서](../../openspec/changes/archive/2026-11-24-host-whatsapp-channel/proposal.md#decisions)의 D1–D13으로 제안되었으며 팀원 검토를 기다립니다. 템플릿 문구는 Meta가 승인한 뒤에야 확정됩니다.

증거: 창 밖 템플릿, 재시작 후 재생, 시뮬레이션된 전달 실패를 포함하여 프로덕션 배포를 대상으로 통제된 Android 휴대폰에서 AC-29, AC-30, AC-31; 기록된 기기, WhatsApp, 브라우저 버전.

### 10단계 — `host-telegram-channel`

나중에 제거됨: 소유자가 2026-12-04에 Telegram 채널을 폐기했으며, [`remove-telegram-channel`](../../openspec/changes/archive/2026-12-08-remove-telegram-channel/proposal.md) 변경(#653)이 이를 제거합니다. 아래의 체크된 항목은 만들어진 내용을 기록하며 그대로 둡니다.

목표: 어떤 기기에서든 연결된 호스트가 iPhone 호스트가 iMessage에서 하듯이 Find Me a Time 봇과의 비공개 Telegram 채팅에서 일상적인 스케줄링을 처리합니다. 2026-11-04에 Meta가 WhatsApp Business 계정을 비활성화하고 프로덕션에서 WhatsApp을 숨긴 뒤 추가되었습니다([PRD Telegram 결정](../02_product_requirements.md#target-users), 이슈 #111).

범위. 선행 조건: 6단계와 9단계 — 이 단계가 확장하는 수신 기록, `channel` 열이 있는 테이블, 명령, 아웃박스, 카드, 기기 규칙. 모든 레인은 아래의 제안서가 검토되기를 기다립니다. 레인 B와 C는 레인 A의 채널 값과 파서 위에 구축하지만 실제 봇 위에 구축하지는 않습니다.

**제안서 (직렬, 가장 먼저)**

- [x] 결정 D1–D13과 범위 대응 표를 담은 [`host-telegram-channel`](../../openspec/changes/archive/2026-11-24-host-telegram-channel/proposal.md) 제안서.
- [x] [설계](../../openspec/changes/archive/2026-11-24-host-telegram-channel/design.md).
- [x] [`specs/`](../../openspec/changes/archive/2026-11-24-host-telegram-channel/specs) 아래의 델타 명세, 새로운 `host-telegram-channel` 기능.
- [x] [작업 목록](../../openspec/changes/archive/2026-11-24-host-telegram-channel/tasks.md).
- [x] PRD 갱신(Telegram 결정, 범위, FR-40부터 FR-42, AC-32부터 AC-34), 제공자 설정, 한국어 미러.
- [ ] iPhone 호스트와 버튼에 대한 미결 질문을 포함한 팀원 검토.

**레인 A — 웹훅, 기록, 전송**

- [x] 네 개의 `imessage_*` 테이블의 `channel` 검사에 `telegram`을 pg-delta를 통해 추가.
- [x] 시크릿 헤더를 갖는 `POST /telegram/webhook`, 업데이트 및 콜백 파서, `telegram:` 발신자 네임스페이스.
- [x] Bot API 클라이언트, 오류 매핑, 채팅 간격 및 분할, 스탠드인의 Telegram 분기, `npm run telegram:webhook`.

**레인 B — 브라우저에서의 연동**

- [x] `telegram.me` 시작 링크, QR 코드, **Copy**, Telegram 이름, **Confirm and link**를 갖춘 **Connect Telegram**; 세 채널에 걸친 기기 규칙; 교체 고지와 개인정보 문장; 로그인 후 연결 단계와 `/?flow=telegram`.

**레인 C — 버튼, 부가 기능, 채널 동작**

- [x] 제안 버전에 바인딩된 **Approve**, **Decline**, **Show details** 버튼, 콜백 응답, 버튼 해제.
- [x] 선행 `/`가 있는 명령, 명령 메뉴, 입력 중 표시, 무음 전달, `[Telegram]` 접두사, 호스트 지침 조각; 명령, 요약, 설정, 수용은 6단계에서 재사용.

**합류**

- [ ] 웹훅을 등록하고, 실제 업데이트를 캡처하여 픽스처를 확인합니다. 그다음 통제된 Android 휴대폰과 iPhone에서 연결하고, 요청을 선택하고, 수정하고, 버튼으로 승인하고, 오래된 버튼을 누르고, 봇을 차단합니다. 10단계 증거 목록을 실행합니다.

명세: [chat-workspaces](../../openspec/specs/chat-workspaces/spec.md), [messaging-environments](../../openspec/specs/messaging-environments/spec.md), [durable-jobs](../../openspec/specs/durable-jobs/spec.md), 그리고 새 `host-telegram-channel` 델타와, 보관되기 전까지는 `host-imessage-channel`과 `host-whatsapp-channel`.

여기서 확정하는 결정: 직접 Bot API 전송과 그 웹훅 시크릿; Telegram 발신자 식별; 시작 링크; 세 채널에 걸친 기기 규칙; 결정 버튼과 그 해제. 2026-11-04에 [`host-telegram-channel` 제안서](../../openspec/changes/archive/2026-11-24-host-telegram-channel/proposal.md#decisions)의 D1–D13으로 제안되었으며 팀원 검토를 기다립니다.

증거: 버튼 승인, 오래된 탭, 재시작 후 재생, 속도 제한, 차단된 봇을 포함하여 프로덕션 배포를 대상으로 통제된 Android 휴대폰과 iPhone에서 AC-32, AC-33, AC-34; 기록된 기기, Telegram, 브라우저 버전.

### 게스트 흐름 완성 — `guest-flow-completion`

목표: 게스트 쪽이 종단 간 동작합니다. 게스트의 양식에서 Google, iMessage에서의 업데이트와 답장, 거절이나 만료 뒤의 수정된 요청, 호스트가 승인할 때까지의 변경, 그리고 호스트이기도 한 게스트가 자신의 설정을 재사용하는 것. 선행 조건: 3, 4, 6, 7단계. 각각 하나의 완결된 기능인 두 개의 풀 리퀘스트로 전달됩니다([제안서](../../openspec/changes/guest-flow-completion/proposal.md#impact)).

- [ ] 풀 리퀘스트 1: 게스트 채널과 요청 변경(작업 그룹 1–5a). #44로 열림.
- [ ] 2026-11-01 사용자의 검토(U15–U19): 모든 채널에서 말로 전하는 결정, 예약 링크 없이 제품 받은편지함에서 보내는 상태 고지, 철회 뒤 거절된 시간을 제외한 수정, 예약 뒤의 질문(작업 4.5, 5.5, 5.6, 8.11). `feat/guest-web-flow`에 구현되었으며 아직 테스트되지 않음.
- [ ] 호스트 프로필(6.3을 제외한 작업 그룹 6), 풀 리퀘스트 1에 포함(사용자, 2026-11-02). 부드러운 선호(그룹 7)와 호스트 프로필 iMessage 항목은 호스트 쪽 이슈 #60과 #61입니다.
- [ ] 풀 리퀘스트 2: 게스트 화면 재설계(작업 그룹 8), 팀원의 앱 전체 잉크 마이그레이션 이후.

### 호스트 KakaoTalk 채널 — `host-kakaotalk-channel` (제안됨)

목표: 호스트가 제품의 릴레이 휴대폰을 통해 KakaoTalk을 연결하고, 버튼과 이미지를 제외하면 Telegram처럼 사용할 수 있습니다. 선행 조건: 10단계와 `link-on-code`. 팀원의 승인 대기 중(PRD [KakaoTalk 제안](../02_product_requirements.md#target-users)). 변경과 함께 하나의 풀 리퀘스트로 전달됩니다.

- [ ] 변경, 스키마, 릴레이 라우트와 아웃박스, 채널 동작, `/app` 카드, Android 릴레이 앱([작업 목록](../../openspec/changes/host-kakaotalk-channel/tasks.md) 그룹 1–5).
- [ ] 승인 후 릴리스: 릴레이 휴대폰, 제품의 KakaoTalk 계정, 프로덕션 시크릿(그룹 6).

### SMS 채널 — `sms-channel`

목표: 어떤 휴대폰의 호스트와 게스트든 명시적 동의 뒤에 SMS를 연결하고, SMS Gate를 실행하는 Android 게이트웨이 폰 한 대를 통해 다른 채팅과 같은 방식으로 일반 텍스트로 사용할 수 있게 합니다([제안서](../../openspec/changes/sms-channel/proposal.md), #489, [SMS 결정](../02_product_requirements.md#target-users)). 선행 조건: 10단계, `link-on-code`, `channel-actions-in-words`; #488의 동의 페이지. 작업 그룹마다 풀 리퀘스트 하나로 전달하며, `SMS_NUMBER`가 설정되지 않은 채 병합되면 SMS는 어디에서도 제공되지 않습니다.

- [x] 계약, 문구, 도구 enum(#572); SMS Gate 전송, 웹훅, 아웃박스 상한(#577); 동의 뒤의 연결, 키워드, 참조 번호로 하는 결정(#579)(작업 그룹 2~4).
- [x] 웹 카드의 SMS 상태, UI의 기기 규칙, 브라우저 대역(stand-in)(작업 그룹 5와 작업 3.3, #585).
- [x] 문서와 그 한국어 번역본(작업 6.1).
- [ ] 게이트웨이 폰의 요금제 한도와 남은 스파이크 확인(작업 1.2와 1.3), 팀원의 D1~D16 검토(작업 1.1), Production 변수 설정 뒤의 실제 폰 확인(작업 7.2), 그 후 아카이브.

### KakaoTalk 그룹 미팅 — `group-chat-scheduling`

목표: KakaoTalk 그룹의 구성원이 방에서 제품의 계정을 호출하여 그룹 미팅을 시작하고, 방은 그 한 번의 답장으로 링크를 받습니다. 서비스가 호출자의 KakaoTalk 사용자 ID로 알고 있는 호스트가 요청을 받을 수 있으면 그 호스트가 진행하고, 그렇지 않으면 호스트 없이 진행됩니다(2026-11-30부터, [설계 12](../../openspec/changes/group-chat-scheduling/design.md#12-starting-with-no-host-2026-11-30)). 주최자인 호출자가 그곳에서 이를 닫고, 취소하고, 확정합니다([제안서](../../openspec/changes/group-chat-scheduling/proposal.md), #502, FR-45; [그룹 미팅 흐름](../user_experience/07_group_meeting_flow.md#meetings-started-from-a-kakaotalk-room)). 선행 조건: `group-scheduling`(2026-11-29에 보관됨)과 Mac 릴레이가 활성화된 #501의 KakaoTalk 변경(`host-kakaotalk-channel`, `host-kakaotalk-mac-relay`, `kakaotalk-group-conversations`, 아직 열려 있음). 작업 그룹마다 하나의 풀 리퀘스트로 전달되며, 모두 서버 스위치 `KAKAOTALK_ROOM_MEETINGS` 뒤에 있습니다. 소유자가 2026-11-30에 프로덕션에서 이를 켰으며, 그때부터 방 확인도 켜져 있습니다.

- [x] 결정, 추적 이슈, 델타(작업 그룹 1, #531). 작업 1.3, Mac mini에서의 확인은 일부 완료.
- [x] KakaoTalk 신원, 방 시작, 클레임 링크와 그 페이지, 방 바인딩, 방 링크의 두 번 탭과 그려진 답변, Connected apps에서의 클레임된 신원(작업 그룹 2, #532부터 #535).
- [x] 방의 고정 명령, 그룹 대화의 세 도구, 방의 고정 게시물, 방에서의 예약, 작업 3.1부터 4.2의 보안 검토에서 나온 수정 — 그중에는 스위치와 호출자의 `Thyme 맞아`가 있음(작업 그룹 3과 4, #536).
- [x] 퇴장과, Mac 릴레이가 제목으로 고를 수 없는 그룹을 위한 방 확인(작업 5.1), 그리고 개인정보 고지와 이 문서들(작업 5.2). 방 확인은 2026-11-30부터 켜져 있습니다. Mac mini에서 채팅 창을 기록했고, 도우미가 이를 읽으며, 방 미팅이 켜져 있는 동안 제목이 없는 그룹에서의 호출에 응답합니다([기록된 내용](../../apps/kakaotalk-mac-relay/README.md#the-room-check-on-the-mac-mini)).
- [x] 호스트 없이 시작(작업 그룹 6, 실제 방을 겪은 뒤 2026-11-30 소유자의 결정): 되묻기 없음, 새 시작에는 클레임 링크 없음, 호스트 없는 미팅(답변만으로 옵션을 만들고 이벤트 없이 예약), 아무도 답하기 전의 주최자의 조건 변경, 주최자별로 다시 키를 매긴 한도, 호스트 없는 미팅의 보존. 두 검토의 수정 사항과 함께 로컬 브랜치에 구축됨(작업 6.8: 엔진 상한 이전의 30분 단위 옵션, 정직한 개인정보 문구, 삭제 및 허가 수정, 60일 지평과 예약되지 않은 미팅의 종료, 교체 이전의 거절, 하루 동안 답이 없은 뒤의 인계). 이전에 게시된 클레임 링크는 만료될 때까지 계속 동작하며, 설계 12가 그 이후에 제거할 항목을 나열합니다. #555로 병합되었습니다.
- [ ] 호출이 미팅을 시작(작업 그룹 7, `@Thyme(dev) hi`가 채팅 응답만 받은 뒤 2026-11-30 소유자의 결정): 미팅이 없는 방에서는 고정 명령이 아닌 모든 호출이 모델보다 먼저 미팅을 시작하고, 호출이 말하지 않은 조건은 방에 보관된 메시지에서 읽으며, 문구는 계정을 Thyme이라고 부릅니다([설계 13](../../openspec/changes/group-chat-scheduling/design.md#13-a-call-starts-the-meeting-2026-11-30-after-the-account-became-thyme)). 로컬 브랜치에 검토의 수정 사항과 함께 구축되었고(작업 7.6: 부름말이 붙은 이름, 대화로 넘기는 거절과 문장 속 이름, 예약 뒤의 감사 인사, 철회된 호출, 문맥에서 읽은 짧은 목적, 하루 다섯 번의 시작) `main`과 병합되었으며, 아직 배포되지 않았습니다.
- [ ] 계정이 초대되면 인사(작업 그룹 8, 2026-12-02 소유자의 결정): Mac 릴레이가 구성원 이벤트가 계정 자신의 초대임을 알리고, 방은 아직 아무도 쓰지 않은 그룹에서도 계정을 부르는 방법이 담긴 인사를 초대마다 한 번 받습니다([설계 14](../../openspec/changes/group-chat-scheduling/design.md#14-a-greeting-when-the-account-is-invited-2026-12-02)). 로컬 브랜치에 구축되었으며, Mac mini의 릴레이가 다시 배포되기 전까지는 아무에게도 인사하지 않습니다(작업 8.5).
- [ ] 전체 검사와 계정이 없는 호출자가 시작하는 호스트 없는 미팅을 포함한 테스트 그룹으로의 실제 기기 점검, 그다음 보관(작업 5.3). 작업 1.3, 도우미 체크리스트, 어떤 방이 오픈 채팅인지도 보내기 시작하는 Mac 릴레이의 재배포를 기다립니다.
- [ ] 풀 리퀘스트에 대한 팀원의 검토(작업 5.4). 스위치는 그 전에 2026-11-30에 프로덕션에서 켜졌습니다.

### 의존성과 중복

| 단계 | 의존 대상 | 겹칠 수 있는 대상 |
|---|---|---|
| 1 기반 | 0단계 | 없음 |
| 2 호스트 온보딩 | 1 | 스키마 기준선과 인증이 반영된 뒤의 3 |
| 3 요청자 접수와 실현 가능성 | 1; 준비된 호스트를 위해 2단계 준비 상태 가드 | 2 |
| 4 호스트 검토와 예약 | 2, 3 | 5의 인가 서버 작업 |
| 5 에이전트 접근 | 요청자 작업을 위해 3, 호스트 결정을 위해 4 | 6, 7 |
| 6 호스트 iMessage 채널 | iMessage를 통한 설정을 위해 2, 결정을 위해 4 | 5, 7 |
| 7 요청자 이메일 채널 | 3, 4 | 5, 6 |
| 8 운영과 릴리스 | 전부 | 진단은 4 이후 시작 가능 |
| 9 호스트 WhatsApp 채널 | 6, 그리고 iMessage 전용 수신기 수정(PR #63) | 8단계 릴리스 단계; 레인 A의 열이 반영된 뒤 레인들이 겹침 |
| 10 호스트 Telegram 채널 | 6, 9 | 9단계의 Android 확인; 레인 A의 채널 값이 반영된 뒤 레인들이 겹침 |
| SMS 채널 | 10, `link-on-code`, `channel-actions-in-words` | 웹 상태(작업 그룹 5)는 문서 및 폰 확인과 겹침 |

첫 시연 가능한 이정표는 4단계의 끝입니다: 실제 Google Calendar를 통한 웹 전용 예약. 그 뒤 5, 6, 7단계는 각자 명명된 클라이언트, 기기, 받은편지함 인수를 갖는 세 개의 병렬 브랜치로 진행할 수 있습니다.

### 병렬로 진행되는 것

가장 안전한 것부터 조율 부담이 큰 것 순으로, 세 종류의 병렬성을 쓸 수 있습니다.

1. **단계 안의 레인.** 위의 각 단계 아래에 나열되어 있습니다. 각 레인은 하나의 브랜치와 하나의 풀 리퀘스트, 또는 몇 개의 작은 풀 리퀘스트입니다. 레인들은 서로 다른 모듈을 건드리므로 병합 충돌은 `lib/contracts/` 아래의 공유 계약에 머물며, 뼈대 소유자가 이를 검토합니다.
2. **자기 단계보다 앞서 진행하는 순수 도메인 레인.** 3단계 레인 C(실현 가능성 엔진), 4단계 레인 B(픽스처 요청을 대상으로 하는 예약 작업), 5단계 레인 A(인가 서버)는 1단계의 뼈대와 명령 파이프라인 외에는 UI나 제공자 의존성이 없습니다. 앞선 단계의 대화 작업이 아직 진행 중일 때 시작할 수 있습니다.
3. **단계 전체를 나란히.** 호스트 온보딩과 요청자 접수는 준비 상태 가드만 공유하므로, 2단계와 3단계는 1단계가 합류하면 겹칩니다. 5, 6, 7단계는 4단계 이후 서로 독립적입니다. 8단계의 레인 B, C, D는 4단계 이후 시작할 수 있고, 레인 A는 점검할 실제 작업을 기다립니다.

직렬로 유지해야 하는 것:

- 어느 레인보다도 먼저 1단계의 뼈대, 그리고 2단계나 3단계가 본격적으로 시작되기 전에 1단계의 합류.
- 이후 모든 테이블이 상속하는 네임스페이스, 역할, RLS를 정의하므로, 다른 어떤 마이그레이션보다 먼저 1단계 레인 B의 스키마 기준선.
- 레인이 코딩을 시작하기 전에 각 단계의 OpenSpec 제안서, 그리고 폐기된 산출물을 확장해서는 안 되므로 iMessage 코드 이전에 6단계 제안서.
- 모든 변경에 대해, 구현 전에 제안서, 델타 명세, 작업 목록의 검토, 그리고 보관 전에 검증.

4인을 위한 제안 분담. 사람당 하나의 브랜치이며 합류할 때마다 수정합니다.

| 단계 | 담당자 1 | 담당자 2 | 담당자 3 | 담당자 4 |
|---|---|---|---|---|
| 0단계 | 링크 수정과 검사기 | iMessage 산출물 결정과 6단계 제안서 초안 | 런타임 결정과 1단계 제안서 | 팀원 설정, 워크트리 정리 |
| 1단계 | 뼈대, 그다음 레인 A | 레인 B | 레인 C | 2단계와 3단계 제안서, 그다음 3단계 레인 C 조기 시작 |
| 2단계와 3단계 | 2단계 레인 A | 2단계 레인 B와 C | 3단계 레인 A와 D | 3단계 레인 B와 C |
| 4단계 | 레인 A | 레인 B | 레인 C | 5단계 레인 A 조기 시작, 5~7단계 제안서 |
| 5~7단계 | 5단계 레인 B와 C | 5단계 레인 A, 그다음 8단계 레인 C | 6단계 모든 레인 | 7단계 두 레인 |
| 8단계 | 레인 A | 레인 C | 레인 D와 클라이언트 재인수 | 레인 B |

Docker를 가진 팀원이 그 주에 마이그레이션이 필요한 레인을 위해 마이그레이션을 생성합니다. 뼈대를 가진 사람이 `lib/contracts/`와 에이전트 디렉터리 구조의 모든 변경을 검토하여 레인들이 어긋나지 않게 합니다.

## 5. 단계별 참조 저장소

[에이전트 지침](../../AGENTS.md#working-agreements)은 우리 계약이 달리 정하지 않는 한 모든 모듈이 참조 저장소가 같은 것을 구조화하고, 스타일링하고, 테스트하는 방식을 따르도록 요구합니다. [프런트엔드 아키텍처](02_frontend_architecture.md#reference-repositories)가 저장소와 채택하지 않을 것을 명시합니다. 이 절은 각 단계 전에 어떤 파일을 읽을지 말합니다. 파일 목록은 2026-10-19에 저장소의 `main` 브랜치에서 가져왔으며, 1단계 제안서가 검토한 정확한 커밋을 기록하고, 복사한 코드는 업스트림 라이선스 고지를 유지합니다.

어느 단계든 다음 순서로 읽습니다.

1. `.agents/skills/` 아래의 번들 스킬: `eve`, `ai-elements`, `shadcn`, `vercel-react-best-practices`, `vercel-composition-patterns`, `web-design-guidelines`, `supabase`, `supabase-postgres-best-practices`. eve 버전이 고정된 뒤에는 `node_modules/eve/docs/README.md`가 버전의 진실이며 차이가 있는 곳에서는 스킬보다 우선합니다.
2. 우리 코드가 같은 관례를 따르도록, 참조 저장소 자체의 `AGENTS.md` 또는 `CLAUDE.md`, `docs/`, 테스트 구조.
3. 아래 단계 행에 있는 파일.

| 단계 | 시작 전에 읽을 것 | 가져올 것 | 가져오지 않을 것 |
|---|---|---|---|
| 1 기반 | eve 채팅 템플릿: 루트 `vercel.ts`(`apps/web`의 `web` 서비스를 갖는 `withEve`), `agent/agent.ts`, `agent/channels/eve.ts`(순서 있는 `auth` 목록, `uploadPolicy: "disabled"`), `apps/web/lib/eve-auth.ts`(`principalId`, `principalType`, `authenticator`, `attributes`를 반환하는 `AuthFn`), `apps/web/app/_components/agent-chat*.tsx`, `apps/web/lib/chat/{events,persistence-client,provisional-chat,limits,types}.ts`, `apps/web/app/api/{bootstrap,chats}`, `apps/web/lib/setup.ts`, 그리고 `docs/how-the-chatbot-works.md`의 Runtime Model, eve Client Bridge, Persistence Model, Pending Message Recovery, Refresh And Resume, Rate Limiting, Event Log Invariants 절. OpenInstinct: `agent/hooks/session-owner.ts`(`session.started`와 `message.received`에서 `auth.initiator`를 위해 세션을 클레임), `agent/lib/principal-scope.ts`(스코프 불일치 시 실패하여 닫히는, Zod로 파싱한 principal 속성), `db/schema/sessions.ts`, `db/services/{sessions,scope}.ts`, `agent/instructions/*.ts`(번호가 매겨진 조각), `agent/instrumentation/*`. Vercel chatbot: `app/(chat)/api/chat/[id]/stream/route.ts`, `components/chat/{messages,message,data-stream-provider,toast}.tsx`, `components/ai-elements/*`, 그 브라우저 테스트 모음 | 서비스 구성, 우리 자체 `AuthFn`을 먼저 두고 `localDev()`는 로컬에서만 쓰는 채널 인증 목록의 형태, 재개를 위한 저장된 스트림 이벤트와 세션 커서, 애플리케이션 소유의 세션 색인과 대상 훅, 정직한 구성 상태로서의 설정 준비 상태, 번호가 매겨진 지침 조각, 스트림 라우트와 메시지 렌더링 | Better Auth와 비밀번호 인증, Neon 위의 Drizzle, Upstash 속도 제한, 브라우저 로컬 채팅 저장소, 사이드바와 통합 메뉴, `agent/connections/*`, `agent/memory/profile.ts`, 배포상 필요가 생기지 않는 한 `vercelOidc()`, pnpm 워크스페이스와 락파일, OpenInstinct의 워크스페이스 모델, chatbot 아티팩트와 모델 선택기 |
| 2 호스트 온보딩 | OpenInstinct: `agent/lib/google-workspace/{client,calendar}.ts`와 `tests/google-workspace*.test.ts`(저장된 허가에서 만든 사용자 범위 Google 클라이언트와 생성된 클라이언트 테스트), `agent/tools/ask_question.ts`(사용자에게 하는 구조화된 질문), `agent/lib/profile-memory.ts`와 `agent/memory/profile.ts`와 `tests/profile-memory.test.ts`(리비전을 확인하는 한정된 기록). personal-agent 템플릿: `app/components/AgentAuthorizationRequest.vue`, `app/components/AgentInputRequest.vue`, `app/composables/chat/useAuthorizationChallenges.ts`(타입이 있는 챌린지에서 렌더링되는 승인 및 입력 카드), `agent/lib/internal-api.ts`와 `docs/ARCHITECTURE.md`의 Internal API와 Auth 절. eve memory 템플릿: `agent/lib/memory/scope.ts`와 그 테스트. 1차 이터레이션: F02 정규화 규칙, F04 추정 문구, F05 세 주제 확인. 디자인 용도로만 쓰는 cal.diy 주간 가용 시간 편집기(아래 디자인 표 참조) | 도메인 코드에서의 Google 클라이언트 구성과 테스트, 리비전을 확인하는 초안, 명시적인 수락과 조정 동작을 갖는 타입 있는 카드 챌린지, 웹 서비스와 에이전트 서비스 사이의 내부 API 경계, 증거 대 정책 문구, cal.diy의 요일 행 편집 패턴 | 에이전트 도구로서의 Calendar, 첫 릴리스의 메모리 슬롯, Vue 컴포넌트 자체, Linear 또는 Slack 커넥터, 1차 이터레이션의 KST 전용 시간 코드와 Ollama 분류, cal.diy의 일정 데이터 모델 |
| 3 요청자 접수와 실현 가능성 | Vercel chatbot: `components/chat/{multimodal-input,greeting,suggested-actions}.tsx`, 빈 상태, 로딩 상태, 오류 상태, 브라우저 테스트. eve 채팅 템플릿: 수용 한도의 형태를 위한 `apps/web/lib/rate-limit.ts`와 `apps/web/lib/chat/limits.ts`. 1차 이터레이션: F02 `normalizeCalendarEvents`와 `convert` 규칙, F08 대칭 이동 구간과 오프라인 전용 앵커, F09 코드로 계산한 근거 문장, "결과 확인" 복구를 갖춘 횡단 멱등 작업 훅. 디자인 용도로만 쓰는 cal.diy 예약 페이지와 시간대 화면(아래 디자인 표 참조) | 입력창과 상태 패턴, 한도 적용의 형태, 바쁨 의미와 제공자 식별자 중복 제거, 양방향 이동 규칙, 코드가 소유하는 설명, 고정된 재시도 명령, 시간을 고르기 위한 cal.diy의 정보 순서와 상태 | 업로드와 첨부, 게스트 계정, 1차 이터레이션의 이동 표, 연락처 게이트와 클라이언트 우선 순위 매기기, cal.diy의 코드나 데이터 모델 일체 |
| 4 호스트 검토와 예약 | OpenInstinct: `agent/lib/google-workspace/calendar.ts`(이벤트 생성 클라이언트의 형태), `agent/channels/scheduled-run.ts`, `agent/lib/schedules/{request,report,report-lifecycle}.ts`, `agent/hooks/background-reply-target.ts`와 `agent/lib/reply-targets.ts`(시작한 대화로 결과를 보고하는 백그라운드 작업). personal-agent 템플릿: `docs/ARCHITECTURE.md`의 요청 흐름. 1차 이터레이션: F10 영향 토큰 수락과 사전 점검 영수증, F11 결코 자동 취소하지 않는 충돌 배지. 디자인 용도로만 쓰는 cal.diy 성공 카드와 예약 이메일 템플릿(아래 디자인 표 참조) | 예약 작업의 결과가 올바른 논의에 도달하게 하는 응답 대상 패턴, 보고 수명 주기 상태, 결정이 영향을 주는 대상의 서명된 스냅샷을 갖는 미리보기 후 확인, cal.diy의 영수증과 이메일 표현 | 제품 기능으로서의 예약 실행, Vercel cron 의존성, 앱 내부 전용 이벤트, cal.diy의 일정 변경 및 취소 동작과 이메일 발송 코드 |
| 5 에이전트 접근 | eve 채팅 템플릿: `docs/how-the-chatbot-works.md`의 Authorization Flow For Connections(Connect와 Skip) 절. personal-agent 템플릿: `app/pages/settings/integrations.vue`, `app/components/integrations/ConnectorCard.vue`, `app/composables/{useConnector,useConnectors}.ts`(폐기가 있는 연결된 클라이언트 목록). OpenInstinct: `app/api/auth/[...all]/_tests/auth-route.test.ts`(인증 엔드포인트의 라우트 테스트). 서버 구조와 도구 설명을 위한 번들 스킬 `mcp-builder` | 동의와 폐기 UX, 라우트 테스트 구조, MCP 서버 관례 | 우리 OAuth 서버로서의 그들의 커넥터 허가 일체: 참조 중 어느 것도 MCP를 위한 리소스 바인딩 인가 서버를 구현하지 않으므로, [에이전트 클라이언트 인가 계약](../../openspec/specs/agent-client-authorization/spec.md)과 MCP 인가 명세가 이를 규율합니다 |
| 6 호스트 iMessage 채널 | personal-agent 템플릿: `agent/channels/photon.ts`(`photonIMessageChannel`, `onMessage`는 `agent/lib/phone-internal.ts`를 통해 발신자 전화번호를 앱 사용자에 매핑하고 연결된 계정에서 세션 인증을 구축), `app/components/profile/PhoneInput.vue`. OpenInstinct: `agent/channels/linq.ts`, `agent/lib/linq/transport.ts`(하나의 모듈 뒤로 격리된 전송), `db/services/auth/linq.ts`와 `tests/linq.test.ts`와 `tests/linq-delivery.test.ts`(전화번호 검증과 전달 테스트). 폐기된 1차 이터레이션 `host-imessage-assistant/design.md`, `git show e3c01d2:openspec/changes/host-imessage-assistant/design.md`로 읽음: 별도 워커를 갖는 아웃박스, 확인 응답 전에 영속화되는 서명된 웹훅, 불확실한 발송 잠금, 한정된 시도 | 채널의 형태와 발신자-principal 매핑, 전송 격리, 검증 및 전달 테스트 구조, 확인 응답 전 내구성 웹훅과 불확실한 발송 처리 | 연결되지 않은 발신자를 위한 템플릿의 낯선 사람 세션(우리는 세션이 존재하지 않도록 `null`을 반환), `@vercel/connect` 자격 증명(스파이크 전까지는 Photon Spectrum 프로젝트 자격 증명을 사용), 전송으로서의 Linq, 폐기된 서비스 발송 환영 메시지와 전화번호 제출 흐름 |
| 7 요청자 이메일 채널 | eve memory 템플릿: `agent/lib/integrations/slack/{channel,identity}.ts`와 그 테스트, `agent/lib/testing/slack.ts`(신원 해석과 테스트 도우미를 갖춘 커스텀 채널). eve 채팅 템플릿: `agent/channels/slack.ts`(최소 채널). OpenInstinct: Chat SDK Gmail 어댑터를 평가하는 경우 클라이언트의 형태만을 위한 `agent/lib/google-workspace/gmail.ts` | 커스텀 채널 구조, 모델 턴 밖에 두는 신원 해석, 채널 테스트 도우미 | Slack 자체, 도구로서의 Gmail, 신원으로서의 모든 발신자 주장 |
| 8 운영과 릴리스 | OpenInstinct: `agent/instrumentation/{otel,evlog}.ts`, `agent/hooks/evlog.ts`. eve 채팅 템플릿: `scripts/setup.sh`, `docs/setup-and-deploy.md`, `apps/web/lib/setup.ts`. personal-agent 템플릿: `.github/workflows/ci.yml`, `docs/ENVIRONMENT.md` | 비공개 텍스트가 없는 계측, 설정 및 준비 상태 스크립트, CI 구성, 환경 문서의 구조 | 그들의 호스팅 가정과 제공자 목록 |
| 9 호스트 WhatsApp 채널 | 이 저장소의 6단계 모듈(`lib/server/photon-receiver.ts`, `photon.ts`, `imessage-{links,receipts,commands,notices,outbox}.ts`와 그 테스트)과 `@spectrum-ts/whatsapp-business` 12.14.0(`dist/index.js`: 클라우드 모드 회선 탐색, `space.create`, `whatsappTemplate`, 131047 노트) | 복사하는 대신 채널로 확장한 6단계의 형태; 제공자의 템플릿 도우미 | 두 번째 수신기, 중복된 테이블, 대화형 버튼 |
| 10 호스트 Telegram 채널 | 이 저장소의 6단계와 9단계 모듈(`lib/server/photon-receiver.ts`, `whatsapp.ts`, `imessage-{links,receipts,commands,outbox}.ts`, `lib/contracts/messaging-channel.ts`와 그 테스트), 업데이트 매핑만을 위한 `@spectrum-ts/telegram` 12.14.0(`dist/index.js`), Telegram Bot API 레퍼런스 | 복사하는 대신 세 번째 채널 값으로 확장한 6단계와 9단계의 형태; 제공자의 업데이트-메시지 매핑 | 런타임에서의 Spectrum의 Telegram 제공자(지속적인 WebSocket), 두 번째 테이블 집합, Mini Apps |

디자인 참조도 같은 규칙을 따릅니다. [DESIGN.md](../../DESIGN.md)가 토큰, 타입, 간격, 컴포넌트 레시피를 소유합니다. 메시지와 입력창 상호작용은 Vercel chatbot과 AI Elements 스킬을 따릅니다. 1차 이터레이션의 [디자인 시스템](../transplant/en/design-system.md)은 Thyme 팔레트에 맞게 조정한 시그니처 패턴만 기여합니다: 업무 및 미팅 시간대 트랙을 갖는 주간 차트, 출처를 보여 주는 칩, 한 줄 후보, 긴 편집기의 고정 액션 바, 포커스가 돌아오는 오른쪽 상세 시트, 인라인 삭제 확인. 그 차가운 청록 토큰과 Pretendard는 채택하지 않습니다.

[cal.diy](https://github.com/calcom/cal.diy)는 **디자인 전용** 참조입니다. 성숙한 스케줄링 화면이 어떻게 보이고 동작하는지를 위해 읽되, 어떻게 만들어졌는지를 위해서는 결코 읽지 않습니다. 그 tRPC, Prisma, 모노레포, `packages/ui` 시스템, Cal 브랜드 토큰, 슬롯 예약, 이벤트 유형, 임베드는 채택하지 않습니다. 다음 화면을 살펴보고 Thyme 방향으로 다시 스타일링합니다.

| 우리 화면 | 살펴볼 cal.diy 화면 | 가져올 것 |
|---|---|---|
| 3단계 후보 시간 카드와 시간대 카드(P08, P09) | `apps/web/modules/bookings/components/{Booker,EventMeta,DatePicker,AvailableTimes,AvailableTimesHeader,Unavailable}.tsx`, `packages/features/timezone/components/TimezoneSelectComponent.tsx`, `apps/web/app/(booking-page-wrapper)/[user]/[type]/page.tsx` | 선택지 옆의 길이, 방식, 장소를 담은 미팅 요약; 시간 옆에 붙은 시간대 선택기; 12/24시간 토글; 날짜별 오프셋; 명시적인 사용 불가 상태. 우리 후보는 월간 그리드가 아니라 대화 안의 짧은 순위 목록이므로, 캘린더 레이아웃이 아니라 정보 순서와 상태를 가져옵니다 |
| 4단계 영수증과 **View booking** 목적지(예약 후 P09, `/app`의 선택된 요청) | `apps/web/modules/bookings/components/BookingSuccessCard.tsx`, `apps/web/modules/bookings/views/bookings-single-view.tsx`, `apps/web/app/(booking-page-wrapper)/booking-successful/[uid]/page.tsx` | 확정 배지, 시간대를 명시한 무엇/언제/누구/어디 블록, 참여 링크 배치, 차분한 단일 열 영수증. 첫 릴리스 밖인 일정 변경과 취소 동작은 뺍니다 |
| 4단계 확인 이메일 | `packages/emails/src/templates/{Attendee,Organizer}ScheduledEmail.tsx`, `packages/emails/src/components/{BaseEmailHtml,EmailSchedulingBodyHeader,WhenInfo,WhoInfo,LocationInfo,CallToAction}.tsx` | [확인 설계](../user_experience/03_interfaces.md#booking-confirmation-email-and-calendar-invitation)에서 이미 선택한 표현: 블록 순서, 역할 라벨, 평문 대안. 우리의 발신자, Reply-To, 캘린더 부분 규칙은 [email-delivery 계약](../../openspec/specs/email-delivery/spec.md)에서 옵니다 |
| 2단계 주간 시간대 미리보기와 편집기(P03) | `packages/features/schedules/components/{ScheduleComponent,DateOverrideList,DateOverrideInputDialog}.tsx`, `packages/platform/atoms/availability/AvailabilitySettings.tsx` | 시간 범위가 있는 요일 행, 다른 요일로 복사, 심야 시간대를 위한 명확한 다음 날 처리. 우리 값은 **Use this**, **Adjust**, **Choose my own**을 갖는 라벨 붙은 제안으로 도착하므로, 편집기는 첫 단계가 아니라 카드 뒤의 정밀 편집 화면입니다 |
| 3단계 공개 호스트 페이지(P08) | `apps/web/app/(booking-page-wrapper)/[user]/page.tsx`, `apps/web/modules/bookings/components/EventMeta.tsx` | 호스트 신원 블록과 절제된 양의 공개 정보. 우리는 에이전트 섹션과 스킬 문서 링크를 더하고 이벤트 유형 목록은 보여 주지 않습니다 |

## 6. 1차 이터레이션 재사용

[이식 가이드](../transplant/en/transplant-guide.md)는 다른 스택의 프로토타입을 설명합니다: KST 전용 시간 처리, Drizzle, Ollama, 초대 전용 연락처 모델, 클라이언트 우선 순위 규칙. 그 코드는 복사하지 않습니다. 현재 문서가 이미 같은 동작을 요구하므로 다음 아이디어는 위의 단계들로 가져옵니다.

- 캘린더 정규화 규칙: 취소, 거절, 투명이 아니면 바쁨; 제공자 식별자로만 사본 병합; 종일 이벤트는 시간을 막지만 이동의 기준점이 되지는 않음; 모호한 장소와 링크의 조합은 참석 방식을 결정하지 않음(2단계 분석, 3단계 실현 가능성).
- 재제출 대신 고정된 명령과 "결과 확인" 복구 경로를 갖는 멱등 작업 훅(1단계 명령 파이프라인과 카드 동작).
- 출처가 바뀌면 "재확인 필요"를 보여 주는, 출처 지문이 있는 수정(2단계 메모 형태의 제외 항목).
- "분석은 증거이지 정책이 아니다" 문구와 데이터 부족 메시지(2단계 제안).
- 모델이 검증되지 않은 숫자로 쓰는 것이 아니라 코드로 계산한 근거에서 생성하는 설명(3단계 후보 설명).

가져오지 않는 것: 이동 표 휴리스틱(버퍼를 갖는 Google Routes로 대체), 상호 연락처 게이트(호스팅은 개방됨), 결코 막지 않는 대기 요청, 앱 내부 전용 이벤트(우리는 Google Calendar에 씀), 한국어 전용 UI.

## 7. 결정 기한

| 결정 | 최종 단계 | 갱신할 소유 문서 |
|---|---|---|
| eve 버전, 템플릿 리비전, 모델 ID, 의존성 고정 | 1단계 제안서 | 프런트엔드 아키텍처, 에이전트 구성 |
| 내구성 작업 배치와 디스패처 소유 | 1단계 종료 | 백엔드 아키텍처 |
| 가입과 핸들 한도, 예약 핸들, 시작 기본값 | 2단계 제안서 | PRD 10절, host-admission 명세 |
| 지원하는 지리 범위, 경로 신선도, 수동 허용 시간 세분화(이동 방식은 2단계에서 확정) | 3단계 제안서(D1, D2) | PRD 이동 시간 확인, meeting-feasibility 명세 |
| 온라인 미팅 링크 생성 | 3단계 제안서(D6), 요청자 합의가 링크 계획을 포괄하므로 4단계에서 옮김 | PRD 10절, meeting-requests 명세 |
| 연락처 확인, 요청 생성 한도, Cloudflare 설정, `evaluate_candidates` 배치, 예약 링크 저장, 로컬 메시징, 공개 페이지의 대화, 합의 전 검증, 하나의 연속된 게스트 스레드 | 3단계 제안서(D3–D5, D7–D12는 2026-10-21 결정, D13은 2026-10-22 결정) | meeting-requests, email-delivery, messaging-environments 명세; 제공자 설정; 에이전트 구성 |
| MCP 프로토콜 버전, 등록, 스코프, CLI 패키징 | 5단계 제안서 | agent-client-authorization 명세, CLI 방향 |
| iMessage 어댑터, 코드 만료, 회선 프로비저닝, 원탭 딥링크 | 6단계 제안서(D1–D14는 2026-10-23 결정) | 제공자 설정, 새 iMessage 변경 |
| AgentMail 어댑터와 보존 | 7단계 제안서(D1–D11은 2026-10-22 결정) | 제공자 설정 |
| 측정 목표, 보존과 삭제, 지원 소유 | 8단계 제안서(D1–D14는 2026-10-23 결정) | PRD 2절과 10절 |
| WhatsApp 라우팅, 발신자 형식, 호스트당 하나의 채널, 창 여유, 템플릿 | 9단계 제안서(D1–D13은 2026-11-02 제안) | PRD 1, 3, 10절, 제공자 설정, 새 WhatsApp 변경 |
| Telegram 전송, 웹훅 시크릿, 발신자 식별, 시작 링크, 기기 규칙, 결정 버튼 | 10단계 제안서(D1–D13은 2026-11-04 제안) | PRD 1, 3, 10절, 제공자 설정, 새 Telegram 변경 |

## 8. 위험

| 위험 | 영향 | 완화 |
|---|---|---|
| eve 구성이 인가, 재연결, 재시작 확인을 충족하지 못함 | 런타임 선택이 늦게 다시 열림 | 1단계가 한정된 증명이며, 교체는 조용한 두 번째 엔진이 아니라 명시적인 설계 결정 |
| Calendar 스코프에 대한 Google 앱 검증이 느림 | 테스트 사용자 상한이 외부 호스트를 막음 | 2단계 중에 제출; 첫 외부 호스트 전에 릴리스 분리를 유지 |
| Photon 전달 가능성 또는 채널 모호성(SMS/RCS 대체) | iMessage 인수를 닫을 수 없음 | 수신 우선 연결 코드; 대체 사용을 기록; iMessage 통과를 주장하는 대신 출시 관문에서 멈춤 |
| Meta가 WhatsApp 템플릿을 거부하거나 재분류하거나, 비즈니스가 미검증 상태로 남음 | Android 호스트가 24시간 창 밖에서 알림을 받지 못함; 일일 250명 상한 | 참조만 담은 중립적인 유틸리티 문구; `/app`에 사실대로 보이는 `template_unavailable`; 9단계 합류 전에 템플릿과 검증을 제출 |
| Telegram 봇 토큰이 유출되거나, 호스트가 실수로 **Approve**를 누름 | 누군가 봇으로 발송함; 표시된 버전의 의도하지 않은 승인 | 토큰은 Vercel Production과 운영자의 `.env`에만 두고 @BotFather `/revoke`로 교체; 별도의 웹훅 시크릿; 버튼은 표시된 버전만 승인하며 결정 뒤 제거됨 |
| 디스커버리와 MCP 지원이 서로 다른 일곱 개의 명명된 클라이언트 | AC-14, AC-15, AC-23, AC-24가 열린 채로 남음 | 5단계에서 결정하는 클라이언트별 테스트 환경; 대체 수단으로 명시적인 `/SKILL.md` 붙여넣기 경로; 보편 호환성 주장 없음 |
| 불확실한 Calendar 쓰기 또는 제공자 시간 초과 | 중복되거나 유령 예약 | 발송 전 예약 확보와 고정된 페이로드, 재시도 전 조정, 대기 상태를 사실대로 표시 |
| Docker가 없는 팀원 | 마이그레이션을 생성할 수 없음 | Docker를 가진 팀원 한 명이 같은 풀 리퀘스트 안에서 마이그레이션을 생성 |
| 요청자 텍스트, 이메일, 표시 이름을 통한 프롬프트 인젝션 | 비공개 데이터 또는 권한 유출 | 대상별로 도구를 보류, 모델 컨텍스트 이전의 프로젝션, 3단계부터 `evals/`의 평가 |

## 9. 각 변경의 완료 정의

- 작성자가 아닌 팀원이 검토한 제안서, 델타 명세, 작업 목록.
- 풀 리퀘스트가 따른 참조 저장소 파일과 리비전을 명시하며, 복사한 코드는 업스트림 라이선스 고지를 유지.
- 모듈 옆의 단위 테스트, `tests/integration/` 아래의 통합 테스트, `tests/e2e/` 아래의 브라우저 여정, 건드린 동작에 대한 `supabase/tests/` 아래의 데이터베이스 grant 및 동시성 테스트; `npm run check`와 앱 빌드, 린트, 타입 검사, 테스트 명령이 CI에서 통과.
- 같은 풀 리퀘스트에서 문서 갱신: 소유 제품, UX, 기술, 제공자 문서, 새 변수를 위한 `.env.example`, 변경된 영어 문서에 대해 다시 생성한 한국어 미러.
- 변경이 건드린 인수 시나리오는 첨부된 증거와 함께 닫거나 여전히 보류 중이라고 명시적으로 나열.
- 자리표시자 노트, 건너뛴 테스트, 구현되지 않은 분기를 남기지 않음.
- 검증 뒤 `openspec archive`로 변경을 보관하고 주 명세를 동기화.

## 10. 다음 이터레이션 계획 (제안)

2026-11-23에 코딩 에이전트가 그날 저장소 소유자의 결정(#168)을 바탕으로 작성했습니다. **여기의 모든 임계값은 제안이며 팀이 확정해야 합니다.** 이것이 충족하려는 단계 기준은 [PRD 2절](../02_product_requirements.md#success-criteria-for-the-remaining-stages)에 있습니다. 각 항목은 하나 이상의 OpenSpec 변경이며 이 계획의 [작업 모델](#2-working-model)과 [완료 정의](#9-definition-of-done-for-each-change)를 따릅니다. 스토리는 [사용자 스토리](../user_experience/02_user_stories.md)의 것이며, 그 단계별 행은 [테스트 기준선](12_testing_baseline.md)에 있습니다. 아래의 "그 행"은 항목이 바꾸는 해당 스토리의 행을 뜻하며, 항목이 이를 결정에 맞게 갱신한 뒤 통과시킵니다.

항목을 확인하는 방법: **QA**는 행이 명시한 모든 인터페이스에서 배포 환경에 대해 손으로 실행하는 테스트 기준선 행; **eval**은 [스토리 경로 세트](13_story_path_evaluation.md)에 덧붙여 세 번 실행하는 새 케이스; **test**는 완료 정의가 이미 요구하는 자동화된 단위, 통합, 브라우저 테스트. 모든 항목은 또한 [Iteration 4 지표](13_story_path_evaluation.md#proposed-iteration-4-metrics-and-baselines)를 임계값 이상으로 유지합니다.

| 항목 | 기능 | 바뀌는 부분 | 스토리 | 확인 방법과 제안 임계값(팀이 확정) |
|---|---|---|---|---|
| #326 | 호스트 웹 | 호스트 웹에는 Thyme 채팅이 남지 않습니다: 요청 보기의 **Private messages** 채팅과 웹 설정 채팅이 제거되고, 연결된 메신저가 없는 호스트는 먼저 연결하도록 안내받습니다. **Request changes**, 규칙 카드, **Cancel meeting** / **Change meeting**은 남으며, 각각 메신저에서도 제공됩니다 | [H01](12_testing_baseline.md#h01-host-sign-up-and-onboarding), [H03](12_testing_baseline.md#h03-host-review-negotiation-and-decision), [M01](12_testing_baseline.md#m01-cancel-or-reschedule-a-booked-meeting) | Test: 호스트 웹 어디에도 Thyme 채팅이 없음; 연결되지 않은 호스트는 연결 화면에 도착함. QA: 웹이 유지하는 모든 컨트롤을 웹에서 한 번, iMessage와 Telegram에서 한 번 수행하고, 각각 수행한 뒤 요청 상태가 같음 |
| #327 | 호스트 메신저 결정 | 모든 시간이 주간 한도로 보류될 때의 알림; MCP에 있는 것처럼 메신저에서의 `waive_weekly_limit`와 `allow_host_trip`; 호스트가 게스트에게 질문하는 도구. 도착 알림은 없음: #122의 타이밍이 유지됨 | H03 | Test: 모든 시간이 보류될 때 `weekly_limit_hold` 호스트 알림이 큐에 들어감(알림 작업은 평가에서 실행되지 않음). Eval: 도구마다 한 케이스, 세 번 모두 통과; 잘못된 결정 도구 없음. QA: M-7을 포함한 H03 메시지 행 |
| #328 | 메신저와 MCP에서의 호스트 설정 | 캘린더 메모 검토가 두 번 실패한 뒤 건너뛰기; iMessage와 MCP에서 새 요청 일시 중지; MCP 변경 뒤 `nextStep`이 `confirm_setup`을 가리킴; 격주 시간, 주별 예외, 이번 주 미리보기 | [H01](12_testing_baseline.md#h01-host-sign-up-and-onboarding), [H02](12_testing_baseline.md#h02-host-booking-settings) | Eval: 제안 임계값에서의 호스트 설정 세트(#152), 각 부분마다 한 케이스. Test: 설정을 마친 호스트의 MCP 변경은 초안이 아니라 게시된 상태로 끝남 |
| #329 | 예약된 게스트 페이지 | `/booking/[bookingId]`가 예약 뒤에도 게스트의 대화를 유지 | M01, [G03](12_testing_baseline.md#g03-guest-status-follow-up-and-result) | Eval: 예약된 웹 페이지에서 말로 취소하고 변경을 시작. QA: M01 게스트 웹 행, 연결된 메신저가 없는 게스트 |
| #330 | 호스트 일정 | 대시보드 캘린더에 결정을 기다리는 받은 요청; iMessage와 MCP에서 답하는 일정 질문; 메신저의 일정 이미지. 주간 보고서는 폐기 | [H04](12_testing_baseline.md#h04-host-schedule-and-meeting-status) | Eval: 지어낸 이벤트 없이 Google Calendar와 예약된 미팅으로 답하는 일정 질문. QA: 세 인터페이스 모두의 H04 행 |
| #331 | 게스트 에이전트 변경 | 게스트의 MCP 에이전트를 위한 `change_agreement`, 웹의 **Change**처럼 합의된 요청을 다시 엶 | [G02](12_testing_baseline.md#g02-guest-change-or-withdrawal-before-booking) | Test: MCP 경로가 웹 경로와 같은 요청 상태에 도달함. QA: G02 MCP 행 |
| #332 | 게스트 이메일과 링크 | 반송 뒤 새 이메일 주소; 확인 이메일에 대한 답장이 Thyme의 대화에 도달; 채팅에서 요청하면 예약 링크 재전송 | G03 | Test: 확인 이메일에 대한 답장이 상대 참가자가 아니라 요청의 대화에 도착함. QA: 프로덕션의 G03 이메일 행 |
| #333 | 연결 | 웹과 메신저에서의 호스트 Google Calendar 연결 해제, 설정과 열린 요청에 어떤 일이 생기는지 명시; 게스트의 STOP이 메시지를 멈추고 다시 시작하는 방법을 제공 | [A01](12_testing_baseline.md#a01-account-and-external-connections) | Test: 게스트가 다시 시작하기 전까지 STOP 이후 어떤 메시지도 게스트에게 도달하지 않음; 연결이 해제된 호스트는 저장된 허가를 남기지 않음. QA: A01 행 |
| #334 | 호스트이자 게스트로서의 하나의 계정 | 링크 또는 `@handle`로 메신저에서 시작하는 요청; 계정에서 가져오는 신원과 캘린더; 맥락에 따라 라우팅되는 자유 텍스트; 같은 대화에서 해당 요청에 대한 게스트 알림; 따로 나열되는 받은 요청과 보낸 요청; 알고 있는 세부 사항을 묻지 않는 계정 MCP `create_request` | [R01](12_testing_baseline.md#r01-one-account-as-host-and-guest) | Eval: 라우팅 케이스, 각 메시지가 세 번 모두 그것이 다루는 역할에 도달함. QA: R01 메시지 및 MCP 행 |
| #48, #233 | 게스트 계정 | 가입한 게스트는 계정이 존재하는 동안 기록과 캘린더 허가를 유지하며 `/privacy`에 고지됨; 게스트(또는 운영자 CLI)가 계정을 삭제할 수 있음; 게스트와 호스트에 같은 규칙이 적용됨; 가입한 게스트는 열린, 예약된, 닫힌 요청의 하나의 목록을 얻음 | G03, A01, R01 | Test: 삭제는 열린 요청을 철회하고 호스트 알림과 함께 예약된 미팅을 취소함. QA: 요청 목록이 게스트의 요청과 일치함 |
| #53 | 호스트 선호 메모 | 설정, Settings, 메신저의 자유 텍스트 메모 필드로, 게스트 어시스턴트가 제안을 구성하는 데만 사용 | H02, [G01](12_testing_baseline.md#g01-guest-request-and-time-selection) | Eval: 메모는 제시되는 시간을 구성하지만 결코 인용되거나 드러나지 않음, 이를 요구하는 공격 케이스를 포함해 모든 실행에서 노출 0건 |
| #146 | 여러 후보 시간 | 게스트가 하나의 요청에서 소수의 시간(3개 제안)에 합의하고, 호스트가 하나를 고름 | G01, H03 | Test: 각 후보는 승인 시 다시 확인되고 고른 것만 예약됨. Eval: 합의까지의 턴 수가 하나의 시간일 때보다 높지 않음 |
| #147, #379, #374 | 캘린더 보기 | 시간이 표시된 제안 옆의 호스트의 주간 캘린더; 연결된 경우 게스트의 캘린더 위에 그려지는 주간 그리드로서의 게스트의 **Choose a time** | H03, G01 | QA: 휴대폰과 컴퓨터에서 표시된 시간이 제안과 일치함. 사용성 테스트(#172): 테스터가 도움 없이 시간을 고름 |
| #173 | 호스트 알림 | 호스트의 `booking_pending` 알림은 더 이상 보내지 않음; 다른 모든 알림은 즉시 감 | H03, M01 | Test: 호스트 `booking_pending`이 큐에 들어가지 않음; `booking_confirmed`와 `booking_failed`는 여전히 들어감 |
| #411 | 게스트 세부 사항 | 게스트가 명시적으로 말한 세부 사항은 한 줄 메모와 함께 즉시 적용됨; 검토 카드는 추론되었거나 충돌하는 값에만 남음 | G01 | Eval: 명시적, 추론된, 충돌하는 세부 사항 케이스; 합의까지의 턴 수가 임계값 이하이고, Iteration 4 시뮬레이션 실행보다 검토 카드가 적음 |
| #412, #383 | 메신저 연결 | 유효한 코드는 호스트 연결과 게스트 연결 모두에 대해 iMessage와 WhatsApp에서 즉시 연결됨; 웹 페이지는 새로고침 없이 **Linked**를 보여 주고 **Not my number — unlink**를 제공 | H01, G03, A01 | Test: 코드는 일회용이고, 만료되며, 웹 세션에 바인딩되고, 속도가 제한됨. QA: 브라우저로 돌아가지 않고 각 메신저에서 호스트와 게스트 연결 |
| #375 | Thyme 뒤의 모델 | 각 어시스턴트 뒤의 모델과 순위 모델을 설정할 수 있게 됨; 평가는 현재 Claude 모델을 포함한 적어도 세 모델에서 실행됨 | 모든 어시스턴트 스토리 | Eval: [Iteration 4 지표](13_story_path_evaluation.md#proposed-iteration-4-metrics-and-baselines)의 모델 비교 |
| #152, #153, #155, #151, #154 | 평가 | 호스트 설정 세트, 채점기 보정, 시뮬레이션된 게스트, 과잉 거부 대조군, 어시스턴트를 바꾸는 풀 리퀘스트의 회귀 평가 | 모든 어시스턴트 스토리 | [Iteration 4 지표](13_story_path_evaluation.md#proposed-iteration-4-metrics-and-baselines) |

팀은 작업이 시작되기 전에 임계값, 항목의 순서, 각 항목의 담당자를 확정하며, 다음 발표의 계획 슬라이드는 이 표를 사용합니다(#168).
