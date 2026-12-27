"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import type { AdminSettings, AdminSettingsSnapshot } from "../lib/auth/public";
import { authMessage, authRequest } from "./auth-client";
import { useLocale } from "./LocaleProvider";

const localizedFields = [
  ["serviceNameKo", "serviceNameEn", "serviceName"],
  ["announcementKo", "announcementEn", "announcement"],
  ["safetyNoticeKo", "safetyNoticeEn", "safetyNotice"],
] as const;

export function AdminSettingsForm({ initial }: { initial: AdminSettingsSnapshot }) {
  const { messages: { auth: t, admin: a } } = useLocale();
  const router = useRouter();
  const [settings, setSettings] = useState(initial);
  const [keywords, setKeywords] = useState(initial.blockedKeywords.join("\n"));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const input = "w-full rounded-lg border border-slate-400 px-3 py-2";

  function update<K extends keyof AdminSettings>(key: K, value: AdminSettings[K]) {
    setSettings((previous) => ({ ...previous, [key]: value }));
    setSaved(false);
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setSaved(false);
    setError("");
    try {
      const { updatedAt, ...values } = settings;
      const result = await authRequest<AdminSettingsSnapshot>("/api/admin/settings", {
        ...values, expectedUpdatedAt: updatedAt, blockedKeywords: keywords.split("\n").map((entry) => entry.trim()).filter(Boolean),
      });
      setSettings(result);
      setKeywords(result.blockedKeywords.join("\n"));
      setSaved(true);
      router.refresh();
    } catch (failure) {
      setError(authMessage(failure, t.errors));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <h1 className="text-3xl font-bold text-teal-950">{a.settings}</h1>
      <form onSubmit={save} className="mt-4 rounded-xl border border-slate-200 bg-white p-4">
        <fieldset disabled={busy} className="grid min-w-0 gap-4 sm:grid-cols-2">
          {localizedFields.flatMap(([ko, en, title]) => ([ko, en] as const).map((key, index) => (
            <label key={key} className="grid gap-1">
              {a[title]} ({index === 0 ? "한국어" : "English"})
              {title === "serviceName"
                ? <input className={input} value={settings[key]} required maxLength={80} onChange={(event) => update(key, event.target.value)} />
                : <textarea className={input} rows={2} value={settings[key]} maxLength={500} onChange={(event) => update(key, event.target.value)} />}
            </label>
          )))}
          <label className="grid gap-1 sm:col-span-2">{a.helpUrl}
            <input className={input} type="url" value={settings.helpUrl} maxLength={512}
              onChange={(event) => update("helpUrl", event.target.value)} />
          </label>
          <label className="grid gap-1 sm:col-span-2">{a.blockedKeywords}
            <textarea className={input} rows={3} value={keywords} onChange={(event) => {
              setKeywords(event.target.value);
              setSaved(false);
            }} />
            <span className="text-sm text-slate-600">{a.keywordsHelp}</span>
          </label>
          {(["loginRateLimit", "signupRateLimit"] as const).map((key) => (
            <label className="grid gap-1" key={key}>{a[key]}
              <input className={input} type="number" required min={key === "loginRateLimit" ? 3 : 1}
                max={key === "loginRateLimit" ? 60 : 30} value={Number.isNaN(settings[key]) ? "" : settings[key]}
                onChange={(event) => update(key, event.target.valueAsNumber)} />
            </label>
          ))}
          {(["signupsPaused", "enableVoiceClips", "enableFileUploads"] as const).map((key) => (
            <label className="flex items-start gap-2 sm:col-span-2" key={key}>
              <input className="mt-1" type="checkbox" checked={settings[key]} disabled={key === "enableFileUploads"}
                onChange={(event) => update(key, event.target.checked)} /> {a[key]}
            </label>
          ))}
          <button className="justify-self-start rounded-lg bg-teal-800 px-4 py-2 font-semibold text-white disabled:opacity-60">
            {a.saveSettings}
          </button>
        </fieldset>
        {error && <p role="alert" className="mt-3 text-red-800">{error}</p>}
        {saved && <p role="status" className="mt-3 text-teal-900">{t.saved}</p>}
      </form>
    </>
  );
}
