"use client";

import { useEffect, useState, type FormEvent } from "react";
import { avatars } from "../lib/auth/public";
import { reportReasons, reportScopes, type BlockList, type ContentReference } from "../lib/reports";
import { authMessage, authRequest } from "./auth-client";
import { exchangeButton, exchangeCard, ExchangePagination, ExchangeSelect } from "./ExchangeControls";
import { useLocale } from "./LocaleProvider";

export function SafetyActions({ targetType, targetId, author, blocked }:
  ContentReference & { author: string; blocked: () => void }) {
  const { messages: { reports: t, auth: a } } = useLocale();
  const [panel, setPanel] = useState<"report" | "block">();
  const [reported, setReported] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>();

  async function send(url: string, body: Record<string, unknown>, done: () => void) {
    setBusy(true);
    setError(undefined);
    try {
      await authRequest(url, body);
      setPanel(undefined);
      done();
    } catch (cause) {
      setError(cause);
    } finally {
      setBusy(false);
    }
  }

  function report(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = Object.fromEntries(new FormData(event.currentTarget));
    void send("/api/reports", { ...fields, targetType, targetId }, () => setReported(true));
  }

  function toggle(next: "report" | "block") {
    setError(undefined);
    setReported(false);
    setPanel((current) => current === next ? undefined : next);
  }

  return <div className="space-y-2 text-sm">
    <div className="flex flex-wrap gap-2">
      {(["report", "block"] as const).map((action) => <button key={action} type="button" aria-expanded={panel === action}
        className="rounded-lg border border-slate-400 px-2 py-1 font-semibold text-slate-700 hover:bg-slate-100"
        aria-label={`${t[action]}: ${author}`} onClick={() => toggle(action)}>{t[action]}</button>)}
    </div>
    {panel === "report" && <form className="space-y-2 rounded-lg border border-slate-300 p-3" onSubmit={report}>
      <fieldset className="min-w-0 space-y-2" disabled={busy}>
        <ExchangeSelect name="scope" label={t.scope}
          options={reportScopes.map((value) => ({ value, label: t.scopes[value] }))} />
        <ExchangeSelect name="reason" label={t.reason}
          options={reportReasons.map((value) => ({ value, label: t.reasons[value] }))} />
        <button type="submit" className={exchangeButton}>{t.submit}</button>
      </fieldset>
    </form>}
    {panel === "block" && <div className="space-y-2 rounded-lg border border-slate-300 p-3">
      <p>{t.blockHelp}</p>
      <button type="button" className={exchangeButton} disabled={busy}
        onClick={() => send("/api/blocks", { targetType, targetId }, blocked)}>{t.confirmBlock}</button>
    </div>}
    {reported && <p role="status" className="text-teal-900">{t.reported}</p>}
    {error != null && <p role="alert" className="text-red-800">{authMessage(error, a.errors)}</p>}
  </div>;
}

export function BlockedMembers({ changed, version }: { changed: () => void; version: unknown }) {
  const { messages: { reports: t, exchange: e, auth: a } } = useLocale();
  const [request, setRequest] = useState<{ offset: number }>();
  const [list, setList] = useState<BlockList>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>();

  useEffect(() => {
    if (!request) return;
    const controller = new AbortController();
    async function load(offset: number) {
      try {
        const response = await fetch(`/api/blocks?offset=${offset}`, { cache: "no-store", signal: controller.signal });
        const value = await response.json();
        if (!response.ok) throw new Error(value.error ?? "INTERNAL_ERROR");
        if (controller.signal.aborted) return;
        if (!value.items.length && offset) setRequest({ offset: Math.max(0, offset - value.limit) });
        else setList(value);
        setError(undefined);
      } catch (cause) {
        if (!controller.signal.aborted) setError(cause);
      }
    }
    void load(request.offset);
    return () => controller.abort();
  }, [request, version]);

  async function unblock(id: string) {
    setBusy(true);
    setError(undefined);
    try {
      await authRequest(`/api/blocks/${encodeURIComponent(id)}/remove`, {});
      setRequest({ offset: list?.offset ?? 0 });
      changed();
    } catch (cause) {
      setError(cause);
    } finally {
      setBusy(false);
    }
  }

  return <details className={exchangeCard}
    onToggle={(event) => setRequest(event.currentTarget.open ? { offset: 0 } : undefined)}>
    <summary className="cursor-pointer font-semibold">{t.blockedMembers}</summary>
    {list && !list.items.length && <p>{t.noBlocks}</p>}
    <ul className="space-y-2">
      {list?.items.map(({ id, member }) => <li key={id} className="flex flex-wrap items-center gap-3">
        <span className="min-w-0"><span aria-hidden="true">{avatars[member.avatarPreset as keyof typeof avatars]}</span>{" "}
          {member.nickname}</span>
        <button type="button" className={exchangeButton} disabled={busy} onClick={() => unblock(id)}>{t.unblock}</button>
      </li>)}
    </ul>
    {list && <ExchangePagination page={list} change={(offset) => setRequest({ offset })} label={t.blockedMembers} />}
    {error != null && <p role="alert" className="text-red-800">{authMessage(error, a.errors)}</p>}
    <p className="sr-only" role="status">{request && !list && error == null ? e.loading : ""}</p>
  </details>;
}
