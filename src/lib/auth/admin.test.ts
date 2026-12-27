import { NextRequest } from "next/server";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { GET as members } from "../../app/api/admin/members/route";
import { GET as settings, POST as saveSettings } from "../../app/api/admin/settings/route";
import { GET as invites, POST as issueInvite } from "../../app/api/admin/invites/route";
import { POST as revokeInvite } from "../../app/api/admin/invites/[id]/revoke/route";
import { GET as groups, POST as createGroup } from "../../app/api/admin/groups/route";
import { POST as changeMembership } from "../../app/api/admin/groups/[id]/members/route";
import { GET as publicSettings } from "../../app/api/settings/route";
import { digest, randomCredential } from "./credentials";
import { demoData, demoInvite, demoPassword } from "./demo";
import { defaultSettings } from "./public";
import { MockAuthRepository } from "./repository";
import { AuthService } from "./service";

vi.mock("./service", async (importOriginal) => ({
  ...await importOriginal<typeof import("./service")>(),
  authService: () => service,
}));

const origin = "http://localhost:3000";
const now = new Date();
const tokens = { admin: randomCredential(), unverified: randomCredential(), member: randomCredential() };
let demo: Awaited<ReturnType<typeof demoData>>;
let repository: MockAuthRepository;
let service: AuthService;

beforeAll(async () => { demo = await demoData(); });
beforeEach(async () => {
  repository = new MockAuthRepository(Promise.resolve(structuredClone(demo)));
  service = new AuthService(repository, () => now);
  await repository.transaction(async (tx) => {
    for (const [role, token] of Object.entries(tokens)) {
      await tx.addSession({
        tokenHash: digest(token), userId: role === "member" ? "demo-1" : "demo-0", tokenVersion: 0,
        mfaVerified: role === "admin", createdAt: now, lastActiveAt: now, expiresAt: new Date(now.getTime() + 60_000),
      });
    }
  });
});

function request(token?: string, body?: object, source = origin) {
  return new NextRequest(origin + "/api/admin", {
    method: body ? "POST" : "GET",
    headers: { origin: source, "content-type": "application/json", ...(token ? { cookie: "nzkr_session=" + token } : {}) },
    body: body && JSON.stringify(body),
  });
}

const params = (id: string) => ({ params: Promise.resolve({ id }) });
const signup = (nickname: string, inviteCode = demoInvite) => service.signup({
  nickname, inviteCode, avatarPreset: "kiwi", password: demoPassword,
}, "192.0.2.2");

describe("Slice 3 admin route guards", () => {
  const routes = [
    ["members GET", (token?: string, source?: string) => members(request(token, undefined, source))],
    ["settings GET", (token?: string, source?: string) => settings(request(token, undefined, source))],
    ["settings POST", (token?: string, source?: string) => saveSettings(request(token, defaultSettings, source))],
    ["invites GET", (token?: string, source?: string) => invites(request(token, undefined, source))],
    ["invites POST", (token?: string, source?: string) => issueInvite(request(token, {}, source))],
    ["revoke POST", (token?: string, source?: string) => revokeInvite(request(token, {}, source), params(demo.inviteCode.id))],
    ["groups GET", (token?: string, source?: string) => groups(request(token, undefined, source))],
    ["groups POST", (token?: string, source?: string) => createGroup(request(token, {}, source))],
    ["memberships POST", (token?: string, source?: string) => changeMembership(request(token, {}, source), params(demo.group.id))],
  ] as const;

  it.each(routes)("%s requires an approved MFA administrator and same origin", async (_, call) => {
    for (const [token, status, error] of [
      [undefined, 401, "UNAUTHENTICATED"], [tokens.member, 403, "FORBIDDEN"], [tokens.unverified, 403, "MFA_REQUIRED"],
    ] as const) {
      const response = await call(token);
      expect(response.status).toBe(status);
      expect(await response.json()).toEqual({ error });
      expect(response.headers.get("cache-control")).toBe("no-store");
    }
    const crossOrigin = await call(tokens.admin, "https://other.example");
    expect(crossOrigin.status).toBe(403);
    expect(await crossOrigin.json()).toEqual({ error: "INVALID_ORIGIN" });
  });

  it("allows same-origin browser GET with no referrer but rejects a missing origin signal", async () => {
    for (const [site, status] of [[undefined, 403], ["same-site", 403], ["same-origin", 200]] as const) {
      const headers = { cookie: "nzkr_session=" + tokens.admin, ...(site ? { "sec-fetch-site": site } : {}) };
      expect((await settings(new NextRequest(origin + "/api/admin/settings", { headers }))).status).toBe(status);
    }
  });
});

