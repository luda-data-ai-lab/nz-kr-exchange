import { NextRequest } from "next/server";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { GET as adminRead } from "../../app/api/admin/learning/route";
import { POST as savePhrase } from "../../app/api/admin/learning/phrases/route";
import { POST as saveQuiz } from "../../app/api/admin/learning/quizzes/route";
import { POST as saveTopic } from "../../app/api/admin/learning/topics/route";
import { GET as read } from "../../app/api/learning/route";
import { POST as grade } from "../../app/api/learning/quiz/grade/route";
import { digest, randomCredential } from "./credentials";
import { demoData } from "./demo";
import { MockAuthRepository } from "./repository";
import { AuthService } from "./service";

vi.mock("./service", async (importOriginal) => ({
  ...await importOriginal<typeof import("./service")>(),
  authService: () => service,
}));

const origin = "http://localhost:3000";
const topic = {
  cadence: "DAILY", titleKo: "주말", titleEn: "Weekend", questionKo: "무엇을 할까요?", questionEn: "What shall we do?",
  starterKo: "저는 ___하고 싶어요.", starterEn: "I would like to ___.",
};
const phrase = {
  category: "GREETING", phraseKo: "안녕", phraseEn: "Hello", pronunciationKo: "an-nyeong", pronunciationEn: "헬로",
  exampleKo: "안녕, 친구야!", exampleEn: "Hello, friend!",
};
const quiz = {
  promptKo: "어떤 인사말을 쓰나요?", promptEn: "How do you greet a friend?", choices: ["Hello", "Goodbye"],
  correctIndex: 0, explanationKo: "만날 때는 안녕이라고 해요.", explanationEn: "Say hello when you meet someone.",
};
const cases = [
  { kind: "topics", handle: saveTopic, input: topic, action: "TOPIC_CARD_SAVED", context: "learning_topic" },
  { kind: "phrases", handle: savePhrase, input: phrase, action: "PHRASE_CARD_SAVED", context: "learning_phrase" },
  { kind: "quizzes", handle: saveQuiz, input: quiz, action: "QUIZ_QUESTION_SAVED", context: "learning_quiz" },
] as const;
const accounts = {
  member: "demo-1", suspended: "demo-2", other: "demo-3", temporary: "demo-4",
  pending: "demo-5", admin: "demo-0", unverified: "demo-0",
};
type Account = keyof typeof accounts;
const tokens = Object.fromEntries(Object.keys(accounts).map((name) => [name, randomCredential()])) as Record<Account, string>;
let demo: Awaited<ReturnType<typeof demoData>>;
let repository: MockAuthRepository;
let service: AuthService;
let now: Date;

