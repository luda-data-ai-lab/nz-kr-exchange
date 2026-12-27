"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import type { AdminGroup, AdminInvite } from "../lib/auth/public";
import { authMessage, authRequest } from "./auth-client";
import { useLocale } from "./LocaleProvider";

export function AdminInvites({ invites, groups }: { invites: AdminInvite[]; groups: AdminGroup[] }) {
  const { locale, messages: { auth: t, admin: a } } = useLocale();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [code, setCode] = useState("");
  const date = new Intl.DateTimeFormat(locale, {
    year: "numeric", month: "short", day: "numeric", hour: "numeric", minute: "2-digit",
    timeZone: "UTC", timeZoneName: "short",
  });
  const input = "w-full rounded-lg border border-slate-400 px-3 py-2";
  const button = "rounded-lg bg-teal-800 px-4 py-2 font-semibold text-white disabled:opacity-60";

  async function run(work: () => Promise<unknown>) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await work();
      setNotice(t.saved);
      router.refresh();
    } catch (failure) {
      setError(authMessage(failure, t.errors));
    } finally {
      setBusy(false);
    }
  }

  function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    setCode("");
    return run(async () => {
      const result = await authRequest<{ code: string }>("/api/admin/invites", {
        label: data.get("label"), groupName: data.get("groupName"), maxUses: Number(data.get("maxUses")),
        expiresInDays: Number(data.get("expiresInDays")),
      });
      setCode(result.code);
      form.reset();
    });
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(code);
      setError("");
      setNotice(a.inviteCopied);
    } catch {
      setNotice("");
      setError(a.copyFailed);
    }
  }

  return (
    <>
      <h1 className="text-3xl font-bold text-teal-950">{a.invites}</h1>
      {groups.length > 0 ? (
        <form onSubmit={create} className="mt-4 grid gap-3 rounded-xl border border-slate-200 bg-white p-4 sm:grid-cols-2">
          <label className="grid gap-1">{a.inviteLabel}
            <input className={input} name="label" maxLength={80} required />
          </label>
          <label className="grid min-w-0 grid-cols-1 gap-1">{a.groupName}
            <select className={input + " min-w-0 truncate"} name="groupName" required defaultValue="">
              <option value="" disabled>{a.chooseGroup}</option>
              {groups.map(({ id, name }) => <option key={id} value={name}>{name}</option>)}
            </select>
          </label>
          <label className="grid gap-1">{a.maxUses}
            <input className={input} type="number" name="maxUses" min={1} max={100} defaultValue={1} required />
          </label>
          <label className="grid gap-1">{a.expiresInDays}
            <input className={input} type="number" name="expiresInDays" min={1} max={90} defaultValue={7} required />
          </label>
          <button className={button + " justify-self-start"} disabled={busy}>{a.createInvite}</button>
        </form>
      ) : <p className="mt-4"><Link className="underline" href="/admin/members">{a.createGroupFirst}</Link></p>}
      {error && <p role="alert" className="mt-3 text-red-800">{error}</p>}
      {notice && <p role="status" className="mt-3 text-teal-900">{notice}</p>}
      {code && (
        <div className="my-4 rounded-xl border border-amber-400 bg-amber-50 p-4">
          <p>{a.inviteOnce}</p>
          <code className="block break-all font-bold">{code}</code>
          <div className="mt-2 flex flex-wrap gap-3">
            <button className="text-teal-900 underline" onClick={copy} type="button">{a.copyInvite}</button>
            <button className="text-teal-900 underline" onClick={() => setCode("")} type="button">{a.hideInvite}</button>
          </div>
        </div>
      )}
      <h2 className="mb-3 mt-6 text-xl font-bold">{a.inviteList}</h2>
      {invites.length === 0 && <p>{a.noInvites}</p>}
      <ul className="space-y-3">
        {invites.map(({ id, label, groupName, maxUses, usedCount, expiresAt, revokedAt }) => (
          <li key={id} className="grid grid-cols-1 gap-2 rounded-xl border border-slate-200 bg-white p-4 sm:grid-cols-[minmax(0,1fr)_auto]">
            <div className="min-w-0 [overflow-wrap:anywhere]">
              <p className="font-semibold">{label} · {groupName}</p>
              <p>{a.inviteUses}: {usedCount}/{maxUses} · {a.inviteExpiry}: <time dateTime={expiresAt}>{date.format(new Date(expiresAt))}</time></p>
              {revokedAt && <p>{a.inviteRevoked}: <time dateTime={revokedAt}>{date.format(new Date(revokedAt))}</time></p>}
            </div>
            {!revokedAt && (
              <button type="button" disabled={busy} className="self-center justify-self-start rounded-lg border border-teal-800 px-3 py-2 text-sm font-semibold text-teal-900 disabled:opacity-60"
                onClick={() => run(() => authRequest(`/api/admin/invites/${encodeURIComponent(id)}/revoke`, {}))}>{a.revokeInvite}</button>
            )}
          </li>
        ))}
      </ul>
    </>
  );
}
