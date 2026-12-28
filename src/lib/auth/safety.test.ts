import { NextRequest } from "next/server";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { GET as listFlags } from "../../app/api/admin/safety/flags/route";
import { POST as reviewFlag } from "../../app/api/admin/safety/flags/[id]/route";
import { POST as signup } from "../../app/api/auth/signup/route";
import { POST as check } from "../../app/api/safety/check/route";
import { digest, randomCredential } from "./credentials";
import { demoData, demoInvite, demoPassword } from "./demo";
import { MockAuthRepository } from "./repository";
import { AuthService } from "./service";

vi.mock("./service", async (importOriginal) => ({
  ...await importOriginal<typeof import("./service")>(),
  authService: () => service,
}));

const origin = "http://localhost:3000";
const example = "fictional-contact@example.invalid";
const routes = { signup: "/api/auth/signup", check: "/api/safety/check", flags: "/api/admin/safety/flags" };
const accounts = { member: "demo-1", other: "demo-3", pending: "demo-5", admin: "demo-0", unverified: "demo-0" };
const tokens = Object.fromEntries(Object.keys(accounts).map((key) => [key, randomCredential()])) as Record<keyof typeof accounts, string>;
let demo: Awaited<ReturnType<typeof demoData>>;
let repository: MockAuthRepository;
let service: AuthService;
let now: Date;

beforeAll(async () => { demo = await demoData(); });
beforeEach(async () => {
  now = new Date();
  repository = new MockAuthRepository(Promise.resolve(structuredClone(demo)));
  service = new AuthService(repository, () => now);
  await repository.transaction(async (tx) => {
    for (const [name, userId] of Object.entries(accounts)) {
      await tx.addSession({
        userId, tokenHash: digest(tokens[name as keyof typeof accounts]), tokenVersion: 0, mfaVerified: name === "admin",
        expiresAt: new Date(now.getTime() + 48 * 3_600_000), lastActiveAt: now, createdAt: now,
      });
    }
  });
});

function request(path: string, token?: string, body?: object, source = origin, ip = "192.0.2.5") {
  const headers = { origin: source, "x-real-ip": ip, "content-type": "application/json",
    ...(token && { cookie: `nzkr_session=${token}` }) };
  return new NextRequest(origin + path, { headers, method: body ? "POST" : "GET", body: body && JSON.stringify(body) });
}

const stored = () => repository.transaction((tx) => tx.listSafetyFlags("all", 0, 50));
const audit = () => repository.transaction((tx) => tx.recentAudit());
const review = (flagId: string, token?: string, body: object = { status: "REVIEWED" }, source = origin) =>
  reviewFlag(request(`${routes.flags}/${flagId}`, token, body, source), { params: Promise.resolve({ id: flagId }) });

describe("signup safety", () => {
  it("uses saved keywords and blocks contact details without creating an account or consuming the invite", async () => {
    const settings = await service.settings(tokens.admin);
    await service.updateSettings(tokens.admin, { ...settings, blockedKeywords: ["fictional name"] });
    const body = { nickname: example, avatarPreset: "kiwi", inviteCode: demoInvite, password: demoPassword };
    const invalidInvite = await signup(request(routes.signup, undefined, { ...body, inviteCode: "invalid" }));
    expect(await invalidInvite.json()).toEqual({ error: "INVALID_INVITE" });
    expect(await stored()).toEqual([]);
    for (const [nickname, category] of [[example, "email"], ["fictional_name", "blocked_keyword"]]) {
      const response = await signup(request(routes.signup, undefined, { ...body, nickname }));
      expect(response.status).toBe(422);
      expect(await response.json()).toEqual({ ok: false, error: "SAFETY_BLOCKED", categories: [category], escalated: false });
      expect(await repository.transaction((tx) => tx.userByNickname(nickname))).toBeNull();
    }
    const flags = await stored();
    expect(flags).toHaveLength(2);
    expect(flags[0]).toMatchObject({ userId: null, user: null, context: "signup_nickname", attemptCount: 1 });
    expect(JSON.stringify(flags)).not.toContain(example);
    expect(JSON.stringify(flags)).not.toContain("fictional_name");
    expect((await repository.transaction((tx) => tx.listInvites()))[0].usedCount).toBe(demo.inviteCode.usedCount);
    expect((await signup(request(routes.signup, undefined, { ...body, nickname: "quiet_kiwi" }))).status).toBe(201);
  });
});

