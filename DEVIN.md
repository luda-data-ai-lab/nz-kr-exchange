# 뉴질랜드-한국 학생 언어교환 플랫폼 개발·운영 가이드 (`DEVIN.md`)

> 상태: Slice 9 구현 (가벼운 음성 답장과 앱 보안 헤더); 운영 배포 전<br>
> 저장소: `luda-data-ai-lab/NZ-kr-exchange`<br>
> James 로컬 경로: `D:\01_luda\project\luda-data-ai-lab\NZ-kr-exchange`<br>
> 운영 서버 경로: `/home/ubuntu/NZ-kr-exchange` (Ubuntu EC2, `pm2` + `nginx` + `certbot`, `ludaresearch.org` 서브도메인)

Slice 3에서 신규 가입 일시중단과 로그인·가입 레이트 리밋이 적용됩니다.

Slice 4에서 승인된 계정 본인의 프로필(`/profile`, `GET`/`POST /api/profile`: 프리셋 아바타, 모국어·학습 언어, 언어 수준, NZ/KR 타임존, 관심사 프리셋)과 DST를 반영한 양국 현재 시각 표시를 제공합니다. `Profile` 테이블 항목은 본인만 조회할 수 있으며, MFA를 완료한 관리자는 회원 관리 화면에서 닉네임과 프리셋 아바타를 볼 수 있습니다. 닉네임 변경과 다른 회원의 프로필 열람은 제공하지 않습니다. `20261227030000_slice_4_profile` 마이그레이션이 필요합니다(`npx prisma migrate deploy`).

Slice 5에서 가입 닉네임과 보호된 `POST /api/safety/check`에 동일한 링크·연락처·금칙어 필터를 적용합니다. 차단 시 입력 원문 없이 플래그를 저장합니다. MFA를 완료한 관리자는 `/admin/safety`에서 전체 그룹의 플래그를 검토·기각하거나 저장 없이 테스트할 수 있습니다. 실데이터 모드에서는 `20261228000000_slice_5_safety_filter` 마이그레이션을 적용하세요(`npx prisma migrate deploy`).

검사 API는 요청의 `context`를 무시하고 서버에서 `safety_check`를 지정합니다. 가입 경로는 `signup_nickname`을 지정합니다. 관리자 큐는 서버에서 상태를 필터링하고 기본 20건(최대 50건)씩 반환합니다. 기본 화면은 미처리 플래그를 보여 주며 우선 검토 건이 먼저 표시됩니다.

Slice 6의 `/learn`은 일일·주간 대화 주제, 한·영 표현 및 서버 채점 객관식 퀴즈를 제공합니다. 활성 자료는 모든 승인 회원이 보는 공통 자료로서 그룹 또는 다른 회원의 콘텐츠를 공개하지 않습니다. MFA를 완료한 관리자는 `/admin/learning`에서 세 종류의 자료를 추가·편집·비활성화할 수 있습니다. 수정·활성화 시 서버가 학습 텍스트를 검사하며 저장·활성 상태 변경은 감사 로그에 기록합니다.

실데이터 모드에는 `20261228010000_slice_6_learning` 마이그레이션이 필요합니다. 학습 테이블의 DB CHECK 제약은 주제 주기, 표현 분류, NULL이 아닌 퀴즈 배열의 보기 개수(2–4), 배열 길이에 따른 정답 인덱스 범위를 검사합니다. 텍스트 길이·필수 입력, 콘텐츠 필터, 접근 권한, 페이지 크기와 레이트 리밋은 서비스 계층에서 강제합니다.

Slice 7의 `/messages`와 `/diary`에서는 승인 계정이 자신이 속한 비공개 그룹에서 스레드·답장, 한·영 일기, 응원·표현 교정 메모를 작성하고 오클랜드·서울 시각을 함께 볼 수 있습니다. 1:1 교류도 두 학생만 속한 그룹으로 구성합니다. 관리자는 MFA를 완료하더라도 그룹 소속 없이 읽거나 쓸 수 없으며, 별도 자동 필터 큐의 조회 범위는 이전과 같습니다. 작성자 정보는 닉네임과 프리셋 아바타만 제공합니다.

