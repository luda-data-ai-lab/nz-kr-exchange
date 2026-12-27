"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { avatars } from "../lib/auth/public";
import { interestPresets, languageLevels, languages, timeZones, type OwnProfile } from "../lib/profile";
import { authMessage, authRequest } from "./auth-client";
import { primaryButton } from "./AuthForm";
import { useLocale } from "./LocaleProvider";
import { ZonedClocks } from "./ZonedClocks";

const inputClass = "w-full min-w-0 rounded-lg border border-slate-400 bg-white px-3 py-2";

export function ProfileForm({ initial }: { initial: OwnProfile }) {
  const { messages: { auth: a, profile: t } } = useLocale();
  const router = useRouter();
  const [profile, setProfile] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const settings = profile.settings;

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    setBusy(true);
    setError("");
    setSaved(false);
    try {
      setProfile(await authRequest<OwnProfile>("/api/profile",
        { ...Object.fromEntries(data), interests: data.getAll("interests") }));
      setSaved(true);
      router.refresh();
    } catch (failure) {
      setError(authMessage(failure, a.errors));
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="mx-auto w-full max-w-3xl flex-1 px-5 py-8 sm:py-12">
      <section className="rounded-3xl border border-slate-200 bg-white p-6 sm:p-8">
        <h1 className="text-2xl font-bold text-teal-950">{t.title}</h1>
        <p className="mt-2 text-slate-700">{t.intro}</p>
        <dl className="mt-4">
          <dt className="text-sm text-slate-600">{a.nickname}</dt>
          <dd className="break-all text-lg font-semibold">{profile.nickname}</dd>
        </dl>
        <form method="post" onSubmit={save} onChange={() => setSaved(false)} className="mt-4">
          <fieldset disabled={busy} className="grid min-w-0 gap-4 sm:grid-cols-2">
            <label className="grid min-w-0 content-start gap-1">{a.avatar}
              <select className={inputClass} name="avatarPreset" defaultValue={profile.avatarPreset}>
                {Object.entries(avatars).map(([key, icon]) => (
                  <option key={key} value={key}>{icon} {a.avatars[key as keyof typeof avatars]}</option>
                ))}
              </select>
            </label>
            <label className="grid min-w-0 content-start gap-1">{t.timeZone}
              <select className={inputClass} name="timeZone" required defaultValue={settings?.timeZone ?? ""}>
                <option value="" disabled>{t.choose}</option>
                {timeZones.map((zone) => <option key={zone} value={zone}>{t.timeZones[zone]}</option>)}
              </select>
            </label>
            {(["nativeLanguage", "learningLanguage"] as const).map((name) => (
              <label key={name} className="grid min-w-0 content-start gap-1">{t[name]}
                <select className={inputClass} name={name} required defaultValue={settings?.[name] ?? ""}>
                  <option value="" disabled>{t.choose}</option>
                  {languages.map((language) => <option key={language} value={language}>{t.languages[language]}</option>)}
                </select>
              </label>
            ))}
            <label className="grid min-w-0 content-start gap-1">{t.languageLevel}
              <select className={inputClass} name="languageLevel" required defaultValue={settings?.languageLevel ?? ""}>
                <option value="" disabled>{t.choose}</option>
                {languageLevels.map((level) => <option key={level} value={level}>{t.levels[level]}</option>)}
              </select>
            </label>
            <fieldset className="min-w-0 sm:col-span-2">
              <legend>{t.interests}</legend>
              <div className="mt-2 flex flex-wrap gap-2">
                {interestPresets.map((interest) => (
                  <label key={interest} className="flex items-center gap-2 rounded-full border border-slate-300 px-3 py-1">
                    <input type="checkbox" name="interests" value={interest}
                      defaultChecked={settings?.interests.includes(interest)} />
                    {t.interestNames[interest]}
                  </label>
                ))}
              </div>
            </fieldset>
            <button className={`${primaryButton} justify-self-start`} type="submit">{t.save}</button>
          </fieldset>
          {error && <p role="alert" className="mt-3 text-red-800">{error}</p>}
          {saved && <p role="status" className="mt-3 text-teal-900">{t.saved}</p>}
        </form>
      </section>
      <ZonedClocks own={settings?.timeZone} />
    </main>
  );
}
