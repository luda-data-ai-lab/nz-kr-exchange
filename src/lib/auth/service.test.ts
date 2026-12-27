import { createHmac } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { digest } from "./credentials";
import { demoData, demoInvite, demoPassword, demoTotpSecret } from "./demo";
import { MockAuthRepository } from "./repository";
import { AuthService } from "./service";
import { totpCode } from "./totp";

const day = 86_400_000;
let demo: Awaited<ReturnType<typeof demoData>>;

beforeAll(async () => {
  demo = await demoData();
});

function fixture(overrides = {}) {
  const seed = { users: structuredClone(demo.users), inviteCode: { ...demo.inviteCode, ...overrides } };
  const repository = new MockAuthRepository(Promise.resolve(seed));
  let now = Date.now();
  const service = new AuthService(repository, () => new Date(now));
  const ip = "127.0.0.1";
  const login = (nickname: string, password = demoPassword) => service.login({ nickname, password }, ip);
  const signup = (nickname = "new_kiwi", inviteCode = demoInvite) =>
    service.signup({ nickname, inviteCode, password: demoPassword, avatarPreset: "kiwi" }, ip);
  const code = () => totpCode(demoTotpSecret, Math.floor(now / 30_000));
  const admin = async () => service.mfa((await login("admin_james")).token, { code: code() }, ip);
  return { repository, service, login, signup, code, admin, ip, advance: (ms: number) => { now += ms; } };
}

describe("closed signup and approval", () => {
  it("consumes exactly one use in a race without storing plaintext invite codes or PII", async () => {
    const { signup, repository } = fixture({ maxUses: 1 });
    const results = await Promise.allSettled([signup(), signup("new_wave")]);
    expect(results.filter((result) => result.status === "fulfilled")).toEqual([
      { status: "fulfilled", value: { status: "PENDING" } },
    ]);
    const denied = results.find((result) => result.status === "rejected");
    expect(denied).toMatchObject({ reason: { code: "INVALID_INVITE" } });
    const invite = await repository.transaction((tx) => tx.inviteByHash(digest(demoInvite)));
    expect(invite).toMatchObject({ usedCount: 1, codeHash: expect.stringMatching(/^[a-f0-9]{64}$/) });
    expect(await repository.transaction((tx) => tx.inviteByHash(demoInvite))).toBeNull();
  });

  it.each([
    ["invalid", { codeHash: "unrelated" }], ["expired", { expiresAt: new Date(0) }],
    ["revoked", { revokedAt: new Date() }], ["exhausted", { maxUses: 2, usedCount: 2 }],
  ])("refuses a %s invite", async (_label, invite) => {
    await expect(fixture(invite).signup()).rejects.toMatchObject({ code: "INVALID_INVITE" });
  });

  it("returns invalid invite without disclosing pending, rejected, or approved nicknames", async () => {
    const { signup, repository } = fixture();
    await expect(signup("pending_hana", "invalid")).rejects.toMatchObject({ code: "INVALID_INVITE" });
    await repository.transaction((tx) => tx.updateUser("demo-5", { status: "REJECTED" }));
    await expect(signup("pending_hana", "invalid")).rejects.toMatchObject({ code: "INVALID_INVITE" });
    await expect(signup("kiwi_mia", "invalid")).rejects.toMatchObject({ code: "INVALID_INVITE" });
  });

  it("blocks repeated pending and rejected applications, and rate-limits by identifier", async () => {
    const { signup, login, admin, service } = fixture();
    for (let i = 0; i < 5; i++) {
      await expect(signup("PENDING_HANA")).rejects.toMatchObject({ code: "ACCOUNT_PENDING" });
    }
    await expect(signup("pending_hana")).rejects.toMatchObject({ code: "RATE_LIMITED" });
    await expect(login("pending_hana")).rejects.toMatchObject({ code: "ACCOUNT_PENDING" });
    await service.manage((await admin()).token, "demo-5", "reject", {});
    await expect(service.signup({
      nickname: "pending_hana", inviteCode: demoInvite, password: demoPassword, avatarPreset: "kiwi",
    }, "192.0.2.1")).rejects.toMatchObject({ code: "RATE_LIMITED" });
    const fresh = fixture();
    await fresh.service.manage((await fresh.admin()).token, "demo-5", "reject", {});
    await expect(fresh.signup("pending_hana")).rejects.toMatchObject({ code: "ACCOUNT_REJECTED" });
    await expect(fresh.login("pending_hana")).rejects.toMatchObject({ code: "ACCOUNT_REJECTED" });
  });

  it("requires consent and records timestamp, actor and target together with approval", async () => {
    const { admin, service, repository, login } = fixture();
    const { token } = await admin();
    await expect(service.manage(token, "demo-5", "approve", { guardianConsentConfirmed: "true" }))
      .rejects.toMatchObject({ code: "CONSENT_REQUIRED" });
    expect((await repository.transaction((tx) => tx.recentAudit())).some(({ action }) => action === "APPROVE")).toBe(false);
    await service.manage(token, "demo-5", "approve", { guardianConsentConfirmed: true });
    const records = await repository.transaction((tx) => tx.recentAudit());
    expect(records[0]).toMatchObject({
      actorId: "demo-0", targetUserId: "demo-5", action: "APPROVE", reason: "GUARDIAN_CONSENT_CONFIRMED",
      metadata: { guardianConsentConfirmedAt: records[0].createdAt.toISOString() },
    });
    expect((await login("pending_hana")).user.status).toBe("APPROVED");
  });
});