실데이터 모드에서는 `20261228020000_slice_7_exchange` 마이그레이션을 적용합니다. DB는 외래 키와 일기 언어·메모 종류 CHECK를 적용합니다. 같은 그룹 인가(관리자 포함), 입력·콘텐츠 검사, 동일 출처, 페이지 크기·레이트 리밋은 애플리케이션 규칙입니다. 차단 시 원문 없는 플래그를, 성공 시 원문 없는 감사 기록을 남깁니다. 학생 작성 공유 퀴즈는 아직 제공하지 않습니다.

Slice 8은 `/messages`와 `/diary`의 다른 회원 글에 신고·차단 버튼을 추가하고, 차단한 양쪽의 스레드·답장·일기·메모 노출과 답글 작성을 서버에서 막습니다. 신고와 차단 알림은 당시 글의 사본과 함께 `/admin/safety`에 모이며 MFA를 완료한 관리자가 처리하고 회원을 정지할 수 있습니다. 회원 신고·차단은 해당 회원의 글에서 시작합니다(다른 회원의 프로필 화면은 없음). 보호자 모니터링은 v1의 단일 `ADMIN` 계정이 담당하며 별도 `GUARDIAN` 역할, 영구 정지·정지 해제는 구현하지 않았습니다.

실데이터 모드에서는 `20261228030000_slice_8_reports_blocks` 마이그레이션을 적용합니다. DB는 차단 쌍의 유일성·자기 차단 금지, 신고 종류·대상·사유·처리 사유 CHECK를 적용하고, 트리거로 신고 증거의 수정·삭제·비우기를 거부합니다(미처리 신고의 처리 상태 변경만 허용). 테이블 소유자와 슈퍼유저는 트리거를 해제할 수 있습니다.

Slice 9의 `AppSettings.enableVoiceClips`는 새 음성 답장의 전송만 제어하며 기본값은 꺼짐입니다. 동일 출처의 소속 그룹 승인 계정만 음성을 전송·재생할 수 있으며 양방향 차단, 비밀번호 변경, 관리자 MFA 및 레이트 리밋을 적용합니다. 서버는 업로드를 1,048,576바이트로 제한하고, 허용 MIME과 파일 시그니처를 확인한 뒤 FFmpeg로 디코딩해 30초 이내의 모노 WAV로 저장합니다. 원본 파일명·메타데이터는 저장하지 않으며, 선택한 설명은 `message` 필터를 거치지만 음성 자체를 전사하거나 검사하지는 않습니다. 신고하거나 차단하는 데 사용한 음성 답장의 사본은 관리자 MFA 전용 증거 경로에서만 제공됩니다.

실데이터 모드에서는 `20261228040000_slice_9_voice_clips`를 적용합니다. `VoiceClip`의 DB CHECK는 `durationSec BETWEEN 1 AND 30`, `byteSize BETWEEN 1 AND 1048576` 및 실제 저장 바이트 길이와의 일치, `mimeType IN ('audio/webm','audio/ogg','audio/wav','audio/mp4')`입니다. 메시지당 최대 한 클립이며 메시지 삭제 시 원본 클립이 삭제됩니다. DB가 오디오 길이를 디코딩하거나 그룹·작성자 일치 및 조회 권한을 검증하지는 않습니다. 기존 신고 트리거는 새 오디오 증거의 수정·삭제도 막습니다.

앱은 CSP(Next.js App Router 하이드레이션을 위해 스크립트·스타일에 `'unsafe-inline'` 허용), Permissions-Policy, 운영 모드에서만 HSTS를 적용합니다. EC2·Nginx·TLS 배포 검증은 Slice 10에서 수행합니다.

---

## 1. 개발 및 협업 원칙

1. **브랜치 및 PR 규칙**
   - 모든 PR은 `main` 브랜치를 타깃으로 합니다.
   - **1 슬라이스 = 1 PR** 원칙을 지킵니다. 스택 PR(stacked PR)은 금지합니다(James가 승인한 통합 브랜치 제외).
   - **머지는 James만 수행**합니다. 봇이나 하위 세션은 머지하지 않습니다.
   - 진행 보고 시 **슬라이스 번호와 PR 번호/링크**를 함께 명시합니다.
