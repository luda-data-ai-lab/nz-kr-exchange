# Ubuntu EC2 운영 배포 가이드

대상: `https://nzkr.ludaresearch.org`. Slice 10은 배포 템플릿과 절차를 제공합니다. CI `verify`는 설치·린트·타입 검사·Vitest·빌드를 실행합니다. 로컬 PostgreSQL·브라우저 점검도 실제 EC2의 DNS, 방화벽, DB 권한, 프록시 헤더 또는 TLS를 검증하지는 않습니다. 아래 운영 확인은 배포 담당자가 직접 실행하고 결과를 기록합니다.

## 1. /home/ubuntu/nz-kr-exchange — 환경과 DB 준비

- 앱과 PM2는 비루트 `ubuntu` 계정으로 실행합니다. EC2 Security Group과 UFW의 인바운드는 22(관리자 IP만), 80(인증서 검증·HTTPS 리다이렉트), 443만 허용합니다. UFW 적용 전 SSH 허용과 별도의 복구 접속 수단을 확인합니다.

```bash
sudo ufw allow from ADMIN_IP_OR_CIDR to any port 22 proto tcp
sudo ufw allow 80/tcp
sudo ufw allow 443/tcp
sudo ufw default deny incoming
sudo ufw enable
sudo ufw status verbose
```

- Node.js 22.x(22.12 이상), npm, PostgreSQL 17 및 psql을 준비합니다. PostgreSQL의 `listen_addresses`를 `127.0.0.1`로 제한하고 `pg_hba.conf`에서 해당 DB·롤만 루프백의 `scram-sha-256` 인증을 허용합니다. 앱의 `npm run start`는 Node를 `127.0.0.1:3000`에 바인딩합니다. 외부에는 3000과 5432를 열지 않습니다.

```bash
cd /home/ubuntu
git clone git@github.com:luda-data-ai-lab/NZ-kr-exchange.git nz-kr-exchange
cd /home/ubuntu/nz-kr-exchange
umask 077
test -e .env || cp .env.example .env
chmod 600 .env
npm ci
```

- DBA는 앱 전용 DB를 만들고, 마이그레이션 전용 소유자 `nzkr_migrate`와 멤버십 없는 런타임 로그인 `nzkr_app`을 분리합니다. 아래 SQL/psql 명령은 새 DB에 한해 관리 권한으로 실행합니다. 기존 DB에서는 먼저 소유권·롤 멤버십·기존 grants를 검토합니다.

```sql
CREATE ROLE nzkr_migrate LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
CREATE ROLE nzkr_app LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
\password nzkr_migrate
\password nzkr_app
CREATE DATABASE nz_kr_exchange OWNER nzkr_migrate;
REVOKE CONNECT, TEMPORARY ON DATABASE nz_kr_exchange FROM PUBLIC;
GRANT CONNECT ON DATABASE nz_kr_exchange TO nzkr_app;
```

- James는 보호된 `.env`에 실제 `DATABASE_URL`(런타임 롤, 호스트 `127.0.0.1:5432`, DB `nz_kr_exchange`), `SESSION_SECRET`(무작위 값), `APP_URL="https://nzkr.ludaresearch.org"`, `MOCK_MODE="false"`, `NODE_ENV="production"`을 설정합니다. `MIGRATION_DATABASE_URL`은 배포 시크릿에서 마이그레이션 작업에만 주입합니다. 운영 `.env`, PM2, 명령 이력, 커밋 및 로그에 마이그레이션 자격 증명을 넣지 마세요.

```bash
cd /home/ubuntu/nz-kr-exchange
DATABASE_URL="${MIGRATION_DATABASE_URL:?Provide the migration-owner URL}" npx prisma migrate deploy
unset MIGRATION_DATABASE_URL
psql -h 127.0.0.1 -U nzkr_migrate -d nz_kr_exchange -f deploy/postgres/setup-runtime-role.sql
```

