"use client";

import Link from "next/link";
import { useLocale } from "./LocaleProvider";

export function LandingContent() {
  const { messages } = useLocale();

  return (
    <main className="mx-auto w-full max-w-6xl flex-1 px-5 py-8 sm:px-8 sm:py-12">
      <div className="grid gap-4 lg:grid-cols-[3fr_2fr]">
        <section className="rounded-3xl bg-teal-950 px-6 py-9 text-white sm:p-10">
          <p className="inline-block rounded-full bg-teal-800 px-3 py-1 text-sm font-semibold text-teal-50">{messages.landingBadge}</p>
          <h1 className="mt-5 max-w-lg break-keep text-3xl font-bold tracking-tight sm:text-5xl">{messages.landingTitle}</h1>
          <p className="mt-5 max-w-xl leading-relaxed text-teal-50">{messages.landingIntro}</p>
          <div className="mt-5 flex flex-wrap gap-3">
            <Link className="rounded-xl bg-white px-4 py-2 font-semibold text-teal-950 hover:bg-teal-50" href="/signup">{messages.auth.signup}</Link>
            <Link className="rounded-xl border border-teal-100 px-4 py-2 font-semibold hover:bg-teal-800" href="/login">{messages.auth.login}</Link>
          </div>
        </section>
        <section className="rounded-3xl border border-teal-100 bg-teal-50 px-6 py-9 sm:p-10">
          <h2 className="text-xl font-bold text-teal-950">{messages.safetyTitle}</h2>
          <ul className="mt-4 list-disc space-y-3 pl-5 leading-relaxed text-slate-800">
            <li>{messages.safetyNickname}</li>
            <li>{messages.safetyNoDetails}</li>
            <li>{messages.safetyNoDirectory}</li>
          </ul>
        </section>
      </div>
      <section className="mt-4 rounded-3xl border border-slate-200 bg-white p-6 sm:p-8">
        <h2 className="text-xl font-bold">{messages.startTitle}</h2>
        <div className="mt-4 flex flex-wrap gap-3">
          <Link className="rounded-xl bg-teal-800 px-4 py-2 font-semibold text-white hover:bg-teal-900" href="/manual/ko" lang="ko">
            {messages.manualKo}
          </Link>
          <Link className="rounded-xl border border-teal-800 px-4 py-2 font-semibold text-teal-900 hover:bg-teal-50" href="/manual/en" lang="en">
            {messages.manualEn}
          </Link>
        </div>
        <p className="mt-4 text-sm text-slate-700">{messages.availability}</p>
      </section>
    </main>
  );
}
