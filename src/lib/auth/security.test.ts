import { spawnSync } from "node:child_process";
import { NextRequest } from "next/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { POST as login } from "../../app/api/auth/login/route";
import { validateDevelopmentSeed } from "../../../prisma/seed-guard";
import { authRoute, json, readBody, sessionResponse } from "./http";
import { retryableAuthConflict } from "./repository";
import { totpCode, verifyTotp } from "./totp";

afterEach(() => vi.unstubAllEnvs());

describe("auth HTTP boundaries", () => {
  it("rejects cross-origin, null and missing origins before processing a login", async () => {
    vi.stubEnv("APP_URL", "https://nzkr.example");
    for (const origin of ["https://other.example", "null", undefined]) {
      const response = await login(new NextRequest("https://nzkr.example/api/auth/login", {
        method: "POST", headers: origin ? { origin } : {},
      }));
      expect(response.status).toBe(403);
      expect(await response.json()).toEqual({ error: "INVALID_ORIGIN" });
      expect(response.headers.get("cache-control")).toBe("no-store");
      expect(response.headers.has("set-cookie")).toBe(false);
    }
  });

  it("permits the configured origin or same-origin referer and rejects empty or oversized JSON", async () => {
    vi.stubEnv("APP_URL", "https://nzkr.example");
    for (const [body, status] of [["{}", 200], ["", 400], [JSON.stringify({ value: "x".repeat(4096) }), 413]] as const) {
      const request = new NextRequest("http://localhost:3000/api/auth/signup", {
        method: "POST",
        headers: { referer: "https://nzkr.example/signup", "content-type": "application/json" },
        body,
      });
      expect((await authRoute(request, async () => json(await readBody(request)))).status).toBe(status);
    }
  });

  it("uses secure production cookie settings and expires the cookie on logout", () => {
    vi.stubEnv("NODE_ENV", "production");
    const cookie = sessionResponse({}, "token", 12).headers.get("set-cookie");
    expect(cookie).toMatch(/^nzkr_session=token;/);
    for (const flag of ["HttpOnly", "Secure", "SameSite=lax", "Path=/", "Max-Age=12"]) expect(cookie).toContain(flag);
    expect(sessionResponse({}).headers.get("set-cookie")).toContain("Max-Age=0");
  });

  it("blocks development DB seeding in production before opening a database", () => {
    const { status, stderr } = spawnSync(process.execPath, ["--import", "tsx", "prisma/seed.ts"], {
      encoding: "utf8", env: { ...process.env, NODE_ENV: "production", DATABASE_URL: "" },
    });
    expect(status).not.toBe(0);
    expect(stderr).toContain("Database seeding is disabled in production.");
  });
});

describe("development seed opt-in", () => {
  const local = "postgresql://127.0.0.1/nzkr";
  it.each(["development", "test"])("allows explicitly opted-in local %s seeding", (NODE_ENV) => {
    expect(() => validateDevelopmentSeed({ NODE_ENV, ALLOW_DEV_SEED: "true", DATABASE_URL: local })).not.toThrow();
  });
  it.each([
    { NODE_ENV: undefined }, { ALLOW_DEV_SEED: undefined }, { DATABASE_URL: undefined },
    { DATABASE_URL: "postgresql://db.example/nzkr" },
    { DATABASE_URL: local + "?host=db.example" },
  ])("fails closed for %j", (overrides) => {
    expect(() => validateDevelopmentSeed({
      NODE_ENV: "development", ALLOW_DEV_SEED: "true", DATABASE_URL: local, ...overrides,
    })).toThrow("Database seeding requires");
  });
});

it("recognizes retryable Prisma and PostgreSQL adapter conflicts, not connection failures", () => {
  for (const code of ["P2034", "P2002"]) {
    expect(retryableAuthConflict(Object.assign(new Error(), { code }))).toBe(true);
  }
  for (const originalCode of ["40001", "40P01", "23505", "08006"]) {
    const error = new Error("adapter error", { cause: { originalCode } });
    error.name = "DriverAdapterError";
    expect(retryableAuthConflict(error)).toBe(originalCode !== "08006");
  }
  expect(retryableAuthConflict(undefined)).toBe(false);
});

it("matches the RFC 6238 SHA-1 test vector truncated to six digits and rejects used, bad or out-of-window codes", () => {
  const secret = "3132333435363738393031323334353637383930";
  expect(totpCode(secret, 1)).toBe("287082");
  expect(verifyTotp(secret, "287082", 59_000, null)).toBe(1);
  expect(verifyTotp(secret, "287082", 60_000, null)).toBe(1);
  expect(verifyTotp(secret, "287082", 90_000, null)).toBeNull();
  expect(verifyTotp(secret, "287082", 59_000, 1)).toBeNull();
  expect(verifyTotp("", "287082", 59_000, null)).toBeNull();
});
