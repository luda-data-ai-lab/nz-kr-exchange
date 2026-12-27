import { notFound } from "next/navigation";
import { ManualViewer } from "../../../components/ManualViewer";
import { isLocale } from "../../../lib/i18n";
import { loadManual } from "../../../lib/manual";
import { parseMarkdown } from "../../../lib/markdown";

export function generateStaticParams() {
  return [{ locale: "ko" }, { locale: "en" }];
}

export default async function ManualPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();

  return <ManualViewer locale={locale} blocks={parseMarkdown(await loadManual(locale))} />;
}