2. **매뉴얼 동시 갱신**
   - 기능을 추가하거나 변경하는 모든 PR은 한국어(`docs/manual-ko.md`) 및 영어(`docs/manual-en.md`) 사용자 매뉴얼을 같은 PR에서 함께 업데이트합니다.
   - 매뉴얼은 앱 메뉴에서 바로 열 수 있어야 합니다.
3. **관리자 편집 가능 설계**
   - 운영 중 바뀔 수 있는 문구, URL, 공지, 대화 주제 카드, 금칙어/연락처 필터, 기능 플래그, 레이트 리밋은 DB 기반 관리자 설정에서 읽어옵니다.
4. **레이아웃 변경 절차**
   - 주요 화면 레이아웃 변경 시 **2종 목업(각 데스크톱 + 모바일 스크린샷)**을 먼저 제시해 James의 A/B 선택을 받은 뒤 커밋합니다.
5. **시크릿 및 Mock 원칙**
   - `.env.example`에는 플레이스홀더만 넣습니다. 실제 키는 James가 `.env`에 직접 입력합니다.
   - 개발 및 테스트는 외부 키 없이 동작하는 **Mock Provider**를 기본 사용합니다.
   - 시크릿은 커밋, 로그, 채팅 어디에도 노출하지 않습니다.

---

## 2. 로컬 실행 가이드 (Windows PowerShell)

James의 로컬 환경 기준입니다. 모든 명령은 PowerShell 문법(`;` 구분자, `$env:...`)을 사용합니다.

Node.js 22.12 이상(22.x)을 사용합니다. PostgreSQL과 외부 서비스 키 없이 Mock 모드로 실행할 수 있습니다. 기존 `.env`가 있다면 파일 복사 단계는 건너뜁니다.

음성 기능을 켜기 전에 운영·개발 서버에 보안 업데이트가 적용된 FFmpeg와 FFprobe를 설치하고 앱 프로세스의 PATH에 추가합니다. Windows PowerShell에서는 `Get-Command ffmpeg,ffprobe; ffmpeg -version; ffprobe -version`으로 확인합니다. 기본값인 음성 비활성화 상태에서는 두 도구가 필요하지 않습니다.

```powershell
cd D:\01_luda\project\luda-data-ai-lab\NZ-kr-exchange; Copy-Item .env.example .env
npm ci
$env:MOCK_MODE="true"; npm run dev
```

- **로컬 앱 접속 URL**: `http://localhost:3000`
- **상태 확인 URL**: `http://localhost:3000/api/health`
- **앱 내 사용자 매뉴얼 URL**:
  - 한국어: `http://localhost:3000/manual/ko`
  - 영어: `http://localhost:3000/manual/en`
- **내 프로필 URL (로그인 후)**: `http://localhost:3000/profile`
- **관리자(보호자) 화면 URL (관리자 MFA 완료 후)**: `http://localhost:3000/admin`
- **신고·차단 및 안전 플래그 큐 (관리자 MFA 완료 후)**: `http://localhost:3000/admin/safety`
- **학습 (승인 후)**: `http://localhost:3000/learn`
- **학습 자료 관리 (관리자 MFA 완료 후)**: `http://localhost:3000/admin/learning`

Mock 모드는 PostgreSQL 없이 데모 계정과 초대 코드를 제공합니다. 실제 데이터 어댑터를 개발 환경에서 검증하려면 로컬 PostgreSQL을 준비하고 `.env`에 개발용 `DATABASE_URL`을 설정하세요. Prisma 7은 `prisma.config.ts`에서 `DATABASE_URL`과 시드 명령을 읽습니다.

```powershell
$env:NODE_ENV="development"; $env:MOCK_MODE="false"; npx prisma migrate deploy
$env:ALLOW_DEV_SEED="true"; npx prisma db seed; Remove-Item Env:ALLOW_DEV_SEED
npm run dev
```

