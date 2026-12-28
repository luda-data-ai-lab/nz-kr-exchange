"use client";

import { useState, type FormEvent } from "react";
import { avatars } from "../lib/auth/public";
import { safetyCategories, safetyFlagFilters, safetyReviewReasons, type SafetyCategory,
  type SafetyFlagFilter, type SafetyFlagPage } from "../lib/safety-filter";
import { authMessage, authRequest } from "./auth-client";
import { primaryButton } from "./AuthForm";
import { useLocale } from "./LocaleProvider";

const input = "min-w-0 w-full rounded-lg border border-slate-400 bg-white px-3 py-2";

export function AdminSafetyQueue({ initial }: { initial: SafetyFlagPage }) {
  const { locale, messages: { safety: t, auth: a } } = useLocale();
  const [queue, setQueue] = useState(initial);
  const [queueError, setQueueError] = useState("");
  const [queueBusy, setQueueBusy] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testError, setTestError] = useState("");
  const [testResult, setTestResult] = useState<SafetyCategory[] | null>(null);
  const { flags, filter, limit, offset, total } = queue;
  const date = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" });

  async function fetchQueue(nextFilter: SafetyFlagFilter, nextOffset: number): Promise<SafetyFlagPage> {
    const params = new URLSearchParams({ filter: nextFilter, offset: String(nextOffset), limit: String(limit) });
    const response = await fetch(`/api/admin/safety/flags?${params}`, { cache: "no-store" });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error);
    return result;
  }

  async function navigate(nextFilter: SafetyFlagFilter, nextOffset: number) {
    setQueueError("");
    setQueueBusy(true);
    try {
      setQueue(await fetchQueue(nextFilter, nextOffset));
    } catch (error) {
      setQueueError(authMessage(error, a.errors));
    } finally {
      setQueueBusy(false);
    }
  }

  async function review(event: FormEvent<HTMLFormElement>, id: string) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget, (event.nativeEvent as SubmitEvent).submitter);
    setQueueError("");
    setQueueBusy(true);
    try {
      await authRequest(`/api/admin/safety/flags/${encodeURIComponent(id)}`, {
        status: fields.get("status"), reason: fields.get("reason") || undefined,
      });
      const updated = await fetchQueue(filter, offset);
      const lastOffset = Math.max(0, Math.ceil(updated.total / limit) - 1) * limit;
      setQueue(offset > lastOffset ? await fetchQueue(filter, lastOffset) : updated);
    } catch (error) {
      setQueueError(authMessage(error, a.errors));
    } finally {
      setQueueBusy(false);
    }
  }

  async function test(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const text = new FormData(event.currentTarget).get("text");
    setTestResult(null);
    setTestError("");
    setTesting(true);
    try {
      const response = await fetch("/api/safety/check", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text, dryRun: true }),
      });
      const result = await response.json();
      if (response.ok && result.allowed) setTestResult([]);
      else if (response.ok && result.allowed === false && Array.isArray(result.categories)) {
        setTestResult(safetyCategories.filter((category) => result.categories.includes(category)));
      } else throw new Error(result.error);
    } catch (error) {
      setTestError(authMessage(error, a.errors));
    } finally {
      setTesting(false);
    }
  }

  function badges(categories: SafetyCategory[]) {
    return categories.map((category) => (
      <span key={category} className="rounded-full bg-amber-100 px-2 py-1 text-xs font-semibold text-amber-950">
        {t.categories[category]}
      </span>
    ));
  }

  return (
    <section className="min-w-0 space-y-6 [overflow-wrap:anywhere]">
      <header>
        <h1 className="text-3xl font-bold text-teal-950">{t.title}</h1>
        <p className="mt-3">{t.description}</p>
        <p className="mt-2 font-semibold">{t.openCount}: {queue.openCount} · {t.escalatedCount}: {queue.escalatedCount}</p>
      </header>
      <section className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-6">
        <h2 className="text-xl font-bold">{t.tester}</h2>
        <p className="my-2 text-sm">{t.testerHelp}</p>
        <form className="grid min-w-0 gap-3" method="post" onSubmit={test}>
          <label className="grid min-w-0 gap-1 font-semibold">{t.testText}
            <textarea className={`${input} resize-y font-normal [overflow-wrap:anywhere]`} name="text" rows={3}
              autoComplete="off" spellCheck={false} maxLength={2000} required />
          </label>
          <button className={`${primaryButton} justify-self-start`} disabled={testing}>{t.testSubmit}</button>
        </form>
        {testError && <p className="mt-3 text-red-800" role="alert">{testError}</p>}
        {testResult && <div className="mt-3 flex flex-wrap items-center gap-2" role="status">
          {testResult.length ? <><strong>{t.testBlocked}</strong>{badges(testResult)}</> : <strong>{t.testAllowed}</strong>}
        </div>}
      </section>
      <section className="space-y-3" aria-busy={queueBusy}>
        <h2 className="text-xl font-bold">{t.queue}</h2>
        <div className="flex flex-wrap gap-2" role="group" aria-label={t.statusFilter}>
          {safetyFlagFilters.map((option) => (
            <button key={option} type="button" aria-pressed={filter === option} disabled={queueBusy}
              onClick={() => navigate(option, 0)}
              className="rounded-lg border border-teal-800 px-3 py-2 text-sm font-semibold text-teal-900 aria-pressed:bg-teal-800 aria-pressed:text-white disabled:opacity-60">
              {t.filters[option]}
            </button>
          ))}
        </div>
        {(total > limit || offset > 0) && (
          <nav aria-label={t.pagination} className="flex flex-wrap items-center gap-2">
            <button className={primaryButton} type="button" disabled={queueBusy || offset === 0}
              onClick={() => navigate(filter, Math.max(0, offset - limit))}>{t.previous}</button>
            <span role="status">{t.page} {Math.floor(offset / limit) + 1} / {Math.max(1, Math.ceil(total / limit))}</span>
            <button className={primaryButton} type="button" disabled={queueBusy || !queue.hasMore}
              onClick={() => navigate(filter, offset + limit)}>{t.next}</button>
          </nav>
        )}
        {queueError && <p className="text-red-800" role="alert">{queueError}</p>}
        {flags.length === 0 && <p role="status">{t.empty}</p>}
        <ul className="space-y-3">
          {flags.map((flag) => {
            const avatar = flag.user?.avatarPreset;
            const preset = avatar && Object.hasOwn(avatars, avatar) ? avatar as keyof typeof avatars : null;
            return (
              <li key={flag.id} className="min-w-0 space-y-2 rounded-xl border border-slate-200 bg-white p-4">
                <div className="flex flex-wrap items-center gap-2">
                  {preset && <span aria-label={a.avatars[preset]} role="img">{avatars[preset]}</span>}
                  <strong>{flag.user?.nickname ?? t.anonymous}</strong>
                  <span className="rounded-full bg-slate-100 px-2 py-1 text-xs font-semibold">{t.statuses[flag.status]}</span>
                  {flag.escalated && <span className="rounded-full bg-red-100 px-2 py-1 text-xs font-semibold text-red-900">{t.escalated}</span>}
                </div>
                <p className="text-sm">{t.contexts[flag.context]} · {t.attempts}: {flag.attemptCount} · {t.length}: {flag.contentLength}
                  {" · "}<time dateTime={flag.createdAt}>{date.format(new Date(flag.createdAt))} UTC</time>
                </p>
                <div className="flex flex-wrap gap-2">{badges(flag.categories)}</div>
                {flag.reviewedAt && <p className="text-sm">
                  {t.reviewedAt}: <time dateTime={flag.reviewedAt}>{date.format(new Date(flag.reviewedAt))} UTC</time>
                  {flag.reviewNote && <> · {t.reasons[flag.reviewNote]}</>}
                </p>}
                {flag.status === "OPEN" && (
                  <form className="flex flex-wrap items-end gap-2 pt-2" method="post" onSubmit={(event) => review(event, flag.id)}>
                    <label className="grid min-w-0 gap-1 text-sm">{t.reason}
                      <select name="reason" className={input} disabled={queueBusy}>
                        <option value="">{t.noReason}</option>
                        {safetyReviewReasons.map((reason) => <option key={reason} value={reason}>{t.reasons[reason]}</option>)}
                      </select>
                    </label>
                    <button className={primaryButton} name="status" value="REVIEWED" disabled={queueBusy}>{t.markReviewed}</button>
                    <button className="rounded-xl border border-teal-800 px-4 py-2 font-semibold text-teal-900 disabled:opacity-60"
                      name="status" value="DISMISSED" disabled={queueBusy}>{t.dismiss}</button>
                  </form>
                )}
              </li>
            );
          })}
        </ul>
      </section>
    </section>
  );
}