- 새 마이그레이션마다 grants 템플릿과 앱 테이블 목록을 검토하고 재적용합니다. 런타임에는 마이그레이션 테이블 접근, DDL, 테이블 소유권이나 소유자 멤버십을 주지 않습니다. `AuditLog`는 SELECT/INSERT만, `SafetyReport`는 SELECT/INSERT/UPDATE만 허용하며 기존 트리거가 제출된 증거의 변경과 삭제·비우기를 막습니다.
- `psql -h 127.0.0.1 -U nzkr_app -d nz_kr_exchange`로 실제 런타임 로그인과 권한을 검증합니다. 아래 결과는 `nzkr_app`, `f`, `f`, `t`, `f`, `f`, `t`, `f`, `f`, `f` 순이어야 합니다. 소유자 멤버십·테이블 소유 여부는 각각 `f`, 0행이어야 합니다.

```sql
SELECT current_user,
       has_schema_privilege(current_user, 'public', 'CREATE') AS schema_create,
       has_database_privilege(current_user, current_database(), 'TEMP') AS db_temp,
       has_table_privilege(current_user, 'public."AuditLog"', 'INSERT') AS audit_insert,
       has_table_privilege(current_user, 'public."AuditLog"', 'UPDATE') AS audit_update,
       has_table_privilege(current_user, 'public."AuditLog"', 'DELETE') AS audit_delete,
       has_table_privilege(current_user, 'public."SafetyReport"', 'UPDATE') AS report_update,
       has_table_privilege(current_user, 'public."SafetyReport"', 'DELETE') AS report_delete,
       has_table_privilege(current_user, 'public."AuditLog"', 'TRUNCATE')
         OR has_table_privilege(current_user, 'public."SafetyReport"', 'TRUNCATE') AS can_truncate,
       has_table_privilege(current_user, 'public._prisma_migrations', 'SELECT') AS read_migrations;
SELECT pg_has_role(current_user, 'nzkr_migrate', 'MEMBER') AS owner_membership;
SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tableowner = current_user;
```

- DBA는 `pg_roles`에서 런타임에 슈퍼유저·BYPASSRLS·DB/롤 생성·복제 권한이 없음을 확인합니다. `pg_trigger`에서 `audit_log_append_only`, `safety_report_evidence_immutable`, `safety_report_no_truncate`가 활성 상태인지 확인합니다.
- 운영에서는 `prisma db seed`를 실행하지 않습니다. 첫 관리자는 제한된 DB 작업으로 준비합니다. `User`에 bcrypt(cost 12+) 비밀번호 해시, 승인 상태, `ADMIN` 역할 및 인증 앱의 16진수 TOTP 키를 등록합니다. TOTP 키는 DB 평문이므로 DB와 백업 접근을 제한합니다. 운영 관리자 로그인과 MFA를 확인한 뒤 그룹·초대 코드를 생성합니다.

## 2. PM2 — 빌드 및 구동

검토한 PM2 버전을 `ubuntu` 계정에서 설치하고 PATH를 확인합니다. 마이그레이션 환경과 분리된 `ubuntu` 셸에서 실행하세요. 상위 셸/기존 PM2에 DB URL 또는 세션 시크릿이 남아 `.env`를 덮어쓰지 않도록 합니다(기존 프로세스 환경을 출력하거나 공유하지 마세요).

```bash
cd /home/ubuntu/nz-kr-exchange
npm run build
env -u DATABASE_URL -u MIGRATION_DATABASE_URL -u SESSION_SECRET pm2 start ecosystem.config.cjs
pm2 status
pm2 startup
# 위 명령이 출력한 ubuntu용 systemd 등록 명령을 검토하여 실행한 뒤:
pm2 save
curl -fsS http://127.0.0.1:3000/api/health
sudo ss -ltnp '( sport = :3000 or sport = :5432 )'
```

상태는 `mode: live`, 리스너는 각각 `127.0.0.1:3000`, `127.0.0.1:5432`여야 합니다. PM2 설정은 `NODE_ENV=production`을 명시합니다. 운영 CSP는 `'unsafe-eval'`을 포함하지 않지만 하이드레이션을 위해 `'unsafe-inline'`은 유지합니다. 앱의 HSTS 설정만으로 TLS가 구성되는 것은 아닙니다.