### 테스트 및 검증 명령 (PowerShell)

```powershell
cd D:\01_luda\project\luda-data-ai-lab\NZ-kr-exchange; $env:MOCK_MODE="true"; npm run lint; npm run typecheck; npm test
npm audit; npm audit --omit=dev; npx prisma validate; npm run build
```

운영 Fail-Fast 확인: 빌드 후 `$env:NODE_ENV="production"; $env:MOCK_MODE="true"; npm run start`를 실행하면 `MOCK_MODE must not be enabled in production.` 오류로 시작을 거부해야 합니다. 이후 `Remove-Item Env:NODE_ENV`로 복구하세요.

PostgreSQL 17 동시성 검증에는 매번 새 로컬 테스트 DB를 사용합니다(테스트가 데모 회원을 정지시킵니다). 위의 로컬 마이그레이션·시드와 빌드를 실행한 후 테스트 DB URL, `MOCK_MODE="false"`, 실제 테스트용 `SESSION_SECRET`, `APP_URL="http://127.0.0.1:3003"`로 `npm run start -- --port 3003`을 실행합니다. 두 번째 PowerShell에서 같은 테스트 DB URL을 설정하고 다음을 실행합니다.

```powershell
$env:ALLOW_DEV_SEED="true"; $env:NZKR_LIVE_TEST_ORIGIN="http://127.0.0.1:3003"; npm test -- src/lib/auth/live-postgres.test.ts
```

---

## 3. 환경변수 (`.env.example` 플레이스홀더)

실제 값은 `.env`에만 설정하며 `.gitignore`에 `.env`를 포함합니다.

```dotenv
# App
APP_URL="http://localhost:3000"
PORT="3000"
NODE_ENV="development"

# Database
DATABASE_URL="postgresql://USER:PASSWORD@localhost:5432/nz_kr_exchange?schema=public"

# Session / Auth
SESSION_SECRET="REPLACE_WITH_32_CHAR_RANDOM_SECRET"
AUTH_PROVIDER="mock" # mock | local

# Providers (dev/test uses mock)
MOCK_MODE="true"
MAIL_PROVIDER="mock" # mock | smtp
MODERATION_PROVIDER="mock" # mock | external

# Optional External Keys (leave placeholder in .env.example)
SMTP_HOST="smtp.example.com"
SMTP_USER="REPLACE_WITH_SMTP_USER"
SMTP_PASS="REPLACE_WITH_SMTP_PASS"
```

파일 업로드(`ENABLE_FILE_UPLOADS`)와 음성 클립(`ENABLE_VOICE_CLIPS`)은 환경 변수로 설정하지 않는다. 파일 업로드는 v1에서 `false`로 고정되며, 음성 클립 플래그는 관리자 설정의 `AppSettings.enableVoiceClips`로 관리한다(기본값 `false`).

---

## 4. PR 슬라이스 로드맵 (1 Slice = 1 PR)

각 슬라이스는 독립적으로 리뷰·머지·배포 가능한 최소 단위입니다.

