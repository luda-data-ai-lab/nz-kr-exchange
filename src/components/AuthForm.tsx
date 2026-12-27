"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { avatars, type SafeUser } from "../lib/auth/public";
import { authMessage, authRequest } from "./auth-client";
import { useLocale } from "./LocaleProvider";

export const primaryButton = "rounded-xl bg-teal-800 px-4 py-2 font-semibold text-white hover:bg-teal-900 disabled:opacity-60";
const inputClass = "w-full rounded-lg border border-slate-400 bg-white px-3 py-2";

type Demo = { password: string; invite: string; authenticatorKey: string };

export function AuthForm({ mode, demo }: { mode: "login" | "signup" | "pending" | "change-password"; demo?: Demo }) {
  const { messages } = useLocale();
  const router = useRouter();
  const [mfa, setMfa] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const t = messages.auth;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    const body = Object.fromEntries(new FormData(event.currentTarget));
    try {
      if (mode === "signup") {
        await authRequest("/api/auth/signup", body);
        router.push("/pending");
      } else {
        const result = await authRequest<{ user?: SafeUser; mfaRequired?: boolean }>(
          mfa ? "/api/auth/mfa/verify" : `/api/auth/${mode}`, body);
        if (result.mfaRequired) {
          setMfa(true);
          return;
        }
        const user = result.user;
        router.replace(user?.mustChangePassword ? "/change-password" : user?.role === "ADMIN" ? "/admin" : "/");
        router.refresh();
      }
    } catch (failure) {
      if (failure instanceof Error && failure.message === "ACCOUNT_PENDING" && mode === "login") {
        router.push("/pending");
      } else {
        setError(authMessage(failure, t.errors));
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="mx-auto w-full max-w-lg flex-1 px-5 py-8 sm:py-12">
      <section className="rounded-3xl border border-slate-200 bg-white p-6 sm:p-8">
        <h1 className="text-2xl font-bold text-teal-950">
          {mfa ? t.mfa : mode === "signup" ? t.signup : mode === "pending" ? t.pending : mode === "change-password" ? t.changePassword : t.login}
        </h1>
        {mode === "pending" ? (
          <>
            <p className="my-4 text-slate-700">{t.pendingHelp}</p>
            <Link className="font-semibold text-teal-800 underline" href="/login">{t.login}</Link>
          </>
        ) : (
          <form key={mfa ? "mfa" : mode} method="post" className="mt-4 grid gap-4" onSubmit={submit}>
            {mfa ? (
              <label className="grid gap-1">{t.code}
                <input className={inputClass} name="code" autoComplete="one-time-code" inputMode="numeric" pattern="[0-9]{6}" maxLength={6} required />
              </label>
            ) : (
              <>
                {mode === "signup" && (
                  <label className="grid gap-1">{t.invite}
                    <input className={inputClass} name="inviteCode" autoComplete="off" maxLength={256} required />
                  </label>
                )}
                {mode === "change-password" ? (
                  <label className="grid gap-1">{t.currentPassword}
                    <input className={inputClass} name="currentPassword" type="password" autoComplete="current-password" maxLength={72} required />
                  </label>
                ) : (
                  <label className="grid gap-1">{t.nickname}
                    <input className={inputClass} name="nickname" autoComplete="username" autoCapitalize="none" spellCheck={false} maxLength={24} required />
                    {mode === "signup" && <span className="text-sm text-slate-600">{t.nicknameHelp}</span>}
                  </label>
                )}
                {mode === "signup" && (
                  <label className="grid gap-1">{t.avatar}
                    <select className={inputClass} name="avatarPreset">
                      {Object.entries(avatars).map(([key, icon]) => (
                        <option key={key} value={key}>{icon} {t.avatars[key as keyof typeof avatars]}</option>
                      ))}
                    </select>
                  </label>
                )}
                <label className="grid gap-1">{mode === "change-password" ? t.newPassword : t.password}
                  <input className={inputClass} name="password" type="password"
                    autoComplete={mode === "login" ? "current-password" : "new-password"}
                    minLength={mode === "login" ? undefined : 12} maxLength={72} required />
                  {mode !== "login" && <span className="text-sm text-slate-600">{t.passwordHelp}</span>}
                </label>
              </>
            )}
            {error && <p role="alert" className="text-sm text-red-800">{error}</p>}
            <button className={primaryButton} type="submit" disabled={busy}>
              {mfa ? t.verify : mode === "signup" ? t.signup : mode === "change-password" ? t.changePassword : t.login}
            </button>
            {mfa && <button className="text-teal-800 underline" type="button" onClick={() => { setError(""); setMfa(false); }}>{t.backToLogin}</button>}
          </form>
        )}
        {demo && (
          <details className="mt-6 rounded-xl bg-slate-100 p-4 text-sm">
            <summary className="cursor-pointer font-semibold">{t.demo}</summary>
            <p className="mt-2 break-words">admin_james · kiwi_mia · kiwi_liam · seoul_jina · seoul_minho · pending_hana</p>
            <p>{t.password}: <code>{demo.password}</code></p>
            <p>{t.invite}: <code>{demo.invite}</code></p>
            <p className="mt-2">{t.demoTotp} <code className="break-all">{demo.authenticatorKey}</code></p>
          </details>
        )}
      </section>
    </main>
  );
}
