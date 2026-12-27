import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";
import { validateDevelopmentSeed } from "../../../prisma/seed-guard";
import { digest } from "./credentials";
import { createAuthDatabase } from "./database";
import { demoInvite, demoPassword, demoTotpSecret } from "./demo";
import { totpCode } from "./totp";

const origin = process.env.NZKR_LIVE_TEST_ORIGIN;
const live = describe.skipIf(!origin);

live("PostgreSQL 17 authentication concurrency (disposable seeded DB)", () => {
  if (!origin) return;
  if (!["localhost", "127.0.0.1", "[::1]"].includes(new URL(origin).hostname)) {
    throw new Error("The live test server must be local.");
  }
  validateDevelopmentSeed({ ...process.env, NODE_ENV: "test" });
  const db = createAuthDatabase();
  afterAll(() => db.$disconnect());

  function call(path: string, { body, cookie, ip = "192.0.2.1" }: {
    body?: object; cookie?: string; ip?: string;
  } = {}) {
    const headers = new Headers({ origin: origin!, "x-real-ip": ip });
    if (cookie) headers.set("cookie", cookie);
    if (body) headers.set("content-type", "application/json");
    return fetch(new URL(path, origin), { headers, method: body ? "POST" : "GET", body: body && JSON.stringify(body) });
  }

  function token(response: Response) {
    const pair = response.headers.get("set-cookie")?.split(";")[0];
    if (!pair) throw new Error(`Missing session cookie (HTTP ${response.status}).`);
    return pair;
  }

  it("accepts concurrent signups and logins and revokes an active session during parallel reads", async () => {
    const suffix = randomUUID().slice(0, 8).replace(/[0-9]/g, (digit) => String.fromCharCode(103 + Number(digit)));
    const before = await db.inviteCode.findUniqueOrThrow({ where: { codeHash: digest(demoInvite) } });
    const expiredKey = randomUUID();
    await db.authRateLimit.create({ data: { key: expiredKey, count: 1, expiresAt: new Date(0) } });
    const signups = await Promise.all(Array.from({ length: 8 }, (_, i) => call("/api/auth/signup", {
      body: { nickname: `live_${suffix}_${i}`, inviteCode: demoInvite, password: demoPassword, avatarPreset: "kiwi" },
      ip: `192.0.2.${i + 2}`,
    })));
    expect(signups.map((response) => response.status)).toEqual(Array(8).fill(201));
    expect(await db.authRateLimit.findUnique({ where: { key: expiredKey } })).toBeNull();
    const after = await db.inviteCode.findUniqueOrThrow({ where: { id: before.id } });
    expect(after.usedCount - before.usedCount).toBe(8);

    const logins = await Promise.all(Array.from({ length: 20 }, (_, i) => call("/api/auth/login", {
      body: { nickname: "kiwi_mia", password: demoPassword }, ip: `198.51.100.${i + 1}`,
    })));
    expect(logins.map((response) => response.status)).toEqual(Array(20).fill(200));
    const memberCookie = token(logins[0]);
    const memberSessionHash = digest(memberCookie.split("=")[1]);
    await db.session.update({
      where: { tokenHash: memberSessionHash }, data: { lastActiveAt: new Date(Date.now() - 61_000) },
    });
    const firstMe = await call("/api/auth/me", { cookie: memberCookie });
    expect(firstMe.status).toBe(200);
    const { user } = await firstMe.json();
    await db.session.update({
      where: { tokenHash: memberSessionHash }, data: { lastActiveAt: new Date(Date.now() - 61_000) },
    });

    const challenge = await call("/api/auth/login", { body: { nickname: "admin_james", password: demoPassword } });
    expect(challenge.status).toBe(200);
    const admin = await call("/api/auth/mfa/verify", {
      cookie: token(challenge), body: { code: totpCode(demoTotpSecret, Math.floor(Date.now() / 30_000)) },
    });
    expect(admin.status).toBe(200);
    const adminCookie = token(admin);
    const loginFlood = (network: string) => Array.from({ length: 8 }, (_, i) => (async () => {
      const statuses = [];
      for (let round = 0; round < 3; round++) {
        statuses.push((await call("/api/auth/login", {
          body: { nickname: "kiwi_mia", password: demoPassword }, ip: `${network}.${i + 1}`,
        })).status);
      }
      return statuses;
    })());
    const [revoked, ...revokeLogins] = await Promise.all([
      call(`/api/admin/members/${user.id}/revoke-sessions`, { cookie: adminCookie, body: {} }),
      ...loginFlood("203.0.113"),
    ]);
    expect(revoked.status).toBe(200);
    expect(revokeLogins.flat().every((status) => [200, 401, 429].includes(status))).toBe(true);
    expect((await call("/api/auth/me", { cookie: memberCookie })).status).toBe(401);

    const fresh = await call("/api/auth/login", {
      body: { nickname: "kiwi_mia", password: demoPassword }, ip: "198.51.100.200",
    });
    expect(fresh.status).toBe(200);
    const freshCookie = token(fresh);
    await db.session.update({
      where: { tokenHash: digest(freshCookie.split("=")[1]) }, data: { lastActiveAt: new Date(Date.now() - 61_000) },
    });
    const reads = Array.from({ length: 12 }, () => (async () => {
      const statuses = [];
      for (let i = 0; i < 5; i++) statuses.push((await call("/api/auth/me", { cookie: freshCookie })).status);
      return statuses;
    })());
    const suspendLogins = loginFlood("203.0.114");
    const suspend = call(`/api/admin/members/${user.id}/suspend`, { cookie: adminCookie, body: {} });
    const [suspended, ...during] = await Promise.all([suspend, ...reads]);
    expect(suspended.status).toBe(200);
    expect(during.flat().every((status) => status === 200 || status === 401)).toBe(true);
    expect((await Promise.all(suspendLogins)).flat().every((status) => [200, 401, 403, 429].includes(status))).toBe(true);
    expect((await call("/api/auth/me", { cookie: freshCookie })).status).toBe(401);
    expect(await db.session.count({ where: { userId: user.id } })).toBe(0);
  }, 60_000);
});
