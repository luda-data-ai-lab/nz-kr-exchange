import { NextRequest } from "next/server";
import { beforeAll, beforeEach, expect, it, vi } from "vitest";
import { POST as postNote } from "../../app/api/diary/notes/route";
import { GET as readDiary, POST as postDiary } from "../../app/api/diary/route";
import { GET as readMessages, POST as postMessage } from "../../app/api/messages/route";
import { exchangeLengths } from "../exchange";
import { digest, randomCredential } from "./credentials";
import { demoData } from "./demo";
import { MockAuthRepository } from "./repository";
import { AuthService } from "./service";

vi.mock("./service", async (importOriginal) => ({
  ...await importOriginal<typeof import("./service")>(),
  authService: () => service,
}));

const origin = "http://localhost:3000";
const messages = "/api/messages";
const diary = "/api/diary";
const notes = diary + "/notes";
const groupId = "demo-group";
const threadId = "demo-thread";
const entryId = "demo-diary";
const newThread = { groupId, title: "Weekend plans", body: "I will read a book." };
const newEntry = { groupId, title: "A sunny afternoon", body: "I went for a walk.", language: "en" };
const reply = { threadId, body: "I like reading too." };
const encouragement = { entryId, kind: "ENCOURAGEMENT", body: "Happy to read this!" };
const correction = { entryId, kind: "CORRECTION", body: "Try the past tense.",
  originalExcerpt: "I walk", suggestedText: "I walked" };
const accounts = {
  member: "demo-1", other: "demo-3", suspended: "demo-2", temporary: "demo-4",
  pending: "demo-5", admin: "demo-0", unverified: "demo-0",
} as const;
type Account = keyof typeof accounts;
const tokens = Object.fromEntries(Object.keys(accounts).map((name) => [name, randomCredential()])) as Record<Account, string>;
let demo: Awaited<ReturnType<typeof demoData>>;
let repository: MockAuthRepository;
let service: AuthService;
let now: Date;
let otherGroup: string;

beforeAll(async () => { demo = await demoData(); });
beforeEach(async () => {
  now = new Date(demo.group.createdAt.getTime() + 60_000);
  repository = new MockAuthRepository(Promise.resolve(structuredClone(demo)));
  service = new AuthService(repository, () => now);
  await repository.transaction(async (tx) => {
    await tx.updateUser(accounts.suspended, { status: "SUSPENDED" });
    await tx.updateUser(accounts.temporary, { mustChangePassword: true });
    const group = await tx.addGroup({ name: "Other group", description: "", createdById: accounts.admin,
      createdAt: now, updatedAt: now });
    otherGroup = group.id;
    await tx.removeMembership(groupId, accounts.other);
    await tx.addMembership({ groupId: otherGroup, userId: accounts.other, assignedById: accounts.admin, createdAt: now });
    for (const account of Object.keys(accounts) as Account[]) {
      await tx.addSession({ userId: accounts[account], tokenHash: digest(tokens[account]), tokenVersion: 0,
        mfaVerified: account === "admin", expiresAt: new Date(now.getTime() + 3_600_000), lastActiveAt: now, createdAt: now });
    }
  });
});

function request(path: string, account?: Account, body?: object, source: string | null = origin, ip = "192.0.2.10") {
  const headers = new Headers({ "x-real-ip": ip, "content-type": "application/json" });
  if (source) headers.set("origin", source);
  if (account) headers.set("cookie", `nzkr_session=${tokens[account]}`);
  return new NextRequest(origin + path, { headers, method: body ? "POST" : "GET", body: body && JSON.stringify(body) });
}

const endpoints = [
  [readMessages, messages, undefined], [postMessage, messages, newThread], [postMessage, messages, reply],
  [readDiary, diary, undefined], [postDiary, diary, newEntry], [postNote, notes, correction],
] as const;
const audit = () => repository.transaction((tx) => tx.recentAudit());
const flags = () => repository.transaction((tx) => tx.listSafetyFlags("all", 0, 50));