## 3. Nginx + Certbot — ludaresearch.org 서브도메인

DNS의 `nzkr.ludaresearch.org` 레코드를 EC2 공개 주소로 지정합니다(IPv6를 실제 제공하는 경우에만 AAAA). 배포 대상 Ubuntu에서 `sudo apt install nginx certbot python3-certbot-nginx`로 준비할 수 있습니다. 인증서와 HTTPS 검증이 끝나기 전에는 로그인하거나 실제 학생 데이터를 사용하지 마세요.

**Nginx 변경 전 필수 중지:** James에게 현재 설정을 출력하도록 요청하세요. 다음 명령의 결과를 받고 검토할 때까지 기다립니다. 비밀값이 있다면 공유 전에 가리고, 기존 서버 블록·리스너·TLS·프록시 설정과 충돌이 없는지 확인하기 전에는 편집하거나 다음 단계로 넘어가지 않습니다.

```bash
ls -la /etc/nginx/sites-enabled/
sudo nginx -T
```

검토가 끝나고 대상 사이트가 아직 없는 경우:

```bash
cd /home/ubuntu/nz-kr-exchange
sudo install -m 0644 deploy/nginx/nzkr.ludaresearch.org.conf /etc/nginx/sites-available/nzkr.ludaresearch.org
sudo ln -s /etc/nginx/sites-available/nzkr.ludaresearch.org /etc/nginx/sites-enabled/nzkr.ludaresearch.org
sudo nginx -t && sudo systemctl reload nginx
```

**Certbot도 Nginx 설정을 수정합니다.** 실행 전에 James에게 다시 `ls -la /etc/nginx/sites-enabled/` 및 `sudo nginx -T` 출력 요청을 하고, 출력 검토가 끝날 때까지 기다리세요.

```bash
sudo certbot --nginx --redirect -d nzkr.ludaresearch.org
sudo nginx -t && sudo systemctl reload nginx
```

갱신 시험에 Nginx 플러그인을 사용하기 전에도 James에게 위 두 출력 결과를 요청하고 검토할 때까지 기다립니다.

```bash
sudo certbot renew --dry-run
systemctl list-timers --all certbot.timer
```

- 템플릿은 `proxy_set_header X-Real-IP $remote_addr;`로 클라이언트가 보낸 IP 값을 덮어씁니다. 앱의 IP 레이트 리밋이 이 헤더를 신뢰하므로 신뢰 경계는 Nginx이며 Node는 직접 공개하지 않습니다. 별도 LB/CDN을 추가하면 IP 신뢰 설정을 재검토합니다.
- 실제 설정에서 TLS 1.2 이상만 허용하는지 검토합니다. TLS 설정 등 추가 편집이 필요할 때마다 **먼저 James에게 위 두 명령의 출력을 요청하고 그 출력을 검토할 때까지 대기**합니다. 이후 `nginx -t` 성공 시에만 리로드합니다.

## 4. 실제 EC2 검증 — 출시 전 완료

```bash
curl -sSI http://nzkr.ludaresearch.org
curl -sSI https://nzkr.ludaresearch.org
curl -fsS https://nzkr.ludaresearch.org/api/health
curl -sSI https://nzkr.ludaresearch.org/favicon.ico
curl -fsS https://nzkr.ludaresearch.org/robots.txt
openssl s_client -connect nzkr.ludaresearch.org:443 -servername nzkr.ludaresearch.org -tls1_2 -brief </dev/null
```

HTTP는 HTTPS로 이동해야 합니다. 인증서 체인·도메인·갱신을 확인하고 TLS 1.0/1.1 연결이 거부되는지 지원하는 외부 검사 도구로 확인합니다. Nginx를 거친 최종 HTTPS 응답의 원본 헤더를 비교합니다. Next.js의 헤더를 숨기거나 중복 추가하지 마세요.

