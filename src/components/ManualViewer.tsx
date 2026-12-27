import type { MarkdownBlock, Inline } from "../lib/markdown";
import type { Locale } from "../lib/i18n";
import { ManualNavigation } from "./ManualNavigation";

function renderInline(content: Inline[]) {
  return content.map((node, index) => {
    switch (node.type) {
      case "text":
        return node.value;
      case "code":
        return <code key={index} className="break-all rounded bg-slate-100 px-1 py-0.5 text-sm">{node.value}</code>;
      case "strong":
        return <strong key={index}>{node.value}</strong>;
      case "link":
        return <a key={index} href={node.href} className="break-all font-medium text-teal-800 underline">{node.value}</a>;
    }
  });
}

const headingTags = { 1: "h1", 2: "h2", 3: "h3" } as const;
const headingStyles = {
  1: "text-3xl font-bold tracking-tight text-teal-950 sm:text-4xl",
  2: "pt-4 text-2xl font-bold tracking-tight text-teal-950",
  3: "pt-2 text-xl font-semibold text-teal-950",
};

function renderBlock(block: MarkdownBlock, index: number) {
  switch (block.type) {
    case "heading": {
      const Heading = headingTags[block.level];
      return <Heading key={index} className={headingStyles[block.level]}>{renderInline(block.content)}</Heading>;
    }
    case "paragraph":
      return <p key={index}>{renderInline(block.content)}</p>;
    case "list":
      return (
        <ul key={index} className="list-disc space-y-2 pl-6">
          {block.items.map((item, position) => <li key={position}>{renderInline(item)}</li>)}
        </ul>
      );
    case "code":
      return <pre key={index} className="overflow-x-auto rounded-xl bg-slate-900 p-4 text-sm text-white"><code>{block.value}</code></pre>;
  }
}

export function ManualViewer({ locale, blocks }: { locale: Locale; blocks: MarkdownBlock[] }) {
  return (
    <main className="mx-auto w-full max-w-4xl flex-1 px-5 py-8 sm:px-8 sm:py-12">
      <ManualNavigation locale={locale} />
      <article lang={locale} className="space-y-4 rounded-3xl border border-slate-200 bg-white px-6 py-8 leading-relaxed sm:px-10">
        {blocks.map(renderBlock)}
      </article>
    </main>
  );
}