beforeAll(async () => { demo = await demoData(); });
beforeEach(async () => {
  now = new Date("2026-12-27T23:59:00Z");
  repository = new MockAuthRepository(Promise.resolve(structuredClone(demo)));
  service = new AuthService(repository, () => now);
  await repository.transaction(async (tx) => {
    await tx.updateUser(accounts.suspended, { status: "SUSPENDED" });
    await tx.updateUser(accounts.temporary, { mustChangePassword: true });
    await tx.removeMembership(demo.group.id, accounts.other);
    const group = await tx.addGroup({ name: "Another group", description: "", createdById: accounts.admin,
      createdAt: now, updatedAt: now });
    await tx.addMembership({ groupId: group.id, userId: accounts.other, assignedById: accounts.admin, createdAt: now });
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

const path = "/api/learning";
const adminPath = "/api/admin/learning";
const gradePath = path + "/quiz/grade";
const selection = { questionId: "quiz-thanks", selectedIndex: 1 };
const audit = () => repository.transaction((tx) => tx.recentAudit());

describe("learning authorization and request origin", () => {
  const endpoints = [
    [read, path, undefined], [grade, gradePath, selection], [adminRead, adminPath, undefined],
    ...cases.map(({ handle, kind, input }) => [handle, `${adminPath}/${kind}`, input] as const),
  ] as const;

  it.each([
    [undefined, 401, "UNAUTHENTICATED"], ["pending", 403, "ACCOUNT_PENDING"], ["suspended", 403, "ACCOUNT_SUSPENDED"],
    ["temporary", 403, "PASSWORD_CHANGE_REQUIRED"], ["unverified", 403, "MFA_REQUIRED"],
  ] as const)("rejects %s at every learning endpoint", async (account, status, error) => {
    for (const [handler, url, input] of endpoints) {
      const response = await handler(request(url, account, input));
      expect(response.status).toBe(status);
      expect(await response.json()).toEqual({ error });
    }
  });

  it("enforces administrator role and same-origin GETs and POSTs", async () => {
    for (const [handler, url, input] of endpoints) {
      if (url.startsWith(adminPath)) expect((await handler(request(url, "member", input))).status).toBe(403);
      for (const badOrigin of ["https://another.invalid", null]) {
        const response = await handler(request(url, "admin", input, badOrigin));
        expect(response.status).toBe(403);
        expect(await response.json()).toEqual({ error: "INVALID_ORIGIN" });
      }
    }
    const browserRead = request(path, "member", undefined, null);
    browserRead.headers.set("sec-fetch-site", "same-origin");
    expect((await read(browserRead)).status).toBe(200);
    expect(await audit()).toEqual([]);
  });
});

describe("student catalog and grading", () => {
  it("returns the same active catalog across groups and omits all answers and updater metadata", async () => {
    const readCatalog = async (account: Account) => (await read(request(path, account))).json();
    const catalog = await readCatalog("member");
    for (const account of ["other", "admin"] as const) expect(await readCatalog(account)).toEqual(catalog);
    expect(catalog.quizzes).toHaveLength(2);
    for (const question of catalog.quizzes) expect(Object.keys(question).sort()).toEqual(["choices", "id", "promptEn", "promptKo"]);
    expect(JSON.stringify(catalog)).not.toContain("updatedById");
    expect(catalog.featuredDaily).toMatchObject({ cadence: "DAILY" });
    expect(catalog.featuredWeekly).toMatchObject({ cadence: "WEEKLY" });
    now = new Date(now.getTime() + 60_000);
    const monday = await readCatalog("member");
    expect(monday.featuredDaily.id).not.toBe(catalog.featuredDaily.id);
    expect(monday.featuredWeekly.id).not.toBe(catalog.featuredWeekly.id);
  });

  it("features an active weekly card even when the first topic page contains only daily cards", async () => {
    await repository.transaction(async (tx) => {
      const metadata = { active: true, updatedById: accounts.admin, updatedAt: now };
      for (const row of demo.learning.topics.filter(({ cadence }) => cadence === "WEEKLY")) {
        await tx.learning.topics.update(row.id, { ...metadata, sortOrder: 200 });
      }
      for (let i = 0; i < 50; i++) await tx.learning.topics.create(topic, { ...metadata, sortOrder: i, createdAt: now });
    });
    const page = async (query = "") => (await read(request(path + query, "member"))).json();
    const first = await page();
    expect(first.topics).toHaveLength(50);
    expect(first.topics.every(({ cadence }: { cadence: string }) => cadence === "DAILY")).toBe(true);
    expect(first.featuredWeekly).toMatchObject({ cadence: "WEEKLY" });
    expect(first.hasMore.topics).toBe(true);
    const second = await page("?offset=50");
    expect(second.topics).toHaveLength(2);
    expect(second.hasMore.topics).toBe(false);
    const topicIds = [...first.topics, ...second.topics].map(({ id }) => id);
    expect(topicIds).not.toContain(first.featuredDaily.id);
    expect(topicIds).not.toContain(first.featuredWeekly.id);
    const exactLastPage = await page("?offset=26&limit=26");
    expect(exactLastPage.topics).toHaveLength(26);
    expect(exactLastPage.hasMore.topics).toBe(false);
    await repository.transaction(async (tx) => {
      for (const row of demo.learning.topics.filter(({ cadence }) => cadence === "WEEKLY")) {
        await tx.learning.topics.update(row.id, { active: false, updatedById: accounts.admin, updatedAt: now });
      }
    });
    expect((await page()).featuredWeekly).toBeNull();
    await repository.transaction(async (tx) => {
      for (const row of await tx.learning.topics.list(0, 100, true)) {
        if (row.id !== first.featuredDaily.id) {
          await tx.learning.topics.update(row.id, { active: false, updatedById: accounts.admin, updatedAt: now });
        }
      }
    });
    expect(await page()).toMatchObject({ featuredDaily: { id: first.featuredDaily.id }, topics: [], hasMore: { topics: false } });
  });

  it("bounds pages at the server, with stable ordering and an empty end page", async () => {
    await repository.transaction(async (tx) => {
      for (let i = 0; i < 54; i++) await tx.learning.topics.create(topic, {
        active: true, sortOrder: i, updatedById: accounts.admin, updatedAt: now, createdAt: now,
      });
    });
    for (const [handler, url, account, defaultLimit] of [[read, path, "member", 50], [adminRead, adminPath, "admin", 20]] as const) {
      const topicCount = handler === read ? 56 : 58;
      const onlyTopicsContinue = { topics: true, phrases: false, quizzes: false };
      expect(await (await handler(request(url, account))).json()).toMatchObject({ limit: defaultLimit, hasMore: onlyTopicsContinue });
      const first = await (await handler(request(url + "?limit=1000", account))).json();
      const last = await (await handler(request(url + "?offset=50", account))).json();
      expect(first).toMatchObject({ limit: 50, offset: 0, hasMore: onlyTopicsContinue });
      expect(first.phrases).toHaveLength(3);
      expect(last.phrases).toEqual([]);
      expect(first.topics).toHaveLength(50);
      expect(last.topics).toHaveLength(topicCount - 50);
      expect(new Set([...first.topics, ...last.topics].map(({ id }) => id)).size).toBe(topicCount);
      expect(await (await handler(request(url + "?offset=" + topicCount, account))).json()).toMatchObject({
        topics: [], phrases: [], quizzes: [], hasMore: { topics: false, phrases: false, quizzes: false },
      });
      for (const query of ["?limit=0", "?limit=1.5", "?offset=-1", "?offset=2147483648"]) {
        expect((await handler(request(url + query, account))).status).toBe(400);
      }
    }
  });

  it("grades only valid choices on active questions using stored answers and writes no audit or scores", async () => {
    const run = (body: object) => grade(request(gradePath, "member", body));
    expect(await (await run({ ...selection, correctIndex: 0 })).json()).toMatchObject({
      questionId: selection.questionId, correct: true, correctIndex: 1, explanationKo: expect.any(String), explanationEn: expect.any(String),
    });
    expect(await (await run({ ...selection, selectedIndex: 0 })).json()).toMatchObject({ correct: false, correctIndex: 1 });
    for (const body of [{}, { ...selection, selectedIndex: "1" }, { ...selection, selectedIndex: -1 }, { ...selection, selectedIndex: 3 }]) {
      expect((await run(body)).status).toBe(400);
    }
    expect((await run({ ...selection, questionId: "missing" })).status).toBe(404);
    await repository.transaction((tx) => tx.learning.quizzes.update(selection.questionId, {
      active: false, updatedAt: now, updatedById: accounts.admin,
    }));
    expect((await run(selection)).status).toBe(404);
    expect((await (await read(request(path, "member"))).json()).quizzes).toHaveLength(1);
    expect(await audit()).toEqual([]);
  });

  it("limits grading per account and shared IP and resets the window", async () => {
    const run = (account: Account, ip: string) => grade(request(gradePath, account, selection, origin, ip));
    for (let i = 0; i < 60; i++) expect((await run("member", `192.0.2.${i + 1}`)).status).toBe(200);
    expect((await run("member", "198.51.100.1")).status).toBe(429);
    for (let i = 1; i < 120; i++) await run("member", "198.51.100.1");
    expect((await run("other", "198.51.100.1")).status).toBe(429);
    expect((await run("other", "198.51.100.2")).status).toBe(200);
    now = new Date(now.getTime() + 15 * 60_000);
    expect((await run("member", "198.51.100.1")).status).toBe(200);
  });
});

describe("administrator catalog writes", () => {
  it.each(cases)("creates, edits, toggles and audits $kind without recording content", async ({ handle, kind, input, action }) => {
    const save = (body: object) => handle(request(`${adminPath}/${kind}`, "admin", body));
    const created = await save({ ...input, sortOrder: 5, updatedById: "forged", groupId: "forged" });
    expect(created.status).toBe(200);
    const { id, ...data } = await created.json();
    expect(data).toEqual({ ...input, active: true, sortOrder: 5 });
    expect(await (await save({ ...input, id, sortOrder: 1 })).json()).toMatchObject({ id, sortOrder: 1 });
    expect(await (await save({ id, active: false })).json()).toMatchObject({ id, active: false });
    const student = await (await read(request(path, "member"))).json();
    const admin = await (await adminRead(request(adminPath, "admin"))).json();
    expect(student[kind]).not.toEqual(expect.arrayContaining([expect.objectContaining({ id })]));
    expect(admin[kind]).toEqual(expect.arrayContaining([expect.objectContaining({ id, active: false, ...input })]));
    expect(await (await save({ id, active: true })).json()).toMatchObject({ id, active: true });
    expect((await save({ id: "missing", active: true })).status).toBe(404);
    const logs = await audit();
    expect(logs).toHaveLength(4);
    expect(logs.map(({ actorId, reason, action: event, metadata }) => [actorId, reason, event, metadata]))
      .toEqual([true, false, true, true].map((active) => [accounts.admin, "LEARNING_MANAGEMENT", action, { learningId: id, active }]));
  });

  it("rejects invalid field lengths, enum values, options, sort order and answer indexes", async () => {
    const invalid = [
      [saveTopic, "topics", { ...topic, cadence: "MONTHLY" }],
      [saveTopic, "topics", { ...topic, titleKo: " " }],
      [saveTopic, "topics", { ...topic, titleEn: "x".repeat(121) }],
      [savePhrase, "phrases", { ...phrase, category: "NEWS" }],
      [savePhrase, "phrases", { ...phrase, exampleEn: "a\0b" }],
      [savePhrase, "phrases", { ...phrase, active: "true" }],
      [savePhrase, "phrases", { ...phrase, sortOrder: 10_001 }],
      ...[{ choices: ["Hello"] }, { choices: ["a", "b", "c", "d", "e"] }, { choices: ["Hello", " "] },
        { correctIndex: 2 }, { correctIndex: -1 }, { correctIndex: 0.5 }].map((partial) =>
        [saveQuiz, "quizzes", { ...quiz, ...partial }] as const),
    ] as const;
    for (const [handler, kind, body] of invalid) {
      expect((await handler(request(`${adminPath}/${kind}`, "admin", body))).status).toBe(400);
    }
    expect(await audit()).toEqual([]);
  });

  it("rejects exact duplicates after trimming and allows case-sensitive distinctions", async () => {
    const save = (choices: string[]) => saveQuiz(request(adminPath + "/quizzes", "admin", { ...quiz, choices }));
    for (const choices of [["Hello", "Hello"], ["Hello", "  Hello "]]) {
      const response = await save(choices);
      expect(response.status).toBe(400);
      expect(await response.json()).toEqual({ error: "DUPLICATE_QUIZ_CHOICES" });
    }
    expect(await audit()).toEqual([]);
    expect((await save(["Hello", "Goodbye"])).status).toBe(200);
    expect((await save(["Polish", "polish"])).status).toBe(200);
  });

  it("rejects canonically equivalent NFC and NFD Hangul quiz choices", async () => {
    const composed = "안녕하세요";
    const decomposed = composed.normalize("NFD");
    expect(decomposed).not.toBe(composed);
    const response = await saveQuiz(request(adminPath + "/quizzes", "admin", { ...quiz, choices: [composed, decomposed] }));
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "DUPLICATE_QUIZ_CHOICES" });
    expect(await audit()).toEqual([]);
  });

  it("filters late and nested text, stores only server-owned flag metadata and rechecks activation", async () => {
    const contact = "fictional-contact@example.invalid";
    const settings = await service.settings(tokens.admin);
    await service.updateSettings(tokens.admin, { ...settings, blockedKeywords: ["fictional term", "kiwi"] });
    const inputs = [{ ...topic, starterEn: "fictional term" }, { ...phrase, pronunciationEn: "https://example.invalid" },
      { ...quiz, choices: ["Hello", contact], explanationEn: "Call 021 123 4567." }];
    for (const [index, { kind, handle }] of cases.entries()) {
      const response = await handle(request(`${adminPath}/${kind}`, "admin", { ...inputs[index], context: "message" }));
      expect(response.status).toBe(422);
      expect(await response.json()).toMatchObject({ error: "SAFETY_BLOCKED", escalated: index === 2 });
    }
    const toggled = (active: boolean) => saveQuiz(request(adminPath + "/quizzes", "admin", { id: "quiz-kiwi", active }));
    expect((await toggled(false)).status).toBe(200);
    expect((await toggled(true)).status).toBe(422);
    const logs = await audit();
    expect(logs.map(({ action }) => action)).toEqual(["QUIZ_QUESTION_SAVED", "SETTINGS_UPDATED"]);
    const flags = await repository.transaction((tx) => tx.listSafetyFlags("all", 0, 50));
    expect(flags.map(({ context }) => context).sort()).toEqual([...cases.map(({ context }) => context), "learning_quiz"].sort());
    expect(flags.every(({ userId }) => userId === accounts.admin)).toBe(true);
    expect(JSON.stringify({ logs, flags })).not.toContain(contact);
    expect(JSON.stringify({ logs, flags })).not.toContain("fictional term");
  });

  it("shares the write rate limit across different admin content endpoints", async () => {
    for (let i = 0; i < 30; i++) {
      const { kind, handle, input } = cases[i % cases.length];
      expect((await handle(request(`${adminPath}/${kind}`, "admin", input))).status).toBe(200);
    }
    expect((await saveQuiz(request(adminPath + "/quizzes", "admin", quiz, origin, "198.51.100.1"))).status).toBe(429);
    expect((await adminRead(request(adminPath, "admin"))).status).toBe(200);
  });
});
