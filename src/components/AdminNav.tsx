"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useLocale } from "./LocaleProvider";

const tabs = [["/admin", "overview"], ["/admin/members", "members"],
  ["/admin/invites", "invites"], ["/admin/settings", "settings"], ["/admin/safety", "safety"],
  ["/admin/learning", "learning"]] as const;

export function AdminNav() {
  const path = usePathname();
  const { messages: { admin: t } } = useLocale();
  return (
    <nav aria-label={t.navigation} className="mb-6 flex flex-wrap gap-2 border-b border-slate-200 pb-4">
      {tabs.map(([href, label]) => (
        <Link key={href} href={href} aria-current={path === href ? "page" : undefined}
          className="rounded-lg px-3 py-2 text-sm font-semibold text-teal-900 hover:bg-teal-50 aria-[current=page]:bg-teal-800 aria-[current=page]:text-white">
          {t[label]}
        </Link>
      ))}
    </nav>
  );
}