it.each([
  [undefined, 401, "UNAUTHENTICATED"], ["pending", 403, "ACCOUNT_PENDING"],
  ["suspended", 403, "ACCOUNT_SUSPENDED"], ["temporary", 403, "PASSWORD_CHANGE_REQUIRED"],
  ["unverified", 403, "MFA_REQUIRED"],
] as const)("rejects %s at every exchange endpoint", async (account, status, error) => {
  for (const [handler, url, input] of endpoints) {
    const response = await handler(request(url, account, input));
    expect(response.status).toBe(status);
    expect(await response.json()).toEqual({ error });
  }
});

it("checks same origin on reads and all writes", async () => {
  for (const [handler, url, input] of endpoints) {
    for (const source of ["https://elsewhere.invalid", null]) {
      const response = await handler(request(url, "member", input, source));
      expect(response.status).toBe(403);
      expect(await response.json()).toEqual({ error: "INVALID_ORIGIN" });
    }
  }
  const browser = request(messages, "member", undefined, null);
  browser.headers.set("sec-fetch-site", "same-origin");
  expect((await readMessages(browser)).status).toBe(200);
});

it("isolates group and parent reads and writes, even for an MFA-verified administrator", async () => {
  for (const account of ["other", "admin"] as const) {
    const foreign = [
      [readMessages, `${messages}?groupId=${groupId}`], [readMessages, `${messages}?threadId=${threadId}`],
      [readDiary, `${diary}?groupId=${groupId}`], [readDiary, `${diary}?entryId=${entryId}`],
      [postMessage, messages, newThread], [postMessage, messages, reply], [postDiary, diary, newEntry],
      [postNote, notes, correction],
    ] as const;
    for (const [handler, url, body] of foreign) {
      const response = await handler(request(url, account, body));
      expect(response.status).toBe(403);
      expect(await response.json()).toEqual({ error: "FORBIDDEN" });
    }
  }
  const empty = await (await readDiary(request(diary, "other"))).json();
  expect(empty.groups.items).toEqual([{ id: otherGroup, name: "Other group" }]);
  expect(empty.entries.items).toEqual([]);
  expect((await (await readMessages(request(messages, "admin"))).json()).groupId).toBeNull();
  expect((await readMessages(request(`${messages}?threadId=absent`, "member"))).status).toBe(403);
  expect((await readDiary(request(`${diary}?entryId=absent`, "member"))).status).toBe(403);
  expect((await readMessages(request(`${messages}?groupId=${otherGroup}&threadId=${threadId}`, "member"))).status).toBe(403);
  await repository.transaction((tx) => tx.removeMembership(groupId, accounts.member));
  expect((await postMessage(request(messages, "member", reply))).status).toBe(403);
  expect((await readDiary(request(`${diary}?entryId=${entryId}`, "member"))).status).toBe(403);
  expect(await audit()).toEqual([]);
});

it("blocks every free-text field and persists only server-owned flag data", async () => {
  const unsafe = "https://example.com/private";
  const cases = [
    [postMessage, messages, { ...newThread, title: unsafe }, "message"],
    [postMessage, messages, { ...newThread, body: unsafe }, "message"],
    [postMessage, messages, { ...reply, body: unsafe }, "message"],
    [postDiary, diary, { ...newEntry, title: unsafe }, "diary"],
    [postDiary, diary, { ...newEntry, body: unsafe }, "diary"],
    [postNote, notes, { ...encouragement, body: unsafe }, "comment"],
    [postNote, notes, { ...correction, originalExcerpt: unsafe }, "comment"],
    [postNote, notes, { ...correction, suggestedText: unsafe }, "comment"],
  ] as const;
  for (const [handler, url, body, context] of cases) {
    now = new Date(now.getTime() + 1);
    const response = await handler(request(url, "member", body));
    expect(response.status).toBe(422);
    expect(await response.json()).toMatchObject({ error: "SAFETY_BLOCKED", categories: ["url"] });
    const rows = await flags();
    expect(rows[0]).toMatchObject({ context, userId: accounts.member });
    expect(JSON.stringify(rows)).not.toContain(unsafe);
  }
  expect(await flags()).toHaveLength(cases.length);
  expect((await postNote(request(notes, "member", { ...correction, context: "diary" }))).status).toBe(400);
  expect(await audit()).toEqual([]);
  expect((await (await readMessages(request(`${messages}?threadId=${threadId}`, "member"))).json())
    .conversation.messages.items).toHaveLength(1);
  expect((await (await readDiary(request(`${diary}?entryId=${entryId}`, "member"))).json())
    .discussion.notes.items).toHaveLength(1);
});

