import {
  PHASE_DEVELOPMENT_SERVER,
  PHASE_PRODUCTION_BUILD,
  PHASE_PRODUCTION_SERVER,
} from "next/constants";
import { afterEach, describe, expect, it, vi } from "vitest";
import config from "../../next.config";
import { getMode, validateProductionEnvironment } from "./env";

afterEach(() => vi.unstubAllEnvs());

describe("getMode", () => {
  it.each(["development", "test", undefined])("defaults to mock for %s", (NODE_ENV) => {
    expect(getMode({ NODE_ENV })).toBe("mock");
  });

  it("defaults production to live and honors an explicit value", () => {
    expect(getMode({ NODE_ENV: "production" })).toBe("live");
    expect(getMode({ MOCK_MODE: "false" })).toBe("live");
    expect(getMode({ MOCK_MODE: "true" })).toBe("mock");
  });

  it("rejects malformed values instead of silently switching mode", () => {
    expect(() => getMode({ MOCK_MODE: "TRUE" })).toThrow("MOCK_MODE must be true or false.");
  });
});

describe("validateProductionEnvironment", () => {
  const NODE_ENV = "production";

  it("rejects production with mock mode enabled", () => {
    expect(() => validateProductionEnvironment({ NODE_ENV, MOCK_MODE: "true" }))
      .toThrow("MOCK_MODE must not be enabled in production.");
  });

  it.each([undefined, " ", "REPLACE_WITH_32_CHAR_RANDOM_SECRET"])(
    "rejects a missing or placeholder secret (%s)",
    (SESSION_SECRET) => {
      expect(() => validateProductionEnvironment({ NODE_ENV, SESSION_SECRET }))
        .toThrow("Set a non-placeholder SESSION_SECRET");
    },
  );

  it("allows live production with a configured secret", () => {
    expect(() => validateProductionEnvironment({
      NODE_ENV, MOCK_MODE: "false", SESSION_SECRET: "test-only-value",
    })).not.toThrow();
  });
});

describe("Next.js production startup", () => {
  it.each(["development", undefined])("rejects NODE_ENV=%s in the production server phase", (nodeEnv) => {
    vi.stubEnv("NODE_ENV", nodeEnv);
    vi.stubEnv("MOCK_MODE", "true");
    vi.stubEnv("SESSION_SECRET", "REPLACE_WITH_32_CHAR_RANDOM_SECRET");

    expect(() => config(PHASE_PRODUCTION_SERVER))
      .toThrow("Production server requires NODE_ENV=production.");
  });

  it("allows mock development without a configured secret", () => {
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("MOCK_MODE", "true");
    vi.stubEnv("SESSION_SECRET", undefined);

    expect(() => config(PHASE_DEVELOPMENT_SERVER)).not.toThrow();
  });

  it("allows mock CI builds without a configured secret", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("MOCK_MODE", "true");
    vi.stubEnv("SESSION_SECRET", undefined);

    expect(() => config(PHASE_PRODUCTION_BUILD)).not.toThrow();
  });
});
