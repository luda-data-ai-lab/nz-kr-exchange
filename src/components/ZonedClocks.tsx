"use client";

import { useSyncExternalStore } from "react";
import { formatZonedTime, timeZones, utcOffsetHours, type ProfileTimeZone } from "../lib/profile";
import { useLocale } from "./LocaleProvider";

function subscribe(update: () => void) {
  const timer = setInterval(update, 1_000);
  return () => clearInterval(timer);
}

const currentMinute = () => Math.floor(Date.now() / 60_000) * 60_000;

export function ZonedClocks({ own }: { own?: ProfileTimeZone }) {
  const { locale, messages: { profile: t } } = useLocale();
  const minute = useSyncExternalStore(subscribe, currentMinute, () => null);
  const date = minute === null ? null : new Date(minute);
  const ahead = date && utcOffsetHours(date, "Pacific/Auckland") - utcOffsetHours(date, "Asia/Seoul");

  return (
    <section className="mt-4 rounded-3xl border border-teal-100 bg-teal-50 p-6 sm:p-8">
      <h2 className="text-xl font-bold text-teal-950">{t.clocks}</h2>
      <dl className="mt-4 grid gap-3 sm:grid-cols-2">
        {timeZones.map((zone) => (
          <div key={zone} className="rounded-xl bg-white p-4">
            <dt className="text-sm text-slate-700">{t.timeZones[zone]}{zone === own && ` · ${t.myTime}`}</dt>
            <dd className="mt-1 text-lg font-semibold text-teal-950">
              {date ? <time dateTime={date.toISOString()}>{formatZonedTime(date, zone, locale)}</time> : "…"}
            </dd>
          </div>
        ))}
      </dl>
      {ahead !== null && <p className="mt-3 text-sm text-slate-800">{t.difference.replace("{hours}", String(ahead))}</p>}
    </section>
  );
}
