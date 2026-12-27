import { NextRequest } from "next/server";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { GET, POST } from "../../app/api/profile/route";
import { digest, randomCredential } from "./credentials";
import { demoData } from "./demo";
import { MockAuthRepository } from "./repository";
import { AuthService } from "./service";

vi.mock("./service", async (importOriginal) => ({
  ...await importOriginal<typeof import("./service")>(),
  authService: () => service,
}));

const origin = "http://localhost:3000";
const now = new Date();
const tokens = {
  member: randomCredential(), other: randomCredential(), pending: randomCredential(),
  admin: randomCredential(), unverified: randomCredential(),
};
const users: Record<keyof typeof tokens, string> = {
  member: "demo-1", other: "demo-2", pending: "demo-5", admin: "demo-0", unverified: "demo-0",
};
const input = {
  avatarPreset: "wave", nativeLanguage: "en", learningLanguage: "ko", languageLevel: "beginner",
  timeZone: "Pacific/Auckland", interests: ["music", "food", "music"],
};
let demo: Awaited<ReturnType<typeof demoData>>;
let repository: MockAuthRepository;
let service: AuthService;

beforeAll(async () => { demo = await demoData(); });
beforeEach(async () => {
  repository = new MockAuthRepository(Promise.resolve(structuredClone(demo)));
  service = new AuthService(repository, () => now);
  await repository.transaction(async (tx) => {
    for (const [name, token] of Object.entries(tokens)) {
      await tx.addSession({
        tokenHash: digest(token), userId: users[name as keyof typeof tokens], tokenVersion: 0,
        mfaVerified: name === "admin", createdAt: now, lastActiveAt: now, expiresAt: new Date(now.getTime() + 60_000),
      });
    }
  });
});

function request(token?: string, body?: object, source = origin) {
  return new NextRequest(origin + "/api/profile", {
    method: body ? "POST" : "GET",
    headers: { origin: source, "content-type": "application/json", ...(token ? { cookie: "nzkr_session=" + token } : {}) },
    body: body && JSON.stringify(body),
  });
}

const stored = (id: string) => repository.transaction((tx) => tx.profileByUserId(id));
const audit = () => repository.transaction((tx) => tx.recentAudit());

describe("own profile API", () => {
  it.each([["GET", undefined], ["POST", input]] as const)("%s denies unapproved and cross-origin callers", async (method, body) => {
    const call = (token?: string, source?: string) => (method === "GET" ? GET : POST)(request(token, body, source));
    for (const [token, status, error] of [
      [undefined, 401, "UNAUTHENTICATED"], [tokens.pending, 403, "ACCOUNT_PENDING"], [tokens.unverified, 403, "MFA_REQUIRED"],
    ] as const) {
      const response = await call(token);
      expect(response.status).toBe(status);
      expect(await response.json()).toEqual({ error });
    }
    const crossOrigin = await call(tokens.member, "https://other.example");
    expect(await crossOrigin.json()).toEqual({ error: "INVALID_ORIGIN" });
    for (const [changes, error] of [
      [{ status: "SUSPENDED" }, "ACCOUNT_SUSPENDED"], [{ status: "REJECTED" }, "ACCOUNT_REJECTED"],
      [{ status: "APPROVED", mustChangePassword: true }, "PASSWORD_CHANGE_REQUIRED"],
    ] as const) {
      await repository.transaction((tx) => tx.updateUser("demo-1", changes));
      expect(await (await call(tokens.member)).json()).toEqual({ error });
    }
    expect(await stored("demo-1")).toBeNull();
    expect(await audit()).toEqual([]);
  });

  it("saves only allowlisted fields for the signed-in user and audits without values", async () => {
    expect(await (await GET(request(tokens.member))).json()).toEqual(
      { nickname: "kiwi_mia", avatarPreset: "kiwi", settings: null });
    const response = await POST(request(tokens.member, {
      ...input, userId: "demo-2", id: "demo-2", nickname: "renamed", role: "ADMIN", status: "SUSPENDED",
      realName: "Synthetic Name", school: "Synthetic School", phone: "000", email: "a@example.invalid",
    }));
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    const expected = {
      nickname: "kiwi_mia", avatarPreset: "wave",
      settings: {
        nativeLanguage: "en", learningLanguage: "ko", languageLevel: "beginner",
        timeZone: "Pacific/Auckland", interests: ["food", "music"],
      },
    };
    expect(await response.json()).toEqual(expected);
    expect(await (await GET(request(tokens.member))).json()).toEqual(expected);
    expect(Object.keys((await stored("demo-1"))!).sort()).toEqual(
      ["interests", "languageLevel", "learningLanguage", "nativeLanguage", "timeZone", "updatedAt", "userId"]);
    expect(await stored("demo-2")).toBeNull();
    expect(await repository.transaction((tx) => tx.userById("demo-1")))
      .toMatchObject({ nickname: "kiwi_mia", role: "MEMBER", status: "APPROVED", avatarPreset: "wave" });
    expect((await (await GET(request(tokens.other))).json()).settings).toBeNull();
    const records = await audit();
    expect(records).toEqual([expect.objectContaining({
      actorId: "demo-1", targetUserId: "demo-1", action: "PROFILE_UPDATED", reason: "USER_REQUEST", metadata: null,
    })]);
  });

  it("lets an MFA-verified administrator save their own profile", async () => {
    expect((await POST(request(tokens.admin, input))).status).toBe(200);
    expect(await stored("demo-0")).toMatchObject({ timeZone: "Pacific/Auckland" });
  });

  it.each([
    [{ avatarPreset: "photo.png" }, "INVALID_AVATAR"],
    [{ nativeLanguage: "fr" }, "INVALID_INPUT"], [{ learningLanguage: "en" }, "SAME_LANGUAGE"],
    [{ languageLevel: "fluent" }, "INVALID_INPUT"], [{ timeZone: "Europe/London" }, "INVALID_INPUT"],
    [{ interests: ["my school"] }, "INVALID_INPUT"], [{ interests: "food" }, "INVALID_INPUT"],
    [{ interests: Array(11).fill("food") }, "INVALID_INPUT"], [{ timeZone: undefined }, "INVALID_INPUT"],
  ])("rejects %j", async (change, error) => {
    const response = await POST(request(tokens.member, { ...input, ...change }));
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error });
    expect(await stored("demo-1")).toBeNull();
    expect(await audit()).toEqual([]);
  });

  it("rate limits repeated saves", async () => {
    for (let i = 0; i < 10; i++) expect((await POST(request(tokens.member, input))).status).toBe(200);
    expect((await POST(request(tokens.member, input))).status).toBe(429);
    expect(await audit()).toHaveLength(10);
  });

  it("rolls back the profile and avatar if the audit insert fails", async () => {
    const transaction = repository.transaction.bind(repository);
    repository.transaction = (work) => transaction((tx) => work({
      ...tx, addAudit: async () => { throw new Error("Audit write failed"); },
    }));
    await expect(service.updateProfile(tokens.member, input, "192.0.2.1")).rejects.toThrow("Audit write failed");
    expect(await stored("demo-1")).toBeNull();
    expect(await repository.transaction((tx) => tx.userById("demo-1"))).toMatchObject({ avatarPreset: "kiwi" });
  });
});
