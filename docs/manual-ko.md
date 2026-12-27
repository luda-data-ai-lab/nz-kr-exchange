# NZ-KR Exchange 사용자 매뉴얼 (Slice 0)

NZ-KR Exchange는 뉴질랜드와 한국 학생을 위한 비공개 언어 교환 커뮤니티입니다.
참여는 초대와 관리자 승인을 전제로 합니다. 현재는 안내 화면과 개발용 상태 확인 API만 제공하며, 가입이나 학생 간 교류는 아직 할 수 없습니다.

## 안전 수칙

- 실명, 주소, 학교, 전화번호, 이메일, 메신저 계정 등 개인정보를 적거나 공유하지 마세요.
- 외부 링크를 공유하거나 대화를 외부 메신저로 옮기지 마세요.
- 불편하거나 위험한 일이 있으면 신뢰하는 보호자에게 알리세요. 앱 내 신고·차단 기능은 아직 제공되지 않습니다.

## Windows PowerShell에서 실행

Node.js 22와 npm이 필요합니다. 이 슬라이스의 Mock 모드는 외부 서비스 키나 PostgreSQL 없이 실행됩니다.

```powershell
Set-Location 'D:\01_luda\project\luda-data-ai-lab\NZ-kr-exchange'
Copy-Item .env.example .env
npm ci
$env:MOCK_MODE = 'true'
npm run dev
```

브라우저에서 <http://localhost:3000>을 열거나 <http://localhost:3000/api/health>에서 `status: ok`, `mode: mock`을 확인하세요. 기존 `.env`가 있다면 복사 단계는 건너뜁니다. 실제 값을 커밋하거나 공유하지 마세요.

## 예정 기능

앱 내 한·영 매뉴얼, 초대 및 승인, 대화 주제 카드·퀴즈, 메시지·교환일기, 신고·차단이 이후 슬라이스에서 추가됩니다.
