> 한국어 번역본 (검토용). 원본: documentations/technical_specification/03_provider_setup.md

# 공급자 설정과 환경 방향

상태: 환경 선정 완료, 공급자 및 런타임 인수 검증 보류

날짜: 2026-10-19

## 배포 origin

정식(canonical) origin은 **`https://findmeatime.com`**이며, **`https://release.findmeatime.com`**도 같은 배포를 독립적으로 제공합니다. 로컬 브라우저 개발은 **`http://localhost:3000`**에서 하는 것을 의도합니다. 제품의 진입 약속은 `https://findmeatime.com/SKILL.md`와 호스트별 스킬 링크로 유지합니다. Phase 2부터 두 origin 모두 `/SKILL.md`, `/{handle}/SKILL.md`, `/llms.txt`를 제공합니다([인수 기록](07_acceptance_record.md#phase-2--host-onboarding)). 호스트 문서가 안내하는 요청자 접수는 Phase 3에서 열리므로, 요청자가 아직 예약할 수 있다고 주장하지 마십시오. 콜백이나 비공개 링크를 만들 때 신뢰할 수 없는 요청 헤더를 절대 사용하지 않습니다.

호스팅 방향은 Vercel입니다. Cloudflare는 계속 `findmeatime.com`의 등록기관이자 권한 있는 DNS입니다. DNS를 변경하기 전에 실제 팀/프로젝트를 확인하고 현재의 도메인 점검(inspect) 출력을 사용하며, [도메인 지침](../../AGENTS.md#domain-and-dns)을 따릅니다. 도메인 소유만으로는 애플리케이션이 사용 가능함을 증명하지 못합니다.

**2026-10-19 배포.** Vercel 프로젝트 **`findmeatime-release`**가 `findmeatime.com`과 `release.findmeatime.com`을 모두 제공하며, 함수는 공유 데이터베이스 옆의 **`cle1`** 리전에서 실행됩니다. 사용자의 요청에 따라 루트 도메인은 [Phase 8 승격](06_implementation_plan.md#phase-8--operations-and-release)보다 앞서 지금 연결되었고, 이전 프로토타입 프로젝트에서 옮겨졌습니다. `dev.findmeatime.com`은 별도의 `findmeatime-dev` 프로젝트에 남아 있습니다. Production에서 `APP_ORIGIN`은 `https://findmeatime.com`, `APP_ALLOWED_ORIGINS`는 `https://release.findmeatime.com`입니다. Production과 Preview 변수는 따로 설정하며, Preview에는 `WORKER_SECRET`이 없고, 환경마다 고유한 `TOKEN_ENCRYPTION_KEY`와 `EVE_INTERNAL_SIGNING_KEY`를 둡니다. `DATABASE_URL`은 공유 프로젝트의 트랜잭션 풀러를 사용합니다. 두 이름의 Cloudflare `A` 레코드는 `vercel domains inspect`가 보고하는 주소를 DNS 전용으로 가리킵니다. 이전 프로토타입이 프로젝트에 남긴 변수는 사용되지 않으며 아직 제거해야 합니다. 실행한 검사는 [인수 기록](07_acceptance_record.md#production-deployment)에 있습니다.

## Supabase 프로젝트

Supabase 프로젝트 **`anelszynxtvxoxqvzgqt`**(**FindMeATime**, 리전 **`us-east-2`**)를 팀의 공유 프로젝트로 사용합니다. 사용 방식은 [환경과 협업](#environments-and-collaboration)을 참고하십시오. Supabase CLI 3.2.0으로 `supabase link --project-ref anelszynxtvxoxqvzgqt`를 실행해 각 클론을 연결하며, 연결 메타데이터는 Git에서 제외됩니다. 애플리케이션과 공급자 자격 증명은 이 프로젝트에 대해 검증되지 않았습니다.

**`mriseqztcwmezvtawnbo`**(**FindMeATime2**, `us-west-1`, PostgreSQL 17.11)는 같은 조직에 존재하며 향후 릴리스 프로젝트로 예약되어 있습니다. 현재는 관련 없는 내용이 들어 있어 사용하기 전에 비워야 하며, 개발용으로 연결하지 않습니다. 샌드박스가 아닙니다. Phase 1은 이 프로젝트를 예약된 채로 건드리지 않았으며, 마이그레이션, 설정 푸시, 배포 모두 하지 않았습니다. 2026-10-23의 읽기 전용 점검([`operations-and-release` 설계 12](../../openspec/changes/archive/2026-11-24-operations-and-release/design.md#12-environments))에서 1차 반복의 프로토타입이 아직 남아 있는 것을 확인했습니다. 테이블 103개와 라이브 행 84개가 있는 `fmat` 스키마, `20261011125843`까지의 마이그레이션 기록 143건, Auth 사용자 2명, Vault 비밀 5개, 매분 또는 10분마다 실행되는 `pg_cron` 작업 17개입니다. CLI의 쿼리가 임시 `cli_login_postgres` 역할을 만들었습니다. 프로젝트를 비우는 일은 사용자에게 맡깁니다.

스키마 기준선과 Phase 1 마이그레이션은 2026-10-19에, Phase 2 마이그레이션은 2026-10-20에 적용되었습니다([환경과 협업](#environments-and-collaboration) 참고). 그 전에는 이 프로젝트의 애플리케이션 스키마가 비어 있었습니다. `public`에는 애플리케이션 관계(relation), 함수, 타입이 없었고, 애플리케이션 마이그레이션 기록, 예약된 작업(scheduled job), 등록된 큐도 없습니다. Supabase가 관리하는 Auth, Storage, Realtime, Vault, 네트워크, cron, 큐 인프라는 남아 있으며, Auth 신원, Storage 객체, Vault 시크릿은 없습니다. 2026-10-19에 어느 브랜치에도 속하지 않던 실험 잔여물(애플리케이션 스키마 2개, 역할 2개, 마이그레이션 기록 5개, Vault 시크릿 2개, 테스트 신원 1개)을 제거한 뒤 검증했으며, 첫 마이그레이션 전에 다시 확인하십시오. PostgreSQL은 **17.6**으로 로컬의 메이저 버전과 일치합니다. 설치된 확장은 `pg_cron` 1.6.4, `pg_net` 0.20.4, `pgmq` 1.5.1, `pgcrypto` 1.3, `pg_stat_statements` 1.11, `supabase_vault` 0.3.1, `uuid-ossp` 1.1, `plpgsql` 1.0이며, 이는 전제 조건일 뿐 애플리케이션 큐, 워커, 권한이 존재한다는 증거가 아닙니다.

`postgres` 또는 `supabase_admin`이 `public`에 만든 객체는 현재 테이블/시퀀스 권한과 함수 실행 권한을 `anon`, `authenticated`, `service_role`에 상속합니다. 첫 스키마 배포 전에 네임스페이스와 기본 권한을 검토하고, 의도한 권한 부여(grant), 회수(revoke), RLS를 명시적으로 선언해야 합니다. Google 신원만으로는 호스트 계정, 캘린더 권한 부여, 채널 접근을 성립시키지 않으며, 이것들은 승인된 애플리케이션 작업을 통해서만 생성합니다.

로컬 `config.toml`은 PostgreSQL 메이저 17, pg-delta 활성화, 마이그레이션 활성화, 시드 비활성화, 선언형 `schema_paths` 없음 상태입니다. 그 `project_id`는 로컬 스택 식별자이지 호스팅 프로젝트 ref가 아닙니다. 스키마 기준선은 애플리케이션 객체를 비공개 `app` 스키마에 두고 `public`에서 `anon`과 `authenticated`의 기본 권한을 취소합니다. 역할 매트릭스와 그 pgTAP 테스트는 [`supabase/README.md`](../../supabase/README.md)에 설명되어 있습니다. 모든 스키마 변경에는 [pg-delta 워크플로](../../AGENTS.md#supabase-schema-changes)를 사용합니다. 원하는 스키마를 편집하고, 마이그레이션을 생성해 검토하고, 일회용 로컬 데이터베이스에서 체인을 검증하며, 검토된 드라이 런과 명시적인 환경 식별을 거친 뒤에만 호스팅 프로젝트에 푸시합니다.

## 환경과 협업

2026-10-19에 결정되었습니다. 팀은 **하나의 공유 환경과 개인 샌드박스**로 시작하며, 별도의 릴리스 환경은 아래의 트리거 조건에 따라 나중에 추가합니다. 브랜치 운영은 [GitHub Flow](../../AGENTS.md#git-workflow-and-pull-requests)를 따르며, `main`이 유일한 장기 브랜치입니다.

| 계층 | Supabase | 애플리케이션 런타임 | 변경 주체 |
|---|---|---|---|
| 개인 샌드박스 | 각 팀원이 개인 Supabase 조직에 만든 본인의 무료 프로젝트 | 팀원 컴퓨터의 `eve dev`와 `next dev`. eve는 대화 상태를 로컬 `.eve/.workflow-data` 디렉터리에 보관하며 Docker는 필요하지 않음 | 팀원이 자유롭게 |
| 공유 | **FindMeATime** `anelszynxtvxoxqvzgqt` | `findmeatime.com`과 `release.findmeatime.com`에서 제공되는 `findmeatime-release`의 Vercel **Production** 배포이며, `main`에 푸시될 때마다 [`Deploy production`](../../.github/workflows/deploy-production.yml) 워크플로가 배포함. Vercel 프로젝트에는 Git 연결이 없으므로 풀 리퀘스트는 자동 **Preview** 배포를 받지 않으며, `--prod` 없이 `vercel deploy`를 실행하면 직접 만들 수 있음 | `main`에 머지될 때 CI가 수행. 사람이 직접 변경하지 않음(아래에 기록된 예외들) |
| 릴리스 | 비운 뒤의 **FindMeATime2** `mriseqztcwmezvtawnbo` | 분리가 이루어진 뒤 `findmeatime.com`과 `release.findmeatime.com`을 서비스하는 `findmeatime-release`의 Vercel **Production**. 그러면 위의 공유 행은 스테이징으로서 `dev.findmeatime.com`의 `findmeatime-dev`로 옮겨집니다(D13) | GitHub 환경 승인 뒤의 `Deploy release Supabase` 워크플로; 병합된 `main` 리비전에서 저장소 소유자가 실행하는 `vercel deploy --prod`. 아직 사용하지 않음 |

스키마 변경은 한 방향으로 흐릅니다.

1. 팀원이 토픽 브랜치에서 `supabase/schemas/` 아래의 원하는 SQL을 편집합니다.
2. pg-delta로 마이그레이션을 생성하려면 섀도 데이터베이스를 위해 Docker가 필요합니다. Docker가 있는 팀원이 같은 풀 리퀘스트에서 마이그레이션을 생성하고 커밋하며, 생성에 전체 `supabase start` 스택은 필요하지 않습니다.
3. 팀원은 `supabase db push --remote`로 브랜치의 마이그레이션을 자신의 샌드박스에 적용하고, 브랜치를 전환하거나 이력이 어긋날 때 `supabase db reset --linked`로 샌드박스를 초기화합니다. 공유 픽스처는 `supabase/seed.sql`에 두어 초기화하면 복원되도록 합니다.
4. 검토와 머지가 끝나면 [`Deploy production`](../../.github/workflows/deploy-production.yml) 워크플로가 `main`에 푸시될 때마다 실행됩니다. 이 워크플로는 마이그레이션, 워커의 Vault 항목, 호스팅 구성을 공유 프로젝트에 푸시한 다음 Vercel Production을 배포합니다. 단계, 순서, 그리고 워크플로가 읽는 모든 시크릿과 변수는 아래의 [공유 환경에 배포하기](#deploying-to-the-shared-environment)에 있습니다. 이 푸시는 `supabase/config.toml`이 선언한 모든 설정을 적용하므로, 그 파일의 변경은 호스팅 프로젝트의 변경으로 검토하십시오. 사이트 URL과 리디렉션 허용 목록은 `SUPABASE_AUTH_SITE_URL`과 쉼표로 구분한 `SUPABASE_AUTH_ADDITIONAL_REDIRECT_URLS` 변수에서 옵니다. CI에서는 GitHub 저장소 변수이고, 로컬 `supabase start`에서는 루트 `.env`입니다. 삽입 트리거와 매분 실행되는 `pg_cron` 스윕은 `WORKER_SECRET`으로 `WORKER_URL`에 요청을 보내며, 모든 샌드박스처럼 Vault 항목 중 하나라도 없으면 아무것도 하지 않습니다. 릴리스 분리로 이 행이 `findmeatime-dev`로 옮겨지면(D13) `VERCEL_PROJECT_ID`와 워크플로가 확인하는 origin을 바꾸십시오.

**첫 푸시, 2026-10-19.** Phase 1 마이그레이션은 풀 리퀘스트가 머지되기 전에, 사용자의 명시적 요청에 따라 Supabase CLI로 한 번 수동으로 공유 프로젝트에 적용되었습니다. 이는 위의 CI 전용 규칙에 대한 예외이며, 프로덕션 배포에 스키마가 필요했기 때문입니다. 상태(애플리케이션 스키마 없음, 원격 마이그레이션 없음)를 읽은 뒤 `supabase db push --linked --dry-run`이 14개 마이그레이션을 나열했고 `supabase db push --linked`가 이를 적용했습니다. `supabase migration list --linked`는 14개 모두를 보여 주며, `supabase db diff --linked`는 애플리케이션 드리프트가 없음을 보여 줍니다(체인이 선언하지 않는, 플랫폼에 미리 설치된 `pgmq` 확장만 나타남). `supabase config push`는 사이트 URL `https://findmeatime.com`과 리디렉션 허용 목록 `https://findmeatime.com/auth/callback`, `https://release.findmeatime.com/auth/callback`, `http://localhost:3000/auth/callback`을 적용했고, 그 뒤 `supabase config diff`는 갱신 항목이 없다고 보고했습니다. Google 공급자는 변경하지 않았습니다. Vault 워커 URL은 Production `WORKER_SECRET`과 함께 `https://findmeatime.com/api/internal/jobs`이며, `app-jobs-sweep` cron 작업은 매분 성공합니다. 공유 데이터베이스 비밀번호는 2026-10-19에 Management API로 재설정되었고 Production과 Preview의 `DATABASE_URL`에만 보관됩니다. Phase 2 마이그레이션 두 개는 2026-10-20에 같은 방식으로, 이번에도 사용자의 승인을 받아 적용되었습니다. `Deploy shared Supabase` 워크플로의 저장소 시크릿과 변수가 그때는 설정되지 않았기 때문입니다.

**이후의 수동 푸시와 배포.** 같은 예외가 2026-10-22에 Phase 3와 Phase 4, 2026-10-23에 Phase 6에 적용되었고, 2026-10-30에는 마이그레이션 다섯 개를 수동으로 푸시하고 리비전 `7c317609`를 Production에 배포했습니다. 워크플로가 2026-10-29까지의 실행 11회 모두에서 `supabase link` 단계에서 실패했기 때문입니다([인수 기록](07_acceptance_record.md#shared-push-and-deploy-2026-10-30)). `gh secret list`는 저장소 시크릿이 2026-11-03과 2026-11-14에 마지막으로 갱신되었다고 보여 줍니다. 워크플로는 2026-11-03까지 `supabase link` 단계에서 실패하다가 그날 처음 성공했고, 2026-11-14부터는 `Deploy production`의 첫 번째 작업으로 실행됩니다. 다른 작업처럼 여전히 실패할 수 있으며(예: 2026-11-19과 2026-11-20의 푸시 10건), 현재 상태는 `gh run list --workflow deploy-production.yml`이 보여 줍니다. 2026-11-23에는 CI 러너가 밀려 있는 동안 저장소 소유자가 깨끗한 체크아웃에서 `vercel deploy --prod`로 `ae322b0e`를 배포했으며, 이는 소유자가 보고한 내용이고 배포 ID는 기록되어 있지 않습니다. 이것이 아래의 [수동 대체 절차](#deploying-to-the-shared-environment)입니다. 2026-11-23 PR #418(Supabase CLI 3.2.0) 이후 모든 실행은 마이그레이션 dry run에서 실패했는데, CLI 3이 이를 존재하지 않는 로컬 스택으로 향하게 했기 때문입니다. PR #432가 `--remote`를 붙인 뒤 실행 45245694180은 `20261123065058_guest_account_history.sql`과 `20261123112530_host_assistant_notes.sql`을 적용하고, `--yes`가 필요한 Vault 단계에서 실패했습니다. PR #433이 이를 붙였고, 실행 45246030576이 `07b251dc`를 끝까지 배포했습니다.

작업(jobs): 워커 경로는 Production 배포에서만 실행되고 프로덕션에서 만들어진 작업만 가져가므로, 작업 기반 처리는 이 경로를 통해 Preview 배포나 샌드박스에서 실행되지 않습니다. 샌드박스나 로컬 스택에서는 `npm run jobs:dev`가 같은 워커를 `DATABASE_URL`에 대해 실행하며 로컬에서 만들어진 작업만 가져갑니다. 이 명령은 공유 프로젝트와 릴리스 프로젝트의 ref를 거부합니다.

공유 프로젝트의 규칙은 다음과 같습니다. Studio나 SQL 편집기로 스키마를 변경하지 않으며, `supabase db diff --linked`는 커밋된 마이그레이션과 비교해 항상 비어 있어야 합니다. 릴리스 분리 전까지 데이터는 일회용이므로 팀 공지 후에 `supabase db reset --linked`를 실행해도 됩니다. [메시징 환경 계약](../../openspec/specs/messaging-environments/spec.md)이 요구하는 대로 애플리케이션 메시징은 프로덕션 배포 외에서는 거부되므로, Preview 배포는 이메일이나 iMessage를 보낼 수 없습니다.

설정: 공유 프로젝트의 URL과 키는 Git이 아니라 팀의 비밀번호 관리자를 통해 공유하며, `.env.example`에는 변수 이름만 나열합니다. Vercel 환경 변수는 Production과 Preview로 범위를 나눕니다. 로컬에서 로그인이 동작하도록 `http://localhost:3000/**`와 각 팀원의 샌드박스 콜백을 Auth 리디렉션 허용 목록과 Google OAuth 클라이언트에 등록합니다.

**승격 경로(D13, D14).** 릴리스 프로젝트를 비운 뒤에는 릴리스 마이그레이션이 수동 [`Deploy release Supabase`](../../.github/workflows/deploy-release.yml) 워크플로를 통해서만 릴리스 프로젝트에 반영됩니다. 사람이 `main`에서 이를 시작하고, GitHub 환경 `release`가 릴리스 프로젝트의 `SUPABASE_ACCESS_TOKEN`, `SUPABASE_DB_PASSWORD`, `WORKER_URL`, `WORKER_SECRET`, `GOOGLE_CLIENT_SECRET`과 대응하는 변수를 보관하며 검토자를 요구할 수 있고, 작업은 다른 ref와 프로토타입의 `fmat` 스키마가 아직 남아 있는 프로젝트를 거부한 뒤에야 사전 실행 결과를 출력하고 푸시합니다. `APP_ORIGIN`이 설정되어 있고 `https://findmeatime.com`도 `https://release.findmeatime.com`도 아닌 프로덕션 배포는 스테이징이며 이메일과 iMessage를 보내지 않으므로([`lib/server/messaging.ts`](../../lib/server/messaging.ts)의 `RELEASE_ORIGINS`), `dev.findmeatime.com`의 `findmeatime-dev`가 공유 프로젝트를 스테이징으로 제공할 수 있습니다. 이 배포에는 `APP_ORIGIN=https://dev.findmeatime.com`을 지정합니다.

다음 중 하나가 일어나기 **전에** 릴리스 환경을 분리합니다. 외부 호스트가 실제 Google 캘린더를 연결하는 경우, 팀 외부 사람들에게 실제 이메일이나 iMessage 전달을 활성화하는 경우, 스키마가 변경되어도 데이터를 유지해야 하는 경우입니다. 그 전까지는 보호할 것이 없으며 하나의 환경이 일관성을 유지하기에 더 간단합니다.


### 공유 환경에 배포하기

공유 테스트 환경은 공유 Supabase 프로젝트 `anelszynxtvxoxqvzgqt`와 `https://findmeatime.com`, `https://release.findmeatime.com`에서 제공되는 `findmeatime-release`의 Vercel **Production** 배포를 합친 것입니다. 브랜치는 `main`에 머지될 때만 여기에 도달합니다. [`Deploy production`](../../.github/workflows/deploy-production.yml) 워크플로가 `main`에 대한 **모든** 푸시를 배포하므로, 머지가 곧 배포입니다. 모든 브랜치에 이 단계를 따르십시오. 환경을 설정한 사람에게 따로 물어볼 필요는 없습니다. 작성자가 아닌 팀원이 이 단계를 처음부터 끝까지 따라 해 본 적은 아직 없습니다([#141](https://github.com/snuhcs-course/swpp-2026-project-team-01/issues/141)).

**일회성 접근 권한.** 정상 경로에는 저장소의 Actions 실행 기록을 읽을 수 있는 권한(`gh run list`)이면 충분합니다. 아래의 수동 대체 절차에는 `justdodos-projects` 팀에 접근할 수 있는 Vercel 로그인(`vercel whoami`, `vercel teams ls`)도 필요하며, 저장소 소유자에게 요청하십시오.

**1. 풀 리퀘스트를 열기 전에.**

- *마이그레이션.* [pg-delta 워크플로](../../AGENTS.md#supabase-schema-changes)로 생성하고 검토한 뒤, `supabase db push --remote`로 자신의 샌드박스에 적용합니다(위 스키마 흐름의 3단계). 브랜치의 마이그레이션을 공유 프로젝트에 푸시하지 마십시오. 마이그레이션 푸시와 Vercel 배포 사이의 몇 분 동안에는 **현재** 앱이 **새** 스키마 위에서 동작하므로, 마이그레이션은 이미 `main`에 있는 앱과 계속 호환되어야 합니다. 열, 테이블, 함수는 한 풀 리퀘스트에서 추가하고, 기존 앱이 읽는 것을 삭제하거나 이름을 바꾸는 일은 그것을 읽지 않게 된 앱이 배포된 뒤의 다른 풀 리퀘스트에서만 하십시오.
- *호스팅된 Auth 구성.* `supabase config push`는 머지 시 `supabase/config.toml`이 선언한 모든 설정을 공유 프로젝트에 적용하므로, 이 파일의 변경은 프로덕션 변경으로 취급하십시오.
- *환경 변수.* 웹 서비스와 에이전트 서비스는 [`vercel.ts`](../../vercel.ts)가 `withEve`로 구성한 하나의 Vercel 프로젝트의 두 서비스이며, 별도의 eve 배포는 없고 둘 다 프로젝트의 변수를 읽습니다. 새 이름마다 [`.env.example`](../../.env.example)에 추가한 다음, 저장소 소유자가 `findmeatime-release`의 Production에, Preview에도 필요하다면 Preview에도 설정하도록 요청합니다(`vercel env add <NAME> production`; `vercel env ls production`이 이름을 나열). 배포는 빌드 시점에 존재하는 값을 읽으므로, 변수는 머지 **전에** 설정하십시오. 그 뒤에 설정한 변수는 재배포가 필요합니다(3단계). 2026-11-14에 Telegram 웹훅은 변수를 설정한 뒤 재배포하기 전까지 `401`로 응답했습니다([인수 기록](07_acceptance_record.md#phase-10--host-telegram-channel)).
- *원한다면 Preview.* Vercel 프로젝트에는 Git 연결이 없으므로 풀 리퀘스트는 Preview를 받지 않습니다. 브랜치에서 `--prod` 없이 `vercel deploy`를 실행하면 직접 만들 수 있습니다. Preview는 Preview 변수를 사용하며, 그 `DATABASE_URL`은 공유 프로젝트를 가리키고, 이메일이나 iMessage를 보내지 않으며 작업 워커를 실행하지 않습니다. 마이그레이션이 아직 `main`에 없는 브랜치는 미리 보기하지 마십시오. 공유 스키마에 그 마이그레이션이 없습니다. 대신 샌드박스를 사용하십시오.

**2. 머지.** 검토와 검사를 통과하면 풀 리퀘스트를 `main`에 머지합니다. 그러면 `Deploy production`이 다음 순서로 실행되며, 실패한 단계는 그 뒤의 모든 단계를 멈춥니다.

1. **Supabase**, 재사용 가능한 [`Deploy shared Supabase`](../../.github/workflows/deploy-shared.yml) 워크플로: `supabase link`, `supabase db push --remote --dry-run`(보류 중인 마이그레이션), `supabase db push --remote --yes`, Vault에 워커 URL과 시크릿 기록(`supabase db query --remote --yes`), 그다음 `supabase config diff --remote`와 `supabase config push --remote --yes`. Supabase CLI 3은 `--remote`가 없으면 로컬 스택을 대상으로 삼고, CI에서는 `--yes` 없이 호스팅 프로젝트에 쓰기를 거부하므로 호스팅 단계마다 두 플래그를 모두 붙입니다.
2. **Vercel**, Supabase 작업이 성공한 뒤에만: `npm ci`, 이어서 깨끗한 체크아웃에서 `vercel deploy --prod`(Vercel이 원격으로 빌드하며 [`.vercelignore`](../../.vercelignore)가 env 파일을 제외), 그다음 `https://findmeatime.com/eve/v1/health`가 응답하는지 확인.

실행들은 하나의 동시성 그룹을 공유하며 진행 중인 실행을 취소하지 않지만, GitHub는 더 새로운 푸시가 뒤에 대기하면 대기 중인 실행을 취소합니다. 각 단계는 보류 중인 것이 없으면 아무 일도 하지 않으므로, 더 새로운 실행이 모든 마이그레이션과 함께 더 새로운 리비전을 배포합니다.

**3. 반영되었는지 확인.**

- `gh run list --workflow deploy-production.yml --limit 5`는 머지 커밋의 실행을 보여 주고, `gh run watch <run-id>`는 그 실행을 따라가며, `gh run view <run-id> --log-failed`는 실패 이유를 보여 줍니다.
- **Vercel** 작업의 요약은 커밋과 배포 URL을 명시합니다. **Supabase** 작업의 **Show pending migrations** 단계는 푸시된 항목을 나열하며, 이후 실행은 원격 데이터베이스가 최신이라고 보고합니다.
- `curl -fsS https://findmeatime.com/eve/v1/health`가 성공하고, 변경이 건드린 페이지가 두 origin 모두에서 응답합니다.
- 새 커밋 없이 재배포하려면, 예를 들어 변수를 바꾼 뒤에는 `main`에서 워크플로를 시작합니다: `gh workflow run deploy-production.yml --ref main`.
- 인수 증거를 만드는 배포는 리비전, 실행 또는 배포 ID, 명령, 결과와 함께 [인수 기록](07_acceptance_record.md)에 기록합니다.

**워크플로가 읽는 시크릿과 변수.** 이름만 적었으며, 값은 팀의 비밀번호 관리자에 있습니다. `gh secret list`와 `gh variable list`로 확인합니다.

| 이름 | 구분 | 사용처 | 값 |
|---|---|---|---|
| `SUPABASE_ACCESS_TOKEN` | 시크릿 | Supabase 작업 | 공유 프로젝트에 접근할 수 있는 Supabase 액세스 토큰 |
| `SUPABASE_DB_PASSWORD` | 시크릿 | Supabase 작업 | 공유 데이터베이스 비밀번호 |
| `WORKER_URL` | 시크릿 | Supabase 작업(Vault) | `https://findmeatime.com/api/internal/jobs`. 이 값이나 `WORKER_SECRET`이 비어 있으면 Vault는 변경되지 않음 |
| `WORKER_SECRET` | 시크릿 | Supabase 작업(Vault) | Vercel Production의 `WORKER_SECRET`, 영문자, 숫자, `_`, `-` 32자 이상 |
| `GOOGLE_CLIENT_SECRET` | 시크릿 | Supabase 작업(config push) | Google OAuth 클라이언트 시크릿([호스트 로그인 값](#host-sign-in-values)) |
| `GOOGLE_CLIENT_ID` | 변수 | Supabase 작업(config push) | Google OAuth 클라이언트 ID |
| `SUPABASE_AUTH_SITE_URL` | 변수 | Supabase 작업(config push) | `https://findmeatime.com` |
| `SUPABASE_AUTH_ADDITIONAL_REDIRECT_URLS` | 변수 | Supabase 작업(config push) | 쉼표로 구분한 콜백 허용 목록([호스트 로그인 값](#host-sign-in-values)) |
| `VERCEL_TOKEN` | 시크릿 | Vercel 작업 | `findmeatime-release`를 소유한 Vercel 계정의 토큰 |
| `VERCEL_ORG_ID`, `VERCEL_PROJECT_ID` | 변수 | Vercel 작업 | `vercel link` 뒤 `.vercel/project.json`에 있는 ID |

애플리케이션 자체의 런타임 변수(`DATABASE_URL`, `APP_ORIGIN`, `EVE_INTERNAL_SIGNING_KEY`와 `.env.example`의 나머지)는 GitHub가 아니라 Vercel 프로젝트에 있습니다.

**수동 대체 절차.** 이것은 수동 배포를 하지 않는다고 헤더에 적은 워크플로에 대한 예외이며, 사용할 때마다 저장소 소유자의 승인이 필요합니다. 위의 예외와 같이 사용할 때마다 기록하십시오. 워크플로가 이미 `main`에 있는 리비전을 배포하지 못할 때, 예를 들어 러너가 밀려 있을 때에만 사용합니다. 2026-11-23에 소유자는 CI 러너가 밀려 있는 동안 이 방식으로 `ae322b0e`를 배포했다고 보고했으며, 그 커밋에 대한 워크플로 실행은 취소됨으로 표시되어 있습니다.

1. 더 오래된 리비전에 대한 `Deploy production` 실행이 진행 중이거나 대기 중이 아닌지 확인합니다(`gh run list --workflow deploy-production.yml --status in_progress`, 그리고 `--status queued`로 같은 명령). 그런 실행이 있으면 취소(`gh run cancel <run-id>`)하거나 기다리십시오. 그렇지 않으면 그 실행이 내 배포 뒤에 끝나 프로덕션을 되돌릴 수 있습니다.
2. 공유 프로젝트에 해당 리비전의 마이그레이션이 이미 있는지 확인합니다. `supabase/` 트리가 같은 리비전에 대한 이전의 성공한 `Deploy production` 또는 `Deploy shared Supabase` 실행이 있어야 합니다. `gh workflow run deploy-shared.yml --ref main`을 시작하는 방법도 되지만, 같은 러너를 기다리므로 러너가 밀려 있을 때는 도움이 되지 않습니다. 앱을 스키마보다 앞서 배포하지 마십시오. `supabase db push --remote`로 마이그레이션을 수동 푸시하려면, 이전의 모든 예외가 그랬듯 소유자의 명시적 승인과 검토된 `--dry-run`이 필요합니다.
3. 작업 사본이 아니라 정확한 리비전의 깨끗한 체크아웃을 만듭니다. `git fetch origin`을 실행한 뒤 `git worktree add --detach ../fmat-deploy <revision>`을 실행하고, 그 안에서 `npm ci`를 실행합니다.
4. 프로젝트에 연결하거나(`npx vercel@65.7.0 link --scope justdodos-projects`, `findmeatime-release`를 선택) `VERCEL_ORG_ID`와 `VERCEL_PROJECT_ID`를 내보낸 다음, 워크플로가 고정한 CLI 버전인 `npx vercel@65.7.0 deploy --prod --yes`를 실행합니다.
5. `https://findmeatime.com/eve/v1/health`와 건드린 페이지를 확인하고, 워크트리를 제거(`git worktree remove ../fmat-deploy`)한 뒤, 배포를 인수 기록에 기록합니다. 다음 `main` 푸시부터는 다시 워크플로를 통해 배포됩니다.

## Google 신원과 캘린더

MVP는 Supabase Auth를 통한 Google 전용 호스트 로그인을 요구합니다. 호스트 로그인과 요청자의 **Continue with Google**은 각각 하나의 동의 화면에서 신원과 Calendar 스코프를 요청하지만, 신원 로그인, 호스트 자격, 호스트 캘린더 동의, 요청자 신원 미리 채우기, 요청자 캘린더 동의, 개인 에이전트 OAuth는 서로 분리된 인가 경계로 남습니다. Calendar 스코프와 오프라인 접근을 Supabase Auth를 통해 전달합니다. Google은 사용자가 스코프를 해제할 수 있게 하고 Supabase는 이를 전달하지 않으므로, 부여된 스코프는 Google의 토큰 정보 엔드포인트에서 읽습니다. Supabase는 공급자 리프레시 토큰을 로그인 시점에만 반환하고 공급자 토큰을 갱신하지 않으므로, 로그인 시점에 서버 측에 저장합니다. 호스트가 Calendar 스코프를 해제했거나 스코프를 읽을 수 없었더라도 그 토큰은 봉인된 채로 보관합니다. Google은 첫 동의에서만 리프레시 토큰을 반환하므로 로그인은 방문할 때마다 `prompt=consent`를 강제하지 않으며, 나중에 Calendar를 허용한 호스트도 저장된 토큰을 갖게 됩니다. 예외는 iMessage 대화를 연결하는 로그인(iMessage 시작, Thyme의 로그인 링크 또는 `return=imessage`)으로, 이 로그인은 `prompt=consent`와 `include_granted_scopes=true`를 보냅니다. 이전에 이 클라이언트를 승인한 Google 계정은 그렇지 않으면 리프레시 토큰 없이 로그인되어 iMessage에서 Calendar를 다시 요청받기 때문입니다([`imessage-onboarding-calendar-consent`](../../openspec/changes/imessage-onboarding-calendar-consent/proposal.md) D1, #407). 저장된 스코프는 Google이 보고한 Calendar 스코프만 기록하며, 이를 생략한 이후의 동의는 아무것도 취소하지 않습니다. 이메일/비밀번호, 이메일 OTP, 매직 링크 호스트 로그인은 활성화하지 않습니다.

### 호스트 로그인 값

2026-10-19에 [기반 변경](../../openspec/changes/archive/2026-11-24-application-foundation/design.md#12-authentication-details)이 기록했습니다.

- **OAuth 클라이언트.** Google Cloud 프로젝트 `findmeatime`의 웹 OAuth 클라이언트 하나가 모든 환경을 담당합니다. 그 ID와 시크릿은 `GOOGLE_CLIENT_ID`와 `GOOGLE_CLIENT_SECRET`입니다. 로컬 스택은 루트 `.env`를 쓰고, 공유 프로젝트는 `GOOGLE_CLIENT_ID` GitHub 변수와 `GOOGLE_CLIENT_SECRET` GitHub 시크릿을 쓰며, 배포 워크플로가 `supabase config push`로 이를 기록합니다.
- **스코프.** Supabase Auth는 `openid`, `email`, `profile`을 요청하고, 애플리케이션은 `access_type=offline`과 함께 `https://www.googleapis.com/auth/calendar.calendarlist.readonly`(캘린더 목록)와 `https://www.googleapis.com/auth/calendar.events`(선택한 캘린더의 이벤트 읽기와 예약 이벤트 생성)를 추가합니다. 각 스코프가 인가하는 API 메서드와 함께 [`lib/contracts/google-scopes.ts`](../../lib/contracts/google-scopes.ts)에 정의되어 있습니다. `calendar.events.freebusy`는 2026-11-02까지 요청했으나 아무것도 호출하지 않아 뺐습니다. free/busy만 있는 캘린더는 이벤트를 읽을 수 없으므로 제외됩니다. 요청자 흐름은 `calendar.calendarlist.readonly`와 `calendar.events.readonly`를 요청합니다([`lib/server/requester-calendar.ts`](../../lib/server/requester-calendar.ts)). Google Cloud 동의 화면은 정확히 이 스코프들만 선언하며 Gmail 스코프는 선언하지 않습니다.
- OAuth 클라이언트의 **승인된 리디렉션 URI**는 Supabase Auth 서버마다 하나씩입니다.

  | 환경 | 리디렉션 URI |
  |---|---|
  | 로컬 스택 | `http://127.0.0.1:54321/auth/v1/callback` |
  | 공유 `anelszynxtvxoxqvzgqt`(릴리스 origin) | `https://anelszynxtvxoxqvzgqt.supabase.co/auth/v1/callback` |

  각 팀원의 샌드박스는 자신의 `https://<ref>.supabase.co/auth/v1/callback`을 추가합니다.
- **Supabase 사이트 URL과 리디렉션 허용 목록.** Supabase Auth는 허용 목록에 있는 애플리케이션 콜백으로만 돌아갑니다. 공유 프로젝트는 정식 origin인 사이트 URL `https://findmeatime.com`과 허용 목록 `https://release.findmeatime.com/auth/callback`, `https://findmeatime.com/auth/callback`, `http://localhost:3000/auth/callback`을 사용하며, 이는 `SUPABASE_AUTH_SITE_URL`과 `SUPABASE_AUTH_ADDITIONAL_REDIRECT_URLS` GitHub 변수로 설정합니다. 로컬 스택은 루트 `.env`의 `http://localhost:3000`과 `http://localhost:3000/auth/callback`을 사용합니다. 샌드박스는 ref를 확인한 뒤 같은 두 변수를 `supabase config push --remote=<sandbox ref>`로 적용합니다.
- **애플리케이션 콜백.** `/auth/callback`은 항상 요청이 들어온 origin의 `/app`으로 돌아갑니다. 취소되었거나, 재사용되었거나, 다른 브라우저에서 돌아온 경우에는 세션을 만들지 않고 `/app?sign_in=failed`로 이동합니다.
- **둘 이상의 origin.** 하나의 배포가 `https://findmeatime.com`(`APP_ORIGIN`, 정식 origin)과 `https://release.findmeatime.com` 같은 다른 origin을 함께 제공할 수 있으며, 다른 origin은 `APP_ALLOWED_ORIGINS`에 쉼표로 구분해 나열합니다. 나열된 각 origin은 독립적으로 로그인하고, Google에서 돌아오고, 교차 사이트 Origin 검사를 통과하며, (https에서) Secure 쿠키를 받습니다. 그 페이지는 나열된 다른 origin으로 요청을 보낼 수 없습니다. URL이나 전달된(forwarded) 헤더에서 나열되지 않은 호스트로 향한 요청은 421로 거부되며 리디렉션되지 않습니다. 나열된 모든 origin의 `/auth/callback`을 `SUPABASE_AUTH_ADDITIONAL_REDIRECT_URLS`에 추가하십시오. 그렇지 않으면 Supabase Auth가 그 origin의 로그인을 사이트 URL로 보냅니다.
- **이메일 로그인.** `[auth.email] enabled = false`가 이메일 공급자를 비활성화하므로, 이메일/비밀번호, OTP, 매직 링크 요청은 `email_provider_disabled`로 실패하고 메일을 보내지 않습니다. 호스팅된 Cloudflare SMTP 설정은 `config.toml` 밖에 있으며 푸시로 바뀌지 않습니다.
- **런타임 Calendar 접근.** 2단계부터 웹 서비스와 에이전트 서비스도 `GOOGLE_CLIENT_ID`와 `GOOGLE_CLIENT_SECRET`(같은 클라이언트)을 읽어, 설정이 캘린더를 읽거나 분석이 실행될 때 호스트의 저장된 권한 부여를 갱신합니다. 두 값은 Vercel Production에 설정하고 Preview에서는 설정하지 않은 채로 두십시오. Preview에서는 Calendar 단계가 구성 사용 불가를 보고합니다. `GOOGLE_OAUTH_TOKEN_URL`과 `GOOGLE_CALENDAR_API_URL`은 테스트와 로컬 실행을 대역(stand-in)으로 향하게 하며 프로덕션 배포에서는 무시됩니다. Calendar 스코프를 거절한 호스트는 `/auth/sign-in?consent=calendar`로 다시 연결하며, 추가 리디렉션 URI는 필요 없습니다. 요청자의 **Continue with Google**은 기본적으로 같은 클라이언트를 사용합니다. 이 권한 부여는 삭제 전용입니다. 종료, 링크 만료, **Disconnect** 시 저장된 토큰을 삭제하고 Google의 철회 엔드포인트는 호출하지 않으므로, 클라이언트를 공유해도 호스트의 Calendar 권한 부여가 사라지지 않습니다. 따라서 호스트 클라이언트에는 리디렉션 URI `https://findmeatime.com/connections/google/callback`, `https://release.findmeatime.com/connections/google/callback`, `http://localhost:3000/connections/google/callback`과 동의 화면의 `calendar.events.readonly` 스코프도 필요합니다. `GOOGLE_REQUESTER_CLIENT_ID`와 `GOOGLE_REQUESTER_CLIENT_SECRET`은 선택 사항이며, 설정하면 웹 서비스와 작업 워커가 대신 그 클라이언트를 사용하고, 그 클라이언트에도 같은 리디렉션 URI가 필요합니다. `GOOGLE_REQUESTER_AUTH_URL`과 `GOOGLE_TOKEN_INFO_URL`은 테스트와 로컬 실행을 대역으로 향하게 하며 프로덕션 배포에서는 무시됩니다.
- **게시 상태.** 2026-11-29에 사용자가 보고한 대로 **In production**이며, 민감한 Calendar 스코프를 포함해 Google의 **검증을 받았습니다**. 어떤 Google 계정이든 미검증 앱 경고 없이 로그인할 수 있고, 미검증 앱의 사용자 100명 상한은 더 이상 적용되지 않습니다. 동의 화면의 스코프, 로고, 이름 또는 승인된 도메인을 바꾸면 앱이 다시 검증 대상이 될 수 있으므로, 그런 변경 뒤에는 Google Cloud 콘솔에서 검증 상태를 확인하십시오. 2026-11-29 이전에는 앱이 **Testing** 상태였으며(2026-10-20 보고), 이 상태에서는 리프레시 토큰이 7일 뒤 만료되고 등록된 테스트 사용자만 로그인할 수 있습니다.

점검에서는 OAuth 애플리케이션의 소유권/게시 상태와 민감한 Calendar 스코프에 대한 Google 앱 검증, 정확한 콜백 URL, 최소 권한, 호스트 대 요청 범위 상태, 취소/재생(replay)/잘못된 브라우저 거부, 리프레시, 연결 해제/재연결, 읽기 쉬운 실패 메시지를 기록해야 합니다. 호스트 캘린더 역할에는 실제 메타데이터/쓰기 권한이 필요합니다. 요청자 동의는 가용성 전용이며 호스트 자격이나 계정이 필요하지 않습니다. 암호화된 권한 부여(grant)는 서버 측에 보관하고, 어느 참여자의 비공개 이벤트도 상대방에게 드러내지 않습니다.

## Cloudflare Email Service

연락처 인증, 비공개 복구, 예약 확정 메시지에는 발신자 `no-reply@findmeatime.com`으로 Cloudflare를 사용합니다. 승인된 통제 수신자를 사용해 발신자/도메인 소유권, API 권한, 전달 결과, 공급자 재시도 한도를 검증합니다. API 수락과 받은편지함 전달은 별개입니다.

Cloudflare가 발송을 거부하거나 서버 오류로 응답하면 `app.email_deliveries.evidence`는 `reason`, `httpStatus`와 함께 Cloudflare가 밝힌 각 오류의 코드와 메시지(최대 5개, 주소는 가림)를 `providerErrors`로 보관합니다. 원인을 찾을 때는 읽기 전용 쿼리로 이를 읽습니다. 예를 들어 Cloudflare는 HTTP 400에 대해 `10001`(`invalid_request_schema`)과 `10202`(`email.invalid`)를 문서화합니다. 예약 확정 메일의 한국어 호스트 이름처럼 출력 가능한 ASCII 밖의 From 표시 이름은 RFC 2047 인코딩 단어(encoded-word)로 보냅니다. Cloudflare가 이런 이름을 그대로 담은 확정 메일을 모두 거부했기 때문입니다([`email-refusal-details`](../../openspec/changes/email-refusal-details/proposal.md), #415).

[이메일 전달 계약](../../openspec/specs/email-delivery/spec.md#requirement-separate-transactional-sending-from-conversations)이 요구하는 대로, 로그인과 무관한 해당 Supabase Auth 알림에는 Cloudflare 커스텀 SMTP를 사용합니다. 호스팅 Auth 인수 전에 선택된 프로젝트의 호스팅 SMTP 설정, 발신자/도메인, 해당 알림 라우팅을 검증하며, 현재 설정과 전달은 검증되지 않았습니다. 해당하는 프로덕션 Auth 알림은 대체 발신자 없이 Cloudflare SMTP를 통해 `no-reply@findmeatime.com`을 사용해야 합니다. 해당하는 경우 통제된 알림 증거를 기록하며, SMTP 설정만으로는 받은편지함 전달이 증명되지 않습니다. 이는 Google 전용 로그인을 유지하며, 이메일/비밀번호, 이메일 OTP, 매직 링크 로그인을 활성화하거나 비밀번호 재설정 로그인 여정을 추가하지 않습니다.

### 운영자의 호스트 제어

별도의 관리자 CLI가 명시적인 환경과 운영자 권한으로 호스트 계정을 정지하고 복원하며, 이메일은 보내지 않습니다. 정지는 운영자의 남용 방지 수단이며 공유 호스트 자격 가드를 통해 효력이 발생합니다. 일상적인 JSON/로그에는 비공개 호스트 데이터를 출력해서는 안 됩니다. 정지, 복원, 복구는 감사되며 서로 구분되는 상태입니다.

## AgentMail

요청자 대화용 인박스, 스레드, 답장에는 AgentMail을 사용합니다. 인박스 할당/소유권, 웹훅 인증, 정확한 수신자 세대(receiver generation), 인증된 발신자 증거, 요청/스레드 등록(enrollment), 중복이 제거된 수신(ingress), 내구성 있는 디스패치, 발신 부모 메시지(outgoing-parent) 기반 지속, 철회/종료 동작을 검증합니다. 브라우저에서 생성한 요청 등록과 함께 최초 이메일 접수도 필요하며, 앞의 것만 구축해서는 채널을 완성할 수 없습니다.

선택된 주소는 **`findmeatime@agentmail.to`**이고 표시 이름은 **Find Me a Time**입니다. 이 주소는 모든 호스트와 요청이 함께 쓰는 하나의 제품 인박스이며, 새 스레드는 제목의 `@handle`로 호스트를 지정하고 답장은 스레드 바인딩을 따릅니다([`requester-email-channel`](../../openspec/changes/archive/2026-11-24-requester-email-channel/proposal.md#decisions), D2). 현재 계정의 인박스 3개 한도 때문에 프로비저닝이 막혀 있으므로, 선택된 인박스를 만들고 애플리케이션 키 접근을 확인할 때까지 기존에 동작하는 설정을 유지합니다. 의도한 애플리케이션 리소스를 위해 `AGENTMAIL_API_KEY`, `AGENTMAIL_POD_ID`, `AGENTMAIL_INBOX_ID`를 설정합니다. 범위가 좁은 `inbox_read`, `message_read`, `message_send` 권한을 사용하고, 프로비저닝과 웹훅 관리는 운영자 자격 증명에 한정합니다. 인박스가 만들어지면 운영자는 `message.received`용 웹훅을 `{origin}/agentmail/webhooks/{receiverId}`(에이전트 서비스로 라우팅됨)에 만들고, 웹훅의 서명 시크릿을 에이전트 서비스의 `AGENTMAIL_WEBHOOK_SECRET`으로 저장하며, `npm run admin -- email-receiver register --inbox <inbox> --webhook <webhook ID> --operator <name> --project <ref>`로 수신기를 기록합니다. 이 명령은 시크릿의 지문(fingerprint)만 저장하고 해당 인박스의 이전 수신기를 비활성화합니다. 테스트와 로컬 실행은 `AGENTMAIL_API_URL`로 API를 스탠드인에 연결하며, 프로덕션은 이를 무시하고 로컬 실행은 루프백 스탠드인으로만 발송합니다.

커스텀 도메인은 유료 플랜에서 지원됩니다. `agents.findmeatime.com`처럼 별도로 등록한 서브도메인은 `hello@agents.findmeatime.com` 같은 주소를 호스팅하면서 루트 도메인의 메일 라우팅은 분리해 둘 수 있습니다. 이는 선택된 인박스가 아니라 선택 사항인 향후의 주소입니다. 전환하기 전에 AgentMail이 제공하는 정확한 DNS 레코드를 Cloudflare에 추가하고 도메인을 검증하며, Cloudflare의 트랜잭션 발송과 기존 메일 레코드는 보존합니다. [커스텀 도메인](https://docs.agentmail.to/custom-domains), [MX 공존](https://docs.agentmail.to/knowledge-base/mx-record-conflicts), [플랜 제공 여부](https://www.agentmail.to/pricing)를 참고하십시오.

재시도 전에 실제 멱등성/조정(reconciliation) 한도를 기록합니다. 공급자 수락, 서명된 수신(ingress) 픽스처, 실제 다중 턴 받은편지함 전달은 서로 별개의 인수 증거입니다. 호스트 비공개 이메일은 초기 릴리스 밖의 제안된 확장으로 유지합니다.

## Photon

Photon Spectrum이 iMessage 전송 수단입니다. 6단계 스파이크는 내구성 있는 수신, 확인 응답, 정확한 발신자 신원, 복구를 기준으로 eve의 네이티브 `photonIMessageChannel` 대신 애플리케이션 자체 어댑터를 선택했습니다 ([`host-imessage-channel` 설계 1](../../openspec/changes/archive/2026-11-24-host-imessage-channel/design.md#1-the-transport-spike-and-the-adapter), D1). 네이티브 채널은 프로세스 내 디스패치 이후에 웹훅에 응답하며 아무것도 저장하지 않고, iMessage 스레드마다 eve 세션 하나를 유지하며, 발신함이 없습니다. `{origin}/photon/webhook`의 수신기(에이전트 서비스로 라우팅)는 `X-Spectrum-Webhook-Id`를 `PHOTON_WEBHOOK_ID`와, `X-Spectrum-Signature`(`v0=`와 `PHOTON_WEBHOOK_SECRET` 아래 `v0:{X-Spectrum-Timestamp}:{raw body}`의 16진수 HMAC-SHA256, 300초 이내)를 검사하고, `200`으로 응답하기 전에 영수증을 저장합니다. 발신 메시지는 `PHOTON_PROJECT_ID`와 `PHOTON_PROJECT_SECRET`으로 Spectrum SDK(`@spectrum-ts/core`와 `@spectrum-ts/imessage` 12.14.0)를 사용하며, 테스트와 로컬 실행은 `PHOTON_API_URL`을 루프백 대역으로 지정합니다. 프로젝트 하나에 회선 하나입니다(D7). 그 번호는 `PHOTON_LINE_NUMBER`이며, `PHOTON_FALLBACK_DAILY_LIMIT`(기본값 20)가 대체 코드로 시작되는 회선당 하루(롤링) 신규 대화 수를 제한합니다. 발신자 식별자(D2)는 Photon의 `message.sender.id`로, E.164 번호 또는 Apple ID 이메일이며, 정확히 일치 비교하고 해시 및 봉인해서만 저장합니다. iMessage의 직접 대화(`space.type = "dm"`)만 인정됩니다. Photon은 프로젝트에서 활성화된 모든 플랫폼(WhatsApp Business 포함)의 이벤트를 하나의 웹훅으로 전달하며, 수신기는 `platform`이 iMessage가 아닌 이벤트를 확인 응답만 하고 무시합니다. 이 사실들은 Photon의 문서, SDK, eve에 포함된 어댑터에서 얻은 것이며, 회선 프로비저닝, 웹훅 등록, 실제 iPhone에서의 식별자 확인은 아직 열려 있는 운영자 단계입니다.

### 첫 메시지와 호스트 온보딩

Photon의 전달 가능성 안내에 따라 인바운드 우선이 기본값입니다. 인증된 활성 호스트가 **iMessage 연결(Connect iMessage)**을 누르면 일회용 연결 코드를 가져와 곧바로 회선 번호와 연결 메시지가 입력된 메시지 앱을 열고(iOS는 `sms:<number>&body=<text>`, Android는 `sms:<number>?body=<text>` 형식을 기대합니다. 데스크톱에서는 번호, 코드, **코드 복사(Copy)**, iOS 딥링크 QR 코드가 담긴 인라인 카드를 보여 주고 Mac에는 **이 Mac에서 메시지 열기(Open Messages on this Mac)**도 함께 보여 주며, 실제 iPhone에서 미리 채워진 입력과 QR 코드를 검증합니다), 호스트는 자신의 iMessage에서 그 코드를 보내며, 코드가 도착하면 발신자가 곧바로 연결됩니다([`link-on-code`](../../openspec/changes/link-on-code/proposal.md#decisions) D1). 따라서 서비스의 첫 메시지는 답장이며, 시작한 브라우저는 그다음에 마스킹된 발신자와 **내 번호가 아님 — 연결 해제(Not my number — unlink)**를 보여 줍니다. 서비스가 보내는 6자리 대체 코드는 제공하지 않습니다([`host-imessage-channel`](../../openspec/changes/archive/2026-11-24-host-imessage-channel/proposal.md#decisions) D16). 2026-10-20 스파이크에서 Photon의 공유 회선은 먼저 문자를 보낸 적 없는 번호로 가는 첫 메시지를 모두 거부했으므로(`Target not allowed for this project`), 서비스는 절대 먼저 문자를 보내지 않습니다. 랜딩의 iMessage 시작(`/?flow=imessage`, D15)은 로그인 전에 같은 코드를 받으며, 그 코드는 `fmat_imessage_start` 쿠키를 통해 브라우저가 소유합니다. 그에 대한 Thyme의 답장에는 토큰 키로 서명된 로그인 링크(`/imessage/continue`, D19)가 담기므로 추가 Photon 변수가 필요하지 않습니다. 랜딩의 시작은 그 브라우저에서의 Google 로그인 또는 Thyme의 로그인 링크에서만 바인딩되며(`link-on-code`의 D5), `/app`의 시작은 코드가 도착할 때 바인딩됩니다. 코드 없이 iMessage에서 먼저 시작한 소개는 브라우저 핸드오프로 이어지고 비공개 접근 권한은 주지 않습니다. 두 경로 모두에서 잘못된/만료된/재사용된 코드, 다른 번호에서 보낸 코드, 재전송 한도, 불확실한 전달, 도착 시점의 바인딩, **내 번호가 아님 — 연결 해제(Not my number — unlink)**를 테스트합니다. 코드는 웹 대화 기록과 모델 컨텍스트 밖에 두고(채널이 모델 턴 이전에 수신 연결 메시지를 소비합니다), 마스킹된 발신자와 상태만 표시합니다.

통제된 iPhone에서 요청 선택, 비공개 논의, 수정, 정확한 제안의 승인/거절을 검증합니다. 지원되지 않는 수신자와 그룹에는 비공개 상태를 보내서는 안 됩니다. 실제 디바이스/클라이언트 버전을 기록하며, 전송 성공만으로는 디바이스 수신이나 귀속을 증명할 수 없습니다.

### 공유 회선과 등록된 사용자

운영 프로젝트는 Photon의 Free 요금제이며, 이 요금제의 iMessage 회선은 공유 회선입니다. 공유 회선은 프로젝트에 등록된 사용자가 보낸 메시지만 전달하고, 등록된 사용자에게만 보냅니다([troubleshooting](https://photon.codes/docs/spectrum-ts/troubleshooting/imessage), 이슈 #94). 그래서 모든 iMessage 연결 시작은 먼저 상대의 번호를 묻고, 프로젝트 자격 증명으로 `POST https://spectrum.photon.codes/projects/{projectId}/users/`를 호출해 그 번호를 공유 사용자로 등록합니다. 코드는 Photon이 돌려준 `assignedPhoneNumber`로 보내도록 안내하며, 이 번호는 시도의 `imessage_links.line_number`에 보관됩니다([`imessage-number-registration`](../../openspec/changes/archive/2026-11-24-imessage-number-registration/proposal.md#decisions) D1, D2). `PHOTON_LINE_NUMBER`는 iMessage를 켜는 역할만 합니다. Free 요금제는 등록 사용자 10명, Pro는 100명까지이며([pricing](https://photon.codes/pricing)), 가득 찬 프로젝트는 새 번호를 거절합니다. 등록된 사용자는 `photon spectrum users ls --project <id>`로 확인합니다. 전용 회선(Business)에는 이런 목록이 없습니다.

2026-11-04부터 모든 WhatsApp 연결 시작(호스트의 연결 단계와 Connect WhatsApp 카드, `/?flow=whatsapp`, 게스트의 **Get updates in WhatsApp**)은 입력한 번호를 같은 방식으로 등록하므로([`guest-whatsapp-link`](../../openspec/changes/archive/2026-11-24-guest-whatsapp-link/proposal.md#decisions) D3), WhatsApp 시작도 프로젝트 사용자를 하나씩 소비합니다. 답에 담긴 `assignedPhoneNumber`는 iMessage 풀 번호이며 버립니다. WhatsApp 시도는 `line_number`를 보관하지 않고(검사로 강제), 코드는 `PHOTON_WHATSAPP_NUMBER`로 보내도록 안내합니다. Free 요금제에서 WhatsApp Business 발신자에 대해 Photon이 이 등록을 요구하는지, 받아들이는지, 무시하는지는 확인하지 못했습니다.

### 표시 이름, 연락처 카드, 프로필 동기화

Photon의 [전달 가능성 안내](https://photon.codes/docs/best-practices/imessage-deliverability.md)에 따라 연결 직후 환영 메시지 뒤에 보류해 연락처 카드를 한 번 공유하고, 다시 공유할 수 있도록 호스트 동작으로서 선택적인 **연락처에 추가(Add to contacts)**를 제공합니다. 각각은 Spectrum SDK를 통해 네이티브 연락처 카드 공유 하나를 대기열에 넣습니다([`host-imessage-channel` 설계 11과 18](../../openspec/changes/archive/2026-11-24-host-imessage-channel/design.md#18-read-marks-typing-tapbacks-and-the-contact-card-after-linking-d20d22)). 읽음 표시, 입력 중 말풍선, 감사 탭백은 같은 SDK를 통해 최선 노력 방식의 발신함 신호(`space.read`, `space.startTyping`, `message.react`)로 전달됩니다. 실제로 선택된 경로를 고정하고, 공급자의 수락/불확실성을 사실대로 보고합니다. 저장 여부는 수신자가 선택하며, 제품은 표시되는 이름을 약속하거나 연락처 카드로부터 신원/동의를 추론할 수 없습니다. 지원한다고 주장하기 전에 실제 계정 프로필과 실제 디바이스에서의 표시를 각각 독립적으로 검증합니다.

### SMS와 10DLC 캠페인

사용자는 2026-11-25에 Beta 대시보드에서 Photon의 10DLC SMS 캠페인 등록을 시작했으며, 사용 사례는 **Account notifications**와 **Customer support**이고 제출한 뒤에는 변경할 수 없습니다. 2026-11-26에 사용자가 SMS 채널을 다시 범위에 넣었으며([#489](https://github.com/snuhcs-course/swpp-2026-project-team-01/issues/489), [#90](https://github.com/snuhcs-course/swpp-2026-project-team-01/issues/90)의 결정을 뒤집음), 채널 자체는 별도의 OpenSpec 변경으로 도입되고 그때까지 SMS는 보내지 않습니다. [#488](https://github.com/snuhcs-course/swpp-2026-project-team-01/issues/488)은 통신사가 검토하는 공개 페이지를 Photon의 [opt-in form](https://photon.codes/docs/beta/messaging/sms/10dlc/opt-in-form.md), [privacy policy](https://photon.codes/docs/beta/messaging/sms/10dlc/privacy-policy.md), [rejection codes](https://photon.codes/docs/beta/messaging/sms/10dlc/rejection-codes.md) 페이지(2026-11-26에 확인)에 따라 준비했습니다.

- **수신 동의 양식(803, 806).** 모든 번호 입력란(`NumberForm`: `/app`의 연결 단계, 랜딩의 iMessage 및 WhatsApp 시작, Connect iMessage 또는 WhatsApp 카드, 게스트의 **Get updates**)은 기본적으로 해제되어 있고 필수가 아닌 별도의 SMS 동의 체크박스를 하나 제공하며, 캠페인의 동의 문구를 그대로 싣고 `/privacy-policy`와 `/terms-of-service`로 연결합니다. 캠페인의 **How people opt in and out** 항목에 쓰는 공개 수신 동의 경로는 랜딩의 **Onboard with iMessage**인 `https://findmeatime.com/?flow=imessage`이며, 로그인 전에 양식을 보여 줍니다. 동의 문구나 사용 사례가 바뀌면 캠페인, 양식, 두 정책 페이지를 함께 바꿉니다. 양식은 모든 서비스 화면과 마찬가지로 영어로만 제공되며(`localeOf`는 항상 영어를 반환), SMS 약관의 한국어 문구는 한국어 정책 페이지에 있습니다. 제출 버튼은 Photon의 예시 양식처럼 체크박스 뒤에 옵니다. 랜딩의 iMessage 및 WhatsApp 시작은 예전에 "By sending, you agree to get texts"라고 했으나 이제는 iMessage 메시지라고 표시하므로, SMS 동의는 체크박스가 유일합니다.
- **선택은 아직 저장되지 않습니다.** 양식은 선택을 제출 핸들러에 넘기지만 어떤 연결 경로도 이를 기록하지 않습니다. 연결 시도는 입력한 번호를 보관하지 않으므로([공유 회선과 등록된 사용자](#shared-lines-and-registered-users) 참고) 동의 행이 귀속될 번호가 없기 때문입니다. SMS 채널의 변경은 첫 문자 전에 번호, 동의, 동의 시각, 동의 문구의 버전을 저장해야 하고, `/privacy`가 안내하는 대로 그 전에 연결된 번호에는 다시 동의를 묻습니다. 여기에는 선택 없이 기억해 둔 번호를 다시 보내는 랜딩 시작의 재시도(`imessage-start.tsx`의 `postStart`)도 포함됩니다. Photon의 양식 페이지는 양식이 동의를 기록해야 한다고 하므로, 캠페인의 **How people opt in and out**에 SMS가 시작될 때 선택이 번호와 함께 기록된다고 적습니다.
- **개인정보 처리방침(805, 852).** `/privacy`(그리고 같은 고지를 제공하는 `/privacy-policy`)에는 **Text messages (SMS)** 섹션이 있어 문자가 시작되기 전까지 선택이 보관되지 않는다고 밝히며, "Mobile information will not be sold or shared with third parties for promotional or marketing purposes."(모바일 정보는 판촉 또는 마케팅 목적으로 제3자에게 판매되거나 공유되지 않습니다)라고 명시하고, SMS 수신 동의 정보와 동의 내역은 문자를 전달하는 공급자를 제외한 모든 다른 공유에서 제외합니다. Google Analytics 문구는 Analytics가 전화번호를 보지 못한다고 밝힙니다.
- **이용약관(806).** `/terms-of-service`에는 **Text messages (SMS)** 섹션이 있으며 발송 내용, 메시지 빈도, 메시지 및 데이터 요금, STOP으로 답장하여 수신 거부, HELP 또는 `support@findmeatime.com`으로 도움 요청, 통신사의 책임 면제 문구를 담습니다.
- **브랜드 웹사이트(804, 807).** 랜딩의 푸터에 사업자 이름, 운영 주체(SNU SWPP 2026 Team 01), `support@findmeatime.com`을 표시합니다.
- **키워드 답장.** `lib/server/imessage-commands.ts`는 이미 iMessage, WhatsApp, Telegram에서 `stop`과 `help`에 답합니다. SMS에서 Photon이 캠페인의 키워드 응답으로 STOP, HELP, START에 답하는지는 문서화되어 있지 않으므로, 문자 한 통에 답장이 두 번 가지 않도록 SMS 변경에서 확정합니다.

아직 남은 운영자 단계: 캠페인의 수신 동의 항목에 쓸 체크박스가 보이는 양식의 공개 스크린샷, 그리고 캠페인 재제출. 사용자의 승인 없이 에이전트 세션에서 Photon 프로젝트, 회선, 캠페인을 변경하지 않습니다.

### 참고 자료

iMessage 채널에 관한 Photon과 eve 문서입니다. 6단계는 Spectrum SDK, eve에 포함된 어댑터, Photon의 웹훅 문서를 기준으로 삼았으며 아래 처음 세 페이지는 읽지 않았습니다. 다섯 가지 모두를 기준으로 채널을 검토하는 일이 [issue #80](https://github.com/snuhcs-course/swpp-2026-project-team-01/issues/80)입니다.

- [Spectrum iMessage provider](https://photon.codes/docs/spectrum-ts/providers/imessage.md): 공급자의 메시지, 스페이스, 발신자 모델과 회선, 지원하는 콘텐츠.
- [Chat SDK integration](https://photon.codes/docs/integrations/chat-sdk): 애플리케이션 자체 어댑터의 대안인 Chat SDK 어댑터를 통한 Photon.
- [eve Photon channel](https://eve.dev/docs/channels/photon): eve의 네이티브 `photonIMessageChannel`로, [`host-imessage-channel` 설계 1](../../openspec/changes/archive/2026-11-24-host-imessage-channel/design.md#1-the-transport-spike-and-the-adapter)(D1)은 이를 채택하지 않았습니다.
- [Photon documentation index](https://photon.codes/docs/llms.txt)와 [Photon site index](https://photon.codes/llms.txt): [webhook events](https://photon.codes/docs/webhooks/events.md)와 [iMessage deliverability](https://photon.codes/docs/best-practices/imessage-deliverability)를 포함해 모든 문서 페이지를 기계가 읽을 수 있게 나열한 목록.

## Photon SMS

사용하지 않습니다. 2026-11-26에 [`sms-channel` 변경](../../openspec/changes/sms-channel/proposal.md)이, 아래 스파이크에서 Photon의 SMS가 미국 번호에만 닿고 그것도 10DLC 캠페인이 승인된 뒤에야 가능하다는 것이 확인된 후, SMS를 Android 게이트웨이 휴대폰(SMS Gate)으로 옮겼습니다. 캠페인 "Find Me a Time scheduling"은 2026-11-26에 제출되어 검토 중이며, 유지할지 철회할지는 사용자가 정합니다. 이어지는 내용은 Photon의 SMS를 확인한 그대로 기록한 것입니다. 이 SMS는 iMessage와 WhatsApp이 쓰는 Spectrum 호스트 `spectrum.photon.codes`가 아니라 Photon의 Beta(2.0) API(`https://api.photon.codes/v1`)에서 동작합니다. Beta 프로젝트는 `FineMeatime`(`pho_prj_01m6h26pn8fap8znkf4rc98v53`)이며 Beta 대시보드 `app.beta.photon.codes`에 있습니다. API의 OpenAPI 문서는 `https://api.photon.codes/openapi.json`입니다.

### 스파이크, 2026-11-26

`sms-channel`의 작업 1.3과 1.4를 프로젝트 API 키 `sms-spike`(30일, `project:read`, `project:write`, `messages:read`, `platforms:read`)로 실제 API에 대해 실행했습니다. 이 키는 Git이 무시하는 로컬 파일에 있으며 어떤 환경 변수에도 없습니다.

**번호.** 프로젝트는 이미 미국 지역 번호 하나, `+1 415-718-0442`(리소스 `pho_res_01m6h2cxvfe07r4n27r9bwzzgt`, 유형 `voip_line`, 기능 `sms`와 `pstn_voice`, 2026-11-03부터 활성)를 보유하고 있습니다. 번호를 새로 구매하지 않았습니다. Photon은 미국 번호만 판매합니다(`countryCode`는 상수 `US`).

**10DLC 상태.** `GET /v1/projects/{id}/platforms/sms/lines/{resourceId}/campaign`은 `campaign: null`, `eligibility: "blocked"`, `reasonCode: "SMS_CAMPAIGN_NOT_ASSIGNED"`로 응답합니다. 브랜드 "Find Me A Time"(Personal, 개인사업자)은 인증되었습니다. 이 스파이크 시점까지 제출된 캠페인은 없었습니다. 캠페인이 승인되면 `PUT …/sms/lines/{resourceId}/campaign`으로 회선에 할당합니다.

**발송.** 발송은 세 번의 호출로 이루어지며, 각 호출에 `Idempotency-Key` 헤더를 붙입니다.
1. `POST /v1/projects/{id}/users`에 `{ "platform": "sms", "handle": "<E.164>" }`를 보냅니다. 사용자를 생성하거나 조회합니다. 우리 번호에는 `details.resourceId`가 있는 `kind: "agent"`를 반환합니다. 사람에게는 `kind: "human"`과 함께 `details`에 통신사 조회 결과 `countryCode`, `nationalFormat`, `carrier`(`name`, `lineType`, `mobileCountryCode`, `mobileNetworkCode`)를 반환합니다.
2. `POST /v1/projects/{id}/spaces`에 `{ "platform": "sms", "participantIds": [agent, human] }`를 보냅니다. `direct` 스페이스를 반환하며, 같은 참가자로 반복 호출하면 같은 스페이스로 수렴합니다.
3. `POST /v1/projects/{id}/messages`에 `{ spaceId, senderId: <agent user>, content: { type: "text", format: "plain", text } }`를 보냅니다. `project:write`가 필요합니다.

프로젝트 API 키는 `project:write`를 갖고 있습니다. `messages:write` 권한은 없습니다.

**캠페인 전 결과.** 한국(`+82`) 휴대전화 번호로 보낸 메시지는 `409`와 문제 코드 `SMS_CAMPAIGN_NOT_ELIGIBLE`("The sender campaign is not eligible for these recipients")로 거절되었습니다. API는 이 규칙을 "campaign eligibility is required unless every recipient is in-network"라고 문서화하지만 "in-network"가 무엇인지는 정의하지 않습니다. Photon의 SMS 플랫폼은 스스로를 "Carrier text messaging to US mobile numbers"라고 설명합니다. 미국 캠페인이 승인되면 `+82`로 발송할 수 있게 되는지는 아직 열려 있으며, 승인 후 다시 시험합니다.

**캠페인 전 수신.** 사용자가 한국 휴대전화와 미국 휴대전화에서 이 번호로 문자를 보냈습니다. `platform=sms`, `resourceId`, `createdSince` 필터를 쓰든 쓰지 않든 어느 쪽도 `GET /v1/projects/{id}/messages`에 나타나지 않았습니다. 회선이 차단된 동안에는 수신 SMS가 프로젝트에 도달하지 않는 것으로 보이지만, 읽을 오류가 없으므로 이는 나타나지 않았다는 사실에서 추론한 것입니다.

**웹훅 이벤트.** `GET …/webhooks/event-types?apiVersion=2026-07-01`은 통화 및 외부 웹훅 이벤트 외에 `message.received`, `message.accepted`, `message.dispatched`, `message.delivered`, `message.failed`, `space.updated`, `space.typing.updated`, `platform.connection.status.changed`, `platform.sending.paused`, `platform.sending.resumed`를 나열합니다. 따라서 전달 결과는 이벤트로 도착합니다. `message.received` 스키마에는 다른 플랫폼과 같은 필드를 가진 SMS 변형이 있습니다.
- `id`, `platform: "sms"`, `status`;
- `sentBy`와 `receivedBy`: `id`, `handle`(E.164), `kind`, `details`를 가진 사용자;
- `space`: `id`, `kind`(`direct` 또는 그룹), `participantIds`;
- `content`, `timestamps`, `acceptance`, `failure`.

대상 엔드포인트는 Standard Webhooks로 서명됩니다.

**아직 열려 있는 항목, 캠페인이 승인되고 할당된 뒤 다시 시험:** 수신 도착과 그 이벤트, STOP/HELP/START 전달, `+82`로의 전달, 수신 거부한 수신자의 문제 코드, 메시지당 가격.

## WhatsApp Business

WhatsApp Business는 호스트 WhatsApp 채널의 전송 수단입니다. 2026-11-02에 [`host-whatsapp-channel` 변경](../../openspec/changes/archive/2026-11-24-host-whatsapp-channel/proposal.md#decisions)에서 제안되었고 2026-11-03에 루프백 대역(`PHOTON_API_URL`이 `/whatsapp/messages`에서 WhatsApp에 응답함)을 상대로 구현되었으며, 실제 WhatsApp 메시지는 아직 보내거나 받은 적이 없습니다. 사용자가 2026-11-02에 활성화한, iMessage와 같은 Photon 프로젝트(`findmeatime`)의 Photon Spectrum `whatsapp_business` 플랫폼을 통해 동작합니다. Photon은 WhatsApp 이벤트를 같은 서명이 붙은 같은 웹훅 `https://findmeatime.com/photon/webhook`으로 전달합니다. 수신기는 서명을 한 번 확인하고 플랫폼에 따라 라우팅합니다(D2). 이 변경 이전에는 iMessage 수신기가 이를 확인 응답하고 무시했으며(이슈 #62, PR #63), 지금도 그렇게 하고, WhatsApp 이벤트는 그 뒤에 WhatsApp 파서에 도달합니다. 발신 메시지는 기존 `PHOTON_PROJECT_ID`와 `PHOTON_PROJECT_SECRET`을 사용해 클라우드 모드의 `@spectrum-ts/whatsapp-business` 12.14.0으로 보내므로, Meta 자격 증명은 Photon이 보관합니다(D1). 발신자는 WhatsApp 연락처 ID, 즉 `+` 없이 숫자만 적은 국제 전화번호입니다(D3).

Photon의 문서와 공급자 패키지에서 확인한 사실이며, 아직 실제 이벤트에서는 확인하지 못했습니다:

- Photon은 WhatsApp Business용으로 Photon SMS 번호를 등록합니다. Photon의 iMessage 번호는 자격이 없으므로, WhatsApp 번호는 iMessage 회선이 아닙니다. Photon은 번호에 2단계 인증 PIN을 설정하며, Photon에서 번호 연결을 끊어도 번호는 Meta의 WhatsApp Business 계정에 남습니다.
- 자유 형식 메시지는 사용자의 마지막 메시지로부터 24시간 이내에만 수락됩니다. 그 창 밖에서는 Meta가 오류 131047로 이를 거부하며, 승인된 템플릿만 수락됩니다. 템플릿은 Meta의 WhatsApp Manager에서 만들고 승인받습니다.
- 공급자는 일대일 대화만 지원하며, 대화 ID는 연락처 ID입니다.

Photon의 Beta 문서 [WhatsApp](https://photon.codes/docs/beta/messaging/whatsapp.md)과 [WhatsApp Business](https://photon.codes/docs/beta/messaging/whatsapp-business.md)(2026-11-04에 확인)에는 다음 내용이 추가로 있습니다:

- **두 개의 별도 채널.** Photon의 `whatsapp` 채널은 개인 WhatsApp 계정용이며, 2026-10-22 기준 내부 테스트 중이고 출시되지 않았습니다. Photon은 프로덕션에서 이에 의존하지 말라고 합니다. 이 변경이 사용하는 것은 `whatsapp_business`입니다. 하나를 연결해도 다른 하나가 활성화되지는 않습니다.
- **iMessage 번호는 개인 WhatsApp용으로 예약되어 있습니다.** Photon iMessage 번호는 Photon이나 다른 공급자를 통해 WhatsApp Business에 등록할 수 없으며, 이 예약이 개인 WhatsApp의 조기 이용을 보장하지는 않습니다. 또한 Photon은 개인 WhatsApp 회선의 일회용 코드를 걸러냅니다.
- **Photon SMS 번호는 Photon에 묶여 있습니다.** Photon SMS 번호는 Photon을 통해서만, 프로젝트의 **WhatsApp Business** 페이지에서 **Use a Photon SMS number**로 WhatsApp Business에 등록할 수 있습니다. 새 WhatsApp Business 계정에는 Photon이 설정 패널에 Meta의 SMS 코드를 보여 주고, 이미 Photon에 연결된 계정에 번호를 추가하는 경우에는 Photon이 자동으로 인증하고 등록합니다. 이 코드는 SMS 기록, 기록 API, 수신 SMS 이벤트 어디에도 나타나지 않습니다. 비즈니스가 독자적으로 소유한 번호는 Photon으로 가져오거나 다른 공급자와 함께 쓸 수 있습니다.
- **연결 해제.** 대시보드에서 **Disconnect**를 누르거나 프로젝트를 삭제하면 Photon이 그 번호로 보내고 받는 것은 멈추지만, 번호는 WhatsApp Business 계정에 남으며 WhatsApp Manager에서 포트폴리오 관리자만 삭제할 수 있습니다. 다른 공급자는 Photon SMS 번호를 쓸 수 없으므로 해당 번호는 WhatsApp Manager에서 삭제해야 합니다. 다른 공급자나 WhatsApp Manager가 Photon의 2단계 인증 PIN을 요구할 수 있습니다. 그 경우 **Account tools** > **Phone numbers** > 해당 번호 > **Two-step verification**에서 2단계 인증을 끈 뒤, Meta가 포트폴리오 주소로 보내는 이메일을 따르십시오. 유료 메시지를 보낸 번호는 마지막 전송 후 30일이 지나야 삭제할 수 있습니다.

계정 상태: 2026-11-03 18:41 UTC에 Meta는 회선이 메시지를 하나도 보내기 전에 WhatsApp Business 계정 "ASTIA - Something Gr..."(`1070240012733983`)를 "허용 가능한 사용 약관 위반"을 이유로 비활성화했습니다. 비활성화된 계정은 메시지를 받거나, 답하거나, 대화를 시작할 수 없으며 번호도 추가할 수 없습니다. 2026-11-04에 `photon spectrum lines ls`는 이 회선(+1 711-454-9153, WABA `1666920005146243`)을 `BANNED`로 보고했고, 호스트가 연결 코드를 보냈을 때 웹훅에는 아무것도 도착하지 않았습니다. 포트폴리오 관리자는 WhatsApp Manager의 해당 번호 아래에서 Meta의 검토를 요청할 수 있습니다(보통 24시간). 계정이 복구될 때까지 프로덕션에서는 WhatsApp이 작동하지 않습니다. 같은 소유자의 새 비즈니스 포트폴리오, 계정, 번호로 이 차단을 우회하지 마십시오. 약관은 비즈니스가 이전에 정지된 적이 없을 것을 요구하며, Meta는 그런 계정들을 서로 연결해 봅니다. Photon이 자체 비즈니스 계정을 제공한다면 그 아래의 회선이 문의할 수 있는 유일한 대안입니다.

2026-11-04에 복구되어 켜짐: Meta의 검토로 계정 `1070240012733983`이 04:47 UTC에 복구되었습니다. 이 계정에는 사용자가 Photon에서 다시 연결한 **+1 555-701-1140**(표시 이름 **FindMeATime**, 전화번호 ID `1391507790715888`)이 있습니다. Photon이 이를 `CONNECTED`로 보고한 뒤 사용자의 요청에 따라:
- **+1 711-454-9153 회선을 `photon spectrum lines rm`으로 Photon 프로젝트에서 제거했습니다.** 이 회선도 다시 `CONNECTED`였지만 공급자는 Photon이 나열하는 첫 회선에서 보내므로, 프로젝트에는 회선을 하나만 둡니다.
- **프로덕션을 새 번호로 전환했습니다.** Vercel Production의 `PHOTON_WHATSAPP_NUMBER`를 `15557011140`으로 설정하고 프로덕션을 다시 배포했습니다.

세 템플릿은 다른 계정(`1666920005146243`) 아래에서 제출되었으므로, 24시간 창 밖으로 알림을 보내기 전에 `1070240012733983` 아래에서 다시 제출해야 합니다.

게스트도 WhatsApp을 연결할 수 있습니다([`guest-whatsapp-link`](../../openspec/changes/archive/2026-11-24-guest-whatsapp-link/proposal.md#decisions), 이슈 #117). 같은 번호, 웹훅, 창을 쓰며 창의 시작은 게스트 바인딩의 `last_inbound_at`입니다. 게스트용 템플릿은 등록하지 않습니다. 창 밖에서는 게스트의 WhatsApp 알림이나 답장이 `window_closed`로 보류되고 예약 이메일이 업데이트를 담습니다. 위의 템플릿 한도는 호스트 템플릿만 집계합니다.

운영자 단계이며, 구현하는 풀 리퀘스트가 반영될 때까지 모두 사용자에게 막혀 있습니다:

1. 번호를 소유한 비즈니스 포트폴리오의 WhatsApp Manager에서 [설계 8](../../openspec/changes/archive/2026-11-24-host-whatsapp-channel/design.md#8-templates)의 유틸리티 템플릿 세 개를 정확한 이름과 본문 그대로 `en_US`로 제출하고 승인을 기다립니다. 각 템플릿의 상태와 카테고리를 기록합니다. 마케팅으로 재분류되면 팀에 돌려보냅니다. 2026-11-04에 제출되어 검토 중이며, Meta가 반복된 변수를 거부하므로 각 본문은 `{{1}}`을 한 번만 사용합니다.
2. 표시 이름 "Find Me a Time"과 비즈니스 검증을 확인합니다. 2026-11-04에 이 번호는 "ASTIA - Something Great Inc" 포트폴리오에 표시 이름 **Astia**로 연결되어 있었으며, 템플릿을 제출하기 전에 이를 변경하거나 번호를 Find Me a Time 포트폴리오로 옮깁니다. 번호는 **+1 711-454-9153**이며, 메시징 한도는 **롤링 24시간당 고객 250명**(사용자, 2026-11-04)으로, 비즈니스 검증 전 Meta의 등급입니다. 이 한도는 비즈니스 발신 대화, 여기서는 템플릿 알림만 집계하므로, 하루 템플릿 50건이라는 기본값은 한도 안에 머뭅니다.
3. `PHOTON_WHATSAPP_NUMBER=17114549153`(카드와 `https://wa.me/17114549153`용 숫자)를, 그리고 기본값 50이 맞지 않으면 `PHOTON_WHATSAPP_TEMPLATE_DAILY_LIMIT`를 Vercel Production에만 설정합니다. 프리뷰와 스테이징은 메시징을 계속 거부합니다.
4. 통제된 Android 폰에서 번호로 메시지 하나를 보내 저장된 수신 기록의 채널이 `whatsapp`인지 확인합니다. 정확한 `platform` 철자와 발신자 형식을 변경과 여기에 기록합니다. 그다음 AC-29–AC-31을 실행합니다.

사용자의 승인 없이는 에이전트 세션에서 Photon 프로젝트의 플랫폼, 회선, 웹훅을 바꾸거나, 템플릿을 등록하거나, WhatsApp 메시지를 보내서는 안 됩니다.

2026-11-16부터 숨김([#221](https://github.com/snuhcs-course/swpp-2026-project-team-01/issues/221)): WhatsApp 연결이 데모나 테스트를 하기에 너무 불안정해서, 화면은 iMessage와 Telegram만 제공합니다. `WHATSAPP_OFFERED=1`이 아니면 웹 서비스는 `PHOTON_WHATSAPP_NUMBER`가 설정되어 있어도 모든 화면에 빈 WhatsApp 번호를 넘깁니다. 호스트의 카드와 연결 단계, 랜딩 시작(`/?flow=whatsapp`는 Telegram으로 시작), 게스트의 **Get updates in WhatsApp**, 에이전트의 채팅 링크는 WhatsApp을 설정되지 않은 것으로 다룹니다. 이미 연결된 바인딩은 계속 메시지를 받고 보냅니다. 브라우저 테스트는 `WHATSAPP_OFFERED=1`을 설정해 WhatsApp 화면을 계속 검증합니다. WhatsApp을 다시 제공하려면 Vercel Production에 `WHATSAPP_OFFERED=1`을 설정하고 다시 배포합니다.

### WhatsApp 답장 거절 진단

에이전트 턴 완료는 WhatsApp 전달 성공을 뜻하지 않는다. 수신 receipt에서 conversation input을 찾은 뒤 `app.imessage_outbox`의 `input_id`와 `imessage_send` 작업을 추적한다. 진단 snapshot의 `imessage_uncertain`에는 모든 채널의 실패가 포함된다. 권한이 있는 읽기 전용 DB 연결로 표본 행의 `channel`, `state`, `failure_category`를 확인한다. 작업이 완료되어도 outbox가 `failed`이면 거절 처리가 끝났다는 뜻이다.

알려진 사업자 계정 거절은 원본 오류 없이 숫자 코드만 한정된 category로 보존한다.

| 실패 category | Meta 코드 | 운영자 조치 |
| --- | --- | --- |
| `whatsapp_131031` | 131031 | 계정 제한과 Health Status를 확인하고 제한을 해결한다. |
| `whatsapp_131037` | 131037 | WhatsApp Manager에서 Meta 제공 555 번호의 표시 이름 승인을 확인한다. |
| `whatsapp_131042` | 131042 | WhatsApp Manager에서 결제와 계정 자격을 확인한다. |
| `whatsapp_131045` | 131045 | Photon / WhatsApp Manager에서 번호 등록 실패를 해결한다. |

분류와 조치는 [Meta 오류 문서](https://developers.facebook.com/documentation/business-messaging/whatsapp/support/error-codes)를 따른다. Photon의 `CONNECTED` / `VERIFIED` 상태만으로 다음 발송 허용을 입증할 수 없다. [개발자 직접 사례](https://www.reddit.com/r/WhatsappBusinessAPI/comments/1sn0qw6/131037_whatsapp_provided_number_needs_display/)에는 표시 이름이 보이는 555 번호가 처음에는 발송되다가 131037로 실패한 경험이 있다. 이는 조사 단서이며 이번 장애의 원인을 입증하지 않는다.

2026-11-16 운영에서는 input 완료 후 답장 두 건과 이미지 한 건이 거절되어 모두 `provider_rejected`로 저장되었다. 원래 숫자 코드를 보존하지 않아 과거 행으로는 제한을 구분할 수 없다. 이후 사업자 거절은 위 네 category를 보존한다. 과거의 `provider_rejected`만으로 Meta 코드를 추정하지 않는다.

사업자 거절은 최종 실패로 유지하며, 속도 제한은 재시도하고 응답 유실은 불확실 상태로 유지한다. 완료 작업을 초기화하거나 불확실한 메시지를 재발송하지 않는다. 공급자 제한을 해결한 뒤 새 수신 메시지와 답장을 처음부터 끝까지 검증한다. 코드만으로 이름 승인, 계정 복구, 결제 문제를 해결할 수 없다. 운영 전달 복구는 [#142](https://github.com/snuhcs-course/swpp-2026-project-team-01/issues/142)에서 추적한다.

## Telegram

Telegram은 2026-11-04에 [`host-telegram-channel` 변경](../../openspec/changes/archive/2026-11-24-host-telegram-channel/proposal.md#decisions)에서 제안된 호스트 Telegram 채널의 전송 수단입니다. 웹훅, 레코드, Bot API 전송(레인 A)은 구현되었고 연결과 채널의 동작(레인 B와 C)은 아직 구현되지 않았으므로, Telegram 업데이트는 저장된 뒤 무시됩니다. Photon이 아니라 Telegram Bot API를 직접 사용합니다(D1). Photon의 Telegram 공급자인 `@spectrum-ts/telegram` 12.14.0은 봇의 웹훅을 Photon의 릴레이에 등록하고 지속적인 WebSocket(`wss://fusor-ws.spectrum.photon.codes/v1/subscribe`)으로 애플리케이션에 업데이트를 전달하는데, Vercel Function은 이를 유지할 수 없습니다.

- **봇.** `@findmeatime_bot`, 사용자가 2026-11-04에 [@BotFather](https://t.me/BotFather)로 만들었습니다. 토큰이 봇의 유일한 자격 증명이며, @BotFather의 `/revoke`로 교체합니다.
- **변수.** 메시징 게이트 아래 Vercel Production에만 `TELEGRAM_BOT_TOKEN`, `TELEGRAM_BOT_USERNAME`(`findmeatime_bot`), `TELEGRAM_WEBHOOK_SECRET`(무작위 URL 안전 문자 32자 이상)을 둡니다. 테스트는 `TELEGRAM_API_URL`을 루프백 대역으로 지정합니다. 사용자는 로컬 실행을 위해 토큰과 사용자 이름을 메인 체크아웃의 `.env`에 보관합니다.
- **웹훅.** `https://findmeatime.com/telegram/webhook`, `npm run telegram:webhook`이 `setWebhook`(`secret_token`, `allowed_updates`는 `message`, `callback_query`, `my_chat_member`, `max_connections` 10)과 `setMyCommands`로 등록한 뒤 `getWebhookInfo`로 확인하며, 토큰은 출력하지 않습니다. 이 스크립트는 `TELEGRAM_BOT_TOKEN`과 `TELEGRAM_WEBHOOK_SECRET`을 환경 또는 루트 env 파일에서 읽습니다. 시크릿이 없으면 URL-safe 문자 48자를 생성해 출력하지 않고 체크아웃의 `.env`에 덧붙인 뒤 멈추므로, 웹훅을 등록하기 전에 같은 값을 Vercel Production에 설정하고 배포할 수 있습니다. 또한 `https://findmeatime.com` 이외의 출처와 루프백 대역이 아닌 `TELEGRAM_API_URL`을 거부합니다. Telegram은 `X-Telegram-Bot-Api-Secret-Token`으로 시크릿을 보내며 그 밖에는 아무것도 서명하지 않습니다. 응답하지 않은 업데이트는 최대 24시간 동안 다시 보냅니다.
- **한도.** 한 대화에는 초당 약 1건, 전체적으로는 초당 30건; 메시지당 4,096자; `callback_data`는 64바이트; 메시지는 48시간 동안 편집할 수 있습니다. 봇은 사용자가 시작한 뒤에만 사용자에게 메시지를 보낼 수 있고, 사용자가 차단하면 `403`을 받습니다.
- **프라이버시.** 봇 대화는 종단 간 암호화되지 않으며 Telegram의 서버에 남습니다. 카드와 개인정보 처리방침이 이를 안내합니다.

사용자의 승인 없이는 에이전트 세션에서 봇의 토큰을 설정하거나, 웹훅을 등록하거나, Telegram 메시지를 보내서는 안 됩니다.

## KakaoTalk 릴레이

KakaoTalk은 [`host-kakaotalk-channel` 변경](../../openspec/changes/host-kakaotalk-channel/proposal.md#decisions)에서 제안된 호스트 KakaoTalk 채널의 전송 수단입니다. 해당 풀 리퀘스트 #501은 2026-11-26에 머지되었고 프로덕션에는 이 채널이 설정되어 있으며, 결정 사항에 대한 팀원 리뷰는 아직 남아 있습니다. KakaoTalk은 개인 계정용 API가 없으므로, 팀이 보유한 Android 폰이 [`apps/kakaotalk-relay/`](../../apps/kakaotalk-relay/README.md)의 릴레이 앱을 실행합니다. 릴레이는 KakaoTalk 알림을 읽어 각 1:1 메시지를 에이전트 서비스로 전달하고, 서비스에서 보낼 메시지를 가져옵니다(D1).

- **계정과 폰.** 제품용 KakaoTalk 계정 하나를 Android 폰 한 대에 로그인해 둡니다(KakaoTalk은 계정당 폰 한 대만 허용합니다). 폰은 알림 접근과 릴레이의 접근성 서비스를 켜 두고, 릴레이와 KakaoTalk의 배터리 최적화를 끄며, 다른 계정을 두지 않고, 알림 기록을 끕니다. 폰의 소유자는 열린 질문 Q2입니다.
- **변수.** Vercel Production에만, 메시징 게이트 아래에 둡니다.
  - `KAKAOTALK_ACCOUNT_ID`: 계정의 KakaoTalk ID로, 카드에 표시됩니다.
  - `KAKAOTALK_RELAY_INBOUND_SECRET`: 릴레이의 웹훅 이벤트에 서명합니다.
  - `KAKAOTALK_RELAY_OUTBOX_SECRET`: 클레임, 결과, 하트비트에 서명합니다.
  - 교체 중에는 이 두 값에 `_PREVIOUS` 접미사를 붙인 변수를 함께 둡니다.

  각 시크릿은 32자 이상의 무작위 URL 안전 문자열입니다. 이 중 하나라도 설정되지 않으면 KakaoTalk은 제공되지 않으며 모든 릴레이 경로가 요청을 거부합니다. 테스트는 로컬 루프백 릴레이 대역을 사용합니다.
- **경로.** `https://findmeatime.com`의 `POST /kakaotalk/webhook`, `POST /kakaotalk/outbox/claim`, `POST /kakaotalk/outbox/<id>/result`, `POST /kakaotalk/heartbeat`. 각 요청은 메서드, 경로, 타임스탬프, 일회용 nonce, 본문에 대해 서명됩니다(D2). 형식과 테스트 벡터는 [`PROTOCOL.md`](../../apps/kakaotalk-relay/PROTOCOL.md)에 있습니다.
- **교체.** 현재 값을 `…_PREVIOUS`로 옮기고 새 값을 설정한 뒤 배포하고 릴레이를 갱신합니다. 그다음 `…_PREVIOUS`를 제거하고 다시 배포합니다.
- **폰 분실.** 두 시크릿을 모두 제거하고 배포해 모든 릴레이 경로가 요청을 거부하게 합니다. 다른 기기에서 KakaoTalk 계정을 로그아웃시킨 다음, 교체한 폰에 새 시크릿을 설정합니다.
- **상태 확인.** 릴레이는 1분마다 하트비트를 보냅니다. 릴레이가 5분간 내려가 있으면 운영 알림을 남기고, 1시간이 지나면 다시 남깁니다(D7).
- **Mac 릴레이.** 제안된 [`host-kakaotalk-mac-relay` 변경](../../openspec/changes/host-kakaotalk-mac-relay/proposal.md#decisions)은 Mac mini의 KakaoTalk for Mac을 같은 경로와 시크릿 뒤의 주 릴레이로 삼고, 폰은 대기 릴레이로 둡니다. 데몬과 헬퍼는 [`apps/kakaotalk-mac-relay/`](../../apps/kakaotalk-mac-relay/README.md)에 있으며, 여기에 Mac의 설정이 나와 있습니다. KakaoTalk for Mac에 로그인한 제품 계정, 패치된 `kakaocli`, 해당 사용자만 읽을 수 있는 파일에 둔 파생 데이터베이스 키, 잠기지 않는 화면, 헬퍼에 대한 접근성 및 전체 디스크 접근 권한입니다.
  - **프로덕션(2026-11-29).** Mac 릴레이가 `findmeatime.com`의 활성 릴레이입니다. 팀의 Mac mini에서 LaunchAgent `com.findmeatime.kakaotalk-mac-relay`로 `~/Library/Application Support/FindMeATime/kakaotalk-mac-relay/`에서 실행되며, 로그는 `~/Library/Logs/kakaotalk-mac-relay.log`에 남깁니다. launchd는 릴레이가 멈추면 다시 시작하고, 해당 사용자가 로그인하면 시작합니다. FileVault가 켜져 있어 mini에는 자동 로그인이 없으므로, 재부팅 뒤에는 해당 사용자가 mini에 로그인할 때까지 릴레이가 멈춰 있습니다. 릴레이는 서비스가 `200`으로 응답하지 않을 때만 하트비트를 로그에 남깁니다. 마지막 `relay started` 이후 그런 줄이 없다면 서비스가 릴레이의 시크릿을 받아들이고 이 릴레이를 활성 릴레이로 지정하고 있다는 뜻입니다.
  - `KAKAOTALK_ACTIVE_RELAY`: `mac` 또는 `android`(기본값)입니다. 서비스는 다른 릴레이의 이벤트, 클레임, 하트비트를 `409`로 거부하므로 계정에 대해 한 릴레이만 동작합니다. 전환하려면 이전 릴레이를 멈추고, 변수를 설정해 배포한 다음, 새 릴레이를 시작합니다. 클레임은 새 릴레이의 첫 하트비트 뒤에 재개됩니다.
  - Mac 릴레이가 보낸 뒤 다른 대화방에서 찾은 메시지는 `relay_wrong_room`으로 기록되고 운영자 스냅샷에는 `kakaotalk_wrong_room`으로 표시됩니다.
- **그룹 채팅.** 제안된 [`kakaotalk-group-conversations` 변경](../../openspec/changes/kakaotalk-group-conversations/proposal.md#decisions)은 Mac 릴레이가 그룹의 모든 구성원의 텍스트를 보내게 합니다. 어시스턴트는 자신을 부르는 메시지에 그룹 안에서 답하며, 이때 어떤 호스트도 소유하지 않은 대화에서 답합니다. 방 미팅이 켜져 있으면 그 대화의 도구는 [`group-chat-scheduling`](../../openspec/changes/group-chat-scheduling/design.md#7-the-group-conversation)의 방 미팅 도구 세 가지뿐이며(호출한 사람을 위한 미팅 시작, 방 투영 읽기, 링크 게시), 방의 고정 명령(`<n>번으로 확정`, `타임래빗 마감`, `타임래빗 취소`, `타임래빗 맞아`, `타임래빗 그만`, `/kickout`)은 대화보다 먼저 처리됩니다.
  - `KAKAOTALK_ROOM_MEETINGS`: `1`이면 방 미팅이 켜지고, 설정하지 않거나 다른 값이면 꺼진 채로 두며 이것이 기본값입니다. 꺼져 있으면 그룹 메시지는 `group-chat-scheduling` 이전과 똑같이 처리됩니다. 방 명령이 없고, 도구가 없으며, 호출의 사실을 보관하지 않고 방 줄도 없으며, 대화는 미팅을 요청하는 호출에 findmeatime.com이나 계정과의 1:1 채팅에서 누군가 설정해 줄 수 있다고 답합니다. 웹 서비스와 에이전트 모두에 설정하되, Mac 릴레이가 각 방의 멤버 수와 오픈채팅 여부를 보낸 뒤에만(아래) 설정합니다. 켜면 자체 제목이 없는 그룹의 호출에도 답하고, 그 그룹의 답장과 방 줄을 Mac 릴레이의 방 확인에 넘기며, 방 확인은 답하는 메시지가 보이는 채팅 창에서만 동작합니다([도우미가 읽는 것](../../apps/kakaotalk-mac-relay/README.md#the-room-check-on-the-mac-mini)). 도우미에는 영어로 설정된 KakaoTalk이 필요합니다.
  - `KAKAOTALK_GROUP_NAMES`: 앞에 `@`가 있든 없든 어시스턴트를 부르는 이름을 쉼표로 구분한 목록입니다. 기본값은 `TimeRabbit,타임래빗`이며, 계정의 KakaoTalk 이름입니다.
  - `KAKAOTALK_GROUP_DAILY_REPLIES`와 `KAKAOTALK_GROUPS_DAILY_REPLIES`: 24시간 동안 그룹별, 그리고 전체 그룹에 걸쳐 답하는 호출 수이며 기본값은 30과 300입니다.
  - 릴레이의 `config.json`에 `"groupMessages": false`를 넣으면 그룹 텍스트를 Mac 안에만 둡니다.
  - 멤버십 이벤트는 릴레이의 `config.json`에서 `"groupEvents": false`로 설정하지 않는 한 켜져 있으며, 각 그룹 메시지는 방의 멤버 수와 오픈채팅 여부도 함께 알립니다. 서비스는 이 둘을 그룹의 행에 보관합니다([`group-chat-scheduling`](../../openspec/changes/group-chat-scheduling/design.md#2-recognizing-the-organizer-and-the-host) 작업 2.3). Mac mini의 릴레이는 해당 변경이 포함된 체크아웃에서 다시 배포하기 전까지 둘 다 보내지 않으므로, 그때까지는 어떤 방도 멤버 수가 알려져 있지 않고, 어떤 방도 미팅을 시작하거나 방 명령을 받을 수 없습니다. 오픈채팅 여부가 알려지지 않은 방은 오픈채팅으로 취급합니다(작업 3.1). 미팅을 시작하려면 웹 서비스뿐 아니라 에이전트에도 `KAKAOTALK_ACTIVE_RELAY=mac`이 필요하며, 호출 메시지를 랭킹 모델(`FMAT_RANKING_MODEL`)로 다시 읽고 그 비용은 그룹에 청구됩니다.
- **약관.** Kakao의 약관은 Kakao가 허용하지 않은 방식으로 서비스를 이용하는 프로그램을 금지하며, 계정이 정지될 수 있습니다(Q1). 호스트는 `/app`과 이메일을 계속 사용할 수 있습니다.

에이전트 세션에서는 사용자의 승인 없이 제품의 KakaoTalk 계정에 로그인하거나, 릴레이 시크릿을 설정하거나, KakaoTalk 메시지를 보내지 마십시오.

## PostHog

웹 앱, 에이전트, 메시징 채널의 제품 분석으로, [`web-analytics` 변경](../../openspec/changes/web-analytics/proposal.md)(#469, #341의 Google Analytics 태그를 대체합니다)에서 다룹니다. 브라우저에서는 `posthog-js`, 서버에서는 `posthog-node`를 통해 PostHog Cloud를 사용합니다(D1, D7).

- **프로젝트.** `https://findmeatime.com`을 위한 PostHog 프로젝트 하나이며, 팀이 EU 클라우드를 택하지 않는 한 US 클라우드에 두며(EU 클라우드를 택하면 미국이라고 적힌 개인정보 처리방침을 같은 배포에서 함께 수정합니다) 팀의 조직이 소유합니다. 팀원은 멤버로 초대하고, 관리자 권한은 저장소 소유자가 보유합니다. 결제 한도를 설정하십시오(무료 등급은 월 이벤트 100만 건과 녹화 5,000건을 포함합니다). 프로젝트는 팀 조직의 `Find Me a Time`(ID 776248, US 클라우드)이며, 이 조직에는 등록된 카드가 있으므로 앱이 쓰는 제품마다 월 $10의 결제 한도를 둡니다. 대상은 Product analytics, Session replay, Error tracking입니다. 한도에 도달하면 PostHog는 그 달의 남은 기간 동안 해당 제품의 수집을 중단하고 그 데이터는 사라지며, 조직 소유자에게는 80%와 100%에 이메일이 갑니다.
- **프로젝트 설정.** 세션 리플레이는 켜 두고 **Privacy and masking**은 모든 입력과 텍스트를 가리도록 설정합니다(앱도 스스로 가립니다, D6). 히트맵, 웹 바이탈, 예외 자동 수집을 켭니다. 설문은 꺼 둡니다. **Data retention**에서는 [개인정보 처리방침](../../apps/web/app/privacy/page.tsx)이 안내하는 기본값(이벤트 최대 1년, 녹화 30일)을 유지하고, 이 값이 바뀌면 처리방침도 함께 수정합니다.
- **변수.** `POSTHOG_PROJECT_KEY`(`phc_...`, 페이지에 공개되는 프로젝트 API 키)와 `POSTHOG_REGION`(`us` 또는 `eu`, 기본값 `us`)을 웹과 에이전트 서비스 모두를 위해 Vercel 프로젝트의 Production 환경에만 둡니다. 개인 API 키(`phx_...`)는 절대 설정하지 마십시오. 웹 앱은 빌드 시점에 읽으므로 설정한 뒤 다시 배포하십시오. 스테이징(`findmeatime-dev`)은 자체 프로젝트를 받기 전까지 측정하지 않습니다.
- **릴레이.** 브라우저는 이벤트를 앱 자체 origin의 `/ingest`로 보내고, `next.config.ts`가 이를 리전의 호스트로 재작성하므로(D5) Content Security Policy에는 PostHog가 나타나지 않습니다. 분석이 켜져 있으면 PostHog 엔드포인트에 대해서는 Next.js의 후행 슬래시 리디렉션이 꺼지고, `next.config.ts`의 리디렉션이 그 밖의 모든 경로에서는 이를 되살립니다. `ingest`는 예약된 핸들입니다.
- **전송 내용.** 브라우저에서는 페이지 조회와 이탈, 요소의 태그와 페이지 안 위치는 담지만 텍스트, 클래스, 속성은 담지 않는 클릭, 레이지 클릭과 데드 클릭, 히트맵, 웹 바이탈, 프런트엔드 예외, 모든 텍스트, 입력, 설명용 속성, 이미지를 가린 세션 리플레이를 보냅니다. 오류 메시지와 스택 프레임 안의 주소도 함께 가려 냅니다. 모든 주소는 브라우저를 떠나기 전에 가려 냅니다. 경로가 더 깊으면 첫 세그먼트와 `[redacted]`로 줄이고(`/booking/[redacted]`), 쿼리 문자열과 프래그먼트는 버리며, 리퍼러는 origin만 남깁니다(D2). 로그인한 호스트는 호스트 계정 ID로 식별하고, 핸들, 가입일, 연결된 채널, 캘린더 상태를 사람 속성으로 둡니다(D6). 서버에서는 각 명령을 작업 이름(`request.start`, `request.approve`, `booking.cancel`, ...)으로, 분류를 담은 `command_failed`, 작업의 종류와 결과를 담은 `job_processed`, 채널과 콘텐츠 유형을 담은 `channel_message_received`, 그리고 대상과 도구 이름을 담은 에이전트의 `agent_session_started`, `agent_turn_completed`, `agent_turn_failed`, `agent_tool_called`를 보냅니다(D7). 메시지 본문, 전화번호, 이메일 주소, 이름, 캘린더, 예약 링크는 보내지 않으며, 게스트에게는 해시된 가명을 부여하고 사람 프로필은 만들지 않습니다.
- **확인.** 배포한 뒤 `/`, `/app`, 예약 링크를 열고, **Activity**에서 페이지 조회(예약 페이지는 `/booking/[redacted]`로 나타나야 합니다)를, **Replay**에서 텍스트가 가려진 녹화를, 그리고 `channel_message_received` 같은 서버 이벤트를 확인합니다. 호스트 퍼널(`/`의 `$pageview`, 이어서 `$identify`, `setup.confirm_settings`, `imessage.link.verify_code`), 게스트 퍼널(`request.start`, `request.agree`, 이어서 종류가 `booking`이고 결과가 `completed`인 `job_processed`), 일별 가입 수, 채널별 `channel_message_received`로 대시보드를 만듭니다. 채널별 예약의 기준은 계속 데이터베이스의 집계 전용 [채널 사용 보고서](#daily-diagnostics)입니다.

## 모델 접근과 런타임

모델 설정은 서버 측에 두고 팀의 자체 API 키로 OpenAI를 직접 호출하며, AI Gateway는 사용하지 않습니다. 모델은 `gpt-5.6-terra`이며 2026-10-19에 결정되어 [기반 설계](../../openspec/changes/archive/2026-11-24-application-foundation/design.md#5-model-route-and-model)에 기록되어 있습니다. 모델 비교([#375](https://github.com/snuhcs-course/swpp-2026-project-team-01/issues/375))를 위해 환경은 코드 변경 없이 다른 모델을 고를 수 있습니다. 대화 에이전트는 `FMAT_ASSISTANT_MODEL`, 시간 순위 매기기는 `FMAT_RANKING_MODEL`을 사용하며, 각각 `anthropic/claude-sonnet-5-5`처럼 `provider/model` 문자열입니다(공급자는 `openai`와 `anthropic`이며 둘 다 직접 호출하고, `openrouter`는 `openrouter/<vendor>/<model>` 형태로 씁니다. [에이전트 구성](04_agent_configuration.md#model) 참고). 설정하지 않으면 둘 다 `openai/gpt-5.6-terra`로 유지되므로, 팀이 결정을 기록하기 전까지 운영 환경은 바뀌지 않습니다. `anthropic/...`을 고르면 그 환경에 `ANTHROPIC_API_KEY`가, `openrouter/...`를 고르면 `OPENROUTER_API_KEY`가 필요하며([#511](https://github.com/snuhcs-course/swpp-2026-project-team-01/issues/511)) 후자는 팀의 OpenRouter 크레딧을 소모합니다. 각 키는 해당 공급자를 고르지 않은 환경에서는 설정하지 않은 채 둡니다. OpenRouter 키는 OpenRouter 모델을 고르는 환경에서만 Vercel에 민감 변수로 추가하고, 먼저 OpenRouter에서 그 키의 한도와 만료일을 확인합니다. 기반 변경에서 팀의 키를 기준으로 모델 ID, 가격, 도구 지원을 확인하되, 합의된 [모델 한도](../../openspec/specs/model-execution/spec.md)를 강제합니다. 합성 컨텍스트를 사용해 유효하지 않거나 거부된 출력, 공급자 마감 시간, 속도/크레딧 실패, 내구성 있는 사용량 계산, 비공개 데이터 필터링을 테스트합니다. 모델의 실패가 스케줄링 상태를 진행시키거나 승인을 만들어서는 안 됩니다.

에이전트 서비스는 `/eve/v1`에서 두 가지 자격 증명만 받습니다(기반 설계 결정 7). 하나는 웹 서비스가 `EVE_INTERNAL_SIGNING_KEY`로 서명하는 60초짜리 내부 bearer로, 세션을 만들거나, 현재 수락된 입력을 보내거나, 놓친 턴 종료를 맞출 때 세션 하나의 기록을 읽는 데 씁니다. 다른 하나는 자신의 현재 세션을 스트리밍하기 위한 브라우저의 Supabase 세션 쿠키입니다. 에이전트 서비스도 bearer에 서명합니다. 세션이 유휴 상태가 되면 세션 소유자 훅이 대화의 다음 수락된 입력에 대한 send bearer에 서명해 자신의 `/eve/v1` 경로로 보내므로, 자신에게 도달하기 위해 `EVE_AGENT_URL` 또는 `APP_ORIGIN`이 필요합니다. 지금까지 이 자기 호출은 통합 테스트의 `eve dev`에서만 실행되었고 배포에서는 확인되지 않았습니다. 한 환경의 두 서비스에는 같은 `EVE_INTERNAL_SIGNING_KEY`(32자 이상)를 설정하되, Production과 Preview에는 다른 값을 쓰고, 브라우저에 절대 노출하지 마십시오. bearer는 자신에 서명한 배포 환경과, send의 경우 메시지의 SHA-256도 담지만, Preview 배포가 Production bearer를 만들지 못하게 막는 것은 서로 다른 키뿐입니다. 에이전트 서비스는 세션 색인과 브라우저 세션을 확인하기 위해 `DATABASE_URL`, `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`도 필요합니다. 로컬에서는 `npm run dev`가 루트 env 파일로 두 서비스를 시작하며, `.env.local`이 `.env`를 재정의합니다. 이 값들은 `supabase status -o env`의 로컬 스택 값이나 팀원의 샌드박스 값으로 설정하고, 공유 프로젝트나 릴리스 프로젝트로는 절대 설정하지 마십시오. 웹 서비스는 `EVE_AGENT_URL`로 에이전트에 도달하며, 로컬 `eve dev`의 경우 `http://127.0.0.1:2000`입니다. 배포에서는 이를 설정하지 않고 `APP_ORIGIN`을 사용하며, 구성된 프로젝트는 그 `/eve/v1` 경로를 에이전트 서비스로 보냅니다.

## 보호된 MCP OAuth 호환성

선택된 인가 서버를 [리소스 바인딩 인가 계약](../../openspec/specs/agent-client-authorization/spec.md)에 비추어 Supabase 로그인과는 독립적으로 검증합니다. 정확한 리소스, 콜백, PKCE, 현재 권한 부여, 리프레시 회전/재사용 처리, 철회, 잘못된 대상(audience)/범위 거부를 요구합니다. 연결 안내를 게시하기 전에 지원되는 프로토콜/클라이언트 등록 버전을 기록합니다.

[`agent-access` 변경](../../openspec/changes/archive/2026-11-24-agent-access/proposal.md#decisions)은 MCP 프로토콜 리비전 `2026-07-28`, `2025-11-25`, `2025-06-18`, `2025-03-26`과 클라이언트 ID 메타데이터 문서, 동적 클라이언트 등록, 사전 등록된 CLI 클라이언트 `fmat-cli`를 지원합니다. 각 환경에는 고유한 `AGENT_TOKEN_SIGNING_KEY`가 필요합니다. 이는 base64 PKCS#8 Ed25519 개인 키이며 `openssl genpkey -algorithm ed25519 -outform DER | base64`로 생성하고, Vercel 프로젝트의 Production과 Preview에 서로 다른 값으로 설정하며 브라우저와는 절대 공유하지 않습니다. 이 키가 없으면 토큰 엔드포인트가 구성 불가 상태를 보고하며 어떤 에이전트도 연결할 수 없습니다. 키를 교체하면 모든 액세스 토큰이 10분 이내에 무효화되며, 리프레시 토큰은 계속 작동합니다.

Dots, Muse, Instinct, ChatGPT, Codex, Claude, Claude Code를 각각 개별적으로 테스트하며, 두 가지 스킬 프롬프트, 호스트/요청자 범위, 사람의 확인을 포함합니다. SDK 픽스처나 다른 클라이언트의 성공으로는 충분하지 않습니다. 연결 경로, 테스트 환경, 각 클라이언트의 결과는 [개인 에이전트 클라이언트](09_agent_clients.md)에 있습니다.

## 환경 및 활성화 체크리스트

첫 원격 애플리케이션 스키마/API 활성화 전과 각 통제된 공급자 테스트 전에, 시크릿을 출력하지 않고 로컬/프리뷰/릴리스 설정, 프로젝트에 바인딩된 자격 증명, 소비자(consumer)를 식별합니다. 이 게이트는 공급자를 활성화하는 모든 변경에 적용되며 릴리스 감사까지 미루지 않습니다. 프리뷰는 기본적으로 실제 전달을 하지 않습니다. 활성화 전에 경쟁하는 콜백/워커 소비자를 파악해 펜싱하고, 롤백 책임 주체를 유지합니다. 정확한 명령은 해당 구현이 존재하고 검증된 뒤에만 기록합니다. 원격 스키마 푸시에는 저장소 지침에 따라 식별된 대상과 검토된 드라이 런이 필요합니다.

백업, 비식별 진단, 보존/삭제, 측정된 예산의 런북은 아래 [운영 런북](#operations-runbook)에 있습니다. 이 문서는 외부 메시징, 마이그레이션 배포, 프로덕션 승격을 허가하지 않습니다.

## 운영 런북

[`operations-and-release` 변경](../../openspec/changes/archive/2026-11-24-operations-and-release/design.md)은 다음 운영자 절차를 추가합니다. 모든 명령은 체크아웃에서 `npm run admin --`으로 실행하며, 환경을 정확히 하나(로컬 스택은 `--local`, 또는 운영자 본인의 `SUPABASE_ACCESS_TOKEN`을 Management API로 사용하는 `--project <ref>`)와 `--operator` 이름을 지정하고, 자격 증명, 수신자, 페이로드, 메시지 본문을 절대 출력하지 않습니다. 순번을 맡은 운영자(D3)가 실행합니다.

### 일일 진단

- `npm run admin -- diagnostics snapshot --operator <name> --project <ref>`는 열 가지 범주를 출력합니다. 소진된 작업, 리스가 만료된 작업, 기한이 지난 작업; 쓰기가 존재할 수 있는 예약(`bookings_uncertain`)과 15분보다 오래된 예약 확보; 불확실한 트랜잭션 이메일과 스레드 답장; 불확실하거나 실패한 iMessage 발송; 실패한 대화 세션; 10분이 지나도 답이 없는 입력입니다. 각 범주는 개수, 가장 오래된 타임스탬프, 최대 20개의 식별자를 보여 줍니다(`--samples`로 줄이고, `--json`으로 객체를 출력). 만료된 리스를 포함해 아무것도 바꾸지 않으며, 비어 있는 스냅샷이 공급자나 전달이 정상이라는 증거는 아닙니다.
- `npm run admin -- diagnostics rejections --operator <name> --project <ref>`는 현재 시간과 직전 23개 UTC 시간의 권한 거부 및 오래된 작업 횟수를 출력합니다. 배포에 `DIAGNOSTICS_REJECTIONS=1`이 설정되어 있는 동안에만, 명령 파이프라인에 도달한 실패에 한해 기록되며, 버킷은 10,000에서 멈추고 그 사실을 알립니다. 거부가 늘면 탐색 시도나 고장 난 클라이언트를, 오래된 작업이 늘면 사람들이 오래된 제안에 따라 행동하고 있음을 가리킵니다.
- `npm run admin -- diagnostics usage --operator <name> --project <ref>`는 iMessage, WhatsApp, Telegram 각각에 대해 연결이 활성화된 호스트 수, 수신 메시지 수, 게스트가 해당 채널을 연결한 요청 수와 그 요청에서 확정된 예약 수를 최근 14개 UTC 일자별로 출력합니다(`--periods`로 최대 90). `--by week`는 월요일부터 시작하는 ISO 주 단위로 묶어(기본 8주, 최대 52주) 일자를 합산하고 활성 호스트는 가장 많았던 날의 값을 보여 줍니다. `--until <YYYY-MM-DD>`는 보고서를 더 이른 날짜에서 끝내고, `--json`은 객체를 출력합니다. 값은 `app.channel_usage_days`에서 오며, 매시간 실행되는 `app-channel-usage` pg_cron 작업이 최근 7일을 수신 기록, 연결, 예약에서 다시 집계하므로 해당 행이 30일 후 삭제된 뒤에도 남습니다([`channel-usage-report` 설계](../../openspec/changes/archive/2026-11-23-channel-usage-report/design.md)). 개수와 날짜만 출력하며 아무것도 바꾸지 않습니다. 기록되지 않았거나 일부만 기록된 기간은 활동이 없던 기간이 아니라 집계가 빠진 기간(첫 집계 이전이거나 pg_cron이 멈춘 동안)입니다. 요청은 시작된 채널을 기록하지 않으므로 게스트 연결 수가 가장 가까운 척도입니다.

### 복구

- **소진된 작업.** 먼저 원인(공급자 장애, 철회된 자격 증명)을 고친 다음 `npm run admin -- recover job --job <id> --reason <text> --operator <name> --project <ref>`를 실행하며, `--attempts`는 `1`부터 `10`(기본 3)까지입니다. 소진된 작업만 받아들이며, 작업은 새 펜스(fence)로 대기 상태가 되어 즉시 처리 대상이 됩니다. 핸들러는 이미 부작용을 반복하지 않습니다. 발송 중으로 발견된 전달은 다시 보내지 않고 불확실로 바뀌며, 발송 중으로 발견된 예약은 조정됩니다.
- **쓰기가 불확실한 예약**(`bookings_uncertain`). `npm run admin -- recover booking --booking <id> --reason <text> --operator <name> --project <ref>`는 대기 중이거나 실행 중인 작업이 없을 때 조정 작업 하나를 게시합니다. 고정된 ID로 이벤트를 읽어 예약을 확정하거나, 같은 고정 페이로드를 삽입하며 이벤트가 이미 있으면 Google이 거부합니다. 당사자의 **Check booking status**도 같은 일을 합니다. 이 명령은 예약을 확정 또는 실패로 표시하지 않으며 예약 확보도 해제하지 않습니다.
- **불확실한 이메일, 스레드 답장 또는 iMessage.** 이를 다시 보내는 명령은 없습니다. 전달 계약은 도착했을 수 있는 메시지의 두 번째 발송을 금지합니다. 그 사람에게 정보가 필요하면 지원을 통해 답하십시오.

두 명령 모두 환경과 작업을 출력하고, `--yes`가 없으면 입력된 ID를 요구합니다. 모든 복구는 운영자, 작업, 대상, 발견한 상태, 사유, 환경과 함께 `app.operator_operations`에 기록됩니다.

### 백업 복원

- **훈련.** `npm run restore:drill`(결과를 살펴보려면 `-- --keep`을 추가)은 로컬 스택의 데이터베이스 컨테이너 안에서 실행됩니다. 로컬 스키마와 마이그레이션 이력으로 `fmat_drill_source`를 만들고, 합성 픽스처 `scripts/fixtures/restore-drill.sql`로 채운 뒤, `pg_dump --format=custom`으로 백업하고, 그 백업을 비어 있는 `fmat_drill_restored`에 `pg_restore`로 복원하며, 모든 테이블의 행 수와 행 해시, 마이그레이션 이력, 제약 조건의 유효성을 비교한 다음 복원본에서 진단 스냅샷을 실행합니다. 횟수와 해시만 출력하고, 로컬 데이터베이스가 바뀌지 않았는지 확인하며, 두 데이터베이스를 삭제합니다. 출시 전과 마이그레이션을 추가하는 모든 변경 뒤에 실행하십시오. 마지막 실행은 [인수 기록](07_acceptance_record.md#phase-8--operations-and-release)에 있습니다.
- **호스팅된 백업.** 라이브 프로젝트 위에는 절대 복원하지 말고 **새** 프로젝트에만 복원하십시오. 대시보드에서 Supabase의 일일 백업 또는 시점 복구(point-in-time restore)를 새 프로젝트로 복원하거나, `supabase db dump` 파일을 새 프로젝트의 데이터베이스에 `pg_restore`로 복원합니다. 무엇이든 그 프로젝트로 연결하기 전에 훈련의 검사와 같은 항목으로 복원된 프로젝트를 비교하십시오. 실제 백업에는 개인 정보가 들어 있으므로 공급자 안에 두고, 노트북으로 복사하거나 Git에 넣지 마십시오. 복원은 저장소 소유자의 단계입니다(D3).

### 보존과 삭제

- **보존**은 저절로 실행됩니다. `pg_cron` 작업 `app-retention`이 매시간 17분에 `app.cleanup_retained_records(1000)`을 호출합니다. 종료된 요청은 하위 항목 전체와 함께 종료 90일 뒤에 삭제하되, 아직 존재하는 계정에 연결된 요청은 그 계정의 이력으로 남겨 둡니다([`guest-account-history`](../../openspec/specs/guest-account-history/spec.md)). 완료된 작업, 명령 결과, 링크 재발송 기록, 승인 구간, 에이전트 프로토콜 시도는 30일 뒤에, 소진된 작업과 모델 예약은 90일 뒤에, 운영자 감사 행은 1년 뒤에, 계정 이메일은 끝난 지 30일 뒤에, KakaoTalk 방 연결은 끝난 지 30일 뒤에([`group-chat-scheduling`](../../openspec/changes/group-chat-scheduling/design.md#8-consent-stop-and-cancel)) 삭제하며, 실행 한 번당 규칙마다 최대 1,000행까지 삭제합니다. 앞선 규칙은 그대로입니다. Calendar 분석, 가입과 생성 시도, 초안은 24시간 뒤, 이메일과 iMessage 기록은 30일 뒤, 요청자 권한 부여는 종료 시점에 삭제합니다. 다음으로 확인하십시오: `select * from cron.job_run_details where jobid = (select jobid from cron.job where jobname = 'app-retention') order by start_time desc limit 5`. 이 이력은 7일 동안 보관됩니다. `app-cron-history` 작업이 매시간 47분에 7일보다 전에 끝난 실행과, 재시작으로 중단되었고 7일보다 전에 시작된 실행을 삭제합니다. 확보된 공간은 이후 실행이 다시 쓰므로, 대시보드의 데이터베이스 크기는 줄어들지 않고 더 늘지 않게 됩니다.
- **셀프서비스 삭제.** 호스트는 설정에서 자신의 계정을 직접 삭제합니다([`self-service-account-deletion`](../../openspec/changes/archive/2026-11-24-self-service-account-deletion/design.md)). `host_accounts.deletion_due_at`에 예정 시각이 담기고, 그 시각에 `host_deletion` 작업이 `app.operator_delete_host`를 실행하며 `operator_operations`에는 운영자 `self-service`로 기록됩니다. 로그인하면 예정이 취소됩니다. 대기 중인 삭제는 `select id, deletion_due_at from app.host_accounts where deletion_due_at is not null`로 찾습니다. `host_deletion` 작업이 `booking_pending`으로 계속 실패하면 예약 쓰기를 기다리는 것이므로 `recover booking`으로 조정하십시오. 지원팀에 삭제를 요청해 온 호스트가 아직 로그인할 수 있다면 설정으로 안내하십시오.
- **요청에 따른 삭제.** 로그인할 수 없는 사람과 요청에 해당합니다. 요청이 계정에 등록된 주소에서 왔는지 확인한 뒤 `npm run admin -- delete-host --host <handle-id-or-google-address> --reason <text> --operator <name> --project <ref>`(핸들이 없는, 다른 사람과 예약만 하는 계정은 요청이 온 Google 주소로 지정합니다) 또는 `npm run admin -- delete-request --request <id> --reason <text> --operator <name> --project <ref>`를 실행하십시오. 요청자의 경우 그가 보낸 예약 링크로 요청을 찾습니다: `select request_id from app.booking_links where link_hash = encode(sha256(convert_to(lower('<bookingId>'), 'UTF8')), 'hex')`(`lib/server/booking-links.ts`의 `hashBookingId`가 계산하는 해시). 호스트에게는 핸들 이력이 담긴 정지 상태의 이름 없는 계정 행만 남으므로 그 핸들은 다른 누구에게도 배정되지 않으며, `restore`는 이를 거부하고, 같은 Google 계정은 나중에 새로 가입합니다. 계정을 삭제하면 그 계정이 다른 호스트에게 보낸 요청 중 아직 열려 있는 것을 철회하고, 그들과 예약한 미팅 중 아직 시작하지 않은 것을 취소하며, 이는 `account_requests_close` 작업 하나로 처리됩니다. 로컬에서는 `npm run jobs:dev`를 실행하거나 워커가 처리하게 하십시오([`guest-account-history`](../../openspec/specs/guest-account-history/spec.md)). 두 명령 모두 예약 쓰기가 있을 수 있는 동안에는 거부하므로, 먼저 `recover booking`으로 조정하십시오. 이미 만들어진 Calendar 이벤트, 본인의 메일, AgentMail 스레드, Photon 대화, OpenAI의 악용 로그는 데이터베이스 밖에 있으므로 답장에서 그렇게 알리십시오.
- **고지.** [`/privacy`](../../apps/web/app/privacy/page.tsx)는 이 규칙을 호스트와 요청자를 위해 영어와 한국어로 밝힙니다. 보존이나 공급자가 바뀌는 변경과 같은 풀 리퀘스트에서 이 페이지도 바꾸십시오.

### 지원

지원 메일은 `support@findmeatime.com`으로 오며, 이는 영역의 Cloudflare MX 레코드 위에 있는 `support`라는 이름의 Email Routing 규칙입니다(D3). 2026-11-02부터 영역의 catch-all 규칙과 마찬가지로 저장소 소유자의 인증된 주소로 전달되며, 순환이 시작되면 당번 운영자를 가리키도록 바꾸고 변경 후에는 `cf email-routing rules list-account --zone findmeatime.com`으로 규칙을 다시 읽으십시오. 영업일 이틀 안에 답하십시오. 토큰, 예약 링크, 다른 사람의 데이터는 답장에 붙여 넣지 마십시오.

### 성능 점검

`npm run perf:check -- --origin <origin> [--handle <handle>] [--samples 20]`은 `/`, `/SKILL.md`, `/llms.txt`, `/eve/v1/health`, 그리고 `--handle`이 있으면 호스트 페이지에 순차적으로 `GET` 요청을 보내며, p50이 800ms를 넘거나 p95가 2,000ms를 넘는 경로는 실패로 처리합니다(D4). 공개 페이지만 읽습니다. 프로덕션 배포마다 두 오리진을 대상으로 실행하십시오. 승인에서 예약까지의 시간과 첫 응답 시간은 아직 도구가 없으므로 측정되지 않음으로 보고합니다.

