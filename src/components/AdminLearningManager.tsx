"use client";

import { useState, type FormEvent } from "react";
import { learningFields, maxChoiceLength, phraseCategories, topicCadences,
  type AdminLearningCatalog, type LearningKind } from "../lib/learning";
import { editorAfterToggle, quizDraft, type EditorEntry, type LearningEditorState } from "../lib/learning-editor";
import { authMessage, authRequest } from "./auth-client";
import { LearningPagination, LearningSections, learningButton, learningCard, useLearningCatalog } from "./LearningControls";
import { useLocale } from "./LocaleProvider";

const input = "min-w-0 w-full rounded-lg border border-slate-400 bg-white px-3 py-2";

function entryTitle(entry: EditorEntry, locale: "ko" | "en") {
  if ("titleKo" in entry) return locale === "ko" ? entry.titleKo : entry.titleEn;
  if ("phraseKo" in entry) return locale === "ko" ? entry.phraseKo : entry.phraseEn;
  return locale === "ko" ? entry.promptKo : entry.promptEn;
}

function LearningEditor({ kind, entry, active, onActiveChange, onSave, busy }: {
  kind: LearningKind; entry?: EditorEntry; active: boolean; onActiveChange: (active: boolean) => void;
  onSave: (fields: Record<string, unknown>) => void; busy: boolean;
}) {
  const { messages: { learning: t } } = useLocale();
  const quiz = entry && "choices" in entry ? entry : undefined;
  const [{ choices, correctIndex }, setQuiz] = useState(() => quizDraft(quiz?.choices ?? ["", ""], quiz?.correctIndex ?? null));
  const fields = Object.keys(learningFields[kind]) as (keyof typeof t.fields)[];

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const payload: Record<string, unknown> = Object.fromEntries(fields);
    delete payload.choice;
    payload.id = entry?.id;
    payload.active = fields.has("active");
    payload.sortOrder = Number(fields.get("sortOrder"));
    if (kind === "quizzes") {
      if (correctIndex === null) return;
      payload.choices = choices;
      payload.correctIndex = correctIndex;
    }
    onSave(payload);
  }

  return (
    <form method="post" onSubmit={save} className={learningCard}>
      <fieldset disabled={busy} className="grid min-w-0 gap-3">
        <legend className="mb-2 text-xl font-bold">{entry ? t.edit : t.create}</legend>
        <p className="text-sm">{t.editorHelp}</p>
        {kind === "topics" && <label className="grid gap-1">{t.cadence}
          <select name="cadence" className={input} defaultValue={entry && "cadence" in entry ? entry.cadence : "DAILY"}>
            {topicCadences.map((cadence) => <option key={cadence} value={cadence}>{t.cadences[cadence]}</option>)}
          </select>
        </label>}
        {kind === "phrases" && <label className="grid gap-1">{t.category}
          <select name="category" className={input} defaultValue={entry && "category" in entry ? entry.category : "GREETING"}>
            {phraseCategories.map((category) => <option key={category} value={category}>{t.categories[category]}</option>)}
          </select>
        </label>}
        <div className="grid gap-3 sm:grid-cols-2">
          {fields.map((field) => (
            <label className="grid min-w-0 gap-1" key={field}>{t.fields[field]}
              <textarea className={`${input} resize-y [overflow-wrap:anywhere]`} name={field} rows={2} required
                autoComplete="off" maxLength={(learningFields[kind] as Partial<Record<typeof field, number>>)[field]}
                defaultValue={entry?.[field as keyof EditorEntry] as string | undefined} />
            </label>
          ))}
        </div>
        {kind === "quizzes" && <div className="grid gap-3">
          <label className="grid gap-1">{t.choiceCount}
            <select className={input} value={choices.length} onChange={(event) => {
              const count = Number(event.target.value);
              setQuiz((current) => quizDraft(
                Array.from({ length: count }, (_, index) => current.choices[index] ?? ""), current.correctIndex,
              ));
            }}>
              {[2, 3, 4].map((count) => <option key={count} value={count}>{count}</option>)}
            </select>
          </label>
          {choices.map((choice, index) => (
            <label key={index} className="grid gap-1">{t.choice} {index + 1}
              <input className={input} name="choice" maxLength={maxChoiceLength} autoComplete="off" required
                value={choice} onChange={(event) => {
                  const value = event.target.value;
                  setQuiz((current) => quizDraft(
                    current.choices.map((text, position) => index === position ? value : text), current.correctIndex,
                  ));
                }} />
            </label>
          ))}
          <label className="grid gap-1">{t.correctAnswer}
            <select className={input} value={correctIndex ?? ""} required onChange={(event) => {
              const value = event.target.value;
              setQuiz((current) => quizDraft(current.choices, value === "" ? null : Number(value)));
            }}>
              <option value="">{t.chooseCorrectAnswer}</option>
              {choices.map((choice, index) => (
                <option key={index} value={index} disabled={!choice.trim()}>{t.choice} {index + 1}</option>
              ))}
            </select>
          </label>
        </div>}
        <label className="grid gap-1">{t.sortOrder}
          <input className={input} name="sortOrder" type="number" min={0} max={10_000} defaultValue={entry?.sortOrder ?? 0} required />
        </label>
        <label className="flex items-center gap-2">
          <input type="checkbox" name="active" checked={active} onChange={(event) => onActiveChange(event.target.checked)} />{t.active}
        </label>
        <button className={`${learningButton} justify-self-start`} type="submit"
          disabled={kind === "quizzes" && correctIndex === null}>{t.save}</button>
      </fieldset>
    </form>
  );
}

