import { PHASE_PRODUCTION_BUILD, PHASE_PRODUCTION_SERVER } from "next/constants";
import { afterEach, expect, it, vi } from "vitest";
import config from "../../next.config";

afterEach(() => vi.unstubAllEnvs());

async function headers() {
  const routes = await config(PHASE_PRODUCTION_BUILD).headers!();
  expect(routes).toHaveLength(1);
  expect(routes[0].source).toBe("/:path*");
  return Object.fromEntries(routes[0].headers.map(({ key, value }) => [key, value]));
}

it("keeps production browser restrictions and the existing security headers", async () => {
  vi.stubEnv("NODE_ENV", "production");
  expect(await headers()).toEqual({
    "Content-Security-Policy": "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; media-src 'self' blob:; font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'",
    "Permissions-Policy": "camera=(), geolocation=(), payment=(), usb=(), microphone=(self)",
    "Strict-Transport-Security": "max-age=31536000; includeSubDomains",
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "no-referrer",
    "X-Robots-Tag": "noindex, nofollow",
  });
});

it("allows eval in development scripts and does not send HSTS", async () => {
  vi.stubEnv("NODE_ENV", "development");
  const development = await headers();
  expect(development["Content-Security-Policy"]).toContain("script-src 'self' 'unsafe-inline' 'unsafe-eval';");
  expect(development).not.toHaveProperty("Strict-Transport-Security");
});

it("rejects mock production startup", () => {
  vi.stubEnv("NODE_ENV", "production");
  vi.stubEnv("MOCK_MODE", "true");
  expect(() => config(PHASE_PRODUCTION_SERVER)).toThrow("MOCK_MODE must not be enabled in production.");
});