describe("protected safety check", () => {
  it("rejects missing, pending, unverified, temporary-password and cross-origin sessions", async () => {
    const body = { text: example };
    for (const [token, status, error] of [
      [undefined, 401, "UNAUTHENTICATED"], [tokens.pending, 403, "ACCOUNT_PENDING"], [tokens.unverified, 403, "MFA_REQUIRED"],
    ] as const) {
      const response = await check(request(routes.check, token, body));
      expect(response.status).toBe(status);
      expect(await response.json()).toEqual({ error });
    }
    const cross = await check(request(routes.check, tokens.member, body, "https://other.invalid"));
    expect(cross.status).toBe(403);
    expect(await cross.json()).toEqual({ error: "INVALID_ORIGIN" });
    await repository.transaction((tx) => tx.updateUser(accounts.member, { mustChangePassword: true }));
    expect(await (await check(request(routes.check, tokens.member, body))).json()).toEqual({ error: "PASSWORD_CHANGE_REQUIRED" });
    expect(await stored()).toEqual([]);
  });

  it("validates size and never writes flags for allowed input or administrator dry runs", async () => {
    for (const body of [{}, { text: " " }, { text: "x".repeat(2001) }, { text: "Hi", dryRun: "true" }]) {
      expect((await check(request(routes.check, tokens.member, body))).status).toBe(400);
    }
    const allowed = await check(request(routes.check, tokens.member, { text: "한".repeat(2000) }));
    expect(await allowed.json()).toEqual({ ok: true, allowed: true });
    expect((await check(request(routes.check, tokens.member, { text: example, dryRun: true }))).status).toBe(403);
    const dry = await check(request(routes.check, tokens.admin, { text: example, dryRun: true }));
    expect(dry.status).toBe(200);
    expect(await dry.json()).toEqual({ ok: true, allowed: false, categories: ["email"] });
    expect(await stored()).toEqual([]);
    expect(await audit()).toEqual([]);
  });

  it("attributes flags to the session, escalates the third block and expires the 24-hour window", async () => {
    for (const [index, context] of ["diary", "signup_nickname", { unexpected: "comment" }].entries()) {
      const response = await check(request(routes.check, tokens.member, { text: example, context, userId: accounts.other }));
      expect(response.status).toBe(422);
      expect(await response.json()).toEqual({ ok: false, error: "SAFETY_BLOCKED", categories: ["email"], escalated: index === 2 });
    }
    await check(request(routes.check, tokens.other, { text: example }));
    const flags = await stored();
    expect(flags.filter(({ userId }) => userId === accounts.member).map(({ attemptCount }) => attemptCount).sort())
      .toEqual([1, 2, 3]);
    expect(flags.find(({ userId }) => userId === accounts.other)?.attemptCount).toBe(1);
    expect(flags.every(({ context, contentLength, status }) =>
      context === "safety_check" && contentLength === example.length && status === "OPEN")).toBe(true);
    expect(JSON.stringify(flags)).not.toContain(example);
    now = new Date(now.getTime() + 24 * 3_600_000);
    await repository.transaction(async (tx) => {
      await tx.removeSession(digest(tokens.member));
      await tx.addSession({
        userId: accounts.member, tokenHash: digest(tokens.member), tokenVersion: 0, mfaVerified: false,
        createdAt: now, lastActiveAt: now, expiresAt: new Date(now.getTime() + 60_000),
      });
    });
    expect((await check(request(routes.check, tokens.member, { text: example }))).status).toBe(422);
    expect((await stored()).find(({ createdAt }) => createdAt.getTime() === now.getTime())?.attemptCount).toBe(1);
  });

  it("limits checks per account across IPs and per IP across accounts", async () => {
    const body = { text: "Normal content" };
    const call = (token: string, ip: string) => check(request(routes.check, token, body, origin, ip));
    for (let i = 0; i < 30; i++) expect((await call(tokens.member, `192.0.2.${i + 1}`)).status).toBe(200);
    expect((await call(tokens.member, "198.51.100.1")).status).toBe(429);
    for (let i = 1; i < 100; i++) await call(tokens.member, "198.51.100.1");
    expect((await call(tokens.other, "198.51.100.1")).status).toBe(429);
    expect((await call(tokens.other, "198.51.100.2")).status).toBe(200);
    expect(await stored()).toEqual([]);
  });
});

