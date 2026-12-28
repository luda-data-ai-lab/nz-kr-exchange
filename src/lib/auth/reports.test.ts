import { NextRequest } from "next/server";
import { beforeAll, beforeEach, expect, it, vi } from "vitest";
import { POST as suspendMember } from "../../app/api/admin/members/[id]/[action]/route";
import { POST as reviewReport } from "../../app/api/admin/safety/reports/[id]/route";
import { GET as readReports } from "../../app/api/admin/safety/reports/route";
import { POST as unblock } from "../../app/api/blocks/[id]/remove/route";
import { GET as readBlocks, POST as block } from "../../app/api/blocks/route";
import { POST as postNote } from "../../app/api/diary/notes/route";
import { GET as readDiary } from "../../app/api/diary/route";
import { GET as readMessages, POST as postMessage } from "../../app/api/messages/route";
import { POST as report } from "../../app/api/reports/route";
import { digest, randomCredential } from "./credentials";
import { demoData } from "./demo";
import { MockAuthRepository } from "./repository";
import { AuthService } from "./service";
import type { ReportEntry } from "../reports";

vi.mock("./service", async (importOriginal) => ({
  ...await importOriginal<typeof import("./service")>(),
  authService: () => service,
}));

const origin = "http://localhost:3000";
const queue = "/api/admin/safety/reports";
// demo-thread and demo-message are by mia; demo-diary is by jina with a note by mia.
const accounts = { admin: "demo-0", mia: "demo-1", liam: "demo-2", jina: "demo-3", pending: "demo-5" } as const;
type Account = keyof typeof accounts;
const tokens = Object.fromEntries(Object.keys(accounts).map((name) => [name, randomCredential()])) as Record<Account, string>;
const message = { targetType: "MESSAGE", targetId: "demo-message" };
const flagged = { ...message, scope: "CONTENT", reason: "BULLYING" };
let demo: Awaited<ReturnType<typeof demoData>>;
let repository: MockAuthRepository;
let service: AuthService;
let now: Date;

beforeAll(async () => { demo = await demoData(); });
beforeEach(async () => {
  now = new Date(demo.group.createdAt.getTime() + 60_000);
  repository = new MockAuthRepository(Promise.resolve(structuredClone(demo)));
  service = new AuthService(repository, () => now);
  await repository.transaction(async (tx) => {
    for (const account of Object.keys(accounts) as Account[]) {
      await tx.addSession({ userId: accounts[account], tokenHash: digest(tokens[account]), tokenVersion: 0,
        mfaVerified: account === "admin", expiresAt: new Date(now.getTime() + 3_600_000), lastActiveAt: now, createdAt: now });
    }
  });
});

function request(path: string, account?: Account, body?: object, source = origin) {
  const headers = new Headers({ "x-real-ip": "192.0.2.10", "content-type": "application/json", origin: source });
  if (account) headers.set("cookie", `nzkr_session=${tokens[account]}`);
  return new NextRequest(origin + path, { headers, method: body ? "POST" : "GET", body: body && JSON.stringify(body) });
}

const params = <T extends object>(value: T) => ({ params: Promise.resolve(value) });
const audit = () => repository.transaction((tx) => tx.recentAudit());
const reports = async (query = "") => (await readReports(request(queue + query, "admin"))).json();
const messages = async (account: Account, query = "") =>
  (await readMessages(request(`/api/messages${query}`, account))).json();

it("requires an approved same-group member and same origin to report or block", async () => {
  for (const [handler, path, body] of [[report, "/api/reports", flagged], [block, "/api/blocks", message]] as const) {
    expect((await handler(request(path, undefined, body))).status).toBe(401);
    expect((await handler(request(path, "pending", body))).status).toBe(403);
    expect((await handler(request(path, "admin", body))).status).toBe(403);
    expect((await handler(request(path, "liam", body, "https://elsewhere.invalid"))).status).toBe(403);
    const absent = await handler(request(path, "liam", { ...body, targetId: "absent" }));
    expect(await absent.json()).toEqual({ error: "FORBIDDEN" });
    expect(await (await handler(request(path, "mia", body))).json()).toEqual({ error: "OWN_CONTENT" });
    expect((await handler(request(path, "liam", { ...body, reportedUserId: "demo-3" }))).status).toBe(400);
  }
  expect((await report(request("/api/reports", "liam", { ...flagged, reason: "free text" }))).status).toBe(400);
  await repository.transaction((tx) => tx.removeMembership("demo-group", accounts.liam));
  expect((await report(request("/api/reports", "liam", flagged))).status).toBe(403);
  expect((await block(request("/api/blocks", "liam", message))).status).toBe(403);
  expect((await reports()).total).toBe(0);
});

