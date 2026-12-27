"use client";

import Link from "next/link";
import { useLocale } from "./LocaleProvider";

export function AppFooter() {
  const { messages } = useLocale();

  return (
    <footer className="border-t border-slate-200 bg-white text-sm text-slate-700">
      <div className="mx-auto flex max-w-6xl flex-wrap items-end justify-between gap-4 px-5 py-6 sm:px-8">
        <div className="space-y-1">
          <p className="font-semibold text-slate-900">{messages.privateNotice}</p>
          <p>{messages.privacyReminder}</p>
        </div>
        <div className="flex flex-wrap gap-x-4 gap-y-2 font-medium">
          <Link className="text-teal-800 underline" href="/manual/ko" lang="ko">{messages.manualKo}</Link>
          <Link className="text-teal-800 underline" href="/manual/en" lang="en">{messages.manualEn}</Link>
        </div>
      </div>
    </footer>
  );
}
