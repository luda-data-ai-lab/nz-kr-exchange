"use client";

import Link from "next/link";
import type { Locale } from "../lib/i18n";
import { useLocale } from "./LocaleProvider";

export function ManualNavigation({ locale }: { locale: Locale }) {
  const { messages } = useLocale();

  return (
    <div className="mb-5 flex flex-wrap items-center justify-between gap-3 text-sm font-medium">
      <Link href="/" className="text-teal-800 underline">{messages.home}</Link>
      <nav aria-label={messages.manualLanguages} className="flex flex-wrap gap-2">
        {(["ko", "en"] as const).map((language) => (
          <Link
            key={language}
            href={`/manual/${language}`}
            lang={language}
            aria-current={locale === language ? "page" : undefined}
            className="rounded-xl border border-teal-800 px-3 py-1.5 text-teal-900 hover:bg-teal-50 aria-[current=page]:bg-teal-800 aria-[current=page]:text-white"
          >
            {language === "ko" ? messages.manualKo : messages.manualEn}
          </Link>
        ))}
      </nav>
    </div>
  );
}
