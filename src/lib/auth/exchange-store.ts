import { randomUUID } from "node:crypto";
import type { DiaryEntry, DiaryNote, Group, GroupMembership, Message, MessageThread, Prisma, User, VoiceClip } from "@prisma/client";
import type { ExchangeGroup, ExchangeMessageRow, ExchangePaging, ExchangeRow } from "../exchange";
import { voiceMetadata, voiceMetadataSelect } from "../voice";

type Note = ExchangeRow<DiaryNote>;
type Entry = ExchangeRow<DiaryEntry>;
type Thread = ExchangeRow<MessageThread>;
type New<T> = Omit<T, "id">;

export type ExchangeData = {
  threads: MessageThread[]; messages: Message[]; entries: DiaryEntry[]; notes: DiaryNote[]; voiceClips: VoiceClip[];
};

export interface ExchangeStore {
  groups(userId: string, paging: ExchangePaging): Promise<ExchangeGroup[]>;
  isMember(groupId: string, userId: string): Promise<boolean>;
  threads(groupId: string, paging: ExchangePaging, hiddenIds: string[]): Promise<Thread[]>;
  thread(id: string): Promise<Thread | null>;
  messages(threadId: string, paging: ExchangePaging, hiddenIds: string[]): Promise<ExchangeMessageRow[]>;
  entries(groupId: string, paging: ExchangePaging, hiddenIds: string[]): Promise<Entry[]>;
  entry(id: string): Promise<Entry | null>;
  message(id: string): Promise<ExchangeMessageRow | null>;
  voiceLocation(id: string): Promise<{ message: { authorId: string; thread: { authorId: string; groupId: string } } } | null>;
  voiceAudio(id: string): Promise<Pick<VoiceClip, "audioData" | "mimeType"> | null>;
  note(id: string): Promise<Note | null>;
  notes(entryId: string, paging: ExchangePaging, hiddenIds: string[]): Promise<Note[]>;
  createThread(data: New<MessageThread>): Promise<Thread>;
  createMessage(data: New<Message>): Promise<ExchangeMessageRow>;
  createVoiceClip(data: New<VoiceClip>): Promise<NonNullable<ExchangeMessageRow["voiceClip"]>>;
  createEntry(data: New<DiaryEntry>): Promise<Entry>;
  createNote(data: New<DiaryNote>): Promise<Note>;
}

const author = { author: { select: { nickname: true, avatarPreset: true } } } as const;
const messageIncludes = { ...author, voiceClip: { select: voiceMetadataSelect } };
const createdOrder = [{ createdAt: "desc" }, { id: "desc" }] as const;
const updatedOrder = [{ updatedAt: "desc" }, { id: "desc" }] as const;
const visible = (hiddenIds: string[]) => ({ authorId: { notIn: hiddenIds } });
const windowFor = ({ offset, limit }: ExchangePaging) => ({ skip: offset, take: limit + 1 });

export function prismaExchange(db: Prisma.TransactionClient): ExchangeStore {
  return {
    groups: (userId, paging) => db.group.findMany({
      where: { memberships: { some: { userId } } }, select: { id: true, name: true },
      orderBy: { id: "asc" }, ...windowFor(paging),
    }),
    async isMember(groupId, userId) {
      return Boolean(await db.groupMembership.findUnique({ where: { groupId_userId: { groupId, userId } },
        select: { id: true } }));
    },
    threads: (groupId, paging, hiddenIds) => db.messageThread.findMany({
      where: { groupId, ...visible(hiddenIds) }, orderBy: [...updatedOrder], include: author, ...windowFor(paging),
    }),
    thread: (id) => db.messageThread.findUnique({ where: { id }, include: author }),
    messages: (threadId, paging, hiddenIds) => db.message.findMany({
      where: { threadId, ...visible(hiddenIds) }, orderBy: [...createdOrder], include: messageIncludes, ...windowFor(paging),
    }),
    entries: (groupId, paging, hiddenIds) => db.diaryEntry.findMany({
      where: { groupId, ...visible(hiddenIds) }, orderBy: [...createdOrder], include: author, ...windowFor(paging),
    }),
    entry: (id) => db.diaryEntry.findUnique({ where: { id }, include: author }),
    notes: (entryId, paging, hiddenIds) => db.diaryNote.findMany({
      where: { entryId, ...visible(hiddenIds) }, orderBy: [...createdOrder], include: author, ...windowFor(paging),
    }),
    message: (id) => db.message.findUnique({ where: { id }, include: messageIncludes }),
    voiceLocation: (id) => db.voiceClip.findUnique({ where: { id }, select: {
      message: { select: { authorId: true, thread: { select: { authorId: true, groupId: true } } } },
    } }),
    voiceAudio: (id) => db.voiceClip.findUnique({ where: { id }, select: { audioData: true, mimeType: true } }),
    note: (id) => db.diaryNote.findUnique({ where: { id }, include: author }),
    createThread: (data) => db.messageThread.create({ data, include: author }),
    async createMessage(data) {
      await db.messageThread.updateMany({ where: { id: data.threadId, updatedAt: { lt: data.createdAt } },
        data: { updatedAt: data.createdAt } });
      return db.message.create({ data, include: author });
    },
    createVoiceClip: (data) => db.voiceClip.create({ data, select: voiceMetadataSelect }),
    createEntry: (data) => db.diaryEntry.create({ data, include: author }),
    createNote: (data) => db.diaryNote.create({ data, include: author }),
  };
}

