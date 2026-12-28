"use client";

import { useEffect, useState, type ChangeEvent, type FormEvent, type ReactNode } from "react";
import { avatars } from "../lib/auth/public";
import type { ExchangeAuthor, ExchangeGroup, ExchangePage } from "../lib/exchange";
import { formatZonedTime, timeZones } from "../lib/profile";
import { authMessage, authRequest } from "./auth-client";
import { useLocale } from "./LocaleProvider";
import { ZonedClocks } from "./ZonedClocks";

export const exchangeCard = "min-w-0 space-y-3 rounded-2xl border border-slate-200 bg-white p-4";
export const exchangeButton = "rounded-lg border border-teal-800 px-3 py-2 font-semibold text-teal-900 hover:bg-teal-50 disabled:opacity-50";
const field = "mt-1 block w-full min-w-0 rounded-lg border border-slate-400 bg-white p-2";

type Selection = { groupId?: string; groupOffset: number; offset: number; detailId?: string; detailOffset: number; paging?: boolean | "refresh" };
type GroupView = { groups: ExchangePage<ExchangeGroup>; groupId: string | null };

export function useExchange<T extends GroupView>(endpoint: string, detailKey: string) {
  const [selection, setSelection] = useState<Selection>({ groupOffset: 0, offset: 0, detailOffset: 0 });
  const [result, setResult] = useState<{ selection: Selection; view?: T; error?: unknown }>();
  useEffect(() => {
    const controller = new AbortController();
    const { groupId, groupOffset, offset, detailId, detailOffset } = selection;
    const params = new URLSearchParams({ groupOffset: String(groupOffset), offset: String(offset),
      detailOffset: String(detailOffset) });
    if (groupId) params.set("groupId", groupId);
    if (detailId) params.set(detailKey, detailId);
    async function load() {
      try {
        const response = await fetch(`${endpoint}?${params}`, { cache: "no-store", signal: controller.signal });
        const value = await response.json();
        if (selection.paging === "refresh" && detailId && value.error === "FORBIDDEN") {
          if (!controller.signal.aborted) setSelection({ ...selection, detailId: undefined, detailOffset: 0 });
          return;
        }
        if (!response.ok) throw new Error(value.error ?? "INTERNAL_ERROR");
        if (!controller.signal.aborted) setResult({ selection, view: value });
      } catch (error) {
        if (!controller.signal.aborted) setResult({ selection, error });
      }
    }
    void load();
    return () => controller.abort();
  }, [selection, endpoint, detailKey]);

  const busy = result?.selection !== selection;
  const keepView = selection.paging === "refresh" || (selection.paging &&
    result?.view?.groupId === selection.groupId && result?.selection.detailId === selection.detailId);
  const view = !busy || keepView ? result?.view : undefined;
  const groupId = view?.groupId ?? selection.groupId;
  return {
    view, error: !busy ? result?.error : undefined, busy,
    retry: () => setSelection({ ...selection }),
    refresh: (closeDetail?: boolean) => setSelection({ ...selection, groupId, paging: "refresh",
      ...(closeDetail && { detailId: undefined, detailOffset: 0 }) }),
    selectGroup: (id: string) => setSelection({ groupId: id, groupOffset: selection.groupOffset, offset: 0, detailOffset: 0 }),
    groupPage: (groupOffset: number) => setSelection({ groupOffset, offset: 0, detailOffset: 0 }),
    page: (offset: number) => setSelection({ ...selection, groupId, offset, paging: true }),
    detail: (detailId?: string, detailOffset?: number) => setSelection({
      ...selection, groupId, detailId, detailOffset: detailOffset ?? 0, paging: detailOffset !== undefined,
    }),
    saved: (detailId: string) => setSelection((current) => current === selection
      ? { ...current, groupId, offset: 0, detailId, detailOffset: 0, paging: false } : current),
  };
}