describe("safety flag review", () => {
  it("requires an MFA administrator and same-origin requests on both endpoints", async () => {
    for (const [token, status] of [[undefined, 401], [tokens.member, 403], [tokens.unverified, 403]] as const) {
      expect((await listFlags(request(routes.flags, token))).status).toBe(status);
      expect((await review("missing", token)).status).toBe(status);
    }
    expect((await listFlags(request(routes.flags, tokens.admin, undefined, "https://other.invalid"))).status).toBe(403);
    expect((await review("missing", tokens.admin, undefined, "https://other.invalid")).status).toBe(403);
    expect(await audit()).toEqual([]);
  });

  it("filters the queue, audits both terminal decisions, and never stores input or free-text reasons", async () => {
    const list = (filter = "") => listFlags(request(routes.flags + filter, tokens.admin));
    expect(await (await list()).json()).toEqual({
      flags: [], filter: "open", limit: 20, offset: 0, total: 0, hasMore: false, openCount: 0, escalatedCount: 0,
    });
    for (const query of ["?filter=INVALID", "?limit=0", "?limit=1.5", "?offset=-1", "?offset=2147483648", "?offset="]) {
      expect((await list(query)).status).toBe(400);
    }
    for (let i = 0; i < 3; i++) await check(request(routes.check, tokens.member, { text: example }));
    const response = await list("?filter=open");
    expect(response.headers.get("cache-control")).toBe("no-store");
    const queue = await response.json();
    expect(queue).toMatchObject({ openCount: 3, escalatedCount: 1 });
    expect(queue.flags[0]).toMatchObject({ user: { nickname: "kiwi_mia", avatarPreset: "kiwi" }, escalated: true });
    const [first, second] = queue.flags.map(({ id }: { id: string }) => id);
    expect((await review("missing", tokens.admin)).status).toBe(404);
    expect((await review(first, tokens.admin, { status: "OPEN" })).status).toBe(400);
    expect((await review(first, tokens.admin, { status: "REVIEWED", reason: example })).status).toBe(400);
    expect(await audit()).toEqual([]);
    expect((await review(first, tokens.admin, { status: "REVIEWED", reason: "POLICY_VIOLATION", text: example })).status).toBe(200);
    expect((await review(second, tokens.admin, { status: "DISMISSED" })).status).toBe(200);
    expect((await review(first, tokens.admin)).status).toBe(404);
    expect(await (await list("?filter=dismissed")).json()).toMatchObject({
      flags: [{ id: second, status: "DISMISSED", reviewNote: null }], openCount: 1, escalatedCount: 0,
    });
    expect(await (await list("?filter=reviewed")).json()).toMatchObject({
      flags: [{ id: first, status: "REVIEWED" }], total: 1, hasMore: false,
    });
    const [dismissed, reviewed] = await audit();
    expect(dismissed).toMatchObject({ actorId: accounts.admin, targetUserId: accounts.member,
      action: "SAFETY_FLAG_REVIEWED", metadata: { flagId: second, status: "DISMISSED" } });
    expect(reviewed).toMatchObject({ action: "SAFETY_FLAG_REVIEWED", reason: "POLICY_VIOLATION", metadata: { flagId: first, status: "REVIEWED" } });
    expect((await stored()).find(({ id }) => id === first)).toMatchObject({
      reviewedAt: now, reviewedById: accounts.admin, reviewNote: "POLICY_VIOLATION",
    });
    expect(JSON.stringify({ queue, flags: await stored(), audit: await audit() })).not.toContain(example);
  });

  it("caps the server page size, prioritizes open escalation, and returns disjoint pages", async () => {
    await repository.transaction(async (tx) => {
      for (let i = 0; i < 3; i++) {
        await tx.recordSafetyFlag({ userId: accounts.member, context: "message",
          categories: ["email"], contentLength: 10, createdAt: now });
      }
      for (let i = 1; i <= 53; i++) {
        await tx.recordSafetyFlag({ userId: null, context: "signup_nickname",
          categories: ["email"], contentLength: 10, createdAt: new Date(now.getTime() + i) });
      }
    });
    const page = async (query = "") => (await listFlags(request(routes.flags + query, tokens.admin))).json();
    const first = await page();
    expect(first).toMatchObject({ filter: "open", limit: 20, total: 56, hasMore: true, openCount: 56, escalatedCount: 1 });
    expect(first.flags).toHaveLength(20);
    expect(first.flags[0]).toMatchObject({ escalated: true, context: "message" });
    const all = await page("?filter=all&limit=1000");
    expect(all).toMatchObject({ limit: 50, total: 56, hasMore: true });
    expect(all.flags).toHaveLength(50);
    expect(all.flags[0].id).toBe(first.flags[0].id);
    const second = await page("?filter=all&limit=50&offset=50");
    expect(second).toMatchObject({ offset: 50, total: 56, hasMore: false });
    expect(second.flags).toHaveLength(6);
    expect(new Set([...all.flags, ...second.flags].map(({ id }) => id)).size).toBe(56);
    expect(await page("?filter=escalated")).toMatchObject({ flags: [{ id: first.flags[0].id }], total: 1 });
    expect(await page("?offset=999")).toMatchObject({ flags: [], total: 56, hasMore: false });
  });
});