export function mockExchange(state: { exchange: ExchangeData; groups: Group[]; memberships: GroupMembership[];
  users: User[] }): ExchangeStore {
  const { threads, messages, entries, notes, voiceClips } = state.exchange;
  const paging = <T>(rows: T[], { offset, limit }: ExchangePaging) => rows.slice(offset, offset + limit + 1);
  const byId = (a: { id: string }, b: { id: string }) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  const newest = <T extends { id: string }>(date: (row: T) => Date) =>
    (a: T, b: T) => date(b).getTime() - date(a).getTime() || byId(b, a);
  const created = newest((row: { id: string; createdAt: Date }) => row.createdAt);
  function withAuthor<T extends { authorId: string }>(row: T) {
    const { nickname, avatarPreset } = state.users.find(({ id }) => id === row.authorId)!;
    return { ...row, author: { nickname, avatarPreset } };
  }
  function add<T extends { id: string; authorId: string }>(rows: T[], data: Omit<T, "id">) {
    const row = { ...data, id: randomUUID() } as T;
    rows.push(row);
    return withAuthor(row);
  }
  function find<T extends { id: string; authorId: string }>(rows: T[], id: string) {
    const row = rows.find((row) => row.id === id);
    return row ? withAuthor(row) : null;
  }
  function withVoice(message: ExchangeRow<Message>): ExchangeMessageRow {
    const clip = voiceClips.find(({ messageId }) => messageId === message.id);
    return { ...message, voiceClip: clip ? voiceMetadata(clip) : null };
  }
  return {
    async groups(userId, page) {
      const ids = new Set(state.memberships.filter((row) => row.userId === userId).map((row) => row.groupId));
      return paging(state.groups.filter((row) => ids.has(row.id)).sort(byId), page).map(({ id, name }) => ({ id, name }));
    },
    async isMember(groupId, userId) {
      return state.memberships.some((row) => row.groupId === groupId && row.userId === userId);
    },
    async threads(groupId, page, hiddenIds) {
      return paging(threads.filter((row) => row.groupId === groupId && !hiddenIds.includes(row.authorId))
        .sort(newest((row: MessageThread) => row.updatedAt)), page).map(withAuthor);
    },
    async thread(id) { return find(threads, id); },
    async messages(threadId, page, hiddenIds) {
      return paging(messages.filter((row) => row.threadId === threadId && !hiddenIds.includes(row.authorId))
        .sort(created), page).map((row) => withVoice(withAuthor(row)));
    },
    async entries(groupId, page, hiddenIds) {
      return paging(entries.filter((row) => row.groupId === groupId && !hiddenIds.includes(row.authorId))
        .sort(created), page).map(withAuthor);
    },
    async entry(id) { return find(entries, id); },
    async notes(entryId, page, hiddenIds) {
      return paging(notes.filter((row) => row.entryId === entryId && !hiddenIds.includes(row.authorId))
        .sort(created), page).map(withAuthor);
    },
    async message(id) {
      const message = find(messages, id);
      return message && withVoice(message);
    },
    async voiceLocation(id) {
      const clip = voiceClips.find((row) => row.id === id);
      const message = clip && messages.find((row) => row.id === clip.messageId);
      const thread = message && threads.find((row) => row.id === message.threadId);
      return message && thread ? { message: { authorId: message.authorId, thread } } : null;
    },
    async voiceAudio(id) {
      const clip = voiceClips.find((row) => row.id === id);
      return clip ? { audioData: clip.audioData.slice(), mimeType: clip.mimeType } : null;
    },
    async note(id) { return find(notes, id); },
    async createThread(data) { return add(threads, data); },
    async createMessage(data) {
      const thread = threads.find(({ id }) => id === data.threadId)!;
      if (thread.updatedAt < data.createdAt) thread.updatedAt = data.createdAt;
      return add(messages, data);
    },
    async createVoiceClip(data) {
      const clip = { ...data, id: randomUUID(), audioData: data.audioData.slice() };
      voiceClips.push(clip);
      return voiceMetadata(clip);
    },
    async createEntry(data) { return add(entries, data); },
    async createNote(data) { return add(notes, data); },
  };
}
