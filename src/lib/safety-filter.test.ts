import { describe, expect, it } from "vitest";
import { checkSafety, type SafetyCategory } from "./safety-filter";

describe("content safety filter", () => {
  it.each<[SafetyCategory, string]>([
    ["url", "ｈｔｔｐｓ：／／example.invalid"],
    ["url", "h t t p s : / /example.invalid"],
    ["url", "ht\u200Bt\u2060ps://example.invalid"],
    ["url", "w w w . example.invalid"],
    ["url", "example . com"],
    ["url", "example. com"],
    ["url", "example. nz"],
    ["url", "example. online"],
    ["url", "example . NZ"],
    ["url", "EXAMPLE.NZ"],
    ["url", "example.nz"],
    ["url", "example.com"],
    ["url", "foo.co.nz"],
    ["url", "school . ac . nz"],
    ["url", "example.co.kr"],
    ["url", "example.to"],
    ["phone", "+64 (21) 123-4567"],
    ["phone", "(09) 123 4567"],
    ["phone", "+82 (2) 1234-5678"],
    ["phone", "０１０－１２３４－５６７８"],
    ["phone", "010_1234_5678"],
    ["phone", "user_010_1234_5678"],
    ["phone", "021_123_4567"],
    ["phone", "010-1234-5678"],
    ["phone", "021-123-4567"],
    ["phone", "+64 21 123 4567"],
    ["phone", "2026-13-28"],
    ["phone", "2026-12-32"],
    ["phone", "010. 1234. 5678"],
    ["phone", "2026. 13. 28."],
    ["phone", "2026. 12. 28. 연락처 010. 1234. 5678"],
    ["phone", "0 1 0 - 1 2 3 4 - 5 6 7 8"],
    ["phone", "+1 (202) 555-0100"],
    ["email", "user @ example . com"],
    ["email", "user＠example．invalid"],
    ["messenger_id", "카\u200D 톡"],
    ["messenger_id", "인.스.타"],
    ["messenger_id", "k.a.k.a.o"],
    ["messenger_id", "S N A P C H A T"],
    ["messenger_id", "@Example_123"],
  ])("blocks %s in %s", (category, input) => {
    const result = checkSafety(input);
    expect(result.allowed).toBe(false);
    expect(result.categories).toContain(category);
    expect(JSON.stringify(result)).not.toContain(input);
  });

  it("uses configured words without disclosing them in results", () => {
    const words = ["Ｓａｍｐｌｅ Test", "‐_.", "다른 단어"];
    expect(checkSafety("s.a.m.p.l.e—t\u00ADest", words)).toEqual({
      allowed: false, categories: ["blocked_keyword"], matchedRules: ["configured_keyword"],
    });
    expect(checkSafety("다른·단어", words).categories).toContain("blocked_keyword");
    expect(checkSafety("normal text", words).allowed).toBe(true);
    expect(checkSafety("Sample Test", []).allowed).toBe(true);
  });

  it("matches emoji-only and symbol-only configured keywords without disclosing them", () => {
    const words = ["💀\uFE0F", "🔪", "＃", " ", "\u200B"];
    for (const text of ["Example 💀", "Example 🔪", "Example #"]) {
      expect(checkSafety(text, words)).toEqual({
        allowed: false, categories: ["blocked_keyword"], matchedRules: ["configured_keyword"],
      });
    }
    expect(checkSafety("Normal text", words).allowed).toBe(true);
  });

  it.each(["28/12/2026", "2026/12/28", "2026-12-28", "28.12.2026", "We met on 01-01-1999."])("allows calendar dates: %s", (date) => {
    expect(checkSafety(date).allowed).toBe(true);
  });

  it.each(["2026. 12. 28.", "2026.12.28", "28. 12. 2026", "2026.  12.28", "오늘은 2026. 12. 28. 이에요."])(
    "allows dot-separated calendar dates: %s", (date) => {
      expect(checkSafety(date).allowed).toBe(true);
    },
  );

  it.each(["", "Hello. How are you?", "Ready. To start, take a breath.", "I instantly liked it.",
    "Auckland. NZ is beautiful.", "Seoul. KR is fun.", "Hello. Online classes are fun.", "Hello. Dev tools are useful.",
    "안녕하세요. 저는 음악을 좋아해요.", "내일 오전 9:30에 만나자.", "Class starts on 12/03."])("allows ordinary input %s", (input) => {
    expect(checkSafety(input)).toEqual({ allowed: true, categories: [], matchedRules: [] });
  });

  it("deduplicates categories without losing specific rule identifiers", () => {
    expect(checkSafety("https://example.com user@example.com").categories).toEqual(["url", "email"]);
  });
});
