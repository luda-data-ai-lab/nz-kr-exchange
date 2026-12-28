"use client";

import { useEffect, useState } from "react";
import type { LearningKind } from "../lib/learning";
import { learningKinds } from "../lib/learning";
import { useLocale } from "./LocaleProvider";

export const learningButton = "rounded-lg border border-teal-800 px-3 py-2 text-sm font-semibold text-teal-900 aria-pressed:bg-teal-800 aria-pressed:text-white disabled:opacity-60";
export const learningCard = "min-w-0 space-y-3 rounded-xl border border-slate-200 bg-white p-4 [overflow-wrap:anywhere] sm:p-6";

export function LearningSections({ kind, select, busy }: {
  kind: LearningKind; select: (kind: LearningKind) => void; busy: boolean;
}) {
  const { messages: { learning: t } } = useLocale();
  return (
    <div role="group" aria-label={t.sections} className="flex flex-wrap gap-2">
      {learningKinds.map((option) => (
        <button className={learningButton} key={option} type="button" aria-pressed={kind === option} disabled={busy}
          onClick={() => select(option)}>{t[option]}</button>
      ))}
    </div>
  );
}

export function LearningPagination({ offset, limit, hasMore, busy, navigate }: {
  offset: number; limit: number; hasMore: boolean; busy: boolean; navigate: (offset: number) => void;
}) {
  const { messages: { safety: t } } = useLocale();
  if (!offset && !hasMore) return null;
  return (
    <nav aria-label={t.pagination} className="flex flex-wrap items-center gap-2">
      <button className={learningButton} type="button" disabled={busy || !offset}
        onClick={() => navigate(Math.max(0, offset - limit))}>{t.previous}</button>
      <span role="status">{t.page} {Math.floor(offset / limit) + 1}</span>
      <button className={learningButton} type="button" disabled={busy || !hasMore}
        onClick={() => navigate(offset + limit)}>{t.next}</button>
    </nav>
  );
}

async function fetchCatalog<T>(url: string, offset: number, signal?: AbortSignal): Promise<T> {
  const response = await fetch(`${url}?offset=${offset}`, { cache: "no-store", signal });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error);
  return result as T;
}

export function useLearningCatalog<T>(url: string) {
  const [catalog, setCatalog] = useState<T | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(true);
  useEffect(() => {
    const controller = new AbortController();
    void fetchCatalog<T>(url, 0, controller.signal).then((data) => {
      if (!controller.signal.aborted) setCatalog(data);
    }).catch((cause: unknown) => {
      if (!controller.signal.aborted) setError(cause);
    }).finally(() => {
      if (!controller.signal.aborted) setBusy(false);
    });
    return () => controller.abort();
  }, [url]);

  async function load(offset: number) {
    setBusy(true);
    setError(null);
    try {
      setCatalog(await fetchCatalog<T>(url, offset));
      return true;
    } catch (cause) {
      setError(cause);
      return false;
    } finally {
      setBusy(false);
    }
  }

  return { catalog, error, busy, load };
}