export function AdminLearningManager() {
  const { locale, messages: { auth: a, learning: t } } = useLocale();
  const { catalog, error, busy, load } = useLearningCatalog<AdminLearningCatalog>("/api/admin/learning");
  const [kind, setKind] = useState<LearningKind>("topics");
  const [editor, setEditor] = useState<LearningEditorState | null>(null);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [saveError, setSaveError] = useState<unknown>(null);

  async function save(fields: Record<string, unknown>, onSaved: () => void) {
    setSaving(true);
    setSaved(false);
    setSaveError(null);
    try {
      await authRequest(`/api/admin/learning/${kind}`, fields);
      onSaved();
      setSaved(true);
      await load(catalog?.offset ?? 0);
    } catch (cause) {
      setSaveError(cause);
    } finally {
      setSaving(false);
    }
  }

  async function choose(nextKind: LearningKind) {
    if (saving || nextKind === kind) return;
    if (catalog?.offset && !(await load(0))) return;
    setKind(nextKind);
    setEditor(null);
    setSaved(false);
    setSaveError(null);
  }

  return (
    <section className="min-w-0 space-y-5 [overflow-wrap:anywhere]">
      <header>
        <h1 className="text-3xl font-bold text-teal-950">{t.adminTitle}</h1>
        <p className="mt-3">{t.adminDescription}</p>
      </header>
      <LearningSections kind={kind} select={choose} busy={busy || saving} />
      {error != null && <p role="alert" className="text-red-800">{authMessage(error, a.errors)}</p>}
      {busy && <p role="status">{t.loading}</p>}
      {!catalog && !busy && <button className={learningButton} type="button" onClick={() => load(0)}>{t.retry}</button>}
      {catalog && <section aria-busy={busy || saving} className="space-y-4">
        <h2 className="text-xl font-bold">{t[kind]}</h2>
        <button type="button" className={learningButton} disabled={saving || busy}
          onClick={() => setEditor(editor ? null : { active: true })}>{editor ? t.closeEditor : t.create}</button>
        {saved && <p role="status" className="text-teal-950">{t.saved}</p>}
        {saveError != null && <p role="alert" className="text-red-800">{authMessage(saveError, a.errors)}</p>}
        {editor && <LearningEditor key={`${kind}:${editor.entry?.id ?? ""}`} kind={kind} entry={editor.entry}
          active={editor.active} onActiveChange={(active) => setEditor({ ...editor, active })}
          onSave={(fields) => save(fields, () => setEditor(null))} busy={saving || busy} />}
        {!busy && catalog[kind].length === 0 && <p role="status">{t.empty}</p>}
        {!busy && <ul className="space-y-3">
          {catalog[kind].map((entry) => (
            <li key={entry.id} className={learningCard}>
              <p className="font-semibold">{entryTitle(entry, locale)}</p>
              <p className="text-sm">{entry.active ? t.active : t.inactive}</p>
              <div className="flex flex-wrap gap-2">
                <button type="button" className={learningButton} disabled={saving || busy}
                  onClick={() => setEditor({ entry, active: entry.active })}>{t.edit}</button>
                <button type="button" className={learningButton} disabled={saving || busy}
                  onClick={() => save({ id: entry.id, active: !entry.active },
                    () => setEditor((draft) => editorAfterToggle(draft, entry.id, !entry.active)))}>
                  {entry.active ? t.deactivate : t.activate}
                </button>
              </div>
            </li>
          ))}
        </ul>}
        <LearningPagination offset={catalog.offset} limit={catalog.limit} hasMore={catalog.hasMore[kind]}
          busy={busy || saving} navigate={(offset) => { setEditor(null); void load(offset); }} />
      </section>}
    </section>
  );
}