it("stores one server-built evidence snapshot that survives later changes to the source", async () => {
  expect((await report(request("/api/reports", "liam", flagged))).status).toBe(201);
  expect((await report(request("/api/reports", "liam", flagged))).status).toBe(201);
  const original = demo.exchange.messages[0].body;
  await repository.transaction(async (tx) => {
    await tx.updateUser(accounts.mia, { avatarPreset: "star" });
  });
  const page = await reports();
  expect(page).toMatchObject({ total: 1, openCount: 1, hasMore: false });
  expect(page.reports[0]).toMatchObject({
    kind: "REPORT", targetType: "MESSAGE", reason: "BULLYING", status: "OPEN", groupId: "demo-group",
    member: { id: accounts.mia, status: "APPROVED" },
    evidence: {
      author: { nickname: "kiwi_mia", avatarPreset: "kiwi" }, reporter: { nickname: "kiwi_liam" },
      content: { body: original, parentTitle: demo.exchange.threads[0].title,
        createdAt: demo.exchange.messages[0].createdAt.toISOString() },
    },
  });
  expect((await audit()).map(({ action }) => action).sort()).toEqual(["REPORT_SUBMITTED", "SAFETY_REPORTS_VIEWED"]);
  expect(JSON.stringify(await audit())).not.toContain(original);
});

it("accepts member reports and reports of threads, diary entries and notes", async () => {
  for (const body of [
    { targetType: "THREAD", targetId: "demo-thread", scope: "CONTENT", reason: "OTHER" },
    { targetType: "ENTRY", targetId: "demo-diary", scope: "CONTENT", reason: "PERSONAL_INFO" },
    { targetType: "NOTE", targetId: "demo-diary-note", scope: "CONTENT", reason: "INAPPROPRIATE" },
    { ...flagged, scope: "MEMBER" },
  ]) {
    now = new Date(now.getTime() + 1);
    expect((await report(request("/api/reports", "liam", body))).status).toBe(201);
  }
  const page = await reports("?limit=3");
  expect(page).toMatchObject({ total: 4, limit: 3, hasMore: true });
  expect(page.reports.map((row: { targetType: string }) => row.targetType)).toEqual(["MEMBER", "NOTE", "ENTRY"]);
  expect(page.reports[1].evidence.content).toMatchObject({ kind: "CORRECTION", originalExcerpt: expect.any(String) });
  expect((await reports("?limit=3&offset=3")).reports).toHaveLength(1);
});

it("hides content in both directions, rejects replies and restores it only after every block is removed", async () => {
  expect((await block(request("/api/blocks", "jina", message))).status).toBe(201);
  expect((await block(request("/api/blocks", "jina", message))).status).toBe(201);
  expect((await messages("jina")).threads.items).toEqual([]);
  expect((await messages("jina", "?threadId=demo-thread")).error).toBe("FORBIDDEN");
  const mia = await (await readDiary(request("/api/diary", "mia"))).json();
  expect(mia.entries.items).toEqual([]);
  for (const account of ["mia", "jina"] as const) {
    const reply = account === "jina"
      ? await postMessage(request("/api/messages", account, { threadId: "demo-thread", body: "Hello" }))
      : await postNote(request("/api/diary/notes", account, { entryId: "demo-diary", kind: "ENCOURAGEMENT", body: "Hi" }));
    expect(reply.status).toBe(403);
  }
  expect((await (await readDiary(request("/api/diary?entryId=demo-diary", "jina"))).json())
    .discussion.notes.items).toEqual([]);
  expect((await messages("liam")).threads.items).toHaveLength(1);

  const alerts = await reports();
  expect(alerts.reports).toHaveLength(1);
  expect(alerts.reports[0]).toMatchObject({ kind: "BLOCK", targetType: "MEMBER", reason: null });

  const list = await (await readBlocks(request("/api/blocks", "jina"))).json();
  expect(list.items).toEqual([{ id: expect.any(String), createdAt: expect.any(String),
    member: { nickname: "kiwi_mia", avatarPreset: "kiwi" } }]);
  expect((await (await readBlocks(request("/api/blocks", "mia"))).json()).items).toEqual([]);
  const id = list.items[0].id;
  const remove = (account: Account) => unblock(request(`/api/blocks/${id}/remove`, account, {}), params({ id }));
  expect((await remove("mia")).status).toBe(404);
  await block(request("/api/blocks", "mia", { targetType: "ENTRY", targetId: "demo-diary" }));
  expect((await remove("jina")).status).toBe(200);
  expect((await messages("jina")).threads.items).toEqual([]);
  const [own] = (await (await readBlocks(request("/api/blocks", "mia"))).json()).items;
  expect((await unblock(request(`/api/blocks/${own.id}/remove`, "mia", {}), params({ id: own.id }))).status).toBe(200);
  expect((await messages("jina")).threads.items).toHaveLength(1);
});

