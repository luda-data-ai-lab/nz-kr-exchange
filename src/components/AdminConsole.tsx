"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { avatars, type AdminAction, type AdminOverview, type SafeUser } from "../lib/auth/public";
import { authMessage, authRequest } from "./auth-client";
import { useLocale } from "./LocaleProvider";

export function AdminConsole({ initial, admin }: { initial: AdminOverview; admin: SafeUser }) {
  const { locale, messages: { auth: t } } = useLocale();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [temporary, setTemporary] = useState("");
  const [notice, setNotice] = useState("");

  async function apply(event: FormEvent<HTMLFormElement>, id: string) {
    event.preventDefault();
    const button = (event.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null;
    const action = button?.value as AdminAction | undefined;
    if (!action) return;
    const guardianConsentConfirmed = new FormData(event.currentTarget).has("consent");
    setBusy(true);
    setError("");
    setNotice("");
    setTemporary("");
    try {
      const result = await authRequest<{ temporaryPassword?: string }>(
        `/api/admin/members/${encodeURIComponent(id)}/${action}`, { guardianConsentConfirmed });
      setTemporary(result.temporaryPassword ?? "");
      setNotice(t.saved);
      if (id === admin.id && action === "revoke-sessions") router.replace("/login");
      router.refresh();
    } catch (failure) {
      setError(authMessage(failure, t.errors));
    } finally {
      setBusy(false);
    }
  }

  const actions: Record<AdminAction, string> = {
    approve: t.approve, reject: t.reject, suspend: t.suspend,
    "temp-password": t.tempPassword, "revoke-sessions": t.revokeSessions,
  };
  const auditNames: Record<string, string> = {
    APPROVE: t.approve, REJECT: t.reject, SUSPEND: t.suspend, TEMP_PASSWORD: t.tempPassword,
    REVOKE_SESSIONS: t.revokeSessions, MFA_VERIFIED: t.mfa, PASSWORD_CHANGED: t.changePassword,
  };
  const date = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" });
  const memberNames = new Map([admin, ...initial.members].map(({ id, nickname }) => [id, nickname]));

  return (
    <main className="mx-auto w-full max-w-5xl flex-1 px-5 py-8 sm:px-8">
      <h1 className="text-3xl font-bold text-teal-950">{t.admin}</h1>
      <form onSubmit={(event) => apply(event, admin.id)} className="mt-3">
        <button className="rounded-lg border border-teal-800 px-3 py-2 text-sm font-semibold text-teal-900 hover:bg-teal-50 disabled:opacity-60"
          type="submit" value="revoke-sessions" disabled={busy}>{t.revokeOwnSessions}</button>
      </form>
      {error && <p role="alert" className="my-3 text-red-800">{error}</p>}
      {notice && <p role="status" className="my-3 text-teal-900">{notice}</p>}
      {temporary && (
        <div className="my-4 rounded-xl border border-amber-400 bg-amber-50 p-4">
          <p>{t.tempPasswordHelp}</p>
          <code className="break-all font-bold" data-testid="temporary-password">{temporary}</code>
          <button className="ml-2 text-teal-900 underline" type="button" onClick={() => setTemporary("")}>{t.dismiss}</button>
        </div>
      )}
      <h2 className="my-4 text-xl font-bold">{t.members}</h2>
      {!initial.members.length && <p>{t.noMembers}</p>}
      <ul className="grid gap-3">
        {initial.members.map((member) => (
          <li key={member.id} className="rounded-xl border border-slate-200 bg-white p-4">
            <p className="break-words font-semibold"><span aria-hidden="true">{avatars[member.avatarPreset as keyof typeof avatars]}</span>{" "}{member.nickname} · {t.statuses[member.status]}</p>
            <form onSubmit={(event) => apply(event, member.id)} className="mt-2 flex flex-wrap items-center gap-2">
              {member.status === "PENDING" && (
                <label className="flex w-full items-start gap-2 text-sm">
                  <input type="checkbox" name="consent" className="mt-0.5" /> {t.guardianConsent}
                </label>
              )}
              {(member.status === "PENDING" ? ["approve", "reject"] as const :
                member.status === "APPROVED" ? ["suspend", "temp-password", "revoke-sessions"] as const : []).map((action) => (
                <button className="rounded-lg border border-teal-800 px-3 py-2 text-sm font-semibold text-teal-900 hover:bg-teal-50 disabled:opacity-60"
                  type="submit" value={action} disabled={busy} key={action}>{actions[action]}</button>
              ))}
            </form>
          </li>
        ))}
      </ul>
      <h2 className="mb-4 mt-8 text-xl font-bold">{t.audit}</h2>
      {!initial.audit.length && <p>{t.noAudit}</p>}
      <ul className="space-y-2 text-sm">
        {initial.audit.map((record) => (
          <li key={record.id} className="break-words rounded-lg border border-slate-200 bg-white p-3">
            <time dateTime={record.createdAt}>{date.format(new Date(record.createdAt))}</time>
            {" · "}{auditNames[record.action] ?? record.action}
            {" · "}{memberNames.get(record.actorId) ?? record.actorId} →{" "}
            {memberNames.get(record.targetUserId) ?? record.targetUserId}
          </li>
        ))}
      </ul>
    </main>
  );
}
