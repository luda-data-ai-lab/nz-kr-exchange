"use client";

import Link from "next/link";
import { useLocale } from "./LocaleProvider";

export function AppHeader() {
  const { locale, messages, setLocale } = useLocale();

  return (
    <header className="border-b border-slate-200 bg-white">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-x-6 gap-y-3 px-5 py-4 sm:px-8">
        <Link className="font-bold tracking-tight text-teal-900" href="/" lang="en">
          NZ-KR Exchange
        </Link>
        <nav aria-label={messages.navLabel} className="order-last flex w-full flex-wrap items-center gap-x-4 gap-y-2 text-sm font-medium sm:order-none sm:w-auto">
          <Link className="hover:underline" href="/">{messages.home}</Link>
          <Link className="hover:underline" href={`/manual/${locale}`}>{messages.manual}</Link>
          <Link className="hover:underline" href="/manual/ko" lang="ko">{messages.manualKo}</Link>
          <Link className="hover:underline" href="/manual/en" lang="en">{messages.manualEn}</Link>
        </nav>
        <div aria-label={messages.languageLabel} role="group" className="flex gap-1 rounded-full border border-slate-200 p-1 text-sm">
          {(["ko", "en"] as const).map((language) => (
            <button
              key={language}
              type="button"
              lang={language}
              aria-pressed={locale === language}
              className="rounded-full px-3 py-1 text-slate-700 hover:bg-slate-100 aria-pressed:bg-teal-800 aria-pressed:text-white"
              onClick={() => setLocale(language)}
            >
              {language === "ko" ? "한국어" : "English"}
            </button>
          ))}
        </div>
      </div>
    </header>
  );
}
