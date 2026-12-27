"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { avatars, type AdminAction, type AdminGroup, type AdminOverview, type SafeUser } from "../lib/auth/public";
import { authMessage, authRequest } from "./auth-client";
import { useLocale } from "./LocaleProvider";

export function AdminConsole({ initial, admin, groups }: { initial: AdminOverview; admin: SafeUser; groups: AdminGroup[] }) {
  const { messages: { auth: t, admin: a } } = useLocale();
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
    await run(async () => {
      const result = await authRequest<{ temporaryPassword?: string }>(
        `/api/admin/members/${encodeURIComponent(id)}/${action}`, { guardianConsentConfirmed });
      setTemporary(result.temporaryPassword ?? "");
      if (id === admin.id && action === "revoke-sessions") router.replace("/login");
    });
  }

  async function run(work: () => Promise<unknown>) {
    setBusy(true);
    setError("");
    setNotice("");
    setTemporary("");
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

  async function createGroup(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    await run(async () => {
      await authRequest("/api/admin/groups", { name: data.get("name"), description: data.get("description") });
      form.reset();
    });
  }

  function changeMembership(groupId: string, userId: string, action: "add" | "remove") {
    return run(() => authRequest(`/api/admin/groups/${encodeURIComponent(groupId)}/members`, { userId, action }));
  }

  const actions: Record<AdminAction, string> = {
    approve: t.approve, reject: t.reject, suspend: t.suspend,
    "temp-password": t.tempPassword, "revoke-sessions": t.revokeSessions,
  };
  return (
    <>
      <h1 className="text-3xl font-bold text-teal-950">{a.members}</h1>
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
      <section className="mt-6 rounded-xl border border-slate-200 bg-white p-4">
        <h2 className="mb-3 text-xl font-bold">{a.groups}</h2>
        {groups.length ? (
          <ul className="mb-3 space-y-1">
            {groups.map(({ id, name, description }) => (
              <li key={id} className="[overflow-wrap:anywhere]"><strong>{name}</strong>{description && <> — {description}</>}</li>
            ))}
          </ul>
        ) : <p className="mb-3">{a.noGroups}</p>}
        <form onSubmit={createGroup} className="grid gap-3 sm:grid-cols-2">
          <label className="grid gap-1">{a.groupName}
            <input className="w-full rounded-lg border border-slate-400 px-3 py-2" name="name" required maxLength={80} />
          </label>
          <label className="grid gap-1">{a.groupDescription}
            <input className="w-full rounded-lg border border-slate-400 px-3 py-2" name="description" maxLength={300} />
          </label>
          <button type="submit" disabled={busy} className="justify-self-start rounded-lg bg-teal-800 px-4 py-2 font-semibold text-white disabled:opacity-60">
            {a.createGroup}
          </button>
        </form>
      </section>
      <h2 className="my-4 text-xl font-bold">{t.members}</h2>
      {!initial.members.length && <p>{t.noMembers}</p>}
      <ul className="space-y-3">
        {initial.members.map((member) => (
          <li key={member.id} className="rounded-xl border border-slate-200 bg-white p-4">
            <p className="break-words font-semibold"><span aria-hidden="true">{avatars[member.avatarPreset as keyof typeof avatars]}</span>{" "}{member.nickname} · {t.statuses[member.status]}</p>
            {member.status === "PENDING" && member.invitedGroupName && (
              <p className="mt-1 text-sm [overflow-wrap:anywhere]">{a.invitedGroup}: {member.invitedGroupName}</p>
            )}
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
            {member.status === "APPROVED" && (
              <div className="mt-3 border-t border-slate-200 pt-3 text-sm">
                <p className="font-semibold">{a.groups}</p>
                {member.groups.length ? (
                  <ul className="mt-2 flex flex-wrap gap-2">
                    {member.groups.map(({ id, name }) => (
                      <li className="flex max-w-full items-center gap-2 rounded-lg bg-teal-50 px-3 py-1" key={id}>
                        <span className="min-w-0 [overflow-wrap:anywhere]">{name}</span>
                        <button type="button" aria-label={`${a.removeFromGroup}: ${name}`} disabled={busy}
                          onClick={() => changeMembership(id, member.id, "remove")} className="text-teal-900 underline disabled:opacity-60">
                          {a.remove}
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : <p className="mt-2">{a.noAssignments}</p>}
                {groups.some((group) => !member.groups.some(({ id }) => id === group.id)) && (
                  <form className="mt-3 flex flex-wrap items-end gap-2" onSubmit={(event) => {
                    event.preventDefault();
                    const groupId = new FormData(event.currentTarget).get("groupId");
                    if (typeof groupId === "string" && groupId) void changeMembership(groupId, member.id, "add");
                  }}>
                    <label className="grid w-full min-w-0 gap-1 sm:w-56">{a.chooseGroup}
                      <select name="groupId" className="w-full min-w-0 truncate rounded-lg border border-slate-400 px-3 py-2" required defaultValue="">
                        <option value="" disabled>{a.chooseGroup}</option>
                        {groups.filter((group) => !member.groups.some(({ id }) => id === group.id)).map(({ id, name }) => (
                          <option value={id} key={id}>{name}</option>
                        ))}
                      </select>
                    </label>
                    <button className="rounded-lg border border-teal-800 px-3 py-2 font-semibold text-teal-900 disabled:opacity-60" disabled={busy}>
                      {a.addToGroup}
                    </button>
                  </form>
                )}
              </div>
            )}
          </li>
        ))}
      </ul>
    </>
  );
}
