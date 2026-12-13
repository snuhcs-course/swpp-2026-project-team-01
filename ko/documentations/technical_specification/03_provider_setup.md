> 한국어 번역본 (검토용). 원본: documentations/technical_specification/03_provider_setup.md

# 공급자 설정과 환경 방향

상태: 환경 선정 완료, 공급자 및 런타임 인수 검증 보류

날짜: 2026-10-19

## 배포 origin

정식(canonical) origin은 **`https://findmeatime.com`**이며, **`https://release.findmeatime.com`**도 같은 배포를 독립적으로 제공합니다. 로컬 브라우저 개발은 **`http://localhost:3000`**에서 하는 것을 의도합니다. Phase 2부터 두 origin 모두 `/SKILL.md`, `/{handle}/SKILL.md`, `/llms.txt`를 제공합니다([인수 기록](07_acceptance_record.md#phase-2--host-onboarding)). 호스트 문서가 안내하는 요청자 접수는 Phase 3에서 열리므로, 요청자가 아직 예약할 수 있다고 주장하지 마십시오. 콜백이나 비공개 링크를 만들 때 신뢰할 수 없는 요청 헤더를 절대 사용하지 않습니다.

호스팅 방향은 Vercel입니다. Cloudflare는 계속 `findmeatime.com`의 등록기관이자 권한 있는 DNS입니다. DNS를 변경하기 전에 실제 팀/프로젝트를 확인하고 현재의 도메인 점검(inspect) 출력을 사용하며, [도메인 지침](../../AGENTS.md#domain-and-dns)을 따릅니다. 도메인 소유만으로는 애플리케이션이 사용 가능함을 증명하지 못합니다.

**2026-10-19 배포.** Vercel 프로젝트 **`findmeatime-release`**가 `findmeatime.com`과 `release.findmeatime.com`을 모두 제공하며, 함수는 공유 데이터베이스 옆의 **`cle1`** 리전에서 실행됩니다. 사용자의 요청에 따라 루트 도메인은 [Phase 8 승격](06_implementation_plan.md#phase-8--operations-and-release)보다 앞서 지금 연결되었고, 이전 프로토타입 프로젝트에서 옮겨졌습니다. `dev.findmeatime.com`은 별도의 `findmeatime-dev` 프로젝트에 남아 있습니다. Production에서 `APP_ORIGIN`은 `https://findmeatime.com`, `APP_ALLOWED_ORIGINS`는 `https://release.findmeatime.com`입니다. Production과 Preview 변수는 따로 설정하며, Preview에는 `WORKER_SECRET`이 없고, 환경마다 고유한 `TOKEN_ENCRYPTION_KEY`와 `EVE_INTERNAL_SIGNING_KEY`를 둡니다. `DATABASE_URL`은 공유 프로젝트의 트랜잭션 풀러를 사용합니다. 두 이름의 Cloudflare `A` 레코드는 `vercel domains inspect`가 보고하는 주소를 DNS 전용으로 가리킵니다. 이전 프로토타입이 프로젝트에 남긴 변수는 사용되지 않으며 아직 제거해야 합니다. 실행한 검사는 [인수 기록](07_acceptance_record.md#production-deployment)에 있습니다.

## Supabase 프로젝트

Supabase 프로젝트 **`anelszynxtvxoxqvzgqt`**(**FindMeATime**, 리전 **`us-east-2`**)를 팀의 공유 프로젝트로 사용합니다. 사용 방식은 [환경과 협업](#environments-and-collaboration)을 참고하십시오. Supabase CLI 3.2.0으로 `supabase link --project-ref anelszynxtvxoxqvzgqt`를 실행해 각 클론을 연결하며, 연결 메타데이터는 Git에서 제외됩니다. 애플리케이션과 공급자 자격 증명은 이 프로젝트에 대해 검증되지 않았습니다.

**`mriseqztcwmezvtawnbo`**(**FindMeATime2**, `us-west-1`, PostgreSQL 17.11)는 같은 조직에 존재하며 향후 릴리스 프로젝트로 예약되어 있습니다. 현재는 관련 없는 내용이 들어 있어 사용하기 전에 비워야 하며, 개발용으로 연결하지 않습니다. 샌드박스가 아닙니다. Phase 1은 이 프로젝트를 예약된 채로 건드리지 않았으며, 마이그레이션, 설정 푸시, 배포 모두 하지 않았습니다. 2026-10-23의 읽기 전용 점검([`operations-and-release` 설계 12](../../openspec/changes/archive/2026-11-24-operations-and-release/design.md#12-environments))에서 1차 반복의 프로토타입이 아직 남아 있는 것을 확인했습니다. 테이블 103개와 라이브 행 84개가 있는 `fmat` 스키마, `20261011125843`까지의 마이그레이션 기록 143건, Auth 사용자 2명, Vault 비밀 5개, 매분 또는 10분마다 실행되는 `pg_cron` 작업 17개입니다. CLI의 쿼리가 임시 `cli_login_postgres` 역할을 만들었습니다. 프로젝트를 비우는 일은 사용자에게 맡깁니다.

스키마 기준선과 Phase 1 마이그레이션은 2026-10-19에, Phase 2 마이그레이션은 2026-10-20에 적용되었습니다([환경과 협업](#environments-and-collaboration) 참고). 그 전에는 이 프로젝트의 애플리케이션 스키마가 비어 있었습니다. `public`에는 애플리케이션 관계(relation), 함수, 타입이 없었고, 애플리케이션 마이그레이션 기록, 예약된 작업(scheduled job), 등록된 큐도 없습니다. Supabase가 관리하는 Auth, Storage, Realtime, Vault, 네트워크, cron, 큐 인프라는 남아 있으며, Auth 신원, Storage 객체, Vault 시크릿은 없습니다. 2026-10-19에 어느 브랜치에도 속하지 않던 실험 잔여물(애플리케이션 스키마 2개, 역할 2개, 마이그레이션 기록 5개, Vault 시크릿 2개, 테스트 신원 1개)을 제거한 뒤 검증했으며, 첫 마이그레이션 전에 다시 확인하십시오. PostgreSQL은 **17.6**으로 로컬의 메이저 버전과 일치합니다. 설치된 확장은 `pg_cron` 1.6.4, `pg_net` 0.20.4, `pgmq` 1.5.1, `pgcrypto` 1.3, `pg_stat_statements` 1.11, `supabase_vault` 0.3.1, `uuid-ossp` 1.1, `plpgsql` 1.0이며, 이는 전제 조건일 뿐 애플리케이션 큐, 워커, 권한이 존재한다는 증거가 아닙니다.

`postgres` 또는 `supabase_admin`이 `public`에 만든 객체는 현재 테이블/시퀀스 권한과 함수 실행 권한을 `anon`, `authenticated`, `service_role`에 상속합니다. 첫 스키마 배포 전에 네임스페이스와 기본 권한을 검토하고, 의도한 권한 부여(grant), 회수(revoke), RLS를 명시적으로 선언해야 합니다. Google 신원만으로는 호스트 계정, 캘린더 권한 부여, 채널 접근을 성립시키지 않으며, 이것들은 승인된 애플리케이션 작업을 통해서만 생성합니다.

로컬 `config.toml`은 PostgreSQL 메이저 17, pg-delta 활성화, 마이그레이션 활성화, 시드 비활성화, 선언형 `schema_paths` 없음 상태입니다. 그 `project_id`는 로컬 스택 식별자이지 호스팅 프로젝트 ref가 아닙니다. 스키마 기준선은 애플리케이션 객체를 비공개 `app` 스키마에 두고 `public`에서 `anon`과 `authenticated`의 기본 권한을 취소합니다. 역할 매트릭스와 그 pgTAP 테스트는 [`supabase/README.md`](../../supabase/README.md)에 설명되어 있습니다. 모든 스키마 변경에는 [pg-delta 워크플로](../../AGENTS.md#supabase-schema-changes)를 사용합니다. 원하는 스키마를 편집하고, 마이그레이션을 생성해 검토하고, 일회용 로컬 데이터베이스에서 체인을 검증하며, 검토된 드라이 런과 명시적인 환경 식별을 거친 뒤에만 호스팅 프로젝트에 푸시합니다.

## 환경과 협업

2026-10-19에 결정되었습니다. 팀은 **하나의 공유 환경과 개인 샌드박스**로 시작하며, 별도의 릴리스 환경은 아래의 트리거 조건에 따라 나중에 추가합니다. 브랜치 운영은 [GitHub Flow](../../AGENTS.md#git-workflow-and-pull-requests)를 따르며, 작업은 `main`에 반영됩니다. 2026-12-14부터 배포되는 리비전은 `release` 브랜치이며, 저장소 소유자가 이 브랜치를 `main`의 한 리비전으로 빨리 감기하므로 `main`은 운영 환경을 바꾸지 않고 새 작업을 받거나 동결될 수 있습니다([브랜치 규칙](../../AGENTS.md#git-branch-conventions)).

| 계층 | Supabase | 애플리케이션 런타임 | 변경 주체 |
|---|---|---|---|
| 개인 샌드박스 | 각 팀원이 개인 Supabase 조직에 만든 본인의 무료 프로젝트 | 팀원 컴퓨터의 `eve dev`와 `next dev`. eve는 대화 상태를 로컬 `.eve/.workflow-data` 디렉터리에 보관하며 Docker는 필요하지 않음 | 팀원이 자유롭게 |
| 공유 | **FindMeATime** `anelszynxtvxoxqvzgqt` | `findmeatime.com`과 `release.findmeatime.com`에서 제공되는 `findmeatime-release`의 Vercel **Production** 배포이며, `release`에 푸시될 때마다 [`Deploy production`](../../.github/workflows/deploy-production.yml) 워크플로가 배포함. Vercel 프로젝트에는 Git 연결이 없으므로 풀 리퀘스트는 자동 **Preview** 배포를 받지 않으며, `--prod` 없이 `vercel deploy`를 실행하면 직접 만들 수 있음 | `release`에 푸시될 때 CI가 수행. 사람이 직접 변경하지 않음(아래에 기록된 예외들) |
| 릴리스 | 비운 뒤의 **FindMeATime2** `mriseqztcwmezvtawnbo` | 분리가 이루어진 뒤 `findmeatime.com`과 `release.findmeatime.com`을 서비스하는 `findmeatime-release`의 Vercel **Production**. 그러면 위의 공유 행은 스테이징으로서 `dev.findmeatime.com`의 `findmeatime-dev`로 옮겨집니다(D13) | GitHub 환경 승인 뒤의 `Deploy release Supabase` 워크플로; 병합된 `main` 리비전에서 저장소 소유자가 실행하는 `vercel deploy --prod`. 아직 사용하지 않음 |

스키마 변경은 한 방향으로 흐릅니다.

1. 팀원이 토픽 브랜치에서 `supabase/schemas/` 아래의 원하는 SQL을 편집합니다.
2. pg-delta로 마이그레이션을 생성하려면 섀도 데이터베이스를 위해 Docker가 필요합니다. Docker가 있는 팀원이 같은 풀 리퀘스트에서 마이그레이션을 생성하고 커밋하며, 생성에는 전체 `supabase start` 스택이 필요하지 않습니다.
3. 팀원은 `supabase db push --remote`로 브랜치의 마이그레이션을 자신의 샌드박스에 적용하고, 브랜치를 바꾸거나 이력이 어긋날 때는 `supabase db reset --linked`로 샌드박스를 초기화합니다. 공유 픽스처는 `supabase/seed.sql`에 두어 초기화 시 복원되도록 합니다.
4. 리뷰와 머지 뒤, 저장소 소유자가 `release`를 머지를 포함하도록 앞으로 옮겨 `release`에 푸시될 때마다 [`Deploy production`](../../.github/workflows/deploy-production.yml) 워크플로가 실행됩니다. 이 워크플로는 마이그레이션, 워커의 Vault 항목, 호스팅 설정을 공유 프로젝트에 푸시한 다음 Vercel Production을 배포합니다. 단계, 순서, 읽는 모든 시크릿과 변수는 아래 [공유 환경에 배포하기](#deploying-to-the-shared-environment)에 있습니다. 푸시는 `supabase/config.toml`이 선언하는 모든 설정을 적용하므로, 이 파일의 변경은 호스팅 프로젝트의 변경으로 검토하십시오. 사이트 URL과 리디렉션 허용 목록은 `SUPABASE_AUTH_SITE_URL`과 쉼표로 구분한 `SUPABASE_AUTH_ADDITIONAL_REDIRECT_URLS` 변수에서 가져옵니다. CI에서는 GitHub 저장소 변수, 로컬 `supabase start`에서는 루트 `.env`입니다. insert 트리거와 매분 실행되는 `pg_cron` 스윕은 `WORKER_SECRET`과 함께 `WORKER_URL`로 요청을 보내며, 두 Vault 항목 중 하나라도 없으면 모든 샌드박스에서처럼 아무 일도 하지 않습니다. 릴리스 분리로 이 행이 `findmeatime-dev`로 옮겨지면(D13), `VERCEL_PROJECT_ID`와 워크플로가 확인하는 origin을 변경하십시오.

**첫 푸시, 2026-10-19.** Phase 1 마이그레이션은 풀 리퀘스트가 머지되기 전에 사용자의 명시적 요청에 따라 Supabase CLI로 한 번 수동으로 공유 프로젝트에 반영되었습니다. 운영 배포가 스키마를 갖추도록 위의 CI 전용 규칙에서 예외로 취한 조치입니다. 상태를 읽은 뒤(애플리케이션 스키마 없음, 원격 마이그레이션 없음) `supabase db push --linked --dry-run`이 14개 마이그레이션을 나열했고 `supabase db push --linked`가 이를 적용했습니다. `supabase migration list --linked`에는 14개가 모두 표시되며, `supabase db diff --linked`는 애플리케이션 드리프트가 없음을 보여 줍니다(체인이 선언하지 않는 플랫폼 사전 설치 `pgmq` 확장만 보입니다). `supabase config push`는 사이트 URL `https://findmeatime.com`과 리디렉션 허용 목록 `https://findmeatime.com/auth/callback`, `https://release.findmeatime.com/auth/callback`, `http://localhost:3000/auth/callback`을 적용했고, 이후 `supabase config diff`는 업데이트 없음을 보고했습니다. Google 공급자는 변경하지 않았습니다. Vault의 워커 URL은 Production `WORKER_SECRET`과 함께 `https://findmeatime.com/api/internal/jobs`이며, `app-jobs-sweep` cron 작업은 매분 성공합니다. 공유 데이터베이스 비밀번호는 2026-10-19에 Management API로 재설정되었고 Production과 Preview의 `DATABASE_URL`에만 보관됩니다. Phase 2의 두 마이그레이션도 2026-10-20에 같은 방식으로, 역시 사용자의 승인을 받아 푸시했습니다. 당시에는 `Deploy shared Supabase` 워크플로의 저장소 시크릿과 변수가 설정되어 있지 않았기 때문입니다.

**이후의 수동 푸시와 배포.** 같은 예외가 2026-10-22의 Phase 3과 Phase 4, 2026-10-23의 Phase 6에도 적용되었습니다. 2026-10-30에는 마이그레이션 5개를 수동으로 푸시하고 리비전 `7c317609`를 Production에 배포했는데, 워크플로가 2026-10-29까지 11번 실행 모두에서 `supabase link` 단계에서 실패했기 때문입니다([인수 기록](07_acceptance_record.md#shared-push-and-deploy-2026-10-30)). `gh secret list`는 저장소 시크릿이 2026-11-03과 2026-11-14에 마지막으로 갱신되었음을 보여 줍니다. 워크플로는 2026-11-03까지 `supabase link`에서 실패하다가 그날 처음 성공했고, 2026-11-14부터는 `Deploy production`의 첫 번째 작업으로 실행됩니다. 어떤 작업과 마찬가지로 여전히 실패할 수 있습니다(예: 2026-11-19와 2026-11-20의 푸시 10건). 현재 상태는 `gh run list --workflow deploy-production.yml`로 확인합니다. 2026-11-23에는 CI 러너가 밀려 있는 동안 저장소 소유자가 깨끗한 체크아웃에서 `vercel deploy --prod`로 `ae322b0e`를 배포했으며(소유자의 보고에 따름), 그 배포 ID는 기록되어 있지 않습니다. 이것이 아래의 [수동 대체 절차](#deploying-to-the-shared-environment)입니다. 2026-11-23의 PR #418(Supabase CLI 3.2.0)부터 모든 실행이 마이그레이션 드라이 런에서 실패했는데, CLI 3이 존재하지 않는 로컬 스택을 가리켰기 때문입니다. PR #432가 `--remote`를 추가한 뒤 실행 45245694180이 `20261123065058_guest_account_history.sql`과 `20261123112530_host_assistant_notes.sql`을 적용하고 `--yes`가 필요한 Vault 단계에서 실패했습니다. PR #433이 이를 추가했고, 실행 45246030576이 `07b251dc`를 끝까지 배포했습니다.

작업(Jobs): 워커 라우트는 Production 배포에서만 실행되고 운영에서 생성된 작업만 가져가므로, 작업 기반 처리는 이 경로로는 Preview 배포나 샌드박스에서 실행되지 않습니다. 샌드박스나 로컬 스택에서는 `npm run jobs:dev`가 같은 워커를 `DATABASE_URL`에 대해 실행하며 로컬에서 생성된 작업만 가져갑니다. 공유 및 릴리스 프로젝트 ref는 거부합니다.

공유 프로젝트의 규칙: Studio나 SQL 편집기로 스키마를 절대 변경하지 않으며, `supabase db diff --linked`는 커밋된 마이그레이션 대비 항상 비어 있어야 합니다. 릴리스 분리 전까지 데이터는 폐기 가능하므로, 팀에 공지한 뒤 `supabase db reset --linked`를 실행해도 됩니다. [messaging-environments 계약](../../openspec/specs/messaging-environments/spec.md)이 요구하는 대로 애플리케이션 메시징은 운영 배포 밖에서 차단되므로, Preview 배포는 이메일이나 iMessage를 보낼 수 없습니다.

구성: 공유 프로젝트의 URL과 키는 Git이 아니라 팀의 비밀번호 관리자로 공유하며, `.env.example`에 변수 이름이 나열되어 있습니다. Vercel 환경 변수는 Production과 Preview로 나누어 범위를 지정합니다. 로컬에서 로그인이 되도록 `http://localhost:3000/**`와 각 팀원 샌드박스의 콜백을 Auth 리디렉션 허용 목록과 Google OAuth 클라이언트에 등록하십시오.

**승격 경로(D13, D14).** 릴리스 프로젝트를 비우고 나면, 릴리스 마이그레이션은 수동 [`Deploy release Supabase`](../../.github/workflows/deploy-release.yml) 워크플로를 통해서만 반영됩니다. 사람이 `main`에서 이를 시작하고, GitHub 환경 `release`가 릴리스 프로젝트의 `SUPABASE_ACCESS_TOKEN`, `SUPABASE_DB_PASSWORD`, `WORKER_URL`, `WORKER_SECRET`, `GOOGLE_CLIENT_SECRET`과 이에 대응하는 변수를 보관하며 검토자를 요구할 수 있습니다. 작업은 다른 ref와, 프로토타입의 `fmat` 스키마가 아직 남은 프로젝트를 거부한 뒤에 드라이 런을 출력하고 푸시합니다. `APP_ORIGIN`이 설정되어 있으면서 `https://findmeatime.com`도 `https://release.findmeatime.com`도 아닌 운영 배포는 스테이징이며 이메일이나 iMessage를 보내지 않으므로([`lib/server/messaging.ts`](../../lib/server/messaging.ts)의 `RELEASE_ORIGINS`), `dev.findmeatime.com`의 `findmeatime-dev`가 공유 프로젝트를 스테이징으로 제공할 수 있습니다. 여기에는 `APP_ORIGIN=https://dev.findmeatime.com`을 지정하십시오.

다음 중 하나가 일어나기 **전에** 릴리스 환경을 분리하십시오. 외부 호스트가 실제 Google Calendar를 연결하는 경우, 팀 밖 사람에게 실제 이메일이나 iMessage 전송을 켜는 경우, 또는 스키마 변경 후에도 데이터가 보존되어야 하는 경우입니다. 그때까지는 보호할 것이 없고 환경이 하나인 편이 일관성을 유지하기 더 쉽습니다.


### 공유 환경에 배포하기

공유 테스트 환경은 공유 Supabase 프로젝트 `anelszynxtvxoxqvzgqt`와 `https://findmeatime.com`, `https://release.findmeatime.com`에서 제공되는 `findmeatime-release`의 Vercel **Production** 배포를 합친 것입니다. 브랜치는 `main`에 머지된 뒤 `release`에 도달해야 이 환경에 닿습니다. [`Deploy production`](../../.github/workflows/deploy-production.yml) 워크플로가 `release`에 푸시될 때마다 **모두** 배포하며, 이 워크플로와 `Deploy shared Supabase`는 다른 ref에서의 실행을 거부합니다. `main`에 머지하는 것은 배포가 아닙니다. 저장소 소유자가 `git fetch origin && git push origin <main revision>:release`로 배포하며, 이 명령이 `release`를 빨리 감기하고 배포합니다. 그때까지 `main`에는 공유 프로젝트에 없는 마이그레이션이 있을 수 있습니다. 모든 브랜치에 아래 단계를 따르십시오. 환경을 처음 구성한 사람에게 따로 물어볼 필요는 없습니다. 작성자가 아닌 팀원이 이 단계를 처음부터 끝까지 따라 해 본 적은 아직 없습니다([#141](https://github.com/snuhcs-course/swpp-2026-project-team-01/issues/141)).

**일회성 접근 권한.** 일반 경로에는 저장소 Actions 실행에 대한 읽기 권한(`gh run list`)이면 충분합니다. 아래의 수동 대체 절차에는 `justdodos-projects` 팀에 접근할 수 있는 Vercel 로그인도 필요합니다(`vercel whoami`, `vercel teams ls`). 저장소 소유자에게 요청하십시오.

**1. 풀 리퀘스트를 열기 전.**

- *마이그레이션.* [pg-delta 워크플로](../../AGENTS.md#supabase-schema-changes)로 생성하고 검토한 뒤 `supabase db push --remote`로 본인의 샌드박스에 적용합니다(위 스키마 흐름의 3단계). 브랜치의 마이그레이션을 공유 프로젝트에 푸시하지 마십시오. 마이그레이션 푸시와 Vercel 배포 사이의 몇 분 동안 **현재** 앱이 **새** 스키마 위에서 실행되므로, 마이그레이션은 이미 `release`에 있는 앱과 계속 동작해야 합니다. 열, 테이블, 함수는 한 풀 리퀘스트에서 추가하고, 이전 앱이 읽는 것을 삭제하거나 이름을 바꾸는 일은 그것을 읽지 않게 된 앱이 배포된 뒤의 별도 풀 리퀘스트에서만 합니다.
- *호스팅 Auth 구성.* `supabase config push`는 머지 시 `supabase/config.toml`이 선언한 모든 설정을 공유 프로젝트에 적용하므로, 이 파일의 변경은 운영 변경으로 취급하십시오.
- *환경 변수.* 웹과 에이전트 서비스는 하나의 Vercel 프로젝트에 속한 두 서비스이며 [`vercel.ts`](../../vercel.ts)가 `withEve`로 구성합니다. 별도의 eve 배포는 없고, 둘 다 프로젝트의 변수를 읽습니다. 새 이름마다 [`.env.example`](../../.env.example)에 추가한 다음, 저장소 소유자가 `findmeatime-release`의 Production에, Preview에도 필요하면 Preview에 설정하도록 요청합니다(`vercel env add <NAME> production`, `vercel env ls production`은 이름을 나열). 배포는 빌드 시점에 존재하는 값을 읽으므로 변수는 머지 **전에** 설정하십시오. 이후에 설정하면 재배포가 필요합니다(3단계).
- *필요하다면 Preview.* Vercel 프로젝트에는 Git 연결이 없어서 풀 리퀘스트가 Preview를 받지 못합니다. 브랜치에서 `--prod` 없이 `vercel deploy`를 실행하면 직접 만들 수 있습니다. Preview는 Preview 변수를 사용하며, 그 `DATABASE_URL`은 공유 프로젝트를 가리키고, 이메일이나 iMessage를 보내지 않으며, 작업 워커를 실행하지 않습니다. 마이그레이션이 아직 `release`에 없는 브랜치는 미리보기하지 마십시오. 공유 스키마에 그 마이그레이션이 없습니다. 대신 샌드박스를 사용하십시오.

**2. 머지와 릴리스.** 리뷰와 검사를 통과한 뒤 풀 리퀘스트를 `main`에 머지합니다. 저장소 소유자가 `release`를 그 머지를 포함하는 리비전으로 빨리 감기하면 `Deploy production`이 다음 순서로 실행되며, 한 단계가 실패하면 그 뒤의 모든 단계가 멈춥니다.

1. **Supabase**, 재사용 가능한 [`Deploy shared Supabase`](../../.github/workflows/deploy-shared.yml) 워크플로: `supabase link`, `supabase db push --remote --dry-run`(보류 중인 마이그레이션), `supabase db push --remote --yes`, 워커 URL과 시크릿을 Vault에 반영(`supabase db query --remote --yes`), 이어서 `supabase config diff --remote`와 `supabase config push --remote --yes`. Supabase CLI 3은 `--remote`를 주지 않으면 로컬 스택을 대상으로 하고, CI에서 `--yes` 없이 호스팅 프로젝트에 쓰는 것을 거부하므로 모든 호스팅 단계에 둘 다 붙습니다.
2. **Vercel**, Supabase 작업이 성공한 뒤에만: `npm ci`, 그다음 깨끗한 체크아웃에서 `vercel deploy --prod`(Vercel이 원격으로 빌드하며, [`.vercelignore`](../../.vercelignore)가 env 파일을 제외함), 이어서 `https://findmeatime.com/eve/v1/health`가 응답하는지 확인.

실행들은 하나의 동시성 그룹을 공유하며 진행 중인 실행을 취소하지 않지만, 더 새로운 푸시가 뒤에 대기하면 GitHub가 대기 중인 실행을 취소합니다. 각 단계는 보류 중인 것이 없으면 아무 일도 하지 않으므로, 더 새로운 실행이 모든 마이그레이션과 함께 더 새로운 리비전을 배포합니다.

**3. 반영되었는지 확인.**

- `gh run list --workflow deploy-production.yml --limit 5`가 릴리스된 리비전의 실행을 보여 주며, `gh run watch <run-id>`로 따라가고, `gh run view <run-id> --log-failed`로 실패 이유를 확인합니다.
- **Vercel** 작업의 요약에 커밋과 배포 URL이 나옵니다. **Supabase** 작업의 **Show pending migrations** 단계는 푸시된 항목을 나열하며, 이후 실행은 원격 데이터베이스가 최신이라고 보고합니다.
- `curl -fsS https://findmeatime.com/eve/v1/health`가 성공하고, 변경이 닿는 페이지가 두 origin 모두에서 응답합니다.
- 새 커밋 없이 재배포하려면(예: 변수를 바꾼 뒤) `release`에서 워크플로를 시작합니다: `gh workflow run deploy-production.yml --ref release`.
- 인수 증거를 만드는 배포는 [인수 기록](07_acceptance_record.md)에 리비전, 실행 또는 배포 ID, 명령, 결과와 함께 기록합니다.

**워크플로가 읽는 시크릿과 변수.** 이름만 적으며, 값은 팀의 비밀번호 관리자에 있습니다. `gh secret list`와 `gh variable list`로 확인합니다.

| 이름 | 종류 | 사용처 | 값 |
|---|---|---|---|
| `SUPABASE_ACCESS_TOKEN` | 시크릿 | Supabase 작업 | 공유 프로젝트에 접근할 수 있는 Supabase 액세스 토큰 |
| `SUPABASE_DB_PASSWORD` | 시크릿 | Supabase 작업 | 공유 데이터베이스 비밀번호 |
| `WORKER_URL` | 시크릿 | Supabase 작업(Vault) | `https://findmeatime.com/api/internal/jobs`. 이 값이나 `WORKER_SECRET`이 비어 있는 동안 Vault는 변경되지 않음 |
| `WORKER_SECRET` | 시크릿 | Supabase 작업(Vault) | Vercel Production의 `WORKER_SECRET`, 영문자, 숫자, `_`, `-` 중 최소 32자 |
| `GOOGLE_CLIENT_SECRET` | 시크릿 | Supabase 작업(config push) | Google OAuth 클라이언트 시크릿([호스트 로그인 값](#host-sign-in-values)) |
| `GOOGLE_CLIENT_ID` | 변수 | Supabase 작업(config push) | Google OAuth 클라이언트 ID |
| `SUPABASE_AUTH_SITE_URL` | 변수 | Supabase 작업(config push) | `https://findmeatime.com` |
| `SUPABASE_AUTH_ADDITIONAL_REDIRECT_URLS` | 변수 | Supabase 작업(config push) | 쉼표로 구분한 콜백 허용 목록([호스트 로그인 값](#host-sign-in-values)) |
| `VERCEL_TOKEN` | 시크릿 | Vercel 작업 | `findmeatime-release`를 소유한 Vercel 계정의 토큰 |
| `VERCEL_ORG_ID`, `VERCEL_PROJECT_ID` | 변수 | Vercel 작업 | `vercel link` 이후 `.vercel/project.json`에 있는 ID |

애플리케이션 자체의 런타임 변수(`DATABASE_URL`, `APP_ORIGIN`, `EVE_INTERNAL_SIGNING_KEY`와 `.env.example`의 나머지)는 GitHub가 아니라 Vercel 프로젝트에 있습니다. [연결되지 않은 발신자의 보관 텍스트](#daily-diagnostics)용 운영자 공개 키 `LINK_TEXT_PUBLIC_KEY`도 그중 하나이며 Production에만 설정합니다. 그 개인 키는 Vercel, GitHub, 배포용 공유 비밀번호 관리자 항목 어디에도 두지 않습니다.

**수동 대체 절차.** 이는 아무도 직접 배포하지 않는다고 헤더가 밝히는 워크플로에 대한 예외이며, 매번 저장소 소유자의 승인이 필요하고, 위의 예외들처럼 각 사용을 기록합니다. 워크플로가 이미 `release`에 있는 리비전을 배포하지 못할 때, 예를 들어 러너가 밀려 있을 때만 사용하십시오. 2026-11-23에 소유자가 CI 러너가 밀려 있는 동안 이 방식으로 `ae322b0e`를 배포했으며(소유자의 보고에 따름), 그 커밋에 대한 워크플로 실행은 취소됨으로 표시됩니다.

1. 더 오래된 리비전에 대해 진행 중이거나 대기 중인 `Deploy production` 실행이 없는지 확인합니다(`gh run list --workflow deploy-production.yml --status in_progress`, 그리고 `--status queued`로도 동일하게). 그런 실행은 취소하거나(`gh run cancel <run-id>`) 기다리십시오. 그렇지 않으면 내 배포 이후에 끝나 운영을 되돌릴 수 있습니다.
2. 공유 프로젝트에 해당 리비전의 마이그레이션이 이미 있는지 확인합니다. 같은 `supabase/` 트리를 가진 리비전에서 앞서 성공한 `Deploy production` 또는 `Deploy shared Supabase` 실행이 있어야 합니다. `gh workflow run deploy-shared.yml --ref release`를 시작해도 되지만 같은 러너를 기다리므로 러너가 밀려 있을 때는 도움이 되지 않습니다. 앱을 스키마보다 먼저 배포하지 마십시오. `supabase db push --remote`로 직접 푸시하는 마이그레이션에는 이전의 모든 예외가 그랬듯 소유자의 명시적 승인과 검토된 `--dry-run`이 필요합니다.
3. 작업 사본이 아니라 정확한 리비전의 깨끗한 체크아웃을 만듭니다. `git fetch origin`을 실행한 다음 `git worktree add --detach ../fmat-deploy <revision>`을 실행하고, 그 안에서 `npm ci`를 실행합니다.
4. 프로젝트에 연결(`npx vercel@65.7.0 link --scope justdodos-projects`, `findmeatime-release` 선택)하거나 `VERCEL_ORG_ID`와 `VERCEL_PROJECT_ID`를 export한 다음, 워크플로가 고정한 CLI 버전인 `npx vercel@65.7.0 deploy --prod --yes`를 실행합니다.
5. `https://findmeatime.com/eve/v1/health`와 변경이 닿는 페이지를 확인하고, 워크트리를 제거(`git worktree remove ../fmat-deploy`)하며, 배포를 인수 기록에 기록합니다. `release`에 다음으로 푸시하면 다시 워크플로를 통해 배포됩니다.

## Google 신원과 캘린더

MVP는 Supabase Auth를 통한 Google 전용 호스트 로그인을 요구합니다. 호스트 로그인과 요청자의 **Continue with Google**은 각각 하나의 동의 화면에서 신원 및 캘린더 스코프를 요청하지만, 신원 로그인, 호스트 자격, 호스트 캘린더 동의, 요청자 신원 미리 채우기, 요청자 캘린더 동의, 개인 에이전트 OAuth는 서로 별개의 인가 경계로 유지됩니다. 캘린더 스코프와 오프라인 접근은 Supabase Auth를 통해 전달하고, Google이 사용자가 스코프를 해제하도록 허용하는데 Supabase는 이를 전달하지 않으므로 부여된 스코프는 Google의 토큰 정보 엔드포인트에서 읽으며, 공급자 리프레시 토큰은 Supabase가 로그인 시점에만 반환하고 공급자 토큰을 갱신하지 않으므로 로그인 시점에 서버 측에 저장합니다. 호스트가 캘린더 스코프를 해제했거나 읽지 못한 경우에도 그 토큰을 봉인한 채로 보관합니다. Google은 첫 동의에서만 리프레시 토큰을 돌려주므로 로그인은 방문할 때마다 `prompt=consent`를 강제하지 않으며, 나중에 캘린더를 허용하는 호스트는 이미 토큰이 보관되어 있습니다. 예외는 iMessage 대화를 연결하는 로그인(iMessage 시작, Thyme의 로그인 링크, `return=imessage`)입니다. 이 로그인은 `prompt=consent`와 `include_granted_scopes=true`를 보내는데, 이 클라이언트를 이전에 승인한 Google 계정은 그렇지 않으면 리프레시 토큰 없이 로그인되어 iMessage에서 다시 캘린더를 요구받기 때문입니다([`imessage-onboarding-calendar-consent`](../../openspec/changes/imessage-onboarding-calendar-consent/proposal.md) D1, #407). 캘린더를 요청하는 그 밖의 로그인은 동의 화면을 건너뛰었다는 사실을 HTTP 전용 `fmat_auth_consent` 쿠키에 기록하며, 그 콜백이 모든 캘린더 스코프가 부여되었는데 사용 가능한 권한 부여가 없음(리프레시 토큰이 없거나 Google이 거부한 경우)을 발견하면 곧바로 `/auth/sign-in?consent=calendar`로 이어지므로, 그렇지 않으면 다시 요구받을 호스트만 두 번째 Google 화면을 봅니다(D3). 저장되는 스코프는 Google이 보고한 캘린더 스코프만 기록하며, 이를 생략한 이후의 동의가 아무것도 철회하지 않습니다. 이메일/비밀번호, 이메일 OTP, 매직 링크 호스트 로그인은 활성화하지 마십시오.

### Maps APIs (Routes, Geocoding, Places)

`GOOGLE_MAPS_API_KEY`는 Google Cloud 프로젝트 **Find Me a Time**(`findmeatime`)의 API 키 "Routes API key"입니다. 2026-12-10(#487)에 외부에서 실제 호출로 확인했습니다.

- **프로젝트에서 활성화되어 있고, 키의 API 제한도 허용함:** Routes API(`routes.googleapis.com`), Geocoding API(`geocoding-backend.googleapis.com`), Places API (New)(`places.googleapis.com`). 같은 키가 세 API를 모두 처리하므로 Vercel에 새 변수는 필요하지 않았습니다.
- **결제**가 프로젝트에 연결되어 있습니다(2026-12-10 이전에는 연결되지 않았으며, Geocoding API는 결제가 없으면 모든 호출을 거부합니다. Routes와 Places는 결제 없이도 응답했습니다).
- **한국에서 응답하는 범위:** Routes는 대중교통 경로를 반환하지만(강남역 → 홍대입구역, 강남역 → 역삼역), 도보와 자동차는 오류 없이 빈 목록을 반환합니다. 앱은 이런 구간을 추정할 수 없는 구간으로 처리합니다. Geocoding은 강남역을 찾고, Places (New) `searchNearby`는 그 근처의 지하철역을 찾습니다.
- **비용:** Geocoding과 Places는 호출당 과금되며, 대면 그룹 모임에서 참석자들 사이의 역을 찾을 때만 호출됩니다(`lib/server/place-lookup.ts`). 결제 계정의 예산 알림은 소유자가 설정할 일입니다.

### 호스트 로그인 값

2026-10-19에 [기반 변경](../../openspec/changes/archive/2026-11-24-application-foundation/design.md#12-authentication-details)이 기록했습니다.

- **OAuth 클라이언트.** Google Cloud 프로젝트 `findmeatime`의 웹 OAuth 클라이언트 하나가 모든 환경을 담당합니다. 그 ID와 시크릿은 `GOOGLE_CLIENT_ID`와 `GOOGLE_CLIENT_SECRET`이며, 로컬 스택은 루트 `.env`, 공유 프로젝트는 `GOOGLE_CLIENT_ID` GitHub 변수와 `GOOGLE_CLIENT_SECRET` GitHub 시크릿에 있고 배포 워크플로가 `supabase config push`로 기록합니다.
- **스코프.** Supabase Auth는 `openid`, `email`, `profile`을 요청하고, 애플리케이션은 `access_type=offline`과 함께 `https://www.googleapis.com/auth/calendar.calendarlist.readonly`(캘린더 목록)와 `https://www.googleapis.com/auth/calendar.events`(선택한 캘린더의 이벤트 읽기와 예약 이벤트 생성)를 추가합니다. 이들은 각각이 허용하는 API 메서드와 함께 [`lib/contracts/google-scopes.ts`](../../lib/contracts/google-scopes.ts)에 정의되어 있습니다. `calendar.events.freebusy`는 2026-11-02까지 요청되었다가 호출하는 곳이 없어 제거되었습니다. 이벤트를 읽을 수 없으므로 free/busy 전용 캘린더는 제외됩니다. 요청자 흐름은 `calendar.calendarlist.readonly`와 `calendar.events.readonly`를 요청합니다([`lib/server/requester-calendar.ts`](../../lib/server/requester-calendar.ts)). Google Cloud 동의 화면은 정확히 이 스코프들만 선언하며 Gmail 스코프는 없습니다.
- OAuth 클라이언트의 **승인된 리디렉션 URI**는 Supabase Auth 서버당 하나씩입니다.

  | 환경 | 리디렉션 URI |
  |---|---|
  | 로컬 스택 | `http://127.0.0.1:54321/auth/v1/callback` |
  | 공유 `anelszynxtvxoxqvzgqt`(릴리스 origin) | `https://anelszynxtvxoxqvzgqt.supabase.co/auth/v1/callback` |

  각 팀원의 샌드박스는 자신의 `https://<ref>.supabase.co/auth/v1/callback`을 추가합니다.
- **Supabase 사이트 URL과 리디렉션 허용 목록.** Supabase Auth는 허용 목록에 있는 애플리케이션 콜백으로만 돌려보냅니다. 공유 프로젝트는 정식 origin인 `https://findmeatime.com`을 사이트 URL로, `https://release.findmeatime.com/auth/callback`, `https://findmeatime.com/auth/callback`, `http://localhost:3000/auth/callback`을 허용 목록으로 사용하며, `SUPABASE_AUTH_SITE_URL`과 `SUPABASE_AUTH_ADDITIONAL_REDIRECT_URLS` GitHub 변수로 설정합니다. 로컬 스택은 루트 `.env`의 `http://localhost:3000`과 `http://localhost:3000/auth/callback`을 사용합니다. 샌드박스는 ref를 확인한 뒤 `supabase config push --remote=<sandbox ref>`로 같은 두 변수를 적용합니다.
- **애플리케이션 콜백.** `/auth/callback`은 항상 요청이 도착한 origin의 `/app`으로 돌려보냅니다. 취소되었거나 재생되었거나 다른 브라우저에서의 복귀는 세션을 만들지 않으며 `/app?sign_in=failed`로 이어집니다.
- **둘 이상의 origin.** 하나의 배포가 `https://findmeatime.com`(`APP_ORIGIN`, 정식 origin)과 `https://release.findmeatime.com` 같은 다른 origin을 `APP_ALLOWED_ORIGINS`에 쉼표로 나열해 제공할 수 있습니다. 나열된 각 origin은 스스로 로그인하고, Google에서 돌아오고, 교차 사이트 Origin 검사를 통과하며, (https에서) Secure 쿠키를 받습니다. 그 페이지는 나열된 다른 origin으로 post할 수 없습니다. URL이나 전달된 헤더에서 나열되지 않은 호스트로 주소가 지정된 요청은 421로 거부되며 절대 리디렉션되지 않습니다. 나열된 모든 origin의 `/auth/callback`을 `SUPABASE_AUTH_ADDITIONAL_REDIRECT_URLS`에 추가하십시오. 그렇지 않으면 Supabase Auth가 그 origin의 로그인을 사이트 URL로 보냅니다.
- **이메일 로그인.** `[auth.email] enabled = false`는 이메일 공급자를 비활성화하므로 이메일/비밀번호, OTP, 매직 링크 요청은 `email_provider_disabled`로 실패하고 메일을 보내지 않습니다. 호스팅된 Cloudflare SMTP 구성은 `config.toml` 밖에 있으며 푸시로 바뀌지 않습니다.
- **런타임 캘린더 접근.** Phase 2부터 웹과 에이전트 서비스는 설정이 캘린더를 읽거나 분석이 실행될 때 호스트의 저장된 권한 부여를 갱신하기 위해 `GOOGLE_CLIENT_ID`와 `GOOGLE_CLIENT_SECRET`(같은 클라이언트)도 읽습니다. 둘 다 Vercel Production에 설정하고 Preview에서는 설정하지 마십시오. Preview에서는 캘린더 단계가 구성 사용 불가를 보고합니다. `GOOGLE_OAUTH_TOKEN_URL`과 `GOOGLE_CALENDAR_API_URL`은 테스트와 로컬 실행을 대역(stand-in)으로 향하게 하며 운영 배포에서는 무시됩니다. 캘린더 스코프를 거절한 호스트는 `/auth/sign-in?consent=calendar`로 다시 연결하며, 이는 추가 리디렉션 URI가 필요 없습니다. 요청자 **Continue with Google**은 기본적으로 같은 클라이언트를 사용합니다. 그 권한 부여는 삭제 전용입니다. 종료, 링크 만료, **Disconnect**는 저장된 토큰을 삭제하고 Google의 철회 엔드포인트를 호출하지 않으므로, 클라이언트를 공유해도 호스트의 캘린더 권한 부여가 사라지지 않습니다. 따라서 호스트 클라이언트에는 리디렉션 URI `https://findmeatime.com/connections/google/callback`, `https://release.findmeatime.com/connections/google/callback`, `http://localhost:3000/connections/google/callback`과 동의 화면의 `calendar.events.readonly` 스코프도 필요합니다. `GOOGLE_REQUESTER_CLIENT_ID`와 `GOOGLE_REQUESTER_CLIENT_SECRET`은 선택 사항이며, 설정하면 웹 서비스와 작업 워커가 대신 그 클라이언트를 사용하고 같은 리디렉션 URI가 필요합니다. `GOOGLE_REQUESTER_AUTH_URL`과 `GOOGLE_TOKEN_INFO_URL`은 테스트와 로컬 실행을 대역으로 향하게 하며 운영 배포에서는 무시됩니다.
- **게시 상태.** 2026-11-29에 사용자가 보고한 대로 민감한 캘린더 스코프를 포함해 **In production**이며 Google의 **검증**을 받았습니다. 어떤 Google 계정이든 미검증 앱 경고 없이 로그인할 수 있고, 미검증 앱의 100명 상한은 더 이상 적용되지 않습니다. 동의 화면의 스코프, 로고, 이름 또는 승인된 도메인을 바꾸면 앱이 다시 검증 대상이 될 수 있으므로, 그런 변경 뒤에는 Google Cloud 콘솔의 검증 상태를 확인하십시오. 2026-11-29 이전에는 앱이 **Testing**이었고(2026-10-20 보고), 이 상태에서는 리프레시 토큰이 7일 뒤 만료되고 등록된 테스트 사용자만 로그인할 수 있었습니다.

검사에서는 OAuth 애플리케이션 소유권/게시 상태와 민감한 캘린더 스코프에 대한 Google 앱 검증, 정확한 콜백 URL, 최소 권한, 호스트 대 요청 연동 상태, 취소/재생/잘못된 브라우저 거부, 갱신, 연결 해제/재연결, 읽기 쉬운 실패를 기록해야 합니다. 호스트 캘린더 역할에는 실제 메타데이터/쓰기 권한이 필요합니다. 요청자 동의는 가용 시간 전용이며 호스트 자격이나 계정이 필요하지 않습니다. 암호화된 권한 부여는 서버 측에 보관하고, 어느 쪽 참여자의 비공개 일정도 상대에게 드러내지 않습니다.

## Cloudflare Email Service

연락처 인증, 비공개 복구, 확정된 예약 메시지 같은 트랜잭션 메일에는 발신자 `no-reply@findmeatime.com`으로 Cloudflare를 사용합니다. 승인된 통제 수신자를 사용해 발신자/도메인 소유권, API 권한, 전달 결과, 공급자의 재시도 한도를 검증합니다. API 수락과 받은편지함 전달은 서로 다릅니다.

Cloudflare가 전송을 거부하거나 서버 오류로 응답하면, `app.email_deliveries.evidence`가 `reason`, `httpStatus`와 함께 `providerErrors`, 즉 Cloudflare가 명시한 각 오류의 코드와 메시지(최대 5개, 주소는 마스킹)를 보관합니다. 원인을 찾으려면 읽기 전용 쿼리로 읽으십시오. Cloudflare는 예를 들어 HTTP 400에 `10001`(`invalid_request_schema`)과 `10202`(`email.invalid`)를 문서화하고 있습니다. 예약 확인에 들어가는 호스트의 한국어 이름처럼 출력 가능한 ASCII가 아닌 From 표시 이름은 RFC 2047 encoded-words로 전송합니다. Cloudflare가 그런 이름을 그대로 담은 모든 확인 메일을 거부했기 때문입니다([`email-refusal-details`](../../openspec/changes/email-refusal-details/proposal.md), #415).

[이메일 전달 계약](../../openspec/specs/email-delivery/spec.md#requirement-separate-transactional-sending-from-conversations)이 요구하는 대로, 해당되는 로그인 이외의 Supabase Auth 알림에는 Cloudflare 사용자 지정 SMTP를 사용합니다. 호스팅 Auth 인수 전에 선택한 프로젝트의 호스팅 SMTP 구성, 발신자/도메인, 해당 알림 라우팅을 검증하십시오. 현재 설정과 전달은 검증되지 않았습니다. 해당되는 운영 Auth 알림은 대체 발신자 없이 Cloudflare SMTP를 통해 `no-reply@findmeatime.com`을 사용해야 합니다. 해당하는 경우 통제된 알림 증거를 기록하십시오. SMTP 구성만으로는 받은편지함 전달이 증명되지 않습니다. 이는 Google 전용 로그인을 유지하며 이메일/비밀번호, 이메일 OTP, 매직 링크 로그인을 활성화하거나 비밀번호 재설정 로그인 여정을 추가하지 않습니다.

### 운영자 호스트 제어

별도의 관리자 CLI가 명시적인 환경과 운영자 권한으로 호스트 계정을 정지하고 복원하며, 이메일은 보내지 않습니다. 정지는 운영자의 남용 통제 수단이며 공유 호스트 자격 가드를 통해 효력이 발생합니다. 일반 JSON/로그에는 호스트의 비공개 데이터를 출력해서는 안 됩니다. 정지, 복원, 복구는 감사되며 서로 구별되는 상태입니다.

## AgentMail

요청자 대화 받은편지함, 스레드, 답장에는 AgentMail을 사용합니다. 받은편지함 할당/소유권, 웹훅 인증, 정확한 수신자 생성, 인증된 발신자 증거, 요청/스레드 등록, 중복 제거된 수신, 내구성 있는 디스패치, 발신 부모 이어가기, 철회/종료 동작을 검증합니다. 브라우저에서 만든 요청 등록과 함께 초기 이메일 접수도 필요하며, 후자만 구축해서는 채널을 완성할 수 없습니다.

선택된 주소는 표시 이름이 **Find Me a Time**인 **`findmeatime@agentmail.to`**입니다. 이는 모든 호스트와 요청을 위한 하나의 제품 받은편지함이며, 새 스레드는 제목의 `@handle`로 호스트를 지정하고 답장은 스레드 바인딩을 따릅니다([`requester-email-channel`](../../openspec/changes/archive/2026-11-24-requester-email-channel/proposal.md#decisions), D2). 받은편지함은 존재합니다. AgentMail은 2026-10-22에 만들어진 것으로 기록하고 있으며, 소유자가 2026-12-11에 이를 확인했습니다. 의도한 애플리케이션 리소스에 `AGENTMAIL_API_KEY`, `AGENTMAIL_POD_ID`, `AGENTMAIL_INBOX_ID`를 구성합니다. 범위를 좁힌 `inbox_read`, `message_read`, `message_send` 권한을 사용하고, 프로비저닝과 웹훅 관리는 운영자 자격 증명에 맡기십시오. 받은편지함이 생기면 운영자가 `{origin}/agentmail/webhooks/{receiverId}`(에이전트 서비스로 라우팅)에 대한 `message.received` 웹훅을 만들고, 웹훅의 서명 시크릿을 에이전트 서비스의 `AGENTMAIL_WEBHOOK_SECRET`으로 저장하며, `npm run admin -- email-receiver register --inbox <inbox> --webhook <webhook ID> --operator <name> --project <ref>`로 수신자를 기록합니다. 이 명령은 시크릿의 지문만 저장하고 그 받은편지함의 이전 수신자를 비활성화합니다. 테스트와 로컬 실행은 `AGENTMAIL_API_URL`로 API를 대역으로 향하게 하며, 운영에서는 무시되고 로컬 실행은 루프백 대역으로만 전송합니다.

사용자 지정 도메인은 유료 요금제에서 지원됩니다. `agents.findmeatime.com` 같이 별도로 등록한 서브도메인은 루트 도메인의 메일 라우팅을 분리한 채로 `hello@agents.findmeatime.com` 같은 주소를 호스팅할 수 있습니다. 이는 선택된 받은편지함이 아니라 선택적인 미래의 주소입니다. 전환하기 전에 AgentMail이 제공하는 정확한 DNS 레코드를 Cloudflare에 추가하고 도메인을 검증하며, Cloudflare 트랜잭션 전송과 기존 메일 레코드를 보존하십시오. [사용자 지정 도메인](https://docs.agentmail.to/custom-domains), [MX 공존](https://docs.agentmail.to/knowledge-base/mx-record-conflicts), [요금제 제공 여부](https://www.agentmail.to/pricing)를 참고하십시오.

### 2026-12-11 기준 상태

2026-12-11에 애플리케이션 키로 읽은 내용이며, [`host-email-cc`](../../openspec/changes/host-email-cc/tasks.md) 작업 1.2와 1.3을 위한 것입니다.

- **받은편지함:** 표시 이름이 **Find Me a Time**인 `findmeatime@agentmail.to`가 애플리케이션 키로 조회되는 유일한 받은편지함입니다.
- **웹훅:** 키로 조회되는 웹훅은 그 받은편지함의 `message.received`용 하나, `ep_3L4EdfyBC9kHEoyTTZsgCNWA0f6`(클라이언트 ID `fmat-production-receiver`)이며, URL은 `/agentmail/webhooks/pending`으로 끝나고 비활성으로 보고됩니다. 그래도 Production은 아래 테스트 메일을 처리하고 답장했으므로, 이 키로는 조회되지 않는 실제 전달 경로가 있습니다. 공유 프로젝트가 어느 수신기 ID를 갖고 있는지는 운영자 권한으로 읽어야 합니다.
- **요금제(Q3):** Production이 보낸 답장의 텍스트 부분에는 "Sent via AgentMail" 푸터가 없었습니다. 요금제 이름과 일일 전송 한도는 애플리케이션 키로 볼 수 없으며 AgentMail 콘솔에서 읽어야 합니다.

### 위임 점검(host-email-cc 작업 1.3)

소유자의 승인을 받아 2026-12-11에 실행했으며, 테스트 발신자 둘이 테스트용 Gmail 수신자 한 명에게 보냈습니다. 발신자는 Gmail 주소와, Google Workspace의 대학 주소(수신 MX는 다른 공급자이지만 발신은 Google을 거칩니다)입니다. Outlook은 소유자의 결정("Outlook은 확인하지 않는다")에 따라 점검하지 않았습니다.

| 점검 | 결과 |
|---|---|
| 받은편지함이 Cc에만 있음 | 두 발신자 모두에서 전달되었습니다. 수신된 메시지는 `to`를 수신자로, `cc`를 받은편지함으로 보고합니다. 둘 다 정렬된 DKIM으로 DMARC를 통과했습니다 |
| 받은편지함이 Bcc에만 있음 | 두 발신자 모두에서 전달되었습니다. AgentMail은 `bcc`에 받은편지함을 담고 `to`에는 담지 않으며 `cc`는 null입니다. 설계 2는 Bcc가 보고되지 않는다고 가정했습니다. 받은편지함이 `to`와 `cc` 어디에도 없는 메시지는 여전히 Bcc 경우입니다 |
| 명시적 `to`와 `cc`가 있는 `reply` | 수락되었습니다(200). 보낸 메시지의 `to`와 `cc`는 지정한 그대로이고, `In-Reply-To`와 `References`는 원본 메시지의 ID로, 제목은 `Re: <subject>`로 설정되며 원래의 AgentMail 스레드에 속합니다. 두 발신자의 메일함과 수신자의 Gmail 모두에서 원래 대화에 들어 있고 참조로 넣은 주소는 Cc에 있습니다. Workspace 발신자의 필터는 AgentMail의 답장 둘을 모두 스레드째 스팸으로 분류했습니다 |
| 같은 본문으로 `Idempotency-Key` 반복 | 같은 `message_id`로 200; 다시 보내지 않습니다 |
| 같은 키에 다른 본문 | 409 `IdempotencyKeyConflictError` |
| Production의 자체 처리(스위치 꺼짐) | 각 테스트 스레드는 발신자에게만 고정 답장 한 통("could not tell which host you want to meet")을 받았고 Cc는 없었습니다 |

Q1은 Gmail과 Google Workspace에 대해 답이 나왔습니다. Cc에만 있는 메일도 받은편지함에 전달되고, 명시적 수신자가 있는 답장은 발신자와 참조된 수신자 모두에게 스레드로 묶입니다. Outlook의 스레딩은 확인하지 않았습니다. Workspace 도메인은 답장을 스팸으로 분류할 수 있고, 호스트에게는 Thyme가 조용해진 것으로 보일 것입니다. 스위치를 켜기 전에 사용자 지정 발신 도메인이 필요한지는 소유자가 결정합니다.

재시도하기 전에 실제 멱등성/조정(reconciliation) 한도를 기록하십시오. 공급자 수락, 서명된 수신 픽스처, 실제 다중 턴 받은편지함 전달은 서로 별개의 인수 증거입니다. 호스트 비공개 이메일은 초기 릴리스 밖의 제안된 확장으로 유지합니다.

## Photon

Photon Spectrum은 iMessage 전송 수단입니다. Phase 6 스파이크는 내구성 있는 수신, 확인 응답, 정확한 발신자 신원, 복구를 근거로 eve의 기본 `photonIMessageChannel` 대신 애플리케이션 소유 어댑터를 선택했습니다([`host-imessage-channel` 설계 1](../../openspec/changes/archive/2026-11-24-host-imessage-channel/design.md#1-the-transport-spike-and-the-adapter), D1). 기본 채널은 아무것도 저장하지 않은 채 프로세스 내 디스패치 후에 웹훅에 응답하고, iMessage 스레드마다 eve 세션을 하나씩 유지하며, 아웃박스가 없습니다. `{origin}/photon/webhook`(에이전트 서비스로 라우팅)의 수신기는 `X-Spectrum-Webhook-Id`를 `PHOTON_WEBHOOK_ID`와, `X-Spectrum-Signature`(`v0=`과 `PHOTON_WEBHOOK_SECRET` 하에서 `v0:{X-Spectrum-Timestamp}:{raw body}`의 16진수 HMAC-SHA256, 300초 이내)를 대조하고, `200`으로 응답하기 전에 수신 기록을 저장합니다. 발신 메시지는 `PHOTON_PROJECT_ID`와 `PHOTON_PROJECT_SECRET`으로 Spectrum SDK(`@spectrum-ts/core`와 `@spectrum-ts/imessage` 12.14.0)를 사용하며, 테스트와 로컬 실행은 대신 `PHOTON_API_URL`을 루프백 대역으로 향하게 합니다. 회선 하나인 프로젝트 하나(D7)이며 그 번호는 `PHOTON_LINE_NUMBER`이고, `PHOTON_FALLBACK_DAILY_LIMIT`(기본 20)은 대체 코드의 신규 대화를 회선당 롤링 하루 기준으로 제한합니다. 발신자 식별자(D2)는 Photon의 `message.sender.id`로, E.164 번호 또는 Apple ID 이메일이며 정확히 비교하고 해시 및 봉인된 형태로만 저장합니다. iMessage의 직접 대화(`space.type = "dm"`)만 인정됩니다. Photon은 프로젝트에서 활성화된 모든 플랫폼(WhatsApp Business 포함)을 하나의 웹훅으로 전달하며, 수신기는 `platform`이 iMessage가 아닌 이벤트에는 확인 응답만 하고 무시합니다. 이 사실들은 Photon의 문서, SDK, eve의 번들 어댑터에서 얻은 것이며, 회선 프로비저닝, 웹훅 등록, 실제 iPhone에서의 식별자 확인은 아직 열려 있는 운영자 단계입니다.

### 첫 메시지와 호스트 온보딩

Photon의 전달률 지침은 수신 우선을 기본으로 합니다. 인증된 활성 호스트가 **Connect iMessage**를 누르면 일회용 연결 코드가 발급되고 곧바로 입력창에 회선 번호와 연결 메시지가 채워진 Messages가 열립니다(iOS는 `sms:<number>&body=<text>`를, Android는 `sms:<number>?body=<text>`를 기대하며, 데스크톱에서는 번호, 코드, **Copy**, iOS 딥링크의 QR 코드가 있는 인라인 카드가 나오고, Mac에서는 **Open Messages on this Mac**도 나타납니다. 미리 채워진 입력과 QR 코드는 실제 iPhone에서 검증하십시오). 호스트가 자신의 iMessage에서 코드를 보내면 그 도착으로 발신자가 즉시 연결되므로([`link-on-code`](../../openspec/changes/link-on-code/proposal.md#decisions) D1) 서비스의 첫 메시지는 답장이 되며, 시작한 브라우저는 마스킹된 발신자와 **Not my number — unlink**를 보여 줍니다. 서비스가 보내는 여섯 자리 대체 코드는 제공하지 않습니다([`host-imessage-channel`](../../openspec/changes/archive/2026-11-24-host-imessage-channel/proposal.md#decisions) D16). 2026-10-20 스파이크에서 Photon의 공유 회선은 먼저 메시지를 보낸 적 없는 번호로의 모든 첫 메시지를 거부했으므로(`Target not allowed for this project`), 서비스는 먼저 문자를 보내지 않습니다. 랜딩의 iMessage 시작(`/?flow=imessage`, D15)은 로그인 전에 같은 코드를 받으며 `fmat_imessage_start` 쿠키를 통해 브라우저가 소유하고, 이에 대한 Thyme의 답장은 토큰 키로 서명한 로그인 링크(`/imessage/continue`, D19)를 담으므로 Photon 변수가 더 필요하지 않습니다. 랜딩의 시작은 그 브라우저의 Google 로그인 시점이나 Thyme의 로그인 링크에서만 연결되고(`link-on-code`의 D5), `/app`의 시작은 코드가 도착할 때 연결되며, 코드 없이 iMessage로 먼저 하는 소개는 브라우저 인계로 이어지고 비공개 접근은 부여하지 않습니다. 두 경로에서 잘못되었거나 만료되었거나 재생된 코드, 다른 번호에서 보낸 코드, 재전송 한도, 불확실한 전달, 도착 시 연결, **Not my number — unlink**를 테스트하십시오. 코드는 웹 대화록과 모델 컨텍스트 밖에 두고(채널이 어떤 모델 턴보다 먼저 수신 연결 메시지를 소비함), 마스킹된 발신자/상태만 표시합니다.

통제된 iPhone에서 요청 선택, 비공개 논의, 수정, 정확한 제안의 승인/거절을 검증하십시오. 지원되지 않는 수신자/그룹은 비공개 상태를 받아서는 안 됩니다. 실제 기기/클라이언트 버전을 기록하십시오. 전송 성공만으로는 기기 수신이나 귀속을 증명할 수 없습니다.

### 공유 회선과 등록 사용자

운영 프로젝트는 Photon의 Free 요금제를 사용하며, 이 요금제의 iMessage 회선은 공유입니다. 공유 회선은 등록된 프로젝트 사용자의 메시지만 전달하고 그들에게만 보냅니다([문제 해결](https://photon.codes/docs/spectrum-ts/troubleshooting/imessage), 이슈 #94). 따라서 모든 iMessage 연결 시작은 먼저 사용자의 번호를 묻고, 프로젝트 자격 증명으로 `POST https://spectrum.photon.codes/projects/{projectId}/users/`를 통해 공유 사용자로 등록합니다. 그다음 코드는 Photon이 반환하는 `assignedPhoneNumber`로 주소가 지정되며, 이는 시도에 `imessage_links.line_number`로 보관됩니다([`imessage-number-registration`](../../openspec/changes/archive/2026-11-24-imessage-number-registration/proposal.md#decisions) D1, D2). `PHOTON_LINE_NUMBER`는 iMessage를 켜기만 합니다. Free 요금제는 등록 사용자 10명, Pro는 100명을 허용하며([요금](https://photon.codes/pricing)), 가득 찬 프로젝트는 새 번호를 거부합니다. 등록 사용자는 `photon spectrum users ls --project <id>`로 읽습니다. 전용 회선(Business)에는 그런 목록이 없습니다.

2026-11-04부터 모든 WhatsApp 연결 시작(호스트의 연결 단계와 Connect WhatsApp 카드, `/?flow=whatsapp`, 게스트의 **Get updates in WhatsApp**)은 입력한 번호를 같은 방식으로 등록하므로([`guest-whatsapp-link`](../../openspec/changes/archive/2026-11-24-guest-whatsapp-link/proposal.md#decisions) D3), WhatsApp 시작마다 프로젝트 사용자도 하나씩 소모됩니다. 응답의 `assignedPhoneNumber`는 iMessage 풀 번호이며 버려집니다. WhatsApp 시도는 `line_number`를 보관하지 않고(검사로 강제됨), 그 코드는 `PHOTON_WHATSAPP_NUMBER`로 주소가 지정됩니다. Free 요금제에서 WhatsApp Business 발신자에 대해 Photon이 이 등록을 요구하는지, 수락하는지, 무시하는지는 검증되지 않았습니다.

### 그룹 대화

제안된 [`imessage-group-chats` 변경](../../openspec/changes/imessage-group-chats/proposal.md#decisions)은 Photon 회선이 들어 있는 iMessage 그룹에 KakaoTalk 그룹이 받는 것과 같은 기능을 하나의 스위치 뒤에서 제공합니다.

- `IMESSAGE_GROUPS`: `off`(기본값이며, 그 밖의 모든 값도 `off`로 취급), `chat`, `meetings`([설계 7](../../openspec/changes/imessage-group-chats/design.md#7-the-switch)). `off`이면 iMessage 그룹은 아무것도 받지 못합니다. 그룹에서 보낸 연결 코드는 답장 없이 그 시도를 무효로 하고, 그 밖의 모든 그룹 메시지는 수신 기록으로 저장된 뒤 무시됩니다. `chat`은 그룹에 그룹 대화를 제공하고 `meetings`는 방 미팅까지 제공하지만 둘 다 아직 구현되지 않았으므로, 변경의 작업 2~5가 들어오기 전에는 아무것도 설정하지 마십시오. 이 스위치는 `KAKAOTALK_ROOM_MEETINGS`와 독립적입니다. 아래의 기기 확인과 변경의 Q1~Q3에 대한 팀의 답이 나오기 전에는 모든 공유 환경에서 꺼 두십시오.
- **수신기가 그룹에서 보관하는 것.** 그룹(`space.type = "group"`)에서 회선 자신의 번호는 `PHOTON_LINE_NUMBER`가 아니라 그 스페이스의 `phone`, 곧 회선을 추가한 사람에게 배정된 풀 번호입니다. 그 번호에 대한 멘션은 위치로만 줄이고 그 구간은 공백 하나로 바꿉니다. 그 밖의 모든 멘션 구간은 보낸 사람의 폰이 그 멤버를 어떻게 표시하든 그대로 드러나므로, 텍스트를 봉인하기 전에 `@멤버`로 바꿉니다([설계 4](../../openspec/changes/imessage-group-chats/design.md#4-calls)). 멘션 주소는 Spectrum SDK가 두는 `message.mentions`에서, 또는 `message.content.mentions`에서 읽으며 저장하지 않습니다. 오프셋은 UTF-16 코드 단위로 읽으며, 위치를 정확히 정할 수 없는 멘션이 하나라도 있는 텍스트는 아예 보관하지 않습니다. 멤버십 메시지(`addMember`, `removeMember`, `leaveSpace`)는 종류, 지명한 멤버 수, 회선이 그중 하나인지 여부로만 줄입니다.
- **기기 확인(작업 1.2).** 아직 실행하지 않았습니다. 공유 회선에서는 등록된 사용자의 메시지만 프로젝트에 도달한다고 문서에 나와 있으므로, 등록하지 않은 멤버의 메시지가 `/photon/webhook`에 도달하는지, 회선이 누군가 추가한 그룹(SMS 멤버 포함)에 글을 올리고 나갈 수 있는지, 멤버십 메시지가 웹훅에 도달하는지는 알려져 있지 않습니다. 소유자가 실제 iPhone에서 `scripts/photon-group-probe.ts`(`watch`, `members`, `send --yes`, `leave --yes`)로 확인을 실행하고, 그 결과는 여기에 기록합니다.

### 표시 이름, 연락처 카드, 프로필 동기화

Photon의 [전달률 지침](https://photon.codes/docs/best-practices/imessage-deliverability.md)이 권하듯 연결 후 환영 메시지 뒤에 보류해 두었다가 연락처 카드를 한 번 공유하고, 다른 공유를 위한 호스트 동작으로 선택 사항인 **Add to contacts**를 제공합니다. 각각 Spectrum SDK를 통해 네이티브 연락처 카드 공유를 하나씩 큐에 넣습니다([`host-imessage-channel` 설계 11과 18](../../openspec/changes/archive/2026-11-24-host-imessage-channel/design.md#18-read-marks-typing-tapbacks-and-the-contact-card-after-linking-d20d22)). 읽음 표시, 입력 중 말풍선, 감사 탭백은 같은 SDK를 통해 최선 노력(best-effort) 아웃박스 신호(`space.read`, `space.startTyping`, `message.react`)로 전달됩니다. 실제로 선택한 경로를 고정하고 공급자의 수락/불확실성을 사실대로 보고하십시오. 수신자가 저장 여부를 선택하며, 제품은 표시되는 이름을 약속하거나 연락처 카드로부터 신원/동의를 추론할 수 없습니다. 지원한다고 주장하기 전에 실제 계정 프로필과 실제 기기에서의 표시를 독립적으로 검증하십시오.

### SMS와 10DLC 캠페인

사용자는 2026-11-25에 Beta 대시보드에서 Photon의 10DLC SMS 캠페인 등록을 시작했으며, 사용 사례는 **Account notifications**와 **Customer support**로 제출 후에는 변경할 수 없습니다. 2026-11-26에 사용자는 SMS 채널을 다시 범위에 넣었으며([#489](https://github.com/snuhcs-course/swpp-2026-project-team-01/issues/489), [#90](https://github.com/snuhcs-course/swpp-2026-project-team-01/issues/90)을 뒤집음), 채널 자체는 별도의 OpenSpec 변경으로 도착하고 그때까지 SMS는 전송되지 않습니다. [#488](https://github.com/snuhcs-course/swpp-2026-project-team-01/issues/488)은 Photon의 [옵트인 폼](https://photon.codes/docs/beta/messaging/sms/10dlc/opt-in-form.md), [개인정보 처리방침](https://photon.codes/docs/beta/messaging/sms/10dlc/privacy-policy.md), [거절 코드](https://photon.codes/docs/beta/messaging/sms/10dlc/rejection-codes.md) 페이지(2026-11-26에 읽음)를 따라 통신사가 검토하는 공개 페이지를 준비했습니다.

- **옵트인 폼(803, 806).** 모든 번호 입력란(`NumberForm`: `/app` 연결 단계, 랜딩의 iMessage 및 WhatsApp 시작, Connect iMessage 또는 WhatsApp 카드, 게스트의 **Get updates**)에는 별도의 SMS 동의 체크박스가 하나씩 있으며, 기본값은 해제, 필수 아님이고, 캠페인의 동의 문구를 한 글자도 바꾸지 않고 담으며 `/privacy-policy`와 `/terms-of-service`로의 링크를 둡니다. 캠페인의 **How people opt in and out** 항목에 쓸 공개 옵트인 경로는 로그인 전에 폼을 보여 주는 랜딩의 **Onboard with iMessage**, `https://findmeatime.com/?flow=imessage`입니다. 동의 문구나 사용 사례가 바뀌면 캠페인, 폼, 두 정책 페이지를 함께 바꾸십시오. 폼은 모든 서비스 화면과 마찬가지로 영어로만 제공됩니다(`localeOf`는 항상 영어로 응답). SMS 약관의 한국어 문구는 한국어 정책 페이지에 있습니다. 제출 버튼은 Photon의 예시 폼처럼 체크박스를 따릅니다. 랜딩의 iMessage 및 WhatsApp 시작은 예전에 "By sending, you agree to get texts"라고 말했으나, 이제는 iMessage 메시지를 말하므로 체크박스가 유일한 SMS 동의입니다.
- **선택은 아직 저장되지 않습니다.** 폼은 선택을 제출 핸들러에 넘기지만 어느 연결 경로도 이를 기록하지 않습니다. 연결 시도는 입력한 번호를 보관하지 않으므로([공유 회선과 등록 사용자](#shared-lines-and-registered-users) 참고), 동의 행에는 귀속될 번호가 없습니다. SMS 채널의 변경은 첫 문자 전에 번호, 동의, 그 시각, 동의 문구의 버전을 저장하고, `/privacy`가 사람들에게 알리는 대로 그 전에 연결된 번호는 다시 물어야 합니다. 여기에는 기억해 둔 번호를 선택 없이 다시 보내는 랜딩 시작의 재시도(`imessage-start.tsx`의 `postStart`)도 포함됩니다. Photon의 폼 페이지는 폼이 동의를 기록해야 한다고 하므로, SMS가 시작될 때 선택이 번호와 함께 기록된다고 캠페인의 **How people opt in and out**에 명시하십시오.
- **개인정보 처리방침(805, 852).** `/privacy`(그리고 같은 고지를 제공하는 `/privacy-policy`)에는 번호 입력란의 선택은 보관되지 않는다는 점, SMS 자체는 별도의 동의 상자 뒤에서 연결된다는 점, 4년간의 동의 기록을 말하는 **Text messages (SMS)** 섹션이 있으며, "Mobile information will not be sold or shared with third parties for promotional or marketing purposes."라고 밝히고 문자를 전달하는 공급자 외에는 SMS 옵트인 데이터와 동의를 모든 공유에서 제외합니다. Google Analytics 문구는 Analytics가 전화번호를 보지 않는다고 말합니다. 처리자 목록에는 [SMS Gate](#sms-gate) 게이트웨이 폰, 통신사, 선택적 종단 간 암호화를 갖춘 SMS Gate의 릴레이가 명시되며, 보존 섹션에는 폰 자체의 사본이 명시됩니다.
- **약관(806).** `/terms-of-service`에는 **Text messages (SMS)** 섹션이 있습니다. 전송되는 내용, 메시지 빈도, 메시지 및 데이터 요금, 수신 거부를 위한 STOP 답장, 도움을 위한 HELP 또는 `support@findmeatime.com`, 통신사의 책임 문구를 담습니다.
- **브랜드 웹사이트(804, 807).** 랜딩의 푸터는 사업체 이름, 운영 주체(스톡데일랩스), `support@findmeatime.com`을 보여 줍니다.
- **키워드 응답.** `lib/server/imessage-commands.ts`는 이미 iMessage, WhatsApp에서 `stop`과 `help`에 답합니다. Photon이 캠페인의 키워드 응답으로 SMS의 STOP, HELP, START에 답하는지는 문서화되어 있지 않습니다. 문자 하나에 응답이 두 번이 아니라 한 번만 가도록 SMS 변경에서 확정하십시오.

아직 열려 있는 운영자 단계: 캠페인의 옵트인 항목에 쓸 체크박스가 있는 폼의 공개 스크린샷, 그리고 캠페인 재제출입니다. 사용자의 승인 없이 에이전트 세션에서 Photon 프로젝트, 회선, 캠페인을 절대 변경하지 마십시오.

### 참고 자료

iMessage 채널에 대한 Photon과 eve 문서입니다. Phase 6은 Spectrum SDK, eve의 번들 어댑터, Photon의 웹훅 문서에 의존했으며 아래의 처음 세 페이지는 읽지 않았습니다. 다섯 개 모두를 기준으로 채널을 검토하는 일이 [이슈 #80](https://github.com/snuhcs-course/swpp-2026-project-team-01/issues/80)입니다.

- [Spectrum iMessage provider](https://photon.codes/docs/spectrum-ts/providers/imessage.md): 공급자의 메시지, 스페이스, 발신자 모델, 회선, 지원되는 콘텐츠.
- [Chat SDK integration](https://photon.codes/docs/integrations/chat-sdk): 애플리케이션 소유 어댑터의 대안인 Chat SDK 어댑터를 통한 Photon.
- [eve Photon channel](https://eve.dev/docs/channels/photon): eve의 기본 `photonIMessageChannel`로, [`host-imessage-channel` 설계 1](../../openspec/changes/archive/2026-11-24-host-imessage-channel/design.md#1-the-transport-spike-and-the-adapter)(D1)이 채택하지 않았습니다.
- [Photon documentation index](https://photon.codes/docs/llms.txt)와 [Photon site index](https://photon.codes/llms.txt): [webhook events](https://photon.codes/docs/webhooks/events.md)와 [iMessage deliverability](https://photon.codes/docs/best-practices/imessage-deliverability)를 포함해 모든 문서 페이지를 나열한 기계 판독용 목록.

## Photon SMS

사용하지 않습니다. 2026-11-26에 [`sms-channel` 변경](../../openspec/changes/sms-channel/proposal.md)은 아래 스파이크에서 Photon의 SMS가 미국 번호에만 도달하고 그것도 10DLC 캠페인이 승인된 뒤에만 가능하다는 것이 드러난 뒤 SMS를 Android 게이트웨이 폰(SMS Gate)으로 옮겼습니다. 캠페인 "Find Me a Time scheduling"은 2026-11-26에 제출되어 검토 중이며, 유지할지 철회할지는 사용자의 결정입니다. 이하는 Photon의 SMS를 확인한 그대로 기록합니다. 이는 iMessage와 WhatsApp이 쓰는 Spectrum 호스트 `spectrum.photon.codes`가 아니라 `https://api.photon.codes/v1`의 Photon Beta(2.0) API에서 동작합니다. Beta 프로젝트는 `FineMeatime`(`pho_prj_01m6h26pn8fap8znkf4rc98v53`)이며 `app.beta.photon.codes`의 Beta 대시보드에 있습니다. API의 OpenAPI 문서는 `https://api.photon.codes/openapi.json`입니다.

### 스파이크, 2026-11-26

`sms-channel`의 작업 1.3과 1.4로, 프로젝트 API 키 `sms-spike`(30일, `project:read`, `project:write`, `messages:read`, `platforms:read`)를 사용해 실제 API에 대해 실행했습니다. 키는 무시되는 로컬 파일에 있으며 어떤 환경 변수에도 없습니다.

**번호.** 프로젝트는 이미 미국 지역 번호 하나 `+1 415-718-0442`(리소스 `pho_res_01m6h2cxvfe07r4n27r9bwzzgt`, 유형 `voip_line`, 기능 `sms`와 `pstn_voice`, 2026-11-03부터 활성)를 소유하고 있습니다. 번호를 새로 구매하지는 않았습니다. Photon은 미국 번호만 판매합니다(`countryCode`는 상수 `US`).

**10DLC 상태.** `GET /v1/projects/{id}/platforms/sms/lines/{resourceId}/campaign`은 `campaign: null`, `eligibility: "blocked"`, `reasonCode: "SMS_CAMPAIGN_NOT_ASSIGNED"`로 응답합니다. 브랜드 "Find Me A Time"(Personal, 개인사업자)는 검증되었습니다. 이 스파이크 시점에는 제출된 캠페인이 없었습니다. 캠페인이 승인되면 `PUT …/sms/lines/{resourceId}/campaign`으로 회선에 할당됩니다.

**전송.** 전송에는 세 번의 호출이 필요하며 각각 `Idempotency-Key` 헤더를 붙입니다.
1. `{ "platform": "sms", "handle": "<E.164>" }`로 `POST /v1/projects/{id}/users`. 사용자를 생성하거나 가져옵니다. 우리 번호에는 `details.resourceId`가 있는 `kind: "agent"`를 반환합니다. 사람에게는 `details`에 통신사 조회(`countryCode`, `nationalFormat`, `carrier`(`name`, `lineType`, `mobileCountryCode`, `mobileNetworkCode`))가 담긴 `kind: "human"`을 반환합니다.
2. `{ "platform": "sms", "participantIds": [agent, human] }`로 `POST /v1/projects/{id}/spaces`. `direct` 스페이스를 반환하며, 같은 참여자에 대한 반복 호출은 같은 스페이스로 수렴합니다.
3. `{ spaceId, senderId: <agent user>, content: { type: "text", format: "plain", text } }`로 `POST /v1/projects/{id}/messages`. `project:write`가 필요합니다.

프로젝트 API 키는 `project:write`를 가지고 있습니다. `messages:write` 권한은 없습니다.

**캠페인 이전의 결과.** 한국(`+82`) 휴대전화 번호로의 전송은 `409`와 문제 코드 `SMS_CAMPAIGN_NOT_ELIGIBLE`("The sender campaign is not eligible for these recipients")로 거부되었습니다. API는 규칙을 문서화하고 있습니다. "campaign eligibility is required unless every recipient is in-network". "in-network"는 정의하지 않습니다. Photon의 SMS 플랫폼은 스스로를 "Carrier text messaging to US mobile numbers"라고 설명합니다. 미국 캠페인이 승인된 뒤 `+82`가 전송 가능해지는지는 아직 열려 있습니다. 승인 후 다시 테스트하십시오.

**캠페인 이전의 수신.** 사용자가 한국과 미국 휴대전화에서 그 번호로 문자를 보냈습니다. `platform=sms`, `resourceId`, `createdSince` 필터를 쓰든 안 쓰든 어느 문자도 `GET /v1/projects/{id}/messages`에 나타나지 않았습니다. 회선이 차단된 동안 수신 SMS는 프로젝트에 도달하지 않습니다. 읽을 오류가 없으므로 이는 그 부재로부터 추론한 것입니다.

**웹훅 이벤트.** `GET …/webhooks/event-types?apiVersion=2026-07-01`은 통화 및 외부 웹훅 이벤트 외에 `message.received`, `message.accepted`, `message.dispatched`, `message.delivered`, `message.failed`, `space.updated`, `space.typing.updated`, `platform.connection.status.changed`, `platform.sending.paused`, `platform.sending.resumed`를 나열합니다. 따라서 전달 결과는 이벤트로 도착합니다. `message.received` 스키마에는 다른 플랫폼과 같은 필드를 가진 SMS 변형이 있습니다.
- `id`, `platform: "sms"`, `status`;
- `sentBy`와 `receivedBy`, `id`, `handle`(E.164), `kind`, `details`를 가진 사용자;
- `id`, `kind`(`direct` 또는 group), `participantIds`를 가진 `space`;
- `content`, `timestamps`, `acceptance`, `failure`.

대상(destination)은 Standard Webhooks로 서명됩니다.

**아직 열려 있음. 캠페인이 승인되고 할당된 뒤 다시 테스트:** 수신 도착과 그 이벤트, STOP/HELP/START 전달, `+82`로의 전달, 수신 거부한 수신자에 대한 문제 코드, 메시지당 가격.

## SMS Gate

[`sms-channel` 변경](../../openspec/changes/sms-channel/proposal.md)은 안드로이드 폰 한 대에서 클라우드 모드로 동작하는 [SMS Gate](https://docs.sms-gate.app/)(capcom6/android-sms-gateway)를 통해 SMS를 주고받습니다. 사용자는 이 수업 프로젝트에 한해 통신사 약관 위반 위험을 감수하기로 했습니다([제안서](../../openspec/changes/sms-channel/proposal.md)).

### 게이트웨이 폰, 2026-11-30

- **기기와 SIM.** 삼성 폰(SMS Gate는 `samsung/r0qksx`로 보고함)과 전용 LG U+ SIM입니다. 번호는 `SMS_NUMBER`이며 이 문서에는 적지 않습니다.
- **앱.** [GitHub 릴리스](https://github.com/capcom6/android-sms-gateway/releases/latest)의 APK로 설치했으며 Google Play에는 없습니다. 삼성의 **Auto Blocker**를 끄기 전에는 설치가 거부되므로 끄고 설치한 뒤 다시 켜십시오.
- **설정.** 클라우드 서버 켬, **Start on boot** 켬, 배터리 사용 제한 없음입니다. 웹훅 서명 키와 종단 간 암호문(passphrase)을 설정했습니다. **Content Provider Monitoring**(받은 메시지함 감시)은 켜져 있습니다. 하트비트는 5분마다 도착했습니다.
- **자격 증명.** 클라우드 사용자 이름, 비밀번호, 기기 ID는 앱의 홈 화면에 표시됩니다. 이를 사용한 `GET /3rdparty/v1/devices`는 기기 하나를 나열하며, 그 `id`가 `SMSGATE_DEVICE_ID`입니다.
- **버전.** 긴 답장은 텍스트만 담은 MMS로 나가며, 이는 SMS Gate 1.74.0 이상이 필요합니다([긴 답장](#긴-답장-2026-12-04)).
- **아직 기록하지 않음:** 요금제의 일일 전송 한도와 국제 SMS 지원 범위, SMS Gate의 로컬 기록 설정, 메시지 앱의 오래된 대화 삭제(작업 1.2).

### 스파이크, 2026-11-30

`sms-channel`의 작업 1.3으로, 클라우드 자격 증명을 사용해 `https://api.sms-gate.app/3rdparty/v1`에 대해 실행했습니다. 이벤트는 Cloudflare 퀵 터널 뒤의 임시 로컬 수신기로 전달되었고, 수신기가 모든 서명을 검사했습니다. 모든 테스트 문자는 게이트웨이에서 자기 번호로 보냈으므로, 다른 번호의 발신자는 아직 확인해야 합니다.

- **웹훅 등록.** `{ url, event }`로 `POST /3rdparty/v1/webhooks`는 `201`로 응답하며 호출당 이벤트 하나이고, `GET`은 기기 ID 없이 목록을 반환합니다. 서비스가 실행 중일 때 한 등록은 **STOP SERVICE** 후 다시 시작해야 폰이 반영합니다. 나중에 등록한 `mms:*` 이벤트는 재시작 전까지 오지 않았습니다.
- **서명.** 모든 이벤트에 `X-Signature`와 `X-Timestamp`가 있었으며, 원본 본문 뒤에 타임스탬프를 이어 붙인 값의 16진수 HMAC-SHA256이 매번 일치했습니다.
- **전송.** `{ id, textMessage: { text }, phoneNumbers, withDeliveryReport: true }`로 `POST /3rdparty/v1/message`는 `202`와 상태 `Pending`으로 응답하며 우리 `id`를 유지합니다. 메시지는 2초 안에 `Sent`에 도달했습니다. 202자의 한국어 문자는 SMS 4개 조각으로, 90자는 2개로 나갔습니다(`sms:sent.partsCount`).
- **전달 보고 없음.** 다섯 번의 전송 모두 전달 보고를 요청했지만 `sms:delivered`는 나오지 않았습니다. 이 통신사에서는 `Sent`가 기대할 수 있는 마지막 상태입니다.
- **짧은 수신 문자.** `payload.message`를 가진 `sms:received`로 도착합니다. `sender`는 국내 형식(`010…`)이고 `recipient`는 E.164입니다.
- **긴 수신 문자.** 폰은 한국어 70자를 넘는 문자를 LMS로 보내며, 이는 MMS로 전달됩니다. 크기, 제목, 트랜잭션 ID(텍스트는 없음)를 가진 `mms:received`로 도착하고 1초 안에 `mms:downloaded`가 이어지는데, 그 `body`에 전체 텍스트가 들어 있습니다. 삼성의 기본 제목은 `제목없음`이며 `attachments`는 비어 있었습니다. 이 경우 두 SMS 이벤트는 발생하지 않습니다. `payload.messageId`는 두 MMS 이벤트에서 서로 다르므로 수신 기록은 이벤트 `id`를 키로 삼습니다.
- **하트비트.** `system:ping`은 상태 점검(최근 한 시간의 실패 메시지, 연결 상태와 전송 방식)을 담고, `app:started`는 SIM 카드를 통신사 이름과 번호와 함께 나열합니다.
- **로그.** 클라우드 모드에서 `GET /3rdparty/v1/logs`는 `501`로 응답합니다.

**아직 열려 있음:** 다른 번호에서 온 문자, 미국 번호로의 전송, `sms:failed` 사유, 반복된 메시지 `id`, 폰이 꺼져 있는 동안 클라우드가 메시지를 얼마나 보관하는지.

### 긴 답장, 2026-12-04

실제 폰에서 SMS 한 통보다 긴 답장이 잘려서 도착했습니다. 게이트웨이가 이를 멀티파트 SMS로 나누었고, 그 조각들이 한국 폰이 보내는 자체 긴 문자처럼 하나로 합쳐지지 않았습니다. 그 뒤로는 SMS 한 통에 들어가지 않는 답장(한국어는 70자, 일반 라틴 문자 텍스트는 160자)을 `+82` 번호로 텍스트만 담은 MMS로 보내며, `POST /3rdparty/v1/message`에 `{ id, mmsMessage: { text }, phoneNumbers }`를 사용합니다. 폰에는 이것이 LMS 하나로 표시됩니다([설계](../../openspec/changes/sms-channel/design.md#9-sms-limits)). 이를 위해 폰에 SMS Gate **1.74.0** 이상이 필요합니다. SMS Gate의 README에 따르면 MMS 전송은 앱이 폰의 **기본 SMS 앱**일 때만 대부분의 통신사에서 안정적이므로, 긴 답장이 실패하면 이를 설정하십시오. MMS 전송은 `sms:sent` 또는 `sms:failed`를 받지만 전달 보고는 없으며, LMS 한 통마다 요금제의 MMS 요금이 부과됩니다. 해외 번호는 계속 멀티파트 SMS로 보냅니다.

### 변수와 웹훅

채널은 `SMS_NUMBER`, `SMSGATE_USERNAME`, `SMSGATE_PASSWORD`, `SMSGATE_WEBHOOK_KEY`가 모두 설정되었을 때만 구성된 것으로 취급되며, 가장 최근의 하트비트(`system:ping` 또는 `app:started`)가 `SMS_GATEWAY_STALE_MINUTES` 안에 있는 동안에만 제공됩니다. 값은 메시징 게이트 아래에서 Vercel Production에만 설정하며, `.env.example`이 기본값과 함께 나열합니다.

- **`SMS_NUMBER`.** 게이트웨이 폰의 번호로, E.164 또는 한국식 국내 형식(`010…`)입니다. SMS 카드의 딥링크와 QR 코드가 이 번호를 수신자로 지정합니다.
- **`SMSGATE_USERNAME`, `SMSGATE_PASSWORD`, `SMSGATE_DEVICE_ID`.** 앱의 홈 화면에 있는 클라우드 자격 증명과 기기 ID입니다. 기기 ID를 설정하면 전송은 그 기기를 지정하고 다른 기기의 하트비트는 무시됩니다.
- **`SMSGATE_WEBHOOK_KEY`.** 앱에 설정한 서명 키입니다. 에이전트 서비스의 `POST /sms/webhook`(`vercel.ts`가 `/sms/*`를 eve로 라우팅)은 채널이 구성되지 않은 동안 `404`, 64 KB를 넘는 본문에 `413`, 잘못된 서명이나 300초보다 오래된 타임스탬프에 `401`, 이미 알려진 이벤트 ID에 다른 본문이 오면 `409`로 응답합니다. 수신 기록의 키는 `sms:<event id>`입니다.
- **`SMSGATE_ENCRYPTION_PASSPHRASE`.** 선택 사항이며 앱의 종단 간 설정과 같은 암호문입니다. 설정하면 각 전송의 텍스트와 번호가 SMS Gate의 암호문 모드(`$aes-256-cbc/pbkdf2-sha1$i=75000$…`)로 암호화되고 `isEncrypted: true`로 표시되어, 릴레이는 암호문만 봅니다. 이는 [설계](../../openspec/changes/sms-channel/design.md#1-transport)가 설명하는 기기 키 모드가 아니라 공유 암호문을 사용합니다. 실제 폰에서는 확인되지 않았으므로, 의존하기 전에 암호화된 전송이 읽을 수 있는 상태로 도착하는지 확인하십시오(작업 7.2).
- **`SMSGATE_API_URL`.** 기본값은 `https://api.sms-gate.app`입니다. 테스트는 이를 루프백 대역(stand-in)으로 지정하며, Production에서는 설정하지 않은 채로 두십시오.
- **상한.** `SMS_DAILY_LIMIT`(기본 40)은 제한 안내를 포함해 한 수신자에게 24시간 동안 보내는 문자를 제한합니다. `SMS_PHONE_HOURLY_LIMIT`(기본 100)은 폰의 시간당 전송을 제한하며, 작업 1.2가 통신사 요금제의 실제 한도를 기록하면 그보다 낮게 설정하십시오. `SMS_GATEWAY_STALE_MINUTES`(기본 30)는 하트비트 정체 기준입니다. 진단 스냅샷은 고정된 30분을 사용합니다.

`npm run sms:webhooks`(또는 `npm run sms:webhooks -- --origin https://findmeatime.com`)는 `sms:received`, `mms:downloaded`, `sms:sent`, `sms:delivered`, `sms:failed`, `system:ping`, `app:started`를 `https://findmeatime.com/sms/webhook`에 이벤트마다 하나씩 등록합니다. 빠진 것만 등록하므로 두 번째 실행은 아무것도 바꾸지 않으며, 이어서 등록 목록을 보여 주고 운영자에게 폰에서 **STOP SERVICE**를 누른 뒤 서비스를 시작하라고 알려 줍니다. 폰은 그때에만 등록 내용을 불러옵니다. 다른 origin이나 SMS Gate의 클라우드 또는 루프백 대역 외의 `SMSGATE_API_URL`은 거부하며, 자격 증명은 절대 출력하지 않습니다.

### 폰의 일상 관리

- 폰은 Wi-Fi와 모바일 데이터가 있는 충전기에 연결해 두고, 서비스를 실행하며, **Start on boot**를 켜고 배터리 사용을 제한하지 않은 상태로 유지하십시오. 하트비트 간격은 `SMS_GATEWAY_STALE_MINUTES`보다 충분히 짧아야 하며, 5분으로 기록되어 있습니다.
- 앱 업데이트, 새 웹훅 등록, 서명 키나 암호문 변경 뒤에는 **STOP SERVICE**를 누르고 다시 시작한 다음 하트비트가 도착했는지 확인하십시오(`sms_gateway_stale` 카테고리가 비어 있음).
- 전용 SIM만 사용하고, 팀원의 개인 번호는 절대 사용하지 마십시오. 요금제의 일일 전송 한도와 국제 전송 지원을 확인하고, SMS Gate의 로컬 기록을 끄거나 제한하며, 메시지 앱이 오래된 대화를 삭제하도록 설정하십시오(작업 1.2). 폰 자체의 사본은 서비스의 30일 삭제보다 오래 남으며, 개인정보 처리방침이 이를 밝힙니다.
- 폰이 꺼져 있거나 조용하면 런북의 [오래된 SMS 게이트웨이](#stale-sms-gateway)를 따르십시오.

사용자의 승인 없이 에이전트 세션에서 게이트웨이의 자격 증명을 바꾸거나, 웹훅을 등록하거나, 문자를 보내지 마십시오.


## WhatsApp Business

WhatsApp Business는 호스트 WhatsApp 채널의 전송 수단입니다. 2026-11-02에 [`host-whatsapp-channel` 변경](../../openspec/changes/archive/2026-11-24-host-whatsapp-channel/proposal.md#decisions)에서 제안되어 2026-11-03에 루프백 대역(`PHOTON_API_URL`이 `/whatsapp/messages`에서 WhatsApp에 응답)에 대해 구현되었으며, 실제 WhatsApp 메시지는 보내거나 받은 적이 없습니다. iMessage와 같은 Photon 프로젝트(`findmeatime`)에서 Photon Spectrum의 `whatsapp_business` 플랫폼을 통해 동작하며, 사용자가 2026-11-02에 이를 활성화했습니다. Photon은 WhatsApp 이벤트를 같은 서명으로 같은 웹훅 `https://findmeatime.com/photon/webhook`에 전달합니다. 수신기는 서명을 한 번 검사하고 플랫폼별로 라우팅합니다(D2). 이 변경 이전에는 iMessage 수신기가 이들을 확인 응답하고 무시했으며(이슈 #62, PR #63), 지금도 그렇고, WhatsApp 이벤트는 이제 그 뒤에 WhatsApp 파서에 도달합니다. 발신 메시지는 기존 `PHOTON_PROJECT_ID`와 `PHOTON_PROJECT_SECRET`으로 클라우드 모드의 `@spectrum-ts/whatsapp-business` 12.14.0을 사용하므로 Meta 자격 증명은 Photon이 보유합니다(D1). 발신자는 WhatsApp 연락처 ID로, `+` 없이 숫자만 쓴 국제 번호입니다(D3).

Photon의 문서와 공급자 패키지에서 얻은 사실이며, 실제 이벤트에서는 아직 확인하지 못했습니다.

- Photon은 Photon SMS 번호를 WhatsApp Business에 등록합니다. Photon의 iMessage 번호는 대상이 아니므로 WhatsApp 번호는 iMessage 회선이 아닙니다. Photon은 그 번호에 2단계 인증 PIN을 설정하며, Photon에서 연결을 해제해도 Meta의 WhatsApp Business Account에는 남습니다.
- 자유 형식 메시지는 사용자의 마지막 메시지로부터 24시간 이내에만 수락됩니다. 이 창 밖에서는 Meta가 오류 131047로 거부하며 승인된 템플릿만 수락됩니다. 템플릿은 Meta의 WhatsApp Manager에서 만들고 승인받습니다.
- 공급자는 일대일 대화만 지원하며, 대화 ID는 연락처 ID입니다.

Photon의 Beta 페이지 [WhatsApp](https://photon.codes/docs/beta/messaging/whatsapp.md)과 [WhatsApp Business](https://photon.codes/docs/beta/messaging/whatsapp-business.md)(2026-11-04에 읽음)는 다음을 추가합니다.

- **별개의 두 채널.** Photon의 `whatsapp` 채널은 개인 WhatsApp 계정용이며 2026-10-22 기준으로 내부 테스트 중이고 출시되지 않았습니다. Photon은 운영에서 의존하지 말라고 합니다. 이 변경이 쓰는 것은 `whatsapp_business`입니다. 하나를 연결해도 다른 하나가 활성화되지는 않습니다.
- **iMessage 번호는 개인 WhatsApp용으로 예약되어 있습니다.** Photon iMessage 번호는 Photon이나 다른 어떤 공급자를 통해서도 WhatsApp Business에 등록할 수 없으며, 그 예약은 개인 WhatsApp에 대한 조기 접근을 주지 않습니다. Photon은 개인 WhatsApp 회선에서 일회용 코드도 걸러냅니다.
- **Photon SMS 번호는 Photon에 남습니다.** Photon SMS 번호는 프로젝트의 **WhatsApp Business** 페이지에서 **Use a Photon SMS number**로 Photon을 통해서만 WhatsApp Business에 등록할 수 있습니다. 새 WhatsApp Business Account에는 Photon이 설정 패널에 Meta의 SMS 코드를 보여 주고, 이미 Photon에 연결된 계정에 추가하는 번호는 Photon이 자동으로 인증하고 등록합니다. 코드는 SMS 이력, 이력 API, 수신 SMS 이벤트에 나타나지 않습니다. 사업체가 독립적으로 소유한 번호는 Photon으로 가져오거나 다른 공급자와 함께 쓸 수 있습니다.
- **연결 해제.** 대시보드의 **Disconnect**나 프로젝트 삭제는 그 번호에서 Photon의 송수신을 멈추지만 번호는 WhatsApp Business Account에 남으며, 포트폴리오 관리자만 WhatsApp Manager에서 삭제할 수 있습니다. 다른 공급자가 쓸 수 없으므로 Photon SMS 번호는 거기서 삭제해야 합니다. 다른 공급자나 WhatsApp Manager가 Photon의 2단계 인증 PIN을 요구할 수 있습니다. **Account tools** > **Phone numbers** > 해당 번호 > **Two-step verification**에서 2단계 인증을 끄고 포트폴리오 주소로 오는 Meta의 이메일을 따르십시오. 유료 메시지를 보낸 번호는 마지막 전송으로부터 30일 뒤에야 삭제할 수 있습니다.

계정 상태: 2026-11-03 18:41 UTC에 회선이 어떤 메시지도 보내기 전에 Meta가 WhatsApp Business Account "ASTIA - Something Gr..."(`1070240012733983`)를 "breach of terms of acceptable use"를 이유로 비활성화했습니다. 비활성화된 계정은 수신, 답장, 대화 시작을 할 수 없고 번호를 추가할 수도 없습니다. 2026-11-04에 `photon spectrum lines ls`는 회선(+1 711-454-9153, WABA `1666920005146243`)을 `BANNED`로 보고했고, 호스트가 연결 코드를 보냈을 때 웹훅은 아무것도 받지 못했습니다. 포트폴리오 관리자는 WhatsApp Manager의 번호 아래에서 Meta의 검토(보통 24시간)를 요청할 수 있습니다. 계정이 복구되기 전까지 WhatsApp은 운영에서 동작하지 않습니다. 같은 소유자의 새 비즈니스 포트폴리오, 계정, 번호로 차단을 우회하지 마십시오. 약관은 사업체가 이전에 정지된 적이 없을 것을 요구하며 Meta가 그런 계정을 연결해서 봅니다. Photon이 자체 비즈니스 계정의 회선을 제공한다면, 그것만이 문의해 볼 만한 유일한 대안입니다.

2026-11-04에 복구되어 켜짐: Meta의 검토가 계정 `1070240012733983`을 04:47 UTC에 복구했습니다. 이 계정에는 사용자가 Photon에서 다시 연결한 **+1 555-701-1140**(표시 이름 **FindMeATime**, 전화번호 ID `1391507790715888`)이 있습니다. Photon이 이를 `CONNECTED`로 보고하자, 사용자의 요청으로 다음을 수행했습니다.
- **+1 711-454-9153 회선이 `photon spectrum lines rm`으로 Photon 프로젝트에서 제거되었습니다.** 이 회선도 다시 `CONNECTED`였지만 공급자는 Photon이 나열하는 첫 회선에서 보내므로 프로젝트는 회선을 하나만 유지합니다.
- **운영이 새 번호로 전환되었습니다.** `PHOTON_WHATSAPP_NUMBER`가 Vercel Production에서 `15557011140`으로 설정되었고 운영이 재배포되었습니다.

세 템플릿은 다른 계정(`1666920005146243`) 아래에 제출되었으므로, 24시간 창 밖으로 어떤 알림이 나가기 전에 `1070240012733983` 아래에 다시 제출해야 합니다.

게스트도 WhatsApp을 연결할 수 있습니다([`guest-whatsapp-link`](../../openspec/changes/archive/2026-11-24-guest-whatsapp-link/proposal.md#decisions), 이슈 #117). 같은 번호, 웹훅, 창을 쓰며, 창의 시작은 게스트 바인딩의 `last_inbound_at`입니다. 게스트용 템플릿은 등록하지 않습니다. 창 밖에서는 게스트의 WhatsApp 알림이나 답장이 `window_closed`로 억제되고 예약 이메일이 업데이트를 전달합니다. 위의 템플릿 한도는 호스트 템플릿만 셉니다.

운영자 단계로, 구현하는 풀 리퀘스트가 반영될 때까지 모두 사용자에게 막혀 있습니다.

1. 번호를 소유한 비즈니스 포트폴리오의 WhatsApp Manager에서 [설계 8](../../openspec/changes/archive/2026-11-24-host-whatsapp-channel/design.md#8-templates)의 유틸리티 템플릿 세 개를 `en_US`로, 정확한 이름과 본문 그대로 제출하고 승인을 기다립니다. 각 템플릿의 상태와 카테고리를 기록하십시오. 마케팅으로의 재분류는 팀에 되돌립니다. 2026-11-04에 제출되어 검토 중이며, Meta가 반복된 변수를 거부하므로 각 본문은 `{{1}}`을 한 번만 사용합니다. 주간 노트 점검은 매개변수가 없고 [`calendar-note-review` 설계 10](../../openspec/changes/calendar-note-review/design.md#10-the-weekly-check-by-channel)의 본문을 가진 네 번째 `fmat_note_review`를 추가합니다. 이것이 승인되기 전까지, 창이 닫힌 호스트는 WhatsApp으로 주간 목록을 받지 못합니다.
2. 표시 이름 "Find Me a Time"과 비즈니스 인증을 확인합니다. 2026-11-04에 이 번호는 포트폴리오 "ASTIA - Something Great Inc"에 표시 이름 **Astia**로 연결되어 있었습니다. 템플릿을 제출하기 전에 이를 변경하거나 번호를 Find Me a Time 포트폴리오로 옮기십시오. 번호는 **+1 711-454-9153**이고 메시지 한도는 비즈니스 인증 전 Meta의 등급인 **롤링 24시간당 고객 250명**입니다(사용자, 2026-11-04). 이 한도는 비즈니스가 시작한 대화, 여기서는 템플릿 알림만 세므로 하루 50개 템플릿이라는 기본값은 그 안에 듭니다.
3. `PHOTON_WHATSAPP_NUMBER=17114549153`(카드와 `https://wa.me/17114549153`를 위한 숫자)을 설정하고, 기본값 50이 맞지 않으면 `PHOTON_WHATSAPP_TEMPLATE_DAILY_LIMIT`도 Vercel Production에만 설정합니다. Preview와 스테이징은 메시징을 계속 차단합니다.
4. 통제된 Android 폰에서 그 번호로 메시지를 하나 보내 저장된 수신 기록의 채널이 `whatsapp`인지 확인합니다. 정확한 `platform` 철자와 발신자 형식을 변경과 여기에 기록하십시오. 그런 다음 AC-29부터 AC-31까지 실행합니다.

사용자의 승인 없이 에이전트 세션에서 Photon 프로젝트의 플랫폼, 회선, 웹훅을 절대 변경하거나 템플릿을 등록하거나 WhatsApp 메시지를 보내지 마십시오.

2026-11-16부터 숨김([#221](https://github.com/snuhcs-course/swpp-2026-project-team-01/issues/221)): WhatsApp 연결이 데모나 테스트를 하기에는 너무 불안정해서 화면은 iMessage, 그리고 구성된 곳에서는 SMS만 제공합니다. `WHATSAPP_OFFERED=1`이 아니면, `PHOTON_WHATSAPP_NUMBER`가 설정되어 있어도 웹 서비스는 모든 화면에 빈 WhatsApp 번호를 넘깁니다. 호스트의 카드와 연결 단계, 랜딩 시작(`/?flow=whatsapp`은 iMessage로 시작), 게스트의 **Get updates in WhatsApp**, 에이전트의 채팅 링크는 WhatsApp을 구성되지 않은 것으로 취급합니다. 이미 연결된 바인딩은 계속 수신하고 전송합니다. 브라우저 테스트는 WhatsApp 화면이 계속 검증되도록 `WHATSAPP_OFFERED=1`을 설정합니다. WhatsApp을 다시 제공하려면 Vercel Production에 `WHATSAPP_OFFERED=1`을 설정하고 재배포하십시오.

### 거부된 WhatsApp 답장 진단

에이전트 턴이 완료되었다고 해서 WhatsApp 전달이 증명되지는 않습니다. 수신 기록을 대화 입력까지 추적한 다음 `app.imessage_outbox`의 `input_id`와 그 `imessage_send` 작업을 추적하십시오. 진단 스냅샷은 모든 채널의 실패한 전송을 `imessage_uncertain` 아래에 포함하며, 승인된 읽기 전용 데이터베이스 연결로 표본 행의 `channel`, `state`, `failure_category`를 살펴보십시오. 아웃박스 상태가 `failed`인데 전송 작업이 완료되었다면, 워커가 거부를 처리했다는 뜻이지 답장이 도착했다는 뜻이 아닙니다.

알려진 비즈니스 거부는 원시 오류 페이로드 없이 숫자 코드만 한정된 카테고리에 보관합니다.

| 실패 카테고리 | Meta 코드 | 운영자 조치 |
| --- | --- | --- |
| `whatsapp_131031` | 131031 | 계정 제한과 Health Status를 점검하고 보고된 제한을 해결합니다. |
| `whatsapp_131037` | 131037 | WhatsApp Manager에서 Meta가 제공한 555 번호의 표시 이름 승인을 확인합니다. |
| `whatsapp_131042` | 131042 | WhatsApp Manager에서 결제와 계정 자격을 확인합니다. |
| `whatsapp_131045` | 131045 | Photon / WhatsApp Manager를 통해 번호의 등록 실패를 해결합니다. |

이 매핑과 조치는 [Meta의 오류 참조](https://developers.facebook.com/documentation/business-messaging/whatsapp/support/error-codes)를 따릅니다. `CONNECTED` / `VERIFIED`로 표시된 Photon 회선은 Meta가 다음 전송을 허용한다는 증거가 아닙니다. [직접 겪은 개발자 보고](https://www.reddit.com/r/WhatsappBusinessAPI/comments/1sn0qw6/131037_whatsapp_provided_number_needs_display/)는 처음에는 555 번호 전송이 성공했다가 검증된 이름이 보이는데도 131037이 나온 경우를 설명합니다. 이는 문제 해결의 단서일 뿐 우리 사고의 원인에 대한 증거는 아닙니다.

2026-11-16에 운영에는 완료된 입력 뒤에 거부된 턴 답장 둘과 거부된 이미지 하나가 있었고, 모두 `provider_rejected`로 저장되었습니다. 원래의 숫자 코드는 보관되지 않았으므로 그 과거 행으로는 어느 제한이 적용되었는지 식별할 수 없습니다. 새로운 비즈니스 거부는 위의 네 카테고리를 보존합니다. 과거의 `provider_rejected` 행에서 특정 Meta 코드를 추론하지 마십시오.

이런 비즈니스 거부는 최종 실패로 남고, 속도 제한은 재시도 가능하며, 사라진 응답은 불확실한 상태로 남습니다. 완료된 작업을 재설정하거나 불확실한 메시지를 재전송하지 마십시오. 먼저 공급자 제한을 해결한 다음 새 수신 메시지와 답장을 처음부터 끝까지 검증하십시오. 코드 변경만으로는 표시 이름을 승인하거나 계정을 복구하거나 결제를 고칠 수 없습니다. 운영 전달 복구는 [#142](https://github.com/snuhcs-course/swpp-2026-project-team-01/issues/142)에서 계속 추적됩니다.

## KakaoTalk 릴레이

KakaoTalk은 [`host-kakaotalk-channel` 변경](../../openspec/changes/host-kakaotalk-channel/proposal.md#decisions)에서 제안된 호스트 KakaoTalk 채널의 전송 수단입니다. 그 풀 리퀘스트 #501은 2026-11-26에 머지되었고 운영은 이를 위해 구성되어 있지만, 그 결정에 대한 팀원 리뷰는 아직 남아 있습니다. KakaoTalk에는 개인 계정용 API가 없으므로 팀이 소유한 Android 폰이 [`apps/kakaotalk-relay/`](../../apps/kakaotalk-relay/README.md)의 릴레이 앱을 실행합니다. 릴레이는 KakaoTalk 알림을 읽고, 각 1:1 메시지를 에이전트 서비스에 게시하며, 서비스에서 발신 메시지를 가져옵니다(D1).

- **계정과 폰.** 제품용 KakaoTalk 계정 하나를 Android 폰 한 대에 로그인해 둡니다(KakaoTalk은 계정당 폰 한 대를 허용). 폰은 알림 접근과 릴레이의 접근성 서비스를 켜 두고, 릴레이와 KakaoTalk의 배터리 최적화를 끄며, 다른 계정이 없고, 알림 기록을 끕니다. 누가 소유하는지는 미해결 질문 Q2입니다.
- **변수.** Vercel Production에만, 메시징 게이트 아래에 둡니다.
  - `KAKAOTALK_ACCOUNT_ID`: 카드에 표시되는 계정의 KakaoTalk ID.
  - `KAKAOTALK_RELAY_INBOUND_SECRET`: 릴레이의 웹훅 이벤트에 서명합니다.
  - `KAKAOTALK_RELAY_OUTBOX_SECRET`: 클레임, 결과, 하트비트에 서명합니다.
  - 교체 중에는 `_PREVIOUS` 접미사가 붙은 같은 두 개.

  각 시크릿은 무작위 URL 안전 문자 32자 이상입니다. 이 중 하나라도 설정되지 않으면 KakaoTalk은 제공되지 않고 모든 릴레이 라우트가 거부합니다. 테스트는 루프백 릴레이 대역을 사용합니다.
- **라우트.** `https://findmeatime.com`의 `POST /kakaotalk/webhook`, `POST /kakaotalk/outbox/claim`, `POST /kakaotalk/outbox/<id>/result`, `POST /kakaotalk/heartbeat`. 각 요청은 메서드, 경로, 타임스탬프, 일회용 nonce, 본문에 대해 서명됩니다(D2). 형태와 테스트 벡터는 [`PROTOCOL.md`](../../apps/kakaotalk-relay/PROTOCOL.md)에 있습니다.
- **교체.** 현재 값을 `…_PREVIOUS`로 옮기고, 새 값을 설정하고, 배포한 다음, 릴레이를 업데이트합니다. 그런 다음 `…_PREVIOUS`를 제거하고 다시 배포합니다.
- **폰 분실.** 두 시크릿을 모두 제거하고 배포해 모든 릴레이 라우트가 거부하게 합니다. 다른 기기에서 KakaoTalk 계정을 로그아웃한 다음, 교체 폰에 새 시크릿을 설정합니다.
- **상태 점검.** 릴레이는 매분 하트비트를 보냅니다. 릴레이가 5분간 중단되면 운영 알림이 기록되고 한 시간 뒤에 다시 기록됩니다(D7).
- **Mac 릴레이.** 제안된 [`host-kakaotalk-mac-relay` 변경](../../openspec/changes/host-kakaotalk-mac-relay/proposal.md#decisions)은 Mac mini의 KakaoTalk for Mac을 같은 라우트와 시크릿 뒤의 주 릴레이로 삼고 폰은 대기용으로 유지합니다. 데몬과 그 헬퍼는 [`apps/kakaotalk-mac-relay/`](../../apps/kakaotalk-mac-relay/README.md)에 있으며, 그 README가 Mac의 설정을 나열합니다. KakaoTalk for Mac에 로그인된 제품 계정, 패치된 `kakaocli`, 그 사용자만 읽을 수 있는 파일에 있는 파생된 데이터베이스 키, 잠기지 않는 화면, 헬퍼의 Accessibility 및 Full Disk Access 권한입니다.
  - **운영(2026-11-29).** Mac 릴레이는 `findmeatime.com`의 활성 릴레이입니다. 팀의 Mac mini에서 LaunchAgent `com.findmeatime.kakaotalk-mac-relay`로, `~/Library/Application Support/FindMeATime/kakaotalk-mac-relay/`에서 실행되며 `~/Library/Logs/kakaotalk-mac-relay.log`에 로그를 남깁니다. launchd는 멈추면 다시 시작하고 그 사용자가 로그인하면 시작합니다. FileVault가 켜져 있어 mini에는 자동 로그인이 없으므로, 재부팅 후에는 그 사용자가 mini에 로그인할 때까지 릴레이가 중단된 상태로 남습니다. 릴레이는 서비스가 `200`으로 응답하지 않을 때만 하트비트를 로그에 남깁니다. 마지막 `relay started` 이후 그런 줄이 없는 로그는 서비스가 그 시크릿을 수락하고 이를 활성 릴레이로 지명한다는 뜻입니다.
  - `KAKAOTALK_ACTIVE_RELAY`: `mac` 또는 `android`(기본값). 서비스는 다른 릴레이의 이벤트, 클레임, 하트비트를 `409`로 거부하므로 계정에서는 한 릴레이만 동작합니다. 전환하려면 이전 릴레이를 멈추고, 변수를 설정하고 배포한 다음, 새 릴레이를 시작합니다. 클레임은 그 첫 하트비트 뒤에 재개됩니다.
  - Mac 릴레이가 전송 후 다른 방에서 찾은 메시지는 `relay_wrong_room`으로 기록되고 운영자 스냅샷에 `kakaotalk_wrong_room`으로 나열됩니다.
- **그룹 채팅.** 제안된 [`kakaotalk-group-conversations` 변경](../../openspec/changes/kakaotalk-group-conversations/proposal.md#decisions)은 Mac 릴레이가 모든 구성원의 그룹 문자를 보내게 합니다. 어시스턴트는 자신을 부르는 메시지에, 어떤 호스트도 소유하지 않은 대화에서 그룹 안으로 답합니다. 방 미팅이 켜져 있으면 그 대화의 유일한 도구는 [`group-chat-scheduling`](../../openspec/changes/group-chat-scheduling/design.md#7-the-group-conversation)의 방 미팅용 세 가지(호출자를 위한 미팅 시작, 그 방 투영 읽기, 링크 게시)이며, 방의 고정 명령(`<n>번으로 확정`, `Thyme 마감`, `Thyme 취소`, `Thyme 맞아`, `Thyme 그만`, `/kickout`)은 대화보다 먼저 처리됩니다. 2026-11-30부터, 계정이 Thyme이 된 뒤에는 미팅이 없는 방의 그 밖의 호출도 대화보다 먼저 처리됩니다([설계 13](../../openspec/changes/group-chat-scheduling/design.md#13-a-call-starts-the-meeting-2026-11-30-after-the-account-became-thyme)). 수신 기록 작업이 작업 `kakaotalk_room_call`을 대기열에 넣고, 이 작업은 호출 메시지를 읽은 다음 그 메시지가 빠뜨린 항목에 대해 방의 보관된 메시지를 순위 모델(`FMAT_RANKING_MODEL`, 그룹에 청구됨)로 읽어 미팅을 시작하고 그 소개를 게시합니다. 이 호출은 아래의 일일 답장 수에 포함됩니다. 워커는 한 배치에 이런 작업을 최대 세 개까지 가져가며(`JOB_BATCH_LIMITS`), 시도를 다 쓴 작업은 아무것도 시작되지 않았다는 한 줄을 게시합니다. 2026-11-30부터 호출은 요청을 받을 수 있는 인정된 호스트가 호출자가 아닌 한 호스트 없이 곧바로 미팅을 엽니다([설계 12](../../openspec/changes/group-chat-scheduling/design.md#12-starting-with-no-host-2026-11-30)). 호스트 없는 미팅은 자체 공급자가 필요 없고, 호스트 캘린더를 읽지 않으며, Google 이벤트를 쓰지 않습니다. 예약되지 않은 채 날짜가 지나면 지연 작업 `kakaotalk_room_hostless_end`가 이를 취소하고(요청을 닫고 그 권한 부여를 철회), 매시간 실행되는 보존 패스(`app.cleanup_retained_records`, 규칙 `hostless_group_meetings`)가 날짜가 끝나고 30일 뒤 응답과 함께 삭제합니다. 더 이상 클레임 링크는 게시되지 않으며, 클레임 페이지와 그 로그인 복귀는 이전에 게시된 링크를 위해 그 링크들이 만료될 때까지 남아 있습니다.
  - `KAKAOTALK_ROOM_MEETINGS`: `1`이면 방 미팅이 켜지고, 설정하지 않거나 다른 값이면 꺼지며 기본값입니다. 소유자가 2026-11-30에 Production에서 켰습니다. 꺼져 있으면 그룹 메시지는 `group-chat-scheduling` 이전과 똑같이 처리됩니다. 방 명령도, 도구도, 보관되는 호출의 사실도, 방 줄도 없으며, 대화는 미팅을 요청하는 호출에 누군가 findmeatime.com이나 계정과의 1:1 채팅에서 설정할 수 있다고 답합니다. 웹 서비스와 에이전트에 똑같이 설정하되, Mac 릴레이가 각 방의 구성원 수와 오픈채팅 여부를 보내게 된 뒤에만 설정하십시오(아래). 켜면 자체 제목이 없는 그룹의 호출에도 답하며, 그 그룹의 답장과 방 줄을 Mac 릴레이의 방 점검에 넘기고, 이는 답하고 있는 메시지를 보여 주는 채팅 창에서만 동작합니다([헬퍼가 읽는 것](../../apps/kakaotalk-mac-relay/README.md#the-room-check-on-the-mac-mini)). 헬퍼는 KakaoTalk이 영어여야 합니다.
  - `KAKAOTALK_GROUP_NAMES`: 앞에 `@`가 있든 없든 어시스턴트를 부르고 그 명령을 시작하는 이름의 쉼표 구분 목록. 기본값은 `Thyme,TimeRabbit,타임래빗`으로, 2026-11-30부터의 계정 KakaoTalk 이름과 여전히 어시스턴트를 부르는 이전 이름입니다. 계정 이름에 `Thyme(dev)`처럼 접미사가 붙는 배포는 이를 목록에 넣어야 하며, Production은 `Thyme(dev),Thyme,TimeRabbit,타임래빗`으로 그렇게 합니다. 호출은 텍스트로서의 이름으로 인식되고, 명령은 목록에 있는 가장 긴 이름을 메시지 앞에서 떼어 낸 뒤 읽기 때문에, 접미사가 붙은 이름이 없으면 `@Thyme(dev) 마감`은 호출이지만 명령은 아닙니다. 계정 이름을 바꾸면 이 목록을 갱신할 때까지 호출과 명령이 동작하지 않습니다(설계 13은 사용자 ID로 고치는 것을 알려진 공백으로 기록합니다).
  - `KAKAOTALK_GROUP_DAILY_REPLIES`와 `KAKAOTALK_GROUPS_DAILY_REPLIES`: 24시간 동안 그룹별, 그리고 그룹 전체에서 답하는 호출 수이며 기본값은 30과 300입니다.
  - 릴레이의 `config.json`은 그룹 문자를 Mac에 두려면 `"groupMessages": false`를 받습니다.
  - 릴레이의 `config.json`이 `"groupEvents": false`를 설정하지 않으면 구성원 이벤트가 켜져 있으며, 각 그룹 메시지는 방의 구성원 수와 오픈채팅 여부도 알려 주고, 서비스는 둘 다 그룹의 행에 보관합니다([`group-chat-scheduling`](../../openspec/changes/group-chat-scheduling/design.md#2-recognizing-the-organizer-and-the-host) 작업 2.3). Mac mini의 릴레이는 그 변경이 들어 있는 체크아웃에서 다시 배포되기 전까지 둘 다 보내지 않으므로, 그때까지 어떤 방도 알려진 구성원 수가 없고 어떤 방도 미팅을 시작하거나 방 명령을 받을 수 없습니다. 오픈채팅 여부를 알 수 없는 방은 오픈채팅으로 취급됩니다(작업 3.1). 시작하려면 웹 서비스뿐 아니라 에이전트에도 `KAKAOTALK_ACTIVE_RELAY=mac`이 필요하며, 호출한 메시지를 랭킹 모델(`FMAT_RANKING_MODEL`)로 다시 읽고 그 비용은 그룹에 청구됩니다.
  - 계정 자신이 그룹에 초대되면 누군가 부르기 전에 방에 한 번 인사합니다([`group-chat-scheduling`](../../openspec/changes/group-chat-scheduling/design.md#14-a-greeting-when-the-account-is-invited-2026-12-02) 설계 14). 방 미팅이 켜져 있고, 릴레이의 구성원 이벤트가 켜져 있으며, `KAKAOTALK_GROUP_NAMES`에 `Thyme`이 들어 있고(Production의 목록에는 있음), 그 그룹의 하루 답장 한도가 남아 있어야 하며, 인사는 그 한도에 포함되지 않습니다. 24시간 동안 모든 그룹을 통틀어 최대 `KAKAOTALK_GREETINGS_DAILY`개 그룹(기본 30)에 인사하며, 초대 후 30분이 지난 초대에는 인사하지 않습니다. Mac mini의 릴레이는 설계 14가 들어 있는 체크아웃(`src/events.ts`, `src/room-check.ts`, `src/rooms.ts`, `src/delivery.ts`, `src/relay.ts`)에서 다시 배포되기 전까지는 초대가 없었다고 보고하며, 헬퍼는 다시 빌드할 필요가 없습니다. 그 빌드는 또한 계정 사용자 ID의 SHA-256을 상태 파일에 보관하고 계정이 바뀌면 처음부터 다시 시작하므로, Mac이 다른 계정에 로그인한 뒤에는 표시 파일을 더 이상 손으로 지울 필요가 없습니다.
- **약관.** Kakao의 약관은 Kakao가 허가하지 않은 방식으로 서비스를 사용하는 프로그램을 금지하며, 계정이 정지될 수 있습니다(Q1). 호스트는 `/app`과 이메일을 계속 사용합니다.

사용자의 승인 없이 에이전트 세션에서 제품의 KakaoTalk 계정에 로그인하거나, 릴레이 시크릿을 설정하거나, KakaoTalk 메시지를 보내지 마십시오.

## Thyme의 프로필 사진

Thyme는 모든 채널에서 하나의 프로필 사진을 사용하며, 이는 [`lib/contracts/thyme-avatar.ts`](../../lib/contracts/thyme-avatar.ts)의 `THYME_AVATAR`가 고릅니다(2026-11-26부터 파란 고양이이며 분홍 고양이도 그려져 있음). 웹 대화, 랜딩의 예시 대화, 이메일 서명은 이를 코드에서 읽습니다. 메신저들은 `apps/web/public/thyme/<id>-profile.jpg`(흰 배경의 1024px JPEG)의 자체 사본을 유지하며, `THYME_AVATAR`가 바뀔 때마다 다시 설정합니다.

- **iMessage.** Photon에는 Thyme가 공유하는 연락처 카드가 담는 회선의 Name and Photo를 설정하는 API가 없으며, Free 요금제 회선은 Photon의 공유 풀에서 옵니다. 대신 사진이 포함된 자체 vCard를 보내는 것은 열려 있는 후속 과제입니다.
- **WhatsApp.** `PHOTON_WHATSAPP_NUMBER`의 비즈니스 프로필 사진이며, WhatsApp이 숨겨진 동안은 선택 사항입니다(이슈 #221).
- **KakaoTalk.** 릴레이 폰의 릴레이 계정 프로필 사진.

이메일은 `https://findmeatime.com/thyme/<id>-128.png`에서 사진을 불러오므로, 새로 고른 사진은 운영에 배포된 뒤에야 이메일에 나타납니다.

## PostHog

웹 앱, 에이전트, 메시징 채널의 제품 분석으로, [`web-analytics` 변경](../../openspec/changes/web-analytics/proposal.md)(#469, #341의 Google Analytics 태그를 대체)에 있습니다. 브라우저에서는 `posthog-js`를, 서버에서는 `posthog-node`를 통해 PostHog Cloud를 사용합니다(D1, D7).

- **프로젝트.** `https://findmeatime.com`을 위한 하나의 PostHog 프로젝트이며, 팀이 EU 클라우드를 선택하지 않는 한 US 클라우드이고(선택하면 같은 배포에서 미국이라고 말하는 개인정보 고지를 변경), 팀의 조직이 소유합니다. 팀원은 멤버로 초대하고 관리자는 저장소 소유자가 유지합니다. 결제 한도를 설정하십시오(무료 등급은 월 이벤트 100만 건과 녹화 5,000건을 포함). 프로젝트는 팀 조직의 `Find Me a Time`(ID 776248, US 클라우드)이며, 이 조직에는 등록된 카드가 있으므로 앱이 쓰는 제품마다 월 $10의 결제 한도가 있습니다: Product analytics, Session replay, Error tracking. 한도에 닿으면 PostHog는 그달 남은 기간 동안 해당 제품의 수집을 멈추고 그 데이터는 사라지며, 조직 소유자는 80%와 100%에서 이메일을 받습니다.
- **프로젝트 설정.** 세션 리플레이를 켠 채로 두고 **Privacy and masking**은 모든 입력과 텍스트를 마스킹하도록 설정합니다(앱도 스스로 마스킹함, D6). 히트맵, web vitals, 예외 자동 수집을 켭니다. 설문은 꺼 둡니다. **Data retention**에서는 [개인정보 고지](../../apps/web/app/privacy/page.tsx)가 명시한 기본값(이벤트 최대 1년, 녹화 30일)을 유지하고, 바뀌면 고지를 변경하십시오.
- **변수.** `POSTHOG_PROJECT_KEY`(`phc_...`, 페이지에 공개되는 프로젝트 API 키)와 `POSTHOG_REGION`(`us` 또는 `eu`, 기본값 `us`)을 웹과 에이전트 서비스 모두를 위해 Vercel 프로젝트의 Production 환경에만 설정합니다([`lib/server/analytics-gate.ts`](../../lib/server/analytics-gate.ts)). 로컬 실행, Preview 배포, CI는 절대 전송하지 않습니다. 프로젝트에 Git 연결이 없으므로 앱은 production에서 테스트하며, 테스트 세션은 테스터의 호스트 계정으로 구분합니다(호스트의 이벤트에는 호스트 계정 ID가 붙습니다). 개인 API 키(`phx_...`)는 절대 설정하지 마십시오. 웹 앱은 이를 빌드 시점에 읽으므로 설정한 뒤 재배포하십시오. 스테이징(`findmeatime-dev`)은 자체 프로젝트를 갖지 않는 한 측정되지 않습니다.
- **릴레이.** 브라우저는 앱 자체 origin의 `/ingest`로 이벤트를 보내고, `next.config.ts`가 이를 해당 리전의 호스트로 재작성하므로(D5) 콘텐츠 보안 정책은 PostHog을 이름으로 언급하지 않습니다. 분석이 켜져 있으면 PostHog의 엔드포인트가 슬래시를 유지하도록 Next.js의 후행 슬래시 리디렉션이 꺼지며, `next.config.ts`의 리디렉션이 다른 모든 경로에 대해 이를 복원합니다. `ingest`는 예약된 핸들입니다.
- **전송되는 것.** 브라우저에서: 페이지 뷰와 이탈, 요소의 태그와 페이지 내 위치는 있지만 텍스트, 클래스, 속성은 없는 클릭, 퍼널의 행동 유도(`cta_clicked`), 레이지 및 데드 클릭, 히트맵, web vitals, 유형과 스택 프레임은 있지만 텍스트는 없는 프런트엔드 예외, 모든 텍스트, 입력, 설명적 속성, 이미지가 마스킹되고 콘솔 줄은 없는 세션 리플레이. 모든 주소는 브라우저를 떠나기 전에 가려집니다. 경로는 더 깊으면 첫 세그먼트와 `[redacted]`로 잘리고(`/booking/[redacted]`), 쿼리 문자열과 프래그먼트는 버려지며 리퍼러는 origin으로 줄어듭니다(D2). 로그인한 호스트는 호스트 계정 ID로 식별되며, 핸들, 가입일, 연결된 채널, 캘린더 상태가 사람 속성으로 붙습니다(D6). 서버에서: [텔레메트리 지도](18_telemetry_map.md)가 나열하는 이벤트로, 각각 [`lib/contracts/analytics-events.ts`](../../lib/contracts/analytics-events.ts)에 이름이 있고 속성은 코드뿐입니다(D7). 메시지 텍스트, 전화번호, 이메일 주소, 이름, 캘린더, 예약 링크는 전송되지 않으며, 게스트는 해시된 가명을 받고 사람 프로필은 받지 않습니다. 전송 실패는 `product_analytics_send_failed`로 로그에 남습니다.
- **확인.** 배포 후 `/`, `/app`, 예약 링크를 열고, **Activity**에서 페이지 뷰(예약 페이지는 `/booking/[redacted]`로 나타나야 함)를, **Replay**에서 텍스트가 마스킹된 녹화를, 그리고 `channel_message_received` 같은 서버 이벤트를 확인합니다. 호스트 퍼널(`/`의 `$pageview`, 그다음 `host_signed_in`, `setup.confirm_settings`, `imessage.link.verify_code`), 게스트 퍼널(`request.start`, `request.agree`, 그다음 종류 `booking`과 결과 `completed`인 `job_processed`), 일별 가입 수(결과 `signed_up`인 `host_signed_in`), 채널별 `channel_message_received`, 채널과 단계별 `message_send`로 대시보드를 만드십시오. 데이터베이스의 개수만 보여 주는 [채널 사용 보고서](#daily-diagnostics)는 채널별 예약의 기준으로 남습니다.

## 모델 접근과 런타임

모델 구성은 서버 측에 두고 팀 자체의 API 키로 OpenAI를 직접 호출하며, AI Gateway는 사용하지 않습니다. 모델은 `gpt-5.6-terra`로, 2026-10-19에 결정되어 [기반 설계](../../openspec/changes/archive/2026-11-24-application-foundation/design.md#5-model-route-and-model)에 기록되었습니다. 모델 비교([#375](https://github.com/snuhcs-course/swpp-2026-project-team-01/issues/375))를 위해, 환경은 코드 변경 없이 다른 모델을 고를 수 있습니다. 대화 에이전트에는 `FMAT_ASSISTANT_MODEL`, 시간 랭킹에는 `FMAT_RANKING_MODEL`이며, 각각 `anthropic/claude-sonnet-5-5` 같은 `provider/model` 문자열입니다(공급자는 `openai`와 `anthropic`(둘 다 직접 호출), 그리고 `openrouter`(`openrouter/<vendor>/<model>` 형식). [에이전트 구성](04_agent_configuration.md#model) 참고). 설정하지 않으면 둘 다 `openai/gpt-5.6-terra`로 남으므로 팀이 결정을 기록하기 전까지 운영은 바뀌지 않습니다. `anthropic/...` 선택에는 그 환경에 `ANTHROPIC_API_KEY`가, `openrouter/...` 선택에는 `OPENROUTER_API_KEY`([#511](https://github.com/snuhcs-course/swpp-2026-project-team-01/issues/511))가 필요하며, 후자는 팀의 OpenRouter 크레딧을 소모합니다. 공급자를 고르지 않은 곳에서는 해당 키를 설정하지 마십시오. OpenRouter 키는 OpenRouter 모델을 고르는 환경에만 Vercel의 민감 변수로 추가하고, 먼저 OpenRouter에서 그 키의 한도와 만료를 확인하십시오. 합의된 [모델 한도](../../openspec/specs/model-execution/spec.md)를 적용하면서, 팀의 키로 기반 변경에서 모델 ID, 가격, 도구 지원을 확인합니다. 잘못되었거나 거부된 출력, 공급자 마감, 속도/크레딧 실패, 내구성 있는 사용량 집계, 비공개 데이터 필터링을 합성 컨텍스트로 테스트하십시오. 모델 실패는 스케줄링 상태를 진행시키거나 승인을 만들어서는 안 됩니다.

선택 사항인 게스트 캘린더 스크린샷 경로는 웹 서버의 Responses API 호출을 통해 같은 `gpt-5.6-terra` 모델을 사용합니다. 별도로 범위를 지정한 키를 쓰려면 웹 런타임에 `CALENDAR_OCR_API_KEY`를 설정하고, 아니면 기존의 서버 전용 `OPENAI_API_KEY`를 쓰게 하십시오. 어느 쪽도 브라우저 변수에 속하지 않습니다. `CALENDAR_OCR_ENABLED`의 기본값은 `false`이며, [공급자 활성화 게이트](#environment-and-activation-checklist), 모델 접근 및 예산 점검, 합성 일/주 이미지 테스트, 업데이트된 공개 개인정보 고지의 검토 이후 해당 환경에서 `true`로 설정해야 합니다. 요청은 검증된 이미지 하나와 게스트의 IANA 시간대를 보내고, `store: false`, 30초 마감, 엄격한 날짜/시간 전용 출력 스키마를 사용하며, 이미지와 원시 공급자 응답을 요청 저장소와 로그에 남기지 않습니다. 비활성화되었거나, 키가 없거나, 공급자 실패 시에는 수동 입력을 제공합니다. 요청 범위 엔드포인트는 승인된 게스트가 명시적으로 **Read screenshot**을 선택하기 전에는 외부 호출을 하지 않습니다.

에이전트 서비스는 `/eve/v1`에서 두 가지 자격 증명만 받습니다(기반 설계 결정 7). 하나는 웹 서비스가 `EVE_INTERNAL_SIGNING_KEY`로 서명하는 60초짜리 내부 베어러로, 세션을 만들거나, 현재 수락된 입력을 보내거나, 놓친 턴 종료를 조정할 때 한 세션의 기록을 읽는 데 쓰입니다. 다른 하나는 브라우저가 자신의 현재 세션을 스트리밍하기 위한 Supabase 세션 쿠키입니다. 에이전트 서비스도 베어러를 서명합니다. 세션이 유휴 상태가 되면 그 세션 소유자 훅이 논의의 다음 수락된 입력을 위한 전송 베어러를 서명해 자신의 `/eve/v1` 라우트에 게시하므로, 스스로에 도달하려면 `EVE_AGENT_URL` 또는 `APP_ORIGIN`이 필요합니다. 지금까지 그 자기 호출은 통합 테스트의 `eve dev` 아래에서만 실행되었고 배포에서는 실행된 적이 없습니다. 한 환경의 두 서비스 모두에 같은 `EVE_INTERNAL_SIGNING_KEY`(최소 32자)를 설정하되 Production과 Preview에는 서로 다른 값을 쓰고, 브라우저에는 절대 노출하지 마십시오. 베어러는 서명한 배포 환경 이름과, 전송의 경우 메시지의 SHA-256도 명시하지만, Preview 배포가 Production 베어러를 발급하지 못하게 막는 것은 서로 다른 키뿐입니다. 에이전트 서비스는 세션 인덱스와 브라우저의 세션을 확인하기 위해 `DATABASE_URL`, `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`도 필요합니다. 로컬에서는 `npm run dev`가 루트 env 파일로 두 서비스를 모두 시작하며 `.env.local`이 `.env`를 덮어씁니다. 이 값들은 `supabase status -o env`의 로컬 스택 값이나 팀원의 샌드박스로 설정하고, 공유 또는 릴리스 프로젝트로는 절대 설정하지 마십시오. 웹 서비스는 `EVE_AGENT_URL`로 에이전트에 도달하며, 로컬 `eve dev`는 `http://127.0.0.1:2000`입니다. 배포에서는 이를 설정하지 않고 `APP_ORIGIN`을 사용하며, 그 `/eve/v1` 라우트를 구성된 프로젝트가 에이전트 서비스로 보냅니다.

## 보호된 MCP OAuth 호환성

[리소스 바인딩 인가 계약](../../openspec/specs/agent-client-authorization/spec.md)에 대해 선택한 인가 서버를 Supabase 로그인과 독립적으로 검증합니다. 정확한 리소스, 콜백, PKCE, 현재 권한 부여, 리프레시 회전/재사용 처리, 철회, 잘못된 audience/스코프 거부를 요구합니다. 연결 안내를 게시하기 전에 지원되는 프로토콜/클라이언트 등록 버전을 기록하십시오.

[`agent-access` 변경](../../openspec/changes/archive/2026-11-24-agent-access/proposal.md#decisions)은 MCP 프로토콜 리비전 `2026-07-28`, `2025-11-25`, `2025-06-18`, `2025-03-26`과 클라이언트 ID 메타데이터 문서, 동적 클라이언트 등록, 사전 등록된 CLI 클라이언트 `fmat-cli`를 지원합니다. 각 환경에는 고유한 `AGENT_TOKEN_SIGNING_KEY`가 필요합니다. 이는 `openssl genpkey -algorithm ed25519 -outform DER | base64`로 생성한 base64 PKCS#8 Ed25519 개인 키이며, Production과 Preview에 서로 다른 값으로 Vercel 프로젝트에 설정하고 브라우저와는 절대 공유하지 않습니다. 이것이 없으면 토큰 엔드포인트가 구성 사용 불가를 보고하고 어떤 에이전트도 연결할 수 없습니다. 이를 교체하면 모든 액세스 토큰이 10분 안에 무효화되며, 리프레시 토큰은 계속 동작합니다.

Dots, Muse, Instinct, ChatGPT, Codex, Claude, Claude Code를 두 스킬 프롬프트, 호스트/요청자 스코프, 사람의 확인을 포함해 각각 테스트합니다. SDK 픽스처나 다른 클라이언트의 성공으로는 충분하지 않습니다. 연결 경로, 테스트 환경, 각 클라이언트의 결과는 [개인 에이전트 클라이언트](09_agent_clients.md)에 있습니다.

## 환경과 활성화 체크리스트

원격 애플리케이션 스키마/API를 처음 활성화하기 전과 통제된 공급자 테스트마다, 시크릿을 출력하지 않고 로컬/Preview/릴리스 구성, 프로젝트에 묶인 자격 증명, 소비자를 식별합니다. 이 게이트는 공급자를 활성화하는 모든 변경에 적용되며 릴리스 감사까지 미루지 않습니다. Preview는 기본적으로 실제 전달이 없습니다. 활성화 전에 경쟁하는 콜백/워커 소비자의 목록을 만들고 차단하며 롤백 책임자를 보존하십시오. 정확한 명령은 이를 소유하는 구현이 존재하고 검증된 경우에만 기록합니다. 원격 스키마 푸시에는 저장소 지침에 따라 식별된 대상과 검토된 드라이 런이 필요합니다.

백업, 가려진 진단, 보존/삭제, 측정된 예산의 런북은 아래 [운영 런북](#operations-runbook)에 있습니다. 이 문서의 어떤 것도 외부 메시징, 마이그레이션 배포, 운영 승격을 허가하지 않습니다.

## 운영 런북

[`operations-and-release` 변경](../../openspec/changes/archive/2026-11-24-operations-and-release/design.md)은 다음 운영자 단계를 추가합니다. 모든 명령은 체크아웃에서 `npm run admin --`으로 실행하고, 정확히 하나의 환경(로컬 스택은 `--local`, 또는 운영자 본인의 `SUPABASE_ACCESS_TOKEN`으로 Management API를 통하는 `--project <ref>`)과 `--operator` 이름을 지정하며, 자격 증명, 수신자, 페이로드, 메시지 텍스트를 출력하지 않습니다. 순번(D3)인 운영자가 이를 실행합니다.

### 일일 진단

- `npm run admin -- diagnostics snapshot --operator <name> --project <ref>`는 열 가지 카테고리를 출력합니다. 소진된, 리스가 만료된, 기한이 지난 작업, 쓰기가 존재할 수 있는 예약(`bookings_uncertain`)과 15분보다 오래된 예약 확보, 불확실한 트랜잭션 이메일과 스레드 답장, 불확실하거나 실패한 iMessage 전송, 실패한 대화 세션, 10분 뒤에도 답이 없는 입력입니다. 이후 변경에서 KakaoTalk 릴레이의 카테고리와, 30분보다 오래 조용한 SMS 게이트웨이 폰을 뜻하는 `sms_gateway_stale`이 추가되었으며, 하트비트를 한 번도 보내지 않은 게이트웨이는 행이 없고 보고되지 않습니다. 각각은 개수, 가장 오래된 타임스탬프, 최대 20개의 식별자를 보여 줍니다(`--samples`로 줄일 수 있고 `--json`은 객체를 출력). 만료된 리스를 포함해 아무것도 변경하지 않으며, 빈 스냅샷은 공급자나 전달이 동작한다는 증거가 아닙니다.
- `npm run admin -- diagnostics rejections --operator <name> --project <ref>`는 현재와 직전 23 UTC 시간의 인가 거부 및 오래된 동작(stale action) 개수를 출력합니다. 이들은 배포에 `DIAGNOSTICS_REJECTIONS=1`이 설정된 동안에만, 명령 파이프라인에 도달한 실패에 대해서만 기록되며, 버킷은 10,000에서 멈추고 그렇다고 알려 줍니다. 거부의 증가는 탐색 시도나 고장 난 클라이언트를, 오래된 동작의 증가는 사람들이 오래된 제안에 대해 행동하고 있음을 가리킵니다.
- `npm run admin -- diagnostics unlinked-texts --operator <name> --project <ref> [--key-file <path>] [--shape code|unparsed|prefix_only|none] [--outcome unlinked_reply|ignored|link_refused]`는 메신저가 연결되지 않은 발신자가 보낸 1:1 메시지의 보관 텍스트를 출력합니다([`link-on-code` 설계 7](../../openspec/changes/link-on-code/design.md#7-unlinked-senders-texts-kept-for-the-operator-587)). 각 텍스트가 도착한 시각, 채널, 연결 코드 쪽으로 무엇을 담았는지, 수신 작업이 무엇을 했는지를 보여 준 뒤, 보이지 않는 문자와 `-`처럼 보이는 대시를 `\u{...}`로 풀어 쓴 텍스트를 출력합니다. 수신 작업은 어느 채널에서든 1:1 대화에서 활성 상태의 쓸 수 있는 바인딩도 게스트 바인딩도 없는 발신자가 보낸 모든 텍스트(답장했든 안 했든)와 거절된 코드를 `app.unlinked_sender_texts`에 하나씩 보관하며, 배포의 `LINK_TEXT_PUBLIC_KEY`로 봉인합니다. 이 값이 없으면 아무것도 보관하지 않고, 형식이 잘못된 값이면 아무것도 보관하지 않은 채 오류의 클래스만 로그에 남깁니다. 운영자 개인 키만 이 텍스트를 열 수 있으며, 운영자 본인 컴퓨터의 `--key-file`이나 `LINK_TEXT_PRIVATE_KEY`에서 읽습니다. 토큰 키로는 열 수 없습니다. 키 쌍은 `npm run admin -- unlinked-texts keygen --out <private-key-file>`로 한 번 만듭니다. 이 명령은 개인 키를 권한 0600의 새 파일에 쓰고, 기존 파일은 덮어쓰지 않으며, Vercel Production에 설정할 `LINK_TEXT_PUBLIC_KEY=` 값을 출력합니다. 키를 교체하려면 새 키 쌍을 만듭니다. 이전 키로 봉인된 텍스트는 만료될 때까지 다른 키로 봉인되었다고 표시됩니다. 아무것도 바꾸지 않습니다.
- `npm run admin -- diagnostics usage --operator <name> --project <ref>`는 iMessage, WhatsApp, KakaoTalk, SMS별로 활성 바인딩이 있는 호스트, 수신 메시지, 게스트가 채널을 연결한 요청, 그 채널에서 확정된 예약을 최근 14일에 대해 UTC 일별로 출력합니다(`--periods`는 최대 90). `--by week`는 이를 월요일부터의 ISO 주로 묶어(기본 8, 최대 52) 일별 값을 합산하고 가장 바쁜 날의 활성 호스트를 제공하며, `--until <YYYY-MM-DD>`는 보고서를 더 일찍 끝내고, `--json`은 객체를 출력합니다. 개수는 `app.channel_usage_days`에서 오며, 매시간 실행되는 `app-channel-usage` pg_cron 작업이 수신 기록, 바인딩, 예약으로부터 최근 7일을 다시 세므로 그 행들이 30일 뒤 삭제된 뒤에도 남습니다([`channel-usage-report` 설계](../../openspec/changes/archive/2026-11-23-channel-usage-report/design.md)). 개수와 날짜만 출력하며 아무것도 변경하지 않습니다. 기록되지 않았거나 부분적으로만 기록되었다고 표시된 기간은 활동이 없던 기간이 아니라 누락된 기간(첫 집계 이전이거나 pg_cron이 중단된 동안)이며, 요청은 시작된 채널을 기록하지 않으므로 게스트 링크가 가장 가까운 척도입니다.

### 복구

- **소진된 작업.** 먼저 원인(공급자 장애, 철회된 자격 증명)을 고친 다음, `--attempts 1`부터 `10`(기본 3)과 함께 `npm run admin -- recover job --job <id> --reason <text> --operator <name> --project <ref>`를 실행합니다. 소진된 작업만 수락되며, 새 펜스 아래에서 보류 상태가 되어 지금 실행 대상이 됩니다. 핸들러는 이미 부작용을 반복하지 않도록 거부합니다. 디스패치 중으로 발견된 전달은 다시 전송되는 대신 불확실 상태가 되고, 디스패치 중으로 발견된 예약은 조정됩니다.
- **쓰기가 불확실한 예약**(`bookings_uncertain`). `npm run admin -- recover booking --booking <id> --reason <text> --operator <name> --project <ref>`는 보류 중이거나 실행 중인 것이 없을 때 조정 작업 하나를 게시합니다. 고정된 ID로 이벤트를 읽어 예약을 확정하거나, 같은 고정된 페이로드를 삽입하며 이벤트가 존재하면 Google이 이를 거부합니다. 당사자의 **Check booking status**도 같은 일을 합니다. 이 명령은 예약을 확정 또는 실패로 표시하지 않으며 그 확보를 해제하지도 않습니다.
- **불확실한 이메일, 스레드 답장, iMessage.** 재전송하는 명령은 없습니다. 도착했을 수도 있는 메시지의 두 번째 전송을 전달 계약이 금지합니다. 그 사람에게 정보가 필요하면 지원을 통해 답하십시오.

두 명령 모두 환경과 동작을 출력하고 `--yes`가 주어지지 않으면 입력된 ID를 요구합니다. 모든 복구는 운영자, 동작, 대상, 발견된 상태, 사유, 환경과 함께 `app.operator_operations`에 기록됩니다.

#### 오래된 SMS 게이트웨이

스냅샷의 `sms_gateway_stale`은 게이트웨이 폰이 30분 동안 `system:ping`이나 `app:started`를 보내지 않았다는 뜻입니다. 정체된 동안에는 새 연결에 SMS가 제공되지 않고, 기존 바인딩은 유지되며, SMS 전송은 시도를 소모하지 않은 채 보류되어 기다립니다. 5분마다 다시 확인하고, 다음 하트비트가 오면 즉시 풀어 줍니다. SMS Gate가 `429`로 답했거나 닿지 못한 전송도 같은 방식으로 기다리며 60초 뒤에 재시도합니다. 아무것도 잃어버리지 않으므로 아무것도 다시 보내지 마십시오.
1. 폰을 점검하십시오: 전원, Wi-Fi 또는 모바일 데이터, SMS Gate 서비스가 실행 중인지. **STOP SERVICE**로 서비스를 재시작하고 시작하십시오. 재시작하면 `app:started`가 전송됩니다.
2. 폰을 교체했거나 초기화했다면 `npm run sms:webhooks`로 웹훅을 다시 등록하고, 서비스를 재시작하며, 기기 ID가 바뀌었다면 `SMSGATE_DEVICE_ID`를 갱신하고(재배포) 하십시오. 다른 기기의 하트비트는 무시됩니다.
3. 스냅샷을 다시 실행하십시오: 하트비트가 도착하면 카테고리가 비고, 대기 중이던 문자가 상한 아래에서 나갑니다.

SMS를 서비스에서 빼려면 `SMS_NUMBER`를 해제하고 재배포하십시오([마이그레이션 계획](../../openspec/changes/sms-channel/design.md#migration-plan)).


### 백업 복원

- **훈련.** `npm run restore:drill`(결과를 살펴보려면 `-- --keep` 추가)은 로컬 스택의 데이터베이스 컨테이너 안에서 실행됩니다. 로컬 스키마와 마이그레이션 이력으로 `fmat_drill_source`를 만들고, 합성 픽스처 `scripts/fixtures/restore-drill.sql`로 채우고, `pg_dump --format=custom`으로 백업하고, 그 백업을 비어 있는 `fmat_drill_restored`에 `pg_restore`로 복원한 다음, 모든 테이블의 행 수와 행 해시, 마이그레이션 이력, 제약 조건 유효성을 비교하고, 복원된 사본에서 진단 스냅샷을 실행합니다. 개수와 해시만 출력하고, 로컬 데이터베이스가 바뀌지 않았는지 확인하며, 두 데이터베이스를 삭제합니다. 릴리스 전과 마이그레이션을 추가하는 모든 변경 뒤에 실행하십시오. 마지막 실행은 [인수 기록](07_acceptance_record.md#phase-8--operations-and-release)에 있습니다.
- **호스팅 백업.** 라이브 프로젝트 위가 아니라 **새** 프로젝트에만 복원합니다. 대시보드에서 Supabase의 일일 백업이나 새 프로젝트로의 시점 복구(point-in-time restore)를 사용하거나, `supabase db dump` 파일을 새 프로젝트의 데이터베이스에 `pg_restore`로 복원합니다. 무엇이든 그것을 가리키게 하기 전에 복원된 프로젝트를 훈련의 검사와 비교하십시오. 실제 백업은 개인 데이터를 담고 있으므로 공급자 안에 보관하고 노트북이나 Git에 복사하지 마십시오. 복원은 저장소 소유자의 단계입니다(D3).

### 보존과 삭제

- **보존**은 자동으로 실행됩니다. `pg_cron` 작업 `app-retention`이 매시간 17분에 `app.cleanup_retained_records(1000)`를 호출합니다. 종료된 요청은 종료 90일 뒤 그 아래의 모든 것과 함께 삭제하되, 아직 존재하는 계정과 연결된 요청은 그 계정의 이력으로 보관합니다([`guest-account-history`](../../openspec/specs/guest-account-history/spec.md)). 완료된 작업, 명령 결과, 링크 재전송 기록, 허용 창, 에이전트 프로토콜 시도는 30일 뒤, 소진된 작업과 모델 확보는 90일 뒤, 운영자 감사 행은 1년 뒤, 계정 이메일은 끝난 뒤 30일, KakaoTalk 방 바인딩은 끝난 뒤 30일([`group-chat-scheduling`](../../openspec/changes/group-chat-scheduling/design.md#8-consent-stop-and-cancel))에 삭제하며, 실행당 규칙당 최대 1,000행입니다. 이전 규칙은 유지됩니다. 캘린더 분석, 가입 및 생성 시도, 초안은 24시간 뒤, 이메일과 iMessage 기록(다른 채널과 SMS 기록 포함)은 30일 뒤, SMS 동의 기록은 바인딩이 끝난 4년 뒤, 요청자 권한 부여는 종료 시점입니다. 15분마다 도는 `app-imessage-cleanup` 작업(`app.cleanup_imessage_records(500)`)은 [연결되지 않은 발신자의 보관 텍스트](#daily-diagnostics)도 `expires_at`이 지나면, 즉 도착 7일 뒤 삭제합니다. `select * from cron.job_run_details where jobid = (select jobid from cron.job where jobname = 'app-retention') order by start_time desc limit 5`로 확인합니다. 그 이력은 7일 동안 보관됩니다. 매시간 47분에 작업 `app-cron-history`가 7일보다 전에 끝났거나 재시작으로 중단되어 7일보다 전에 시작된 실행을 삭제합니다. 이후 실행은 비워진 공간을 재사용하므로 대시보드의 데이터베이스 크기는 줄어드는 대신 증가를 멈춥니다.
- **셀프서비스 삭제.** 호스트는 설정에서 자신의 계정을 삭제합니다([`self-service-account-deletion`](../../openspec/changes/archive/2026-11-24-self-service-account-deletion/design.md)). `host_accounts.deletion_due_at`이 예정 시각을 보관하고 그때 `host_deletion` 작업이 `app.operator_delete_host`를 실행하며, `operator_operations`에 운영자 `self-service`로 기록됩니다. 로그인하면 이것이 지워집니다. 보류 중인 항목은 `select id, deletion_due_at from app.host_accounts where deletion_due_at is not null`로 찾습니다. `booking_pending`으로 계속 실패하는 `host_deletion` 작업은 예약 쓰기를 기다리는 중이므로 `recover booking`으로 조정하십시오. 지원에 연락하는, 아직 로그인할 수 있는 호스트는 설정으로 안내하십시오.
- **요청에 따른 삭제.** 로그인할 수 없는 사람과 요청의 경우, 요청이 계정의 주소에서 왔는지 확인한 다음 `npm run admin -- delete-host --host <handle-id-or-google-address> --reason <text> --operator <name> --project <ref>`(다른 사람과 예약만 하는 계정에는 핸들이 없으므로, 요청이 온 Google 주소로 지정)나 `npm run admin -- delete-request --request <id> --reason <text> --operator <name> --project <ref>`를 실행합니다. 요청자의 경우 그가 보낸 예약 링크에서 요청을 찾습니다. `select request_id from app.booking_links where link_hash = encode(sha256(convert_to(lower('<bookingId>'), 'UTF8')), 'hex')`(`lib/server/booking-links.ts`의 `hashBookingId`가 계산하는 해시). 호스트에게는 핸들 이력이 있는 정지된 이름 없는 계정 행만 남으므로 그 핸들은 다른 누구에게도 할당되지 않으며, `restore`는 이를 거부하고 같은 Google 계정은 나중에 새로 가입합니다. 계정을 삭제하면 그 계정이 다른 호스트에게 보낸 아직 열려 있는 요청도 철회하고, 그들과 예약했지만 아직 시작되지 않은 미팅도 하나의 `account_requests_close` 작업을 통해 취소합니다. 로컬에서는 `npm run jobs:dev`를 실행하거나 워커가 처리하게 하십시오([`guest-account-history`](../../openspec/specs/guest-account-history/spec.md)). 두 명령 모두 예약 쓰기가 존재할 수 있는 동안에는 거부하므로 먼저 `recover booking`으로 조정하십시오. 이미 생성된 캘린더 이벤트, 그 사람 본인의 메일, AgentMail 스레드, Photon 대화, OpenAI의 남용 로그는 데이터베이스 밖에 있으므로 답장에서 그렇게 말하십시오.
- **고지.** [`/privacy`](../../apps/web/app/privacy/page.tsx)는 호스트와 요청자를 위한 이 규칙들을 영어와 한국어로 명시합니다. 보존이나 공급자 변경이 있을 때는 같은 풀 리퀘스트에서 이를 변경하십시오.

### 지원

지원 메일은 `support@findmeatime.com`으로 가며, 이는 영역의 Cloudflare MX 레코드에 있는 `support`라는 이름의 Email Routing 규칙입니다(D3). 2026-11-02부터 영역의 catch-all 규칙과 마찬가지로 저장소 소유자의 검증된 주소로 전달되며, 순번이 시작되면 순번인 운영자를 가리키게 하고, 변경 후에는 `cf email-routing rules list-account --zone findmeatime.com`으로 규칙을 다시 읽으십시오. 영업일 기준 2일 이내에 답하십시오. 답장에 토큰, 예약 링크, 다른 사람의 데이터를 절대 붙여 넣지 마십시오.

### 성능 점검

`npm run perf:check -- --origin <origin> [--handle <handle>] [--samples 20]`은 `/`, `/SKILL.md`, `/llms.txt`, `/eve/v1/health`, 그리고 `--handle`이 있으면 호스트 페이지에 순차적으로 `GET` 요청을 보내고, p50이 800ms를 넘거나 p95가 2,000ms를 넘는 라우트를 실패로 처리합니다(D4). 공개 페이지만 읽습니다. 운영 배포마다 두 origin에 대해 실행하십시오. 승인에서 예약까지와 첫 응답 시간은 아직 도구가 없으며 측정되지 않았다고 보고됩니다.