| Slice | PR 목표 | 주요 포함 범위 | 테스트 / 매뉴얼 |
|---|---|---|---|
| **Slice 0** | 프로젝트 부트스트랩 및 문서 초기화 | Next.js + TypeScript + Tailwind + Prisma 초기 구성, `.env.example`, `SPEC.md`/`DEVIN.md`/`SECURITY.md`, `robots.txt`(`Disallow: /`), CI(lint/typecheck/test) | 헬스체크 API 테스트, 초기 KR/EN 매뉴얼 스캐폴드 |
| **Slice 1** | 다국어(KR/EN) 앱 셸 및 매뉴얼 메뉴 | 헤더·네비게이션, KR/EN 언어 전환, 앱 메뉴 내 KR/EN 매뉴얼 뷰어(`/manual/ko`, `/manual/en`), 비공개 랜딩 화면 | 언어 전환 테스트, 매뉴얼 접근 가이드 |
| **Slice 2** | 초대 코드·관리자 승인제 인증 및 Mock 로그인 | 초대 코드(SHA-256 해시 저장) 검증 가입 신청(`PENDING`, 반복 신청 차단), 관리자 승인(`APPROVED` + 법정대리인 동의 `AuditLog`), `ADMIN` MFA(TOTP), DB 세션 즉시 무효화 및 임시 비밀번호 복구, `MOCK_MODE` 시드(운영 실행 차단) | 미승인/만료 초대코드·세션 즉시 무효화 테스트, 가입/승인 매뉴얼 |
| **Slice 3** | 관리자 설정·초대·그룹 관리 콘솔 | `/admin/settings`(문구/URL/공지/금칙어/플래그), `/admin/invites`(초대 코드 발급·회수), `/admin/members`(승인·정지·그룹 배정), 감사 로그 | RBAC·감사 로그 테스트, 관리자/보호자 매뉴얼 |
| **Slice 4** | 최소 프로필(닉네임·아바타·타임존) | 닉네임·프리셋 아바타·언어/레벨·관심사 프리셋·NZ/KR 타임존 변환(DST 대응), PII 필드 원천 미수집 검증 | 타임존 변환·PII 미노출 테스트, 프로필 매뉴얼 |
| **Slice 5** | 콘텐츠 안전 필터 (링크·연락처·금칙어 차단) | 서버 측 NFKC 필터를 가입 닉네임과 안전 검사 API에 적용, 원문 없는 관리자 플래그 큐 및 검토 감사 기록 | 필터·권한·레이트 리밋 회귀 테스트, 안전 수칙 매뉴얼 |
| **Slice 6** | KR/EN 대화 주제 카드 및 표현·단어 퀴즈 | 일일/주간 주제 카드(KR/EN 질문+문장 틀), 표현 카드, 미니 퀴즈, 관리자 주제·표현·퀴즈 편집 UI | 퀴즈 채점·권한 테스트, 학습 기능 매뉴얼 |
| **Slice 7** | 비동기 메시지 및 교환일기(교정 메모) | 초대된 그룹/짝꿍 내 비동기 스레드 메시지, 교환일기 작성·응원·표현 교정 메모, 양측 현지 시각 표기, 콘텐츠 안전 필터 연동 | 그룹 격리·필터·레이트 리밋 테스트, 메시지/일기 매뉴얼 |
| **Slice 8** | 신고·차단 및 보호자 모니터링 큐 | 메시지/일기/회원 즉시 신고(불변 증거 스냅샷) 및 양방향 차단, `/admin/safety` 신고 모니터링 확장, 2단계 확인(**정지** → **정지 확인**) 계정 정지 | 차단 격리·스냅샷·정지 테스트, 신고/차단 매뉴얼 |
| **Slice 9** | 가벼운 음성 클립(선택, 기능 플래그) 및 보안 하드닝 | `AppSettings.enableVoiceClips` 플래그 기반 짧은 음성 클립(최대 30초, 기본 OFF), CSP/보안 헤더, `SECURITY.md` 체크리스트 E2E 검증 | 보안 회귀 테스트, 음성/안전 매뉴얼 |
| **Slice 10** | EC2 운영 배포 설정 | `ecosystem.config.cjs`(pm2), 배포 가이드 정리, Nginx/Certbot 체크리스트 | 프로덕션 빌드 검증, 운영 배포 매뉴얼 |

---

## 5. 운영 배포 가이드 (Ubuntu EC2)

> **중요 규칙**: Nginx 설정을 수정하기 전에 반드시 James에게 현재 서버의 Nginx 설정을 출력하도록 요청하고, 그 출력을 확인한 뒤 다음 단계를 진행합니다.

### 5.1 서버 기본 경로
- 앱 디렉터리: `/home/ubuntu/NZ-kr-exchange`
- 프로세스 매니저: `pm2` (앱 이름: `nz-kr-exchange`, 내부 포트: `127.0.0.1:3000` 또는 미사용 포트 배정)
- 리버스 프록시: `nginx` (`/etc/nginx/sites-available/nzkr.ludaresearch.org` → `/etc/nginx/sites-enabled/`)
- TLS 인증서: `certbot --nginx -d nzkr.ludaresearch.org`

