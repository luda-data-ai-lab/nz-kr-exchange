import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { loadManual } from "./manual";

describe("loadManual", () => {
  it.each(["ko", "en"])("loads the checked-in %s manual", async (locale) => {
    const expected = await readFile(join(process.cwd(), "docs", `manual-${locale}.md`), "utf8");
    const manual = await loadManual(locale);
    expect(manual).not.toBe("");
    expect(manual).toBe(expected);
  });

  it.each(["", "fr", "../manual-en.md", "constructor"])("rejects unsupported locale %s", async (locale) => {
    await expect(loadManual(locale)).rejects.toThrow("Unsupported manual locale");
  });
});