it("issues an invite once, stores only its hash, assigns its group on approval and audits revocation", async () => {
  const token = tokens.admin;
  const input = { label: "September", groupName: demo.group.name, maxUses: 2, expiresInDays: 7 };
  for (const invalid of [{ label: " " }, { maxUses: 0 }, { maxUses: 101 }, { expiresInDays: 0 }, { expiresInDays: 91 }]) {
    expect((await issueInvite(request(token, { ...input, ...invalid }))).status).toBe(400);
  }
  expect((await issueInvite(request(token, { ...input, groupName: "Missing" }))).status).toBe(404);
  const issued = await issueInvite(request(token, input));
  expect(issued.status).toBe(201);
  expect(issued.headers.get("cache-control")).toBe("no-store");
  const { code, invite } = await issued.json();
  expect(Buffer.from(code, "base64url")).toHaveLength(32);
  expect(await repository.transaction((tx) => tx.inviteByHash(digest(code)))).toMatchObject({ id: invite.id });
  expect(invite).not.toHaveProperty("codeHash");
  await expect(signup("new_member", code)).resolves.toEqual({ status: "PENDING" });
  const pending = (await service.overview(token)).members.find(({ nickname }) => nickname === "new_member")!;
  expect(pending).toMatchObject({ groups: [], invitedGroupName: demo.group.name });
  await service.manage(token, pending.id, "approve", { guardianConsentConfirmed: true });
  expect((await service.overview(token)).members.find(({ id }) => id === pending.id)?.groups)
    .toEqual([{ id: demo.group.id, name: demo.group.name }]);
  expect((await revokeInvite(request(token, {}), params(invite.id))).status).toBe(200);
  expect((await revokeInvite(request(token, {}), params(invite.id))).status).toBe(409);
  expect((await revokeInvite(request(token, {}), params("missing"))).status).toBe(404);
  await expect(signup("another_member", code)).rejects.toMatchObject({ code: "INVALID_INVITE" });
  const listed = await (await invites(request(token))).text();
  expect(listed).not.toContain(code);
  expect(listed).not.toContain(digest(code));
  expect(JSON.parse(listed).invites).toContainEqual(expect.objectContaining({ id: invite.id, usedCount: 1, revokedAt: now.toISOString() }));
  const { audit } = await service.overview(token);
  expect(audit.map(({ action }) => action)).toEqual(["INVITE_REVOKED", "APPROVE", "GROUP_MEMBER_ADDED", "INVITE_CREATED"]);
  expect(JSON.stringify(await repository.transaction((tx) => tx.recentAudit()))).not.toContain(code);
});

it("preserves an exact legacy invite group name even when a trimmed name also exists", async () => {
  const token = tokens.admin;
  const legacy = await repository.transaction((tx) => tx.addGroup({
    name: " Conversation ", description: "", createdAt: now, updatedAt: now, createdById: "demo-0",
  }));
  await service.createGroup(token, { name: "Conversation" });
  const requestInvite = (groupName: string) => issueInvite(request(token, {
    label: "Legacy invite", groupName, maxUses: 1, expiresInDays: 7,
  }));
  const issued = await requestInvite(legacy.name);
  expect(issued.status).toBe(201);
  const { invite, code } = await issued.json();
  expect(invite.groupName).toBe(legacy.name);
  await signup("legacy_member", code);
  const pending = (await service.overview(token)).members.find(({ nickname }) => nickname === "legacy_member")!;
  await service.manage(token, pending.id, "approve", { guardianConsentConfirmed: true });
  expect((await service.overview(token)).members.find(({ id }) => id === pending.id)?.groups)
    .toEqual([{ id: legacy.id, name: legacy.name }]);
  const fallback = await requestInvite("Conversation  ");
  expect(fallback.status).toBe(201);
  expect(await fallback.json()).toMatchObject({ invite: { groupName: "Conversation" } });
});