it("validates request shape, languages, note kinds, sizes and page boundaries", async () => {
  for (const [handler, url, body] of [
    [postMessage, messages, { ...newThread, body: " " }], [postMessage, messages, { ...reply, groupId }],
    [postMessage, messages, { ...newThread, body: "x".repeat(exchangeLengths.body + 1) }],
    [postDiary, diary, { ...newEntry, language: "fr" }], [postNote, notes, { ...correction, kind: "OTHER" }],
    [postNote, notes, { ...correction, originalExcerpt: "" }],
    [postNote, notes, { ...encouragement, suggestedText: "Unused" }],
  ] as const) expect((await handler(request(url, "member", body))).status).toBe(400);
  for (const query of ["limit=0", "offset=-1", "detailOffset=1.5", "groupLimit=NaN", "groupOffset=2147483648"]) {
    expect((await readDiary(request(`${diary}?${query}`, "member"))).status).toBe(400);
  }
});

it("returns only public author fields and audits successful writes without content", async () => {
  now = new Date(now.getTime() + 60_000);
  const posted = await postMessage(request(messages, "member", newThread));
  expect(posted.status).toBe(201);
  const created = await posted.json();
  const response = await postMessage(request(messages, "member", reply));
  expect(response.status).toBe(201);
  const replied = await response.json();
  expect(replied.thread.updatedAt).toBe(now.toISOString());
  const saved = await postDiary(request(diary, "member", newEntry));
  expect(saved.status).toBe(201);
  const savedEntry = (await saved.json()).entry;
  for (const body of [correction, encouragement]) {
    const noteResponse = await postNote(request(notes, "member", { ...body, entryId: savedEntry.id }));
    expect(noteResponse.status).toBe(201);
  }
  const messageView = await (await readMessages(request(`${messages}?threadId=${created.thread.id}`, "member"))).json();
  const diaryView = await (await readDiary(request(`${diary}?entryId=${savedEntry.id}`, "member"))).json();
  const authored = [created.thread, created.message, replied.message, savedEntry, messageView.conversation.thread,
    ...messageView.conversation.messages.items, diaryView.discussion.entry, ...diaryView.discussion.notes.items];
  for (const item of authored) {
    expect(item.author).toEqual({ nickname: "kiwi_mia", avatarPreset: "kiwi" });
    expect(item).not.toHaveProperty("authorId");
  }
  const entries = await audit();
  expect(entries.map(({ action }) => action).sort()).toEqual([
    "DIARY_ENTRY_CREATED", "DIARY_NOTE_CREATED", "DIARY_NOTE_CREATED",
    "MESSAGE_POSTED", "MESSAGE_POSTED", "MESSAGE_THREAD_CREATED",
  ]);
  expect(entries.find(({ action }) => action === "MESSAGE_THREAD_CREATED")?.metadata)
    .toEqual({ groupId, threadId: created.thread.id, messageId: created.message.id });
  expect(entries.find(({ action }) => action === "DIARY_ENTRY_CREATED")?.metadata).toEqual({ groupId, entryId: savedEntry.id });
  for (const note of diaryView.discussion.notes.items) {
    expect(entries.map(({ metadata }) => metadata)).toContainEqual({
      groupId, entryId: savedEntry.id, noteId: note.id, kind: note.kind,
    });
  }
  const serialized = JSON.stringify(entries);
  for (const body of [newThread, newEntry, reply, correction, encouragement]) {
    expect(serialized).not.toContain(body.body);
  }
  expect(serialized).not.toContain(correction.suggestedText);
});

