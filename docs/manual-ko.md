# NZ-KR Exchange 사용자 매뉴얼 (Slice 1)

NZ-KR Exchange는 뉴질랜드와 한국 학생을 위한 비공개 언어 교환 커뮤니티입니다.
홈 화면에서 뉴질랜드(Pacific/Auckland)와 한국(Asia/Seoul) 학생이 각자의 편한 시간에 참여하는 비동기 언어 교환을 소개합니다. 커뮤니티 참여에는 초대와 관리자 승인이 필요합니다. 초대 코드 가입과 로그인은 Slice 2에서 제공될 예정이며, 현재는 가입하거나 학생끼리 교류할 수 없습니다.

## 언어 전환 및 매뉴얼 열기

- 헤더에서 **한국어** 또는 **English**를 선택하면 앱 언어가 즉시 바뀝니다. 브라우저가 선택한 언어를 기억합니다.
- 헤더의 **도움말**(영어는 **Manual**)을 선택하면 현재 앱 언어로 매뉴얼을 읽을 수 있습니다. 홈, 헤더, 푸터에서 **한국어 매뉴얼** (/manual/ko) 또는 **English manual** (/manual/en)을 바로 열 수도 있습니다.
- 매뉴얼 상단의 언어 링크를 선택하면 앱 언어는 그대로 유지하고 매뉴얼 언어만 바꿀 수 있습니다. **홈**을 선택하면 안내 화면으로 돌아갑니다.

## 안전 수칙

- 실명, 주소, 학교, 전화번호, 이메일, 메신저 계정 등 개인정보를 적거나 공유하지 마세요.
- 학생 프로필이 제공되면 닉네임과 기본 제공 아바타만 사용하세요. 공개 회원 목록은 제공하지 않습니다.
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

기존 `.env`가 있다면 복사 단계는 건너뜁니다. 실제 값을 커밋하거나 공유하지 마세요. 서버가 실행되면 브라우저에서 다음 주소를 여세요.

- 홈: <http://localhost:3000>
- 한국어 매뉴얼: <http://localhost:3000/manual/ko>
- 영어 매뉴얼: <http://localhost:3000/manual/en>
- 상태 확인 (`status: ok`, `mode: mock`): <http://localhost:3000/api/health>

## 예정 기능

초대 및 승인, 대화 주제 카드·퀴즈, 메시지·교환일기, 신고·차단이 이후 슬라이스에서 추가됩니다.
