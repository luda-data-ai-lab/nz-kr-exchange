import { afterEach, expect, it, vi } from "vitest";
import { GET } from "./route";

afterEach(() => vi.unstubAllEnvs());

it.each([[undefined, "mock"], ["", "mock"], ["true", "mock"], ["false", "live"]] as const)(
  "returns the uncached health status for MOCK_MODE=%s",
  async (setting, mode) => {
    vi.stubEnv("NODE_ENV", "test");
    vi.stubEnv("MOCK_MODE", setting);

    const response = GET();
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(body).toEqual({ status: "ok", mode, timestamp: expect.any(String) });
    expect(new Date(body.timestamp).toISOString()).toBe(body.timestamp);
  },
);

it("does not report a healthy mode for an invalid setting", () => {
  vi.stubEnv("MOCK_MODE", "invalid");
  expect(() => GET()).toThrow("MOCK_MODE must be true or false.");
});