it("bounds collection and nested detail pages without dropping older notes or messages", async () => {
  await repository.transaction(async (tx) => {
    for (let i = 0; i < 55; i++) {
      const date = new Date(now.getTime() + i);
      await tx.exchange.createThread({ groupId, authorId: accounts.member, title: String(i), createdAt: date, updatedAt: date });
      await tx.exchange.createMessage({ threadId, authorId: accounts.member, body: String(i), createdAt: date });
      await tx.exchange.createEntry({ groupId, authorId: accounts.member, title: String(i), language: "ko", body: "글",
        createdAt: date, updatedAt: date });
      await tx.exchange.createNote({ ...encouragement, authorId: accounts.member, originalExcerpt: null,
        suggestedText: null, createdAt: date });
    }
  });
  const messageView = await (await readMessages(request(
    `${messages}?threadId=${threadId}&limit=99&detailOffset=50&detailLimit=99`, "member"))).json();
  expect(messageView.threads).toMatchObject({ offset: 0, limit: 50, hasMore: true });
  expect(messageView.threads.items).toHaveLength(50);
  expect(messageView.conversation.messages.items).toHaveLength(6);
  const diaryView = await (await readDiary(request(
    `${diary}?entryId=${entryId}&offset=50&detailOffset=50&detailLimit=99`, "member"))).json();
  expect(diaryView.entries).toMatchObject({ offset: 50, limit: 20, hasMore: false });
  expect(diaryView.entries.items).toHaveLength(6);
  const seeded = diaryView.entries.items.find((entry: { id: string }) => entry.id === entryId);
  expect(seeded.notes).toMatchObject({ limit: 20, hasMore: true });
  expect(seeded.notes.items).toHaveLength(20);
  expect(diaryView.discussion.notes.items).toHaveLength(6);
});

it("limits reads and writes independently per account across IPs and endpoints", async () => {
  for (let i = 0; i < 60; i++) {
    const [handler, url] = i % 2 ? [readMessages, messages] : [readDiary, diary];
    expect((await handler(request(url, "member", undefined, origin, `192.0.2.${i + 1}`))).status).toBe(200);
  }
  expect((await readMessages(request(messages, "member"))).status).toBe(429);
  for (let i = 0; i < 20; i++) {
    const [handler, url, body] = i % 2 ? [postMessage, messages, reply] : [postNote, notes, encouragement];
    expect((await handler(request(url, "member", body, origin, `192.0.2.${i + 1}`))).status).toBe(201);
  }
  expect((await postDiary(request(diary, "member", newEntry))).status).toBe(429);
  now = new Date(now.getTime() + 15 * 60_000);
  expect((await readMessages(request(messages, "member"))).status).toBe(200);
  expect((await postDiary(request(diary, "member", newEntry))).status).toBe(201);
});

it("limits shared IPs independently of account quotas", async () => {
  await repository.transaction(async (tx) => {
    await tx.updateUser(accounts.suspended, { status: "APPROVED" });
    await tx.updateUser(accounts.temporary, { mustChangePassword: false });
  });
  const callers = ["member", "other", "admin", "suspended", "temporary"] as const;
  for (let i = 0; i < 120; i++) {
    expect((await readMessages(request(messages, callers[i % callers.length]))).status).toBe(200);
  }
  expect((await readDiary(request(diary, "member"))).status).toBe(429);
  for (let i = 0; i < 80; i++) {
    expect((await postMessage(request(messages, callers[i % callers.length], {}))).status).toBe(400);
  }
  expect((await postNote(request(notes, "member", encouragement))).status).toBe(429);
  expect((await postNote(request(notes, "member", encouragement, origin, "192.0.2.11"))).status).toBe(201);
});