### 5.2 배포 절차 (순서대로 실행)

운영에서는 데모 시드를 실행할 수 없습니다. 첫 관리자는 제한된 권한의 DB 운영자가 별도로 준비해야 합니다. 실제 비밀번호·TOTP 키와 초대 코드 원문은 저장소나 로그에 남기지 마세요. 관리자 행에는 bcrypt(cost 12+) 비밀번호 해시, 승인 상태, `ADMIN` 역할과 인증 앱에 설정한 TOTP 키(16진수)를 등록합니다. TOTP 키는 DB 평문이므로 DB 및 백업 접근을 제한합니다. 이후 관리자가 로그인해 그룹과 초대 코드를 생성합니다. 초대 코드 원문은 발급 시 한 번만 표시되며 DB에는 SHA-256 해시만 저장합니다. `APP_URL`은 외부 HTTPS 주소로 설정하며, Nginx가 클라이언트의 `X-Real-IP`를 실제 클라이언트 IP로 덮어써야 합니다.

Slice 10에서는 운영 배포 전에 마이그레이션 소유자와 런타임 DB 롤을 실제로 분리하고, 런타임 롤에 테이블 소유권이나 DDL 권한이 없으며 앱에 필요한 데이터 접근 권한만 있는지 검증합니다.

1. **코드 배치 및 환경변수 설정**
   ```bash
   cd /home/ubuntu
   git clone git@github.com:luda-data-ai-lab/NZ-kr-exchange.git
   cd /home/ubuntu/NZ-kr-exchange
   cp .env.example .env
   # James가 .env에 운영 값 입력 (MOCK_MODE="false", 비소유자 런타임 롤의 DATABASE_URL, SESSION_SECRET 등)
   ```
2. **의존성 설치, 마이그레이션, 빌드**
   - 마이그레이션 소유자의 접속 URL은 배포용 시크릿에서 가져와 `MIGRATION_DATABASE_URL`로 해당 작업에만 주입합니다. 마이그레이션 명령에만 `DATABASE_URL`을 덮어쓰며, 운영 앱의 `.env`나 pm2 설정에는 소유자 자격 증명을 넣지 않습니다.
   ```bash
   cd /home/ubuntu/NZ-kr-exchange
   npm ci
   DATABASE_URL="${MIGRATION_DATABASE_URL:?Provide the migration-owner connection URL}" npx prisma migrate deploy
   # 운영 DB에서는 prisma db seed를 실행하지 않음 (개발·테스트, 별도 opt-in, 로컬 DB만 허용)
   npm run build
   ```
3. **pm2 등록 및 기동**
   - pm2 앱은 `.env`의 비소유자 런타임 `DATABASE_URL`을 사용합니다. 기동 환경에 소유자 자격 증명이나 `.env`의 값을 덮어쓰는 `DATABASE_URL`이 없는지 확인합니다.
   ```bash
   cd /home/ubuntu/NZ-kr-exchange
   pm2 start ecosystem.config.cjs
   pm2 save
   ```
4. **현재 Nginx 설정 확인 (수정 전 필수 대기)**
   - James에게 아래 명령 실행 결과를 요청하고 출력을 확인한 뒤 Nginx 설정 파일을 작성/수정합니다.
   ```bash
   ls -la /etc/nginx/sites-enabled/
   sudo nginx -T
   ```
5. **Nginx 사이트 등록 및 TLS 발급**
   - 기존 `ludaresearch.org` 서브도메인 및 포트 충돌 확인 후 `/etc/nginx/sites-available/nzkr.ludaresearch.org` 작성 및 심볼릭 링크 생성.
   ```bash
   sudo nginx -t
   sudo systemctl reload nginx
   sudo certbot --nginx -d nzkr.ludaresearch.org
   ```
6. **배포 후 검증**
   - `https://nzkr.ludaresearch.org` 접속 확인(비로그인 시 내부 데이터 미노출, `robots.txt` 확인), KR/EN 전환 및 매뉴얼 링크 확인, `pm2 logs nz-kr-exchange --lines 50`으로 에러/시크릿 미노출 확인.
