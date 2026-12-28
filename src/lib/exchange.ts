import type { DiaryEntry, DiaryNote, Group, Message, MessageThread, User } from "@prisma/client";
import { languages } from "./profile";
import { voiceMetadata, type VoiceMetadata } from "./voice";

export const noteKinds = ["ENCOURAGEMENT", "CORRECTION"] as const;
export const exchangeLengths = { title: 120, body: 2_000, note: 1_000, excerpt: 500 } as const;
export const exchangePageSize = 20;
export const exchangeMaxPageSize = 50;
export const exchangeBodyBytes = 16_384;

export type ExchangeGroup = Pick<Group, "id" | "name">;
export type ExchangeAuthor = Pick<User, "nickname" | "avatarPreset">;
export type ExchangeRow<T> = T & { author: ExchangeAuthor };
export type ExchangeMessageRow = ExchangeRow<Message> & { voiceClip?: VoiceMetadata | null };
export type ExchangePaging = { offset: number; limit: number };
export type ExchangePage<T> = ExchangePaging & { items: T[]; hasMore: boolean };
export type ExchangeThread = ReturnType<typeof threadDto>;
export type ExchangeMessage = ReturnType<typeof messageDto>;
export type ExchangeEntry = ReturnType<typeof entryDto> & { notes: ExchangePage<ExchangeNote> };
export type ExchangeNote = ReturnType<typeof noteDto>;
export type MessagesView = {
  viewer?: string;
  enableVoiceClips: boolean;
  groups: ExchangePage<ExchangeGroup>; groupId: string | null; threads: ExchangePage<ExchangeThread>;
  conversation: { thread: ExchangeThread; messages: ExchangePage<ExchangeMessage> } | null;
};
export type DiaryView = {
  viewer?: string;
  groups: ExchangePage<ExchangeGroup>; groupId: string | null; entries: ExchangePage<ExchangeEntry>;
  discussion: { entry: ReturnType<typeof entryDto>; notes: ExchangePage<ExchangeNote> } | null;
};

export function exchangeId(value: unknown) {
  return typeof value === "string" && /^[A-Za-z0-9_-]{1,128}$/.test(value) ? value : null;
}

export function exchangePaging(params: URLSearchParams, offsetKey = "offset", limitKey = "limit"): ExchangePaging | null {
  const offset = params.get(offsetKey) ?? "0";
  const limit = params.get(limitKey) ?? String(exchangePageSize);
  if (!/^\d+$/.test(offset) || !/^\d+$/.test(limit) || Number(offset) > 2_147_483_647 ||
      !Number.isSafeInteger(Number(limit)) || Number(limit) < 1) return null;
  return { offset: Number(offset), limit: Math.min(Number(limit), exchangeMaxPageSize) };
}

export function exchangePage<T>(rows: T[], paging: ExchangePaging): ExchangePage<T> {
  return { ...paging, items: rows.slice(0, paging.limit), hasMore: rows.length > paging.limit };
}

function text(value: unknown, max: number) {
  if (typeof value !== "string" || value.length > max || value.includes("\0")) return null;
  return value.trim() || null;
}

function only(body: Record<string, unknown>, keys: string[]) {
  return Object.keys(body).every((key) => keys.includes(key));
}

export function messageInput(input: Record<string, unknown>):
  { threadId: string; body: string } | { groupId: string; title: string; body: string } | null {
  const body = text(input.body, exchangeLengths.body);
  if (!body) return null;
  if ("threadId" in input) {
    const threadId = exchangeId(input.threadId);
    return threadId && only(input, ["threadId", "body"]) ? { threadId, body } : null;
  }
  const groupId = exchangeId(input.groupId);
  const title = text(input.title, exchangeLengths.title);
  return groupId && title && only(input, ["groupId", "title", "body"]) ? { groupId, title, body } : null;
}

export function entryInput(input: Record<string, unknown>) {
  const groupId = exchangeId(input.groupId);
  const title = text(input.title, exchangeLengths.title);
  const body = text(input.body, exchangeLengths.body);
  const language = languages.find((option) => option === input.language);
  return groupId && language && title && body && only(input, ["groupId", "language", "title", "body"])
    ? { groupId, language, title, body } : null;
}

export function noteInput(input: Record<string, unknown>) {
  const entryId = exchangeId(input.entryId);
  const kind = noteKinds.find((option) => option === input.kind);
  const body = text(input.body, exchangeLengths.note);
  if (!entryId || !kind || !body) return null;
  if (kind === "ENCOURAGEMENT") return only(input, ["entryId", "kind", "body"])
    ? { entryId, kind, body, originalExcerpt: null, suggestedText: null } : null;
  const originalExcerpt = text(input.originalExcerpt, exchangeLengths.excerpt);
  const suggestedText = text(input.suggestedText, exchangeLengths.excerpt);
  return originalExcerpt && suggestedText && only(input, ["entryId", "kind", "body", "originalExcerpt", "suggestedText"])
    ? { entryId, kind, body, originalExcerpt, suggestedText } : null;
}

function authorDto({ nickname, avatarPreset }: ExchangeAuthor) {
  return { nickname, avatarPreset };
}

export function threadDto({ id, title, createdAt, updatedAt, author }: ExchangeRow<MessageThread>) {
  return { id, title, createdAt: createdAt.toISOString(), updatedAt: updatedAt.toISOString(), author: authorDto(author) };
}

export function messageDto({ id, body, createdAt, author, voiceClip }: ExchangeMessageRow) {
  return { id, body, createdAt: createdAt.toISOString(), author: authorDto(author),
    ...(voiceClip && { voiceClip: voiceMetadata(voiceClip) }) };
}

export function entryDto({ id, title, body, language, createdAt, author }: ExchangeRow<DiaryEntry>) {
  return { id, title, body, language, createdAt: createdAt.toISOString(), author: authorDto(author) };
}

export function noteDto({ id, kind, body, originalExcerpt, suggestedText, createdAt, author }: ExchangeRow<DiaryNote>) {
  return { id, kind, body, originalExcerpt, suggestedText, createdAt: createdAt.toISOString(), author: authorDto(author) };
}