| 헤더 | 확인 값 |
| --- | --- |
| Content-Security-Policy | 앱 정책 유지, `'unsafe-eval'` 없음 |
| Strict-Transport-Security | `max-age=31536000; includeSubDomains` |
| Permissions-Policy | `camera=(), geolocation=(), payment=(), usb=(), microphone=(self)` |
| X-Frame-Options | `DENY` |
| X-Content-Type-Options | `nosniff` |
| Referrer-Policy | `no-referrer` |
| X-Robots-Tag | `noindex, nofollow` |

비로그인 상태에서 내부 데이터가 보이지 않는지 확인합니다. 데스크톱/모바일에서 한국어 하드 리로드·하이드레이션, 두 매뉴얼, 긴 공백 없는 텍스트 줄바꿈 및 콘솔/네트워크를 점검합니다. `/favicon.ico`는 200, 상태 API는 live여야 합니다. PM2/Nginx 로그는 운영자가 제한된 곳에서 확인하고 비밀이나 학생 데이터는 공유하지 않습니다.

## 5. 보관 기한, 파기 및 음성 운영 한도

- 배포 전 책임자가 플래그와 신고 텍스트·음성의 보관 기한 및 법적 보존 대상 예외를 승인합니다. 예시: 검토·기각 후 플래그 180일, 신고 음성 365일. 미처리 건 및 법적 보존 대상은 파기하지 않습니다. 주기와 승인자를 문서화하고 매 작업 전에 ID·상태·검토 시각과 건수만 검토합니다.
- `deploy/postgres/retention-purge-templates.sql`은 운영 앱이나 자동 실행용이 아닙니다. DBA/마이그레이션 소유자가 백업·복구 계획 및 법적 보존 목록을 확인하고, 승인 ID만 넣어 유지보수 시간에 실행합니다. 플래그 행은 삭제하고 신고는 기본적으로 `SafetyReport.evidenceAudio`, MIME 및 해당 음성 메타데이터(`evidence.content.voiceClip`)만 지웁니다. 전체 신고 행 삭제는 별도 승인이 필요합니다.
- 음성 파기 트랜잭션은 테이블을 잠그고 증거 불변 트리거만 잠시 해제한 뒤 파기, 건수 감사, 트리거 재활성화, 커밋 순서로 실행합니다. 오류 시 롤백합니다. `SafetyReport` 비우기 방지 트리거와 `AuditLog` 트리거는 그대로 둡니다. 완료 후 트리거·건수·감사를 재확인하고 제한된 작업 기록에 승인 참조와 실행 시간을 남깁니다(음성·본문은 남기지 않음). 백업·WAL·스냅샷의 만료 정책도 별도로 적용합니다. 행 갱신만으로 즉시 디스크 공간이 반환되거나 백업 사본이 지워지지는 않습니다.
- `AppSettings.enableVoiceClips`는 켜기 전까지 OFF로 둡니다. 앱 계정 PATH에서 보안 업데이트된 `ffmpeg -version`, `ffprobe -version`을 확인합니다. 앱의 업로드 크기·시간·요청 레이트 제한과 PM2 프로세스 수는 **동시 디코딩 상한이 아닙니다**. 부하 시험을 통해 허용 동시 디코딩 수와 CPU/메모리 예산을 정하고, 실제 강제 가능한 서버 전체 동시 요청 제한(예: Nginx에서 `/api/voice` 업로드에 적용하는 공유 제한)과 거부/알림을 검증한 후에만 활성화합니다. Nginx를 바꿀 때는 3절의 출력 요청 및 대기를 다시 수행합니다.
- PostgreSQL 저장량에는 `VoiceClip`과 별도로 저장하는 `SafetyReport.evidenceAudio` 복사본, TOAST·WAL·백업을 포함합니다. 사용량 한도 및 여유 공간, 경고·중단 기준, 모니터링과 담당자를 정합니다. 상한 도달 전 새 전송을 끄며, 기존 클립과 증거는 인가 조건에서 계속 재생됩니다. 배포 템플릿 자체는 디코더 동시성 제한, 저장소 쿼터 또는 자동 파기를 설정하지 않습니다.