it("lets a member undo only their own block", async () => {
  await block(request("/api/blocks", "jina", message));
  const [{ id }] = (await (await readBlocks(request("/api/blocks", "jina"))).json()).items;
  expect((await unblock(request(`/api/blocks/${id}/remove`, "liam", {}), params({ id }))).status).toBe(404);
  expect((await unblock(request(`/api/blocks/${id}/remove`, "jina", {}), params({ id }))).status).toBe(200);
  expect((await messages("jina")).threads.items).toHaveLength(1);
  expect((await audit()).map(({ action }) => action).sort()).toEqual(["USER_BLOCKED", "USER_UNBLOCKED"]);
});

it("restricts the queue to an MFA administrator, audits handling once and suspends the reported member", async () => {
  await report(request("/api/reports", "liam", flagged));
  expect((await readReports(request(queue, "liam"))).status).toBe(403);
  expect((await readReports(request(queue))).status).toBe(401);
  expect((await readReports(request(`${queue}?filter=everything`, "admin"))).status).toBe(400);
  const [{ id }] = (await reports()).reports;
  const review = (account: Account, body: object, source = origin) =>
    reviewReport(request(`${queue}/${id}`, account, body, source), params({ id }));
  expect((await review("liam", { status: "DISMISSED" })).status).toBe(403);
  expect((await review("admin", { status: "DISMISSED" }, "https://elsewhere.invalid")).status).toBe(403);
  expect((await review("admin", { status: "OPEN" })).status).toBe(400);
  expect((await review("admin", { status: "REVIEWED", reason: "POLICY_VIOLATION" })).status).toBe(200);
  expect(await (await review("admin", { status: "DISMISSED" })).json()).toEqual({ error: "REPORT_NOT_OPEN" });
  expect((await reports()).total).toBe(0);
  expect((await reports("?filter=reviewed")).reports[0]).toMatchObject({ reviewNote: "POLICY_VIOLATION" });

  const suspended = await suspendMember(request(`/api/admin/members/${accounts.mia}/suspend`, "admin", {}),
    params({ id: accounts.mia, action: "suspend" }));
  expect(suspended.status).toBe(200);
  expect((await messages("mia")).error).toBe("UNAUTHENTICATED");
  expect((await reports("?filter=all")).reports[0].member.status).toBe("SUSPENDED");
  expect((await audit()).map(({ action }) => action)).toEqual(expect.arrayContaining(
    ["SAFETY_REPORT_REVIEWED", "SUSPEND", "SAFETY_REPORTS_VIEWED"]));
});

it("keeps follow-up evidence for another post or reason while a report is open", async () => {
  const member = { ...flagged, scope: "MEMBER" };
  for (const body of [member, member, { ...member, targetType: "THREAD", targetId: "demo-thread" },
    { ...member, reason: "OTHER" }, flagged, flagged, { ...flagged, reason: "OTHER" }]) {
    expect((await report(request("/api/reports", "liam", body))).status).toBe(201);
  }
  const page = await reports();
  expect(page.reports.map((row: ReportEntry) => `${row.targetType} ${row.evidence.content.id} ${row.reason}`).sort())
    .toEqual(["MEMBER demo-message BULLYING", "MEMBER demo-message OTHER", "MEMBER demo-thread BULLYING",
      "MESSAGE demo-message BULLYING", "MESSAGE demo-message OTHER"]);
  expect((await audit()).filter(({ action }) => action === "REPORT_SUBMITTED")).toHaveLength(5);
});

it("adds no second open block alert for the same post when a member blocks again", async () => {
  const cycle = async (body: object) => {
    expect((await block(request("/api/blocks", "jina", body))).status).toBe(201);
    const [{ id }] = (await (await readBlocks(request("/api/blocks", "jina"))).json()).items;
    expect((await unblock(request(`/api/blocks/${id}/remove`, "jina", {}), params({ id }))).status).toBe(200);
  };
  await cycle(message);
  await cycle(message);
  expect((await reports()).total).toBe(1);
  await cycle({ targetType: "THREAD", targetId: "demo-thread" });
  expect((await reports()).total).toBe(2);
  expect((await audit()).filter(({ action }) => action === "USER_BLOCKED")).toHaveLength(3);
  expect((await audit()).filter(({ action }) => action === "USER_UNBLOCKED")).toHaveLength(3);

  for (const { id } of (await reports()).reports) {
    await reviewReport(request(`${queue}/${id}`, "admin", { status: "REVIEWED" }), params({ id }));
  }
  await cycle(message);
  expect((await reports()).total).toBe(1);
});

it("rate-limits reports per account", async () => {
  for (let i = 0; i < 10; i++) expect((await report(request("/api/reports", "liam", flagged))).status).toBe(201);
  expect((await report(request("/api/reports", "liam", flagged))).status).toBe(429);
});
