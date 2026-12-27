import { describe, expect, it } from "vitest";
import { getMessages, normalizeLocale } from "./i18n";

describe("locale messages", () => {
  it("accepts Korean and English", () => {
    expect(normalizeLocale("ko")).toBe("ko");
    expect(normalizeLocale("en")).toBe("en");
  });

  it.each([undefined, "", "fr", "constructor"])("defaults to Korean for %s", (value) => {
    expect(normalizeLocale(value)).toBe("ko");
  });

  it("contains the same nonempty messages in both languages", () => {
    const ko = getMessages("ko");
    const en = getMessages("en");
    expect(Object.keys(ko).sort()).toEqual(Object.keys(en).sort());
    expect([...Object.values(ko), ...Object.values(en)]).not.toContainEqual(expect.stringMatching(/^\s*$/));
  });
});