it("serves fresh, uncached public settings to guests without exposing private fields", async () => {
  const getPublicSettings = async () => {
    const response = await publicSettings(new NextRequest(origin + "/api/settings"));
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    return response.json();
  };
  const initial = {
    serviceNameKo: demo.settings.serviceNameKo, serviceNameEn: demo.settings.serviceNameEn,
    announcementKo: "", announcementEn: "", safetyNoticeKo: demo.settings.safetyNoticeKo,
    safetyNoticeEn: demo.settings.safetyNoticeEn, helpUrl: "",
  };
  expect(await getPublicSettings()).toEqual(initial);
  const updated = { ...initial, serviceNameKo: "새 이름", serviceNameEn: "New name",
    announcementKo: "새 공지", announcementEn: "New announcement", helpUrl: "https://example.org/help" };
  expect((await saveSettings(request(tokens.admin, { ...defaultSettings, ...updated,
    blockedKeywords: ["private"], enableVoiceClips: true, signupsPaused: true,
  }))).status).toBe(200);
  expect(await getPublicSettings()).toEqual(updated);
});

it("returns a generic, uncached error if public settings cannot be read", async () => {
  vi.spyOn(service, "publicSettings").mockRejectedValueOnce(new Error("Database unavailable"));
  const response = await publicSettings(new NextRequest(origin + "/api/settings"));
  expect(response.status).toBe(500);
  expect(response.headers.get("cache-control")).toBe("no-store");
  expect(await response.json()).toEqual({ error: "INTERNAL_ERROR" });
});

it("validates settings, normalizes keywords, applies the pause and uses the adjusted auth limits", async () => {
  const token = tokens.admin;
  expect(await (await settings(request(token))).json()).toEqual({ ...defaultSettings, updatedAt: demo.settings.updatedAt.toISOString() });
  for (const helpUrl of ["javascript:alert(1)", "data:text/html,x", "//example.org", "https://user:password@example.org"]) {
    expect(await (await saveSettings(request(token, { ...defaultSettings, helpUrl }))).json()).toEqual({ error: "INVALID_HELP_URL" });
  }
  for (const settings of [{ signupRateLimit: 0 }, { loginRateLimit: 61 }, { blockedKeywords: Array(51).fill("tag") },
    { blockedKeywords: ["x".repeat(41)] }, { signupsPaused: "true" }]) {
    expect((await saveSettings(request(token, { ...defaultSettings, ...settings }))).status).toBe(400);
  }
  const submitted = { ...defaultSettings, helpUrl: "https://example.org/help", announcementKo: "안내",
    blockedKeywords: [" Spam  ", "spam", " "], signupsPaused: true, enableFileUploads: true, loginRateLimit: 3, signupRateLimit: 1 };
  expect(await (await saveSettings(request(token, submitted))).json()).toEqual({
    ...submitted, blockedKeywords: ["spam"], enableFileUploads: false, updatedAt: expect.any(String),
  });
  expect(await service.publicSettings()).toMatchObject({ announcementKo: "안내", helpUrl: submitted.helpUrl });
  expect(await service.publicSettings()).not.toHaveProperty("signupsPaused");
  await expect(signup("blocked_member")).rejects.toMatchObject({ status: 403, code: "SIGNUPS_PAUSED" });
  expect((await saveSettings(request(token, { ...submitted, helpUrl: "", signupsPaused: false }))).status).toBe(200);
  await expect(signup("new_member", "wrong")).rejects.toMatchObject({ code: "INVALID_INVITE" });
  await expect(signup("new_member")).rejects.toMatchObject({ status: 429, code: "RATE_LIMITED" });
  await expect(signup("another_member")).resolves.toEqual({ status: "PENDING" });
  for (let i = 0; i < 3; i++) {
    await expect(service.login({ nickname: "kiwi_mia", password: "incorrect" }, "192.0.2.2"))
      .rejects.toMatchObject({ code: "INVALID_CREDENTIALS" });
  }
  await expect(service.login({ nickname: "kiwi_mia", password: demoPassword }, "192.0.2.2"))
    .rejects.toMatchObject({ code: "RATE_LIMITED" });
  expect((await service.overview(token)).audit.map(({ action }) => action)).toEqual(["SETTINGS_UPDATED", "SETTINGS_UPDATED"]);
});

