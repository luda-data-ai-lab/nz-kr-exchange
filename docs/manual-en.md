# NZ-KR Exchange user manual (Slice 0)

NZ-KR Exchange is a private language exchange community for students in New Zealand and Korea.
Participation requires an invitation and administrator approval. This slice provides only an information page and a developer health endpoint; students cannot register or interact yet.

## Safety rules

- Do not post or share personal details such as your real name, address, school, phone number, email, or messaging accounts.
- Do not share external links or move conversations to outside messaging services.
- Tell a trusted parent or guardian if anything makes you feel unsafe. In-app reporting and blocking are not yet available.

## Run locally from Windows PowerShell

Use Node.js 22 and npm. This slice runs in mock mode without external service keys or PostgreSQL.

```powershell
Set-Location 'D:\01_luda\project\luda-data-ai-lab\NZ-kr-exchange'
Copy-Item .env.example .env
npm ci
$env:MOCK_MODE = 'true'
npm run dev
```

Open <http://localhost:3000> in your browser, or check for `status: ok` and `mode: mock` at <http://localhost:3000/api/health>. Skip the copy step if you already have a `.env`. Never commit or share real values.

## Planned features

Future slices will add the in-app Korean and English manuals, invitations and approvals, conversation cards and quizzes, messaging and exchange journals, reporting, and blocking.
