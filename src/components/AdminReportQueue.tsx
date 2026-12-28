"use client";

import { useState, type FormEvent } from "react";
import { avatars } from "../lib/auth/public";
import { reportFilters, type ReportEntry, type ReportFilter, type ReportPage } from "../lib/reports";
import { safetyReviewReasons } from "../lib/safety-filter";
import { formatUtcMinute } from "../lib/time";
import { authMessage, authRequest } from "./auth-client";
import { primaryButton } from "./AuthForm";
import { useLocale } from "./LocaleProvider";

const secondary = "rounded-xl border border-teal-800 px-4 py-2 font-semibold text-teal-900 disabled:opacity-60";

export function AdminReportQueue({ initial }: { initial: ReportPage }) {
  const { messages: { reports: t, safety: s, auth: a, voice: v } } = useLocale();
  const [queue, setQueue] = useState(initial);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState("");
  const { reports, filter, offset, limit, total } = queue;

  async function fetchQueue(nextFilter: ReportFilter, nextOffset: number): Promise<ReportPage> {
    const params = new URLSearchParams({ filter: nextFilter, offset: String(nextOffset), limit: String(limit) });
    const response = await fetch(`/api/admin/safety/reports?${params}`, { cache: "no-store" });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error);
    return result;
  }

  async function run(work: () => Promise<void>) {
    setError("");
    setNotice("");
    setConfirming("");
    setBusy(true);
    try {
      await work();
    } catch (cause) {
      setError(authMessage(cause, a.errors));
    } finally {
      setBusy(false);
    }
  }

  async function refresh() {
    const updated = await fetchQueue(filter, offset);
    const lastOffset = Math.max(0, Math.ceil(updated.total / limit) - 1) * limit;
    setQueue(offset > lastOffset ? await fetchQueue(filter, lastOffset) : updated);
  }

  function review(event: FormEvent<HTMLFormElement>, id: string) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget, (event.nativeEvent as SubmitEvent).submitter);
    void run(async () => {
      await authRequest(`/api/admin/safety/reports/${encodeURIComponent(id)}`, {
        status: fields.get("status"), reason: fields.get("reason") || undefined,
      });
      await refresh();
    });
  }

  function suspend(userId: string) {
    void run(async () => {
      await authRequest(`/api/admin/members/${encodeURIComponent(userId)}/suspend`, {});
      setNotice(t.suspended);
      await refresh();
    });
  }

  function evidence({ content }: ReportEntry["evidence"]) {
    const fields = [["parentTitle", content.parentTitle], ["title", content.title], ["body", content.body],
      ["originalExcerpt", content.originalExcerpt], ["suggestedText", content.suggestedText]] as const;
    return <dl className="space-y-1 rounded-lg bg-slate-50 p-3 text-sm">
      {fields.map(([name, value]) => value !== undefined && <div key={name}>
        <dt className="font-semibold">{t.fields[name]}</dt>
        <dd className="whitespace-pre-wrap">{value}</dd>
      </div>)}
      <div>
        <dt className="font-semibold">{t.postedAt}</dt>
        <dd><time dateTime={content.createdAt}>{formatUtcMinute(content.createdAt)}</time></dd>
      </div>
    </dl>;
  }

  return (
    <section className="min-w-0 space-y-3 [overflow-wrap:anywhere]" aria-busy={busy}>
      <h2 className="text-2xl font-bold text-teal-950">{t.queue}</h2>
      <p>{t.queueHelp}</p>
      <p className="font-semibold">{t.openCount}: {queue.openCount}</p>
      <div className="flex flex-wrap gap-2" role="group" aria-label={t.statusFilter}>
        {reportFilters.map((option) => (
          <button key={option} type="button" aria-pressed={filter === option} disabled={busy}
            onClick={() => run(async () => setQueue(await fetchQueue(option, 0)))}
            className="rounded-lg border border-teal-800 px-3 py-2 text-sm font-semibold text-teal-900 aria-pressed:bg-teal-800 aria-pressed:text-white disabled:opacity-60">
            {s.filters[option]}
          </button>
        ))}
      </div>
      {(total > limit || offset > 0) && (
        <nav aria-label={t.pagination} className="flex flex-wrap items-center gap-2">
          <button className={primaryButton} type="button" disabled={busy || offset === 0}
            onClick={() => run(async () => setQueue(await fetchQueue(filter, Math.max(0, offset - limit))))}>{s.previous}</button>
          <span role="status">{s.page} {Math.floor(offset / limit) + 1} / {Math.max(1, Math.ceil(total / limit))}</span>
          <button className={primaryButton} type="button" disabled={busy || !queue.hasMore}
            onClick={() => run(async () => setQueue(await fetchQueue(filter, offset + limit)))}>{s.next}</button>
        </nav>
      )}
      {error && <p className="text-red-800" role="alert">{error}</p>}
      {notice && <p className="text-teal-900" role="status">{notice}</p>}
      {reports.length === 0 && <p role="status">{t.empty}</p>}
      <ul className="space-y-3">
        {reports.map((report) => {
          const { author, reporter } = report.evidence;
          const member = report.member;
          return (
            <li key={report.id} className="min-w-0 space-y-2 rounded-xl border border-slate-200 bg-white p-4">
              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded-full bg-amber-100 px-2 py-1 text-xs font-semibold text-amber-950">{t.kinds[report.kind]}</span>
                <span className="rounded-full bg-slate-100 px-2 py-1 text-xs font-semibold">{s.statuses[report.status]}</span>
                <strong>{t.targets[report.targetType]}{report.reason && <> · {t.reasons[report.reason]}</>}</strong>
              </div>
              <p className="text-sm">
                {t.reportedMember}: <span aria-hidden="true">{avatars[author.avatarPreset as keyof typeof avatars]}</span>{" "}
                <strong>{author.nickname}</strong>{member && <> ({a.statuses[member.status as keyof typeof a.statuses]})</>}
                {" · "}{t.reporter}: {reporter.nickname}
                {" · "}<time dateTime={report.createdAt}>{formatUtcMinute(report.createdAt)}</time>
              </p>
              {evidence(report.evidence)}
              {report.evidence.content.voiceClip && <div className="space-y-1">
                <p className="text-sm font-semibold">{v.clip} · {report.evidence.content.voiceClip.durationSec}{v.seconds}
                  {" · "}{Math.ceil(report.evidence.content.voiceClip.byteSize / 1024)} KiB</p>
                <audio aria-label={v.clip} className="w-full max-w-sm" controls controlsList="nodownload" preload="none"
                  src={`/api/admin/safety/reports/${encodeURIComponent(report.id)}/voice`} />
              </div>}
              {report.reviewedAt && <p className="text-sm">
                {s.reviewedAt}: <time dateTime={report.reviewedAt}>{formatUtcMinute(report.reviewedAt)}</time>
                {report.reviewNote && <> · {s.reasons[report.reviewNote]}</>}
              </p>}
              {member?.role === "MEMBER" && member.status === "APPROVED" && (confirming === report.id
                ? <div className="flex flex-wrap items-center gap-2">
                  <p className="w-full text-sm text-red-900">{t.suspendHelp}</p>
                  <button type="button" className={primaryButton} disabled={busy} onClick={() => suspend(member.id)}>{t.confirmSuspend}</button>
                  <button type="button" className={secondary} onClick={() => setConfirming("")}>{t.cancel}</button>
                </div>
                : <button type="button" className={secondary} disabled={busy}
                  onClick={() => setConfirming(report.id)}>{a.suspend}</button>)}
              {report.status === "OPEN" && (
                <form className="flex flex-wrap items-end gap-2 pt-2" method="post" onSubmit={(event) => review(event, report.id)}>
                  <label className="grid min-w-0 gap-1 text-sm">{s.reason}
                    <select name="reason" className="w-full min-w-0 rounded-lg border border-slate-400 bg-white px-3 py-2" disabled={busy}>
                      <option value="">{s.noReason}</option>
                      {safetyReviewReasons.map((reason) => <option key={reason} value={reason}>{s.reasons[reason]}</option>)}
                    </select>
                  </label>
                  <button className={primaryButton} name="status" value="REVIEWED" disabled={busy}>{s.markReviewed}</button>
                  <button className={secondary} name="status" value="DISMISSED" disabled={busy}>{s.dismiss}</button>
                </form>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
