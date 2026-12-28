"use client";

import { useState } from "react";
import { exchangeLengths, noteKinds, type DiaryView, type ExchangeNote, type ExchangePage } from "../lib/exchange";
import { languages } from "../lib/profile";
import { ExchangeByline, ExchangeField, ExchangeForm, ExchangeLayout, ExchangePagination, ExchangeSelect,
  exchangeButton, exchangeCard, useExchange } from "./ExchangeControls";
import { useLocale } from "./LocaleProvider";
import { BlockedMembers, SafetyActions } from "./SafetyActions";

const endpoint = "/api/diary";

function DiaryNotes({ notes, viewer, blocked }: {
  notes: ExchangePage<ExchangeNote>; viewer?: string; blocked: (author: string) => void;
}) {
  const { messages: { exchange: t } } = useLocale();
  return <div className="space-y-3">
    {notes.items.length === 0 && <p>{t.noNotes}</p>}
    {notes.items.map((note) => <article className="min-w-0 space-y-2 border-l-4 border-teal-200 pl-3" key={note.id}>
      <h4 className="font-semibold">{note.kind === "CORRECTION" ? t.correction : t.encouragement}</h4>
      <ExchangeByline author={note.author} timestamp={note.createdAt} />
      <p className="whitespace-pre-wrap">{note.body}</p>
      {note.kind === "CORRECTION" && <dl>
        <dt className="font-semibold">{t.original}</dt><dd className="whitespace-pre-wrap">{note.originalExcerpt}</dd>
        <dt className="font-semibold">{t.suggested}</dt><dd className="whitespace-pre-wrap">{note.suggestedText}</dd>
      </dl>}
      {note.author.nickname !== viewer &&
        <SafetyActions targetType="NOTE" targetId={note.id} author={note.author.nickname}
          blocked={() => blocked(note.author.nickname)} />}
    </article>)}
  </div>;
}

function NoteForm({ entryId, saved }: { entryId: string; saved: () => void }) {
  const { messages: { exchange: t } } = useLocale();
  const [kind, setKind] = useState<string>("ENCOURAGEMENT");
  return <ExchangeForm endpoint={`${endpoint}/notes`} fields={{ entryId }} submit={t.addNote} saved={saved}>
    <ExchangeSelect name="kind" label={t.noteKind} value={kind} change={setKind}
      options={noteKinds.map((value) => ({ value, label: value === "CORRECTION" ? t.correction : t.encouragement }))} />
    <ExchangeField name="body" label={t.noteField} maxLength={exchangeLengths.note} multiline />
    {kind === "CORRECTION" && <>
      <ExchangeField name="originalExcerpt" label={t.original} maxLength={exchangeLengths.excerpt} multiline />
      <ExchangeField name="suggestedText" label={t.suggested} maxLength={exchangeLengths.excerpt} multiline />
    </>}
  </ExchangeForm>;
}

export function DiaryHub() {
  const { messages: { exchange: t, profile: p } } = useLocale();
  const state = useExchange<DiaryView>(endpoint, "entryId");
  const view = state.view;
  const discussion = view?.discussion;
  const blocked = (author: string) => state.refresh(author === discussion?.entry.author.nickname);
  return <ExchangeLayout title={t.diary} description={t.diaryDescription} state={state}
    footer={<BlockedMembers changed={() => state.refresh()} version={view} />}>
    {view?.groupId && <ExchangeForm endpoint={endpoint} fields={{ groupId: view.groupId }} submit={t.newEntry}
      saved={({ entry }: { entry: { id: string } }) => state.saved(entry.id)}>
      <ExchangeSelect name="language" label={t.entryLanguage} options={languages.map((value) => ({ value, label: p.languages[value] }))} />
      <ExchangeField name="title" label={t.titleField} maxLength={exchangeLengths.title} />
      <ExchangeField name="body" label={t.bodyField} maxLength={exchangeLengths.body} multiline />
    </ExchangeForm>}
    {view && <section className="space-y-3">
      <h2 className="text-xl font-bold">{t.entries}</h2>
      {view.entries.items.length === 0 && <p>{t.noEntries}</p>}
      {view.entries.items.map((entry) => <article className={exchangeCard} key={entry.id}>
        <h3 className="text-lg font-semibold" lang={entry.language}>{entry.title}</h3>
        <ExchangeByline author={entry.author} timestamp={entry.createdAt} />
        <p className="whitespace-pre-wrap" lang={entry.language}>{entry.body}</p>
        {entry.author.nickname !== view.viewer && <SafetyActions targetType="ENTRY" targetId={entry.id}
          author={entry.author.nickname} blocked={() => blocked(entry.author.nickname)} />}
        {discussion?.entry.id !== entry.id && <>
          <DiaryNotes notes={entry.notes} viewer={view.viewer} blocked={blocked} />
          <button className={exchangeButton} type="button" onClick={() => state.detail(entry.id)}>{t.openNotes}</button>
        </>}
      </article>)}
      <ExchangePagination page={view.entries} change={state.page} label={t.entries} />
    </section>}
    {discussion && <section className="space-y-3">
      <h2 className="text-xl font-bold">{t.notes} · <span lang={discussion.entry.language}>{discussion.entry.title}</span></h2>
      <button type="button" className={exchangeButton} onClick={() => state.detail()}>{t.closeNotes}</button>
      <DiaryNotes notes={discussion.notes} viewer={view?.viewer} blocked={blocked} />
      <ExchangePagination page={discussion.notes} change={(offset) => state.detail(discussion.entry.id, offset)} label={t.notes} />
      <NoteForm key={discussion.entry.id} entryId={discussion.entry.id} saved={() => state.saved(discussion.entry.id)} />
    </section>}
  </ExchangeLayout>;
}
