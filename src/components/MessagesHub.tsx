"use client";

import { exchangeLengths, type ExchangeThread, type MessagesView } from "../lib/exchange";
import { ExchangeByline, ExchangeField, ExchangeForm, ExchangeLayout, ExchangePagination,
  exchangeButton, exchangeCard, useExchange } from "./ExchangeControls";
import { useLocale } from "./LocaleProvider";

const endpoint = "/api/messages";

export function MessagesHub() {
  const { messages: { exchange: t } } = useLocale();
  const state = useExchange<MessagesView>(endpoint, "threadId");
  const view = state.view;
  const conversation = view?.conversation;
  const posted = ({ thread }: { thread: ExchangeThread }) => state.saved(thread.id);

  return <ExchangeLayout title={t.messages} description={t.messageDescription} state={state}>
    {view?.groupId && <ExchangeForm endpoint={endpoint} fields={{ groupId: view.groupId }} submit={t.newThread} saved={posted}>
      <ExchangeField name="title" label={t.titleField} maxLength={exchangeLengths.title} />
      <ExchangeField name="body" label={t.bodyField} maxLength={exchangeLengths.body} multiline />
    </ExchangeForm>}
    {view && <section className="space-y-3">
      <h2 className="text-xl font-bold">{t.threads}</h2>
      {!view.threads.items.length && <p>{t.noThreads}</p>}
      {view.threads.items.map((thread) => <div className={exchangeCard} key={thread.id}>
        <button type="button" aria-pressed={conversation?.thread.id === thread.id}
          className="max-w-full text-left font-semibold text-teal-900 underline"
          onClick={() => state.detail(thread.id)}>{thread.title}</button>
        <ExchangeByline author={thread.author} timestamp={thread.createdAt} />
      </div>)}
      <ExchangePagination page={view.threads} change={state.page} label={t.threads} />
    </section>}
    {conversation && <section className="space-y-3">
      <h2 className="text-xl font-bold">{conversation.thread.title}</h2>
      <button type="button" className={exchangeButton} onClick={() => state.detail()}>{t.closeThread}</button>
      {conversation.messages.items.map((message) => <article className={exchangeCard} key={message.id}>
        <ExchangeByline author={message.author} timestamp={message.createdAt} />
        <p className="whitespace-pre-wrap">{message.body}</p>
      </article>)}
      <ExchangePagination page={conversation.messages} change={(offset) => state.detail(conversation.thread.id, offset)}
        label={t.messages} />
      <ExchangeForm endpoint={endpoint} fields={{ threadId: conversation.thread.id }} submit={t.reply} saved={posted}>
        <ExchangeField name="body" label={t.replyField} maxLength={exchangeLengths.body} multiline />
      </ExchangeForm>
    </section>}
  </ExchangeLayout>;
}
