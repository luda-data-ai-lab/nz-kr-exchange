import { randomUUID } from "node:crypto";
import type { DiaryEntry, DiaryNote, Group, GroupMembership, Message, MessageThread, Prisma, User } from "@prisma/client";
import type { ExchangeGroup, ExchangePaging, ExchangeRow } from "../exchange";

type Note = ExchangeRow<DiaryNote>;
type Entry = ExchangeRow<DiaryEntry>;
type Thread = ExchangeRow<MessageThread>;
type New<T> = Omit<T, "id">;

export type ExchangeData = {
  threads: MessageThread[]; messages: Message[]; entries: DiaryEntry[]; notes: DiaryNote[];
};

export interface ExchangeStore {
  groups(userId: string, paging: ExchangePaging): Promise<ExchangeGroup[]>;
  isMember(groupId: string, userId: string): Promise<boolean>;
  threads(groupId: string, paging: ExchangePaging): Promise<Thread[]>;
  thread(id: string): Promise<Thread | null>;
  messages(threadId: string, paging: ExchangePaging): Promise<ExchangeRow<Message>[]>;
  entries(groupId: string, paging: ExchangePaging): Promise<Entry[]>;
  entry(id: string): Promise<Entry | null>;
  notes(entryId: string, paging: ExchangePaging): Promise<Note[]>;
  createThread(data: New<MessageThread>): Promise<Thread>;
  createMessage(data: New<Message>): Promise<ExchangeRow<Message>>;
  createEntry(data: New<DiaryEntry>): Promise<Entry>;
  createNote(data: New<DiaryNote>): Promise<Note>;
}

const author = { author: { select: { nickname: true, avatarPreset: true } } } as const;
const createdOrder = [{ createdAt: "desc" }, { id: "desc" }] as const;
const updatedOrder = [{ updatedAt: "desc" }, { id: "desc" }] as const;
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
    threads: (groupId, paging) => db.messageThread.findMany({
      where: { groupId }, orderBy: [...updatedOrder], include: author, ...windowFor(paging),
    }),
    thread: (id) => db.messageThread.findUnique({ where: { id }, include: author }),
    messages: (threadId, paging) => db.message.findMany({
      where: { threadId }, orderBy: [...createdOrder], include: author, ...windowFor(paging),
    }),
    entries: (groupId, paging) => db.diaryEntry.findMany({
      where: { groupId }, orderBy: [...createdOrder], include: author, ...windowFor(paging),
    }),
    entry: (id) => db.diaryEntry.findUnique({ where: { id }, include: author }),
    notes: (entryId, paging) => db.diaryNote.findMany({
      where: { entryId }, orderBy: [...createdOrder], include: author, ...windowFor(paging),
    }),
    createThread: (data) => db.messageThread.create({ data, include: author }),
    async createMessage(data) {
      await db.messageThread.updateMany({ where: { id: data.threadId, updatedAt: { lt: data.createdAt } },
        data: { updatedAt: data.createdAt } });
      return db.message.create({ data, include: author });
    },
    createEntry: (data) => db.diaryEntry.create({ data, include: author }),
    createNote: (data) => db.diaryNote.create({ data, include: author }),
  };
}

export function mockExchange(state: { exchange: ExchangeData; groups: Group[]; memberships: GroupMembership[];
  users: User[] }): ExchangeStore {
  const { threads, messages, entries, notes } = state.exchange;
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
  function listNotes(entryId: string, page: ExchangePaging) {
    return paging(notes.filter((row) => row.entryId === entryId).sort(created), page).map(withAuthor);
  }
  return {
    async groups(userId, page) {
      const ids = new Set(state.memberships.filter((row) => row.userId === userId).map((row) => row.groupId));
      return paging(state.groups.filter((row) => ids.has(row.id)).sort(byId), page).map(({ id, name }) => ({ id, name }));
    },
    async isMember(groupId, userId) {
      return state.memberships.some((row) => row.groupId === groupId && row.userId === userId);
    },
    async threads(groupId, page) {
      return paging(threads.filter((row) => row.groupId === groupId)
        .sort(newest((row: MessageThread) => row.updatedAt)), page).map(withAuthor);
    },
    async thread(id) {
      const row = threads.find((row) => row.id === id);
      return row ? withAuthor(row) : null;
    },
    async messages(threadId, page) {
      return paging(messages.filter((row) => row.threadId === threadId).sort(created), page).map(withAuthor);
    },
    async entries(groupId, page) {
      return paging(entries.filter((row) => row.groupId === groupId).sort(created), page).map(withAuthor);
    },
    async entry(id) {
      const row = entries.find((row) => row.id === id);
      return row ? withAuthor(row) : null;
    },
    async notes(entryId, page) { return listNotes(entryId, page); },
    async createThread(data) { return add(threads, data); },
    async createMessage(data) {
      const thread = threads.find(({ id }) => id === data.threadId)!;
      if (thread.updatedAt < data.createdAt) thread.updatedAt = data.createdAt;
      return add(messages, data);
    },
    async createEntry(data) { return add(entries, data); },
    async createNote(data) { return add(notes, data); },
  };
}
