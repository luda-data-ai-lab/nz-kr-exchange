# NZ-KR Exchange user manual (Slice 1)

NZ-KR Exchange is a private language exchange community for students in New Zealand and Korea.
The home page introduces asynchronous language practice between New Zealand (Pacific/Auckland) and Korea (Asia/Seoul). The community is designed for invite-only, administrator-approved participation. Invite-code sign-up and login are planned for Slice 2; students cannot register or interact yet.

## Change language or open a manual

- Select **한국어** or **English** in the header to change the app language immediately. Your browser remembers the selection.
- Select **Manual** (or **도움말** in Korean) in the header to read the manual in the app language. You can also open **한국어 매뉴얼** (/manual/ko) or **English manual** (/manual/en) directly from the home page, header, or footer.
- Use the language links above the manual to switch guides without changing the app language. Select **Home** to return to the landing page.

## Safety rules

- Do not post or share personal details such as your real name, address, school, phone number, email, or messaging accounts.
- When student profiles become available, use only a nickname and a preset avatar. There is no public member directory.
- Do not share external links or move conversations to outside messaging services.
- Tell a trusted parent or guardian if anything makes you feel unsafe. In-app reporting and blocking are not yet available.

## Run locally from Windows PowerShell

Use Node.js 22.12 or later in the 22.x release line, and npm. This slice runs in mock mode without external service keys or PostgreSQL.

```powershell
Set-Location 'D:\01_luda\project\luda-data-ai-lab\NZ-kr-exchange'
Copy-Item .env.example .env
npm ci
$env:MOCK_MODE = 'true'
npm run dev
```

Skip the copy step if you already have a `.env`. Never commit or share real values. Once the server is running, open:

- Home: <http://localhost:3000>
- Korean manual: <http://localhost:3000/manual/ko>
- English manual: <http://localhost:3000/manual/en>
- Health check (look for `status: ok` and `mode: mock`): <http://localhost:3000/api/health>

## Planned features

Future slices will add invitations and approvals, conversation cards and quizzes, messaging and exchange journals, reporting, and blocking.
