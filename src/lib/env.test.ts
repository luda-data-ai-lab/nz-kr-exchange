import { describe, expect, it } from "vitest";
import { getMode, validateProductionEnvironment } from "./env";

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

  it("allows mock development without a configured secret", () => {
    expect(() => validateProductionEnvironment({ NODE_ENV: "development", MOCK_MODE: "true" }))
      .not.toThrow();
  });
});