export function ExchangeLayout({ title, description, state, children, footer }: {
  title: string; description: string; state: ReturnType<typeof useExchange<GroupView>>; children: ReactNode; footer?: ReactNode;
}) {
  const { messages: { exchange: t, auth: a } } = useLocale();
  const { view, error, busy } = state;
  return <main className="mx-auto w-full max-w-5xl flex-1 space-y-5 px-5 py-8 [overflow-wrap:anywhere] sm:px-8">
    <header><h1 className="text-3xl font-bold text-teal-950">{title}</h1><p className="mt-2">{description}</p></header>
    <ZonedClocks />
    <p className="text-sm text-slate-700">{t.safety}</p>
    {busy && <p role="status">{t.loading}</p>}
    {error != null && <div className="space-y-2">
      <p role="alert" className="text-red-800">{authMessage(error, a.errors)}</p>
      <button type="button" className={exchangeButton} onClick={state.retry}>{t.retry}</button>
    </div>}
    {view && <fieldset className="min-w-0 space-y-5" disabled={busy}>
      <div className={exchangeCard}>
        {view.groups.items.length > 0 && <label className="block font-semibold">{t.group}
          <select className={field} value={view.groupId ?? ""} onChange={(event) => state.selectGroup(event.currentTarget.value)}>
            {view.groups.items.map((group) => <option key={group.id} value={group.id}>{group.name}</option>)}
          </select>
        </label>}
        <ExchangePagination page={view.groups} change={state.groupPage} label={t.group} />
      </div>
      {view.groupId ? children : <p role="status">{t.noGroup}</p>}
      {footer}
    </fieldset>}
  </main>;
}

export function ExchangePagination({ page, change, label }: {
  page: ExchangePage<unknown>; change: (offset: number) => void; label: string;
}) {
  const { messages: { exchange: t } } = useLocale();
  if (page.offset === 0 && !page.hasMore) return null;
  return <nav aria-label={label} className="flex flex-wrap gap-2">
    <button type="button" className={exchangeButton} disabled={!page.offset}
      onClick={() => change(Math.max(0, page.offset - page.limit))}>{t.previous}</button>
    <button type="button" className={exchangeButton} disabled={!page.hasMore}
      onClick={() => change(page.offset + page.limit)}>{t.next}</button>
  </nav>;
}

export function ExchangeByline({ author, timestamp }: { author: ExchangeAuthor; timestamp: string }) {
  const { locale, messages: { profile: t } } = useLocale();
  return <div className="space-y-1 text-sm text-slate-700">
    <p><span aria-hidden="true">{avatars[author.avatarPreset as keyof typeof avatars]}</span>{" "}{author.nickname}</p>
    <p className="flex flex-wrap gap-x-3 gap-y-1">
      {timeZones.map((zone) => <span key={zone}>{t.timeZones[zone]}{" "}
        <time dateTime={timestamp}>{formatZonedTime(new Date(timestamp), zone, locale)}</time></span>)}
    </p>
  </div>;
}

export function ExchangeField({ name, label, maxLength, multiline = false, required = true, value, change }: {
  name: string; label: string; maxLength: number; multiline?: boolean; required?: boolean; value?: string; change?: (value: string) => void;
}) {
  const props = { name, maxLength, required, className: field, value,
    onChange: change && ((event: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => change(event.currentTarget.value)) };
  return <label className="block font-semibold">{label}
    {multiline ? <textarea {...props} rows={3} /> : <input {...props} type="text" />}
  </label>;
}

export function ExchangeSelect({ name, label, options, value, change }: {
  name: string; label: string; options: { value: string; label: string }[];
  value?: string; change?: (value: string) => void;
}) {
  return <label className="block font-semibold">{label}
    <select className={field} name={name} value={value} onChange={change && ((event) => change(event.currentTarget.value))}>
      {options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
    </select>
  </label>;
}

export function ExchangeForm<T>({ endpoint, fields, submit, saved, children, request, submitDisabled }: {
  endpoint: string; fields: Record<string, unknown>; submit: string; saved: (value: T) => void; children: ReactNode;
  request?: (form: FormData) => Promise<T>; submitDisabled?: boolean;
}) {
  const { messages: { exchange: t, auth: a } } = useLocale();
  const [error, setError] = useState<unknown>();
  const [busy, setBusy] = useState(false);
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || submitDisabled) return;
    const form = event.currentTarget;
    setBusy(true);
    setError(undefined);
    try {
      const data = new FormData(form);
      const value = request ? await request(data) : await authRequest<T>(endpoint, { ...Object.fromEntries(data), ...fields });
      form.reset();
      saved(value);
    } catch (cause) {
      setError(cause);
    } finally {
      setBusy(false);
    }
  }
  return <form className={exchangeCard} onSubmit={save}>
    <fieldset className="min-w-0 space-y-3" disabled={busy}>
      {children}
      <button className={exchangeButton} type="submit" disabled={submitDisabled}>{busy ? t.saving : submit}</button>
    </fieldset>
    {error != null && <p role="alert" className="text-red-800">{authMessage(error, a.errors)}</p>}
  </form>;
}