it("validates blocked keyword length after lowercasing and accepts the saved value again", async () => {
  const token = tokens.admin;
  const invalid = await saveSettings(request(token, { ...defaultSettings, blockedKeywords: ["İ".repeat(40)] }));
  expect(invalid.status).toBe(400);
  expect(await invalid.json()).toEqual({ error: "INVALID_INPUT" });
  expect(await (await settings(request(token))).json()).toMatchObject({ blockedKeywords: [] });

  const valid = await saveSettings(request(token, { ...defaultSettings, blockedKeywords: [` ${"İ".repeat(20)} `] }));
  expect(valid.status).toBe(200);
  const { updatedAt, ...values } = await valid.json();
  expect(values.blockedKeywords).toEqual(["i\u0307".repeat(20)]);
  const repeated = await saveSettings(request(token, { ...values, expectedUpdatedAt: updatedAt }));
  expect(repeated.status).toBe(200);
  expect(await repeated.json()).toMatchObject({ blockedKeywords: values.blockedKeywords });
});

it("rejects a stale settings save without overwriting or auditing it", async () => {
  const token = tokens.admin;
  const { updatedAt, ...initial } = await (await settings(request(token))).json();
  const save = (expectedUpdatedAt: string, changes: object) =>
    saveSettings(request(token, { ...initial, ...changes, expectedUpdatedAt }));
  const first = await save(updatedAt, { announcementEn: "First tab" });
  expect(first.status).toBe(200);
  const firstSaved = await first.json();
  expect(firstSaved.updatedAt).not.toBe(updatedAt);
  const stale = await save(updatedAt, { signupsPaused: true });
  expect(stale.status).toBe(409);
  expect(await stale.json()).toEqual({ error: "SETTINGS_CONFLICT" });
  expect(await (await settings(request(token))).json()).toEqual(firstSaved);
  expect((await service.overview(token)).audit.map(({ action }) => action)).toEqual(["SETTINGS_UPDATED"]);
  const next = await save(firstSaved.updatedAt, { ...firstSaved, signupsPaused: true });
  expect(next.status).toBe(200);
  expect(await next.json()).toMatchObject({ announcementEn: "First tab", signupsPaused: true,
    updatedAt: new Date(Date.parse(firstSaved.updatedAt) + 1).toISOString() });
});

it("lists groups and audits successful assignment and removal for approved members only", async () => {
  const token = tokens.admin;
  const body = { name: " Conversation ", description: " " };
  expect((await createGroup(request(token, { name: "" }))).status).toBe(400);
  const created = await createGroup(request(token, body));
  expect(created.status).toBe(201);
  const { group } = await created.json();
  expect(group).toEqual({ id: expect.any(String), name: "Conversation", description: "" });
  expect((await createGroup(request(token, body))).status).toBe(409);
  expect(await (await groups(request(token))).json()).toEqual({ groups: expect.arrayContaining([group]) });
  const membership = (userId: string, action: string, id = group.id) =>
    changeMembership(request(token, { userId, action }), params(id));
  expect((await membership("demo-5", "add")).status).toBe(403);
  expect((await membership("demo-1", "add", "missing")).status).toBe(404);
  expect((await membership("demo-1", "remove")).status).toBe(409);
  expect((await membership("demo-1", "add")).status).toBe(200);
  expect((await membership("demo-1", "add")).status).toBe(409);
  const payload = await (await members(request(token))).json();
  expect(payload.members.find(({ id }: { id: string }) => id === "demo-1").groups)
    .toContainEqual({ id: group.id, name: group.name });
  expect((await membership("demo-1", "remove")).status).toBe(200);
  expect((await service.overview(token)).members.find(({ id }) => id === "demo-1")?.groups)
    .not.toContainEqual({ id: group.id, name: group.name });
  expect((await service.overview(token)).audit.map(({ action }) => action))
    .toEqual(["GROUP_MEMBER_REMOVED", "GROUP_MEMBER_ADDED", "GROUP_CREATED"]);
});

it("returns empty lists when no groups exist and rolls back writes if their audit insert fails", async () => {
  const empty = new MockAuthRepository(Promise.resolve({ ...demo, group: undefined, memberships: [] }));
  expect(await empty.transaction((tx) => tx.listGroups())).toEqual([]);
  const transaction = repository.transaction.bind(repository);
  repository.transaction = (work) => transaction((tx) => work({
    ...tx, addAudit: async () => { throw new Error("Audit write failed"); },
  }));
  await expect(service.createGroup(tokens.admin, { name: "Rollback" })).rejects.toThrow("Audit write failed");
  expect(await repository.transaction((tx) => tx.groupByName("Rollback"))).toBeNull();
});
