"use client";

import { useState } from "react";
import { exchangeLengths, type ExchangeThread, type MessagesView } from "../lib/exchange";
import { ExchangeByline, ExchangeField, ExchangeForm, ExchangeLayout, ExchangePagination,
  exchangeButton, exchangeCard, useExchange } from "./ExchangeControls";
import { useLocale } from "./LocaleProvider";
import { BlockedMembers, SafetyActions } from "./SafetyActions";
import { VoiceReply } from "./VoiceReply";

const endpoint = "/api/messages";
const emptyDraft = { title: "", body: "" };

export function MessagesHub() {
  const { messages: { exchange: t, voice: v } } = useLocale();
  const state = useExchange<MessagesView>(endpoint, "threadId");
  const view = state.view;
  const groupId = view?.groupId;
  const conversation = view?.conversation;
  const [draft, setDraft] = useState<(typeof emptyDraft & { groupId: string })>();
  const newThread = draft?.groupId === groupId && draft ? draft : emptyDraft;
  const posted = ({ thread }: { thread: ExchangeThread }) => state.saved(thread.id);

  function actions(targetType: "THREAD" | "MESSAGE", targetId: string, author: string) {
    return author !== view?.viewer &&
      <SafetyActions targetType={targetType} targetId={targetId} author={author}
        blocked={() => state.refresh(author === conversation?.thread.author.nickname)} />;
  }

  function editDraft(field: keyof typeof emptyDraft, value: string) {
    if (!groupId) return;
    setDraft((current) => ({ ...(current?.groupId === groupId ? current : emptyDraft), groupId, [field]: value }));
  }

  function threadCreated(result: { thread: ExchangeThread }) {
    setDraft((current) => current === draft ? undefined : current);
    posted(result);
  }

  return <ExchangeLayout title={t.messages} description={t.messageDescription} state={state}
    footer={<BlockedMembers changed={() => state.refresh()} version={view} />}>
    {groupId && <ExchangeForm endpoint={endpoint} fields={{ groupId }} submit={t.newThread} saved={threadCreated}>
      <ExchangeField name="title" label={t.titleField} maxLength={exchangeLengths.title} value={newThread.title}
        change={(value) => editDraft("title", value)} />
      <ExchangeField name="body" label={t.bodyField} maxLength={exchangeLengths.body} multiline value={newThread.body}
        change={(value) => editDraft("body", value)} />
    </ExchangeForm>}
    {view && <section className="space-y-3">
      <h2 className="text-xl font-bold">{t.threads}</h2>
      {!view.threads.items.length && <p>{t.noThreads}</p>}
      {view.threads.items.map((thread) => <div className={exchangeCard} key={thread.id}>
        <button type="button" aria-pressed={conversation?.thread.id === thread.id}
          className="max-w-full text-left font-semibold text-teal-900 underline"
          onClick={() => state.detail(thread.id)}>{thread.title}</button>
        <ExchangeByline author={thread.author} timestamp={thread.createdAt} />
        {actions("THREAD", thread.id, thread.author.nickname)}
      </div>)}
      <ExchangePagination page={view.threads} change={state.page} label={t.threads} />
    </section>}
    {conversation && <section className="space-y-3">
      <h2 className="text-xl font-bold">{conversation.thread.title}</h2>
      <button type="button" className={exchangeButton} onClick={() => state.detail()}>{t.closeThread}</button>
      {conversation.messages.items.map((message) => <article className={exchangeCard} key={message.id}>
        <ExchangeByline author={message.author} timestamp={message.createdAt} />
        {message.body && <p className="whitespace-pre-wrap">{message.body}</p>}
        {message.voiceClip && <div className="space-y-1">
          <span className="rounded-full bg-teal-50 px-2 py-1 text-xs font-semibold">
            {v.clip} · {message.voiceClip.durationSec}{v.seconds}
          </span>
          <audio aria-label={v.clip} className="w-full max-w-sm" controls controlsList="nodownload" preload="none"
            src={`/api/voice/${encodeURIComponent(message.voiceClip.id)}`} />
        </div>}
        {actions("MESSAGE", message.id, message.author.nickname)}
      </article>)}
      <ExchangePagination page={conversation.messages} change={(offset) => state.detail(conversation.thread.id, offset)}
        label={t.messages} />
      {view?.enableVoiceClips ? <VoiceReply key={conversation.thread.id} threadId={conversation.thread.id} saved={posted} />
        : <ExchangeForm endpoint={endpoint} fields={{ threadId: conversation.thread.id }} submit={t.reply} saved={posted}>
        <ExchangeField name="body" label={t.replyField} maxLength={exchangeLengths.body} multiline />
      </ExchangeForm>}
    </section>}
  </ExchangeLayout>;
}