describe("session and administrator security", () => {
  it("backs off distributed login failures and resets the account window after success", async () => {
    const { service, advance, repository } = fixture();
    const nickname = "admin_james";
    const attempt = (ip: number, password = "incorrect") =>
      service.login({ nickname, password }, `192.0.2.${ip}`);
    const results = await Promise.allSettled(Array.from({ length: 60 }, (_, i) => attempt(i + 1)));
    const errors = results.map((result) => result.status === "rejected" && result.reason.code);
    expect(errors.filter((code) => code === "INVALID_CREDENTIALS")).toHaveLength(20);
    expect(errors.filter((code) => code === "RATE_LIMITED")).toHaveLength(40);
    await expect(attempt(61, demoPassword)).rejects.toMatchObject({ code: "RATE_LIMITED" });
    advance(2_000);
    await expect(attempt(61, demoPassword)).resolves.toMatchObject({ mfaRequired: true });
    const accountKey = createHmac("sha256", process.env.SESSION_SECRET ?? "mock-rate-key")
      .update(`login:account:${nickname}`).digest("hex");
    expect(await repository.transaction((tx) => tx.attempts(accountKey, new Date(0)))).toBe(0);
  }, 20_000);

  it("does not create a nickname bucket when the IP is already blocked", async () => {
    const { service, repository, ip } = fixture();
    const key = (kind: string) => createHmac("sha256", process.env.SESSION_SECRET ?? "mock-rate-key")
      .update(`login:${kind}`).digest("hex");
    await repository.transaction(async (tx) => {
      for (let i = 0; i < 40; i++) await tx.chargeAttempt(key(`ip:${ip}`), new Date(), 900_000, 40);
    });
    await expect(service.login({ nickname: "kiwi_mia", password: demoPassword }, ip))
      .rejects.toMatchObject({ code: "RATE_LIMITED" });
    expect(await repository.transaction((tx) => tx.attempts(key(`id:${ip}:kiwi_mia`), new Date(0)))).toBe(0);
  });

  it.each(["kiwi_mia", "admin_james"])("limits failed logins for %s without locking out another IP", async (nickname) => {
    const { service } = fixture();
    const firstIp = "192.0.2.1";
    for (let attempt = 0; attempt < 10; attempt++) {
      await expect(service.login({ nickname, password: "incorrect" }, firstIp))
        .rejects.toMatchObject({ code: "INVALID_CREDENTIALS" });
    }
    await expect(service.login({ nickname, password: demoPassword }, firstIp))
      .rejects.toMatchObject({ code: "RATE_LIMITED" });
    await expect(service.login({ nickname, password: demoPassword }, "192.0.2.2"))
      .resolves.toMatchObject({ user: { nickname }, mfaRequired: nickname === "admin_james" });
  }, 15_000);

  it("denies guests and non-admins, and returns a safelisted DTO", async () => {
    const { service, login } = fixture();
    await expect(service.overview(undefined)).rejects.toMatchObject({ status: 401 });
    await expect(service.me(undefined)).rejects.toMatchObject({ status: 401 });
    const { token } = await login("kiwi_mia");
    await expect(service.overview(token)).rejects.toMatchObject({ status: 403, code: "FORBIDDEN" });
    expect(await service.me(token)).toEqual({
      id: "demo-1", nickname: "kiwi_mia", avatarPreset: "kiwi", role: "MEMBER",
      status: "APPROVED", mustChangePassword: false,
    });
  });

  it("enforces and rotates MFA, rejects replay, and expires the admin session", async () => {
    const { service, login, code, ip, advance } = fixture();
    const loginResult = await login("admin_james");
    expect(loginResult.mfaRequired).toBe(true);
    const old = loginResult.token;
    await expect(service.overview(old)).rejects.toMatchObject({ code: "MFA_REQUIRED" });
    const goodCode = code();
    await expect(service.mfa(old, { code: goodCode === "000000" ? "000001" : "000000" }, ip))
      .rejects.toMatchObject({ code: "INVALID_TOTP" });
    const { token } = await service.mfa(old, { code: goodCode }, ip);
    expect(token).not.toBe(old);
    await expect(service.me(old)).rejects.toMatchObject({ status: 401 });
    expect((await service.overview(token)).audit[0].action).toBe("MFA_VERIFIED");
    await expect(service.mfa((await login("admin_james")).token, { code: goodCode }, ip))
      .rejects.toMatchObject({ code: "INVALID_TOTP" });
    advance(8 * 3_600_000);
    await expect(service.overview(token)).rejects.toMatchObject({ status: 401 });
  });

  it("immediately revokes all sessions on incident, suspension and password change", async () => {
    const { service, admin, login, ip, repository } = fixture();
    const manager = (await admin()).token;
    const a = (await login("kiwi_mia")).token;
    const b = (await login("kiwi_mia")).token;
    await service.manage(manager, "demo-1", "revoke-sessions", {});
    for (const old of [a, b]) {
      await expect(service.me(old)).rejects.toMatchObject({ status: 401 });
      expect(await repository.transaction((tx) => tx.sessionByHash(digest(old)))).toBeNull();
    }
    const first = (await login("kiwi_mia")).token;
    const other = (await login("kiwi_mia")).token;
    const changed = await service.changePassword(first, { currentPassword: demoPassword, password: "new-strong-password" }, ip);
    expect(changed.token).not.toBe(first);
    for (const old of [first, other]) await expect(service.me(old)).rejects.toMatchObject({ status: 401 });
    await service.manage(manager, "demo-1", "suspend", {});
    await expect(service.me(changed.token)).rejects.toMatchObject({ status: 401 });
    await expect(login("kiwi_mia", "new-strong-password")).rejects.toMatchObject({ code: "ACCOUNT_SUSPENDED" });
    expect((await repository.transaction((tx) => tx.userById("demo-1")))?.tokenVersion).toBe(3);
  }, 15_000);

  it("exchanges a temporary password for exactly one restricted session, then requires a new password", async () => {
    const { service, admin, login, ip, repository } = fixture();
    const existing = (await login("kiwi_mia")).token;
    const { temporaryPassword } = await service.manage((await admin()).token, "demo-1", "temp-password", {});
    if (!temporaryPassword) throw new Error("Expected a temporary password.");
    expect(temporaryPassword).toHaveLength(43);
    await expect(service.me(existing)).rejects.toMatchObject({ status: 401 });
    const loginResults = await Promise.allSettled([
      login("kiwi_mia", temporaryPassword), login("kiwi_mia", temporaryPassword),
    ]);
    const once = loginResults.flatMap((result) => result.status === "fulfilled" ? [result.value] : []);
    expect(once).toHaveLength(1);
    const { token } = once[0];
    expect((await service.me(token)).mustChangePassword).toBe(true);
    await expect(service.overview(token)).rejects.toMatchObject({ code: "PASSWORD_CHANGE_REQUIRED" });
    const changed = await service.changePassword(token, { currentPassword: temporaryPassword, password: "new-strong-password" }, ip);
    expect((await service.me(changed.token)).mustChangePassword).toBe(false);
    expect(JSON.stringify(await repository.transaction((tx) => tx.recentAudit()))).not.toContain(temporaryPassword);
  }, 15_000);

  it("enforces member idle expiry and clears valid sessions on logout", async () => {
    const { service, login, advance } = fixture();
    const { token } = await login("kiwi_mia");
    advance(day);
    await expect(service.me(token)).rejects.toMatchObject({ status: 401 });
    const fresh = (await login("kiwi_mia")).token;
    await service.logout(fresh);
    await expect(service.me(fresh)).rejects.toMatchObject({ status: 401 });
  });

  it("stops accepting an unused temporary password at 30 minutes", async () => {
    const { admin, service, login, advance } = fixture();
    const { temporaryPassword } = await service.manage((await admin()).token, "demo-1", "temp-password", {});
    if (!temporaryPassword) throw new Error("Expected a temporary password.");
    advance(30 * 60_000);
    await expect(login("kiwi_mia", temporaryPassword)).rejects.toMatchObject({
      status: 403, code: "TEMP_PASSWORD_EXPIRED",
    });
  });

  it("rejects password changes after the temporary password expires even after login", async () => {
    const { admin, service, login, advance, ip } = fixture();
    const { temporaryPassword } = await service.manage((await admin()).token, "demo-1", "temp-password", {});
    if (!temporaryPassword) throw new Error("Expected a temporary password.");
    const { token } = await login("kiwi_mia", temporaryPassword);
    advance(30 * 60_000);
    await expect(service.changePassword(token, {
      currentPassword: temporaryPassword, password: "new-strong-password",
    }, ip)).rejects.toMatchObject({ status: 403, code: "TEMP_PASSWORD_EXPIRED" });
  });

  it("refreshes member activity at most once per minute", async () => {
    const { login, service, repository, advance } = fixture();
    const { token } = await login("kiwi_mia");
    const activity = async () => (await repository.transaction((tx) => tx.sessionByHash(digest(token))))?.lastActiveAt.getTime();
    const first = await activity();
    if (first === undefined) throw new Error("Expected an active session.");
    advance(59_999);
    await service.me(token);
    expect(await activity()).toBe(first);
    advance(1);
    await service.me(token);
    expect(await activity()).toBe(first + 60_000);
  });
});
