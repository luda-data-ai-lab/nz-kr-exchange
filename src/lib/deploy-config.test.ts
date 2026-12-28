import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { expect, it } from "vitest";

const repo = new URL("../../", import.meta.url);
const read = (path: string) => readFileSync(new URL(path, repo), "utf8");
const requireConfig = createRequire(import.meta.url);

it("runs one production PM2 instance without embedding credentials", () => {
  expect(requireConfig("../../ecosystem.config.cjs")).toEqual({
    apps: [{
      name: "nz-kr-exchange",
      cwd: "/home/ubuntu/nz-kr-exchange",
      script: "npm",
      args: "run start",
      instances: 1,
      exec_mode: "fork",
      autorestart: true,
      max_memory_restart: "512M",
      env: { NODE_ENV: "production", MOCK_MODE: "false", PORT: "3000" },
    }],
  });
  expect(read("ecosystem.config.cjs")).not.toMatch(/DATABASE_URL|SESSION_SECRET|PASSWORD/i);
  expect(read(".env.example")).toMatch(/^MOCK_MODE="true"$/m);
});

it("overwrites the client IP and proxies to the loopback with a body limit", () => {
  const nginx = read("deploy/nginx/nzkr.ludaresearch.org.conf");
  expect(nginx).toMatch(/^\s*listen 80;$/m);
  expect(nginx).toMatch(/^\s*listen \[::\]:80;$/m);
  expect(nginx).toContain("server_name nzkr.ludaresearch.org;");
  expect(nginx).toContain("proxy_set_header X-Real-IP $remote_addr;");
  expect(nginx).toContain("proxy_pass http://127.0.0.1:3000;");
  expect(nginx).toContain("client_max_body_size 2m;");
  expect(nginx).not.toMatch(/^\s*proxy_hide_header/m);
});

it("grants runtime DML only, without granting access to Prisma migration metadata", () => {
  const sql = read("deploy/postgres/setup-runtime-role.sql");
  const grants = sql.match(/^GRANT\b[^;]+;/gm) ?? [];
  expect(grants).toEqual([
    "GRANT USAGE ON SCHEMA public TO nzkr_app;",
    'GRANT SELECT, INSERT ON TABLE public."AuditLog" TO nzkr_app;',
    'GRANT SELECT, INSERT, UPDATE ON TABLE public."SafetyReport" TO nzkr_app;',
    expect.stringMatching(/^GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE\s+[\s\S]+TO nzkr_app;$/),
    "GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO nzkr_app;",
  ]);
  const ordinaryTables = [...grants[3].matchAll(/public\."([^"]+)"/g)].map((match) => match[1]);
  const models = [...read("prisma/schema.prisma").matchAll(/^model (\w+) \{/gm)]
    .map((match) => match[1]).filter((name) => name !== "AuditLog" && name !== "SafetyReport");
  expect(ordinaryTables.sort()).toEqual(models.sort());
  expect(sql).toContain("REVOKE CREATE ON SCHEMA public FROM PUBLIC, nzkr_app;");
  expect(sql).not.toMatch(/\b(?:SUPERUSER|BYPASSRLS|TRUNCATE)\b|_prisma_migrations/);
});

it("previews and waits before nginx changes, and documents bounded retention and voice operations", () => {
  const guide = read("docs/ec2-deploy-guide.md");
  expect(guide.indexOf("sudo nginx -T")).toBeLessThan(guide.indexOf("sudo install -m 0644"));
  expect(guide).toContain("결과를 받고 검토할 때까지 기다립니다");
  expect(guide).toContain("deploy/postgres/retention-purge-templates.sql");
  expect(guide).toContain("SafetyReport.evidenceAudio");
  expect(guide).toContain("동시 디코딩");
  expect(guide).toContain("저장소 쿼터");
});

it("scopes purges to approved IDs and restores the evidence trigger before committing", () => {
  const sql = read("deploy/postgres/retention-purge-templates.sql");
  expect(sql).not.toMatch(/^INSERT INTO approved_/m);
  expect(sql).toMatch(/FROM approved_reports AS approved\s+WHERE r.id = approved.id AND r.status IN/);
  expect(sql).toMatch(/USING approved_flags AS approved\s+WHERE f.id = approved.id AND f.status IN/);
  expect(sql).toContain(`f."reviewedAt" < (NOW() AT TIME ZONE 'UTC') - INTERVAL '180 days'`);
  expect(sql).toContain(`r."reviewedAt" < (NOW() AT TIME ZONE 'UTC') - INTERVAL '365 days'`);
  expect(sql).toMatch(/DISABLE TRIGGER safety_report_evidence_immutable;[\s\S]+SET "evidenceAudio" = NULL, "evidenceAudioMime" = NULL[\s\S]+INSERT INTO public\."AuditLog"[\s\S]+ENABLE TRIGGER safety_report_evidence_immutable;\s+COMMIT;/);
  expect(sql).toMatch(/SET "evidenceAudio" = NULL, "evidenceAudioMime" = NULL,\s+evidence = r.evidence #- '\{content,voiceClip\}'\s+FROM approved_reports/);
});
