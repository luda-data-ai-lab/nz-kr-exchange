import { describe, expect, it } from "vitest";
import { parseMarkdown } from "./markdown";

describe("parseMarkdown", () => {
  it("parses headings, paragraphs, unordered lists and fenced code", () => {
    const markdown = [
      "# Manual",
      "## Run",
      "### Windows",
      "",
      "Use **mock mode**",
      "with `npm`.",
      "- First",
      "* Second",
      "",
      "```powershell",
      "  npm ci",
      "  npm run dev",
      "```",
    ].join("\r\n");

    expect(parseMarkdown(markdown)).toEqual([
      { type: "heading", level: 1, content: [{ type: "text", value: "Manual" }] },
      { type: "heading", level: 2, content: [{ type: "text", value: "Run" }] },
      { type: "heading", level: 3, content: [{ type: "text", value: "Windows" }] },
      { type: "paragraph", content: [
        { type: "text", value: "Use " },
        { type: "strong", value: "mock mode" },
        { type: "text", value: " with " },
        { type: "code", value: "npm" },
        { type: "text", value: "." },
      ] },
      { type: "list", items: [
        [{ type: "text", value: "First" }],
        [{ type: "text", value: "Second" }],
      ] },
      { type: "code", value: "  npm ci\n  npm run dev" },
    ]);
  });

  it("recognizes HTTP(S) links and autolinks", () => {
    expect(parseMarkdown("[Home](http://localhost:3000/) and <https://example.com/manual>")).toEqual([
      { type: "paragraph", content: [
        { type: "link", value: "Home", href: "http://localhost:3000/" },
        { type: "text", value: " and " },
        { type: "link", value: "https://example.com/manual", href: "https://example.com/manual" },
      ] },
    ]);
  });

  it.each([
    "<script>example</script>",
    '<img src="https://example.com/image.png">',
    "[example](javascript:example)",
    "[example](data:text/plain,example)",
    "<javascript:example>",
    "<data:text/plain,example>",
    "[relative](/manual/en)",
    "[malformed](https://)",
  ])("keeps %s as literal text", (value) => {
    expect(parseMarkdown(value)).toEqual([{ type: "paragraph", content: [{ type: "text", value }] }]);
  });

  it("returns no blocks for empty content", () => {
    expect(parseMarkdown(" \r\n\n")).toEqual([]);
  });
});
