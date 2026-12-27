export type Inline =
  | { type: "text" | "code" | "strong"; value: string }
  | { type: "link"; value: string; href: string };

export type MarkdownBlock =
  | { type: "heading"; level: 1 | 2 | 3; content: Inline[] }
  | { type: "paragraph"; content: Inline[] }
  | { type: "list"; items: Inline[][] }
  | { type: "code"; value: string };

function getHttpHref(value: string) {
  if (!/^https?:\/\//i.test(value)) return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:" ? url.href : null;
  } catch {
    return null;
  }
}

function parseInline(source: string): Inline[] {
  const nodes: Inline[] = [];
  const tokens = /`([^`]+)`|\*\*([^*]+)\*\*|\[([^\]]+)\]\(([^\s()]*(?:\([^\s()]*\)[^\s()]*)*)\)|<([^<>]*)>/g;
  let offset = 0;

  function addText(value: string) {
    if (!value) return;
    const previous = nodes[nodes.length - 1];
    if (previous?.type === "text") previous.value += value;
    else nodes.push({ type: "text", value });
  }

  for (const match of source.matchAll(tokens)) {
    const [token, code, bold, label, url, angleText] = match;
    const start = match.index ?? 0;
    addText(source.slice(offset, start));
    if (code !== undefined) nodes.push({ type: "code", value: code });
    else if (bold !== undefined) nodes.push({ type: "strong", value: bold });
    else {
      const href = getHttpHref(url ?? angleText);
      if (href) nodes.push({ type: "link", value: label ?? angleText, href });
      else addText(token);
    }
    offset = start + token.length;
  }
  addText(source.slice(offset));
  return nodes;
}

const headingPattern = /^(#{1,3})\s+(.+)$/;
const listPattern = /^[-*+]\s+(.+)$/;
const fencePattern = /^`{3}[^`]*$/;
const headingLevels = { "#": 1, "##": 2, "###": 3 } as const;

export function parseMarkdown(source: string): MarkdownBlock[] {
  const lines = source.split(/\r?\n/);
  const blocks: MarkdownBlock[] = [];
  let index = 0;

  while (index < lines.length) {
    const line = lines[index].trim();
    if (!line) {
      index++;
      continue;
    }

    if (fencePattern.test(line)) {
      const code: string[] = [];
      index++;
      while (index < lines.length && lines[index].trim() !== "```") code.push(lines[index++]);
      blocks.push({ type: "code", value: code.join("\n") });
      if (index < lines.length) index++;
      continue;
    }

    const heading = headingPattern.exec(line);
    if (heading) {
      const level = headingLevels[heading[1] as keyof typeof headingLevels];
      blocks.push({ type: "heading", level, content: parseInline(heading[2]) });
      index++;
      continue;
    }

    if (listPattern.test(line)) {
      const items: Inline[][] = [];
      while (index < lines.length) {
        const item = listPattern.exec(lines[index].trim());
        if (!item) break;
        items.push(parseInline(item[1]));
        index++;
      }
      blocks.push({ type: "list", items });
      continue;
    }

    const paragraph = [line];
    index++;
    while (index < lines.length) {
      const next = lines[index].trim();
      if (!next || headingPattern.test(next) || listPattern.test(next) || fencePattern.test(next)) break;
      paragraph.push(next);
      index++;
    }
    blocks.push({ type: "paragraph", content: parseInline(paragraph.join(" ")) });
  }

  return blocks;
}
