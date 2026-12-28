import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";
import { validateDevelopmentSeed } from "../../../prisma/seed-guard";
import { digest, randomCredential } from "./credentials";
import { createAuthDatabase } from "./database";
import { demoInvite, demoPassword, demoTotpSecret } from "./demo";
import { totpCode } from "./totp";
import { silentWave } from "./voice-fixtures";

const origin = process.env.NZKR_LIVE_TEST_ORIGIN;
const live = describe.skipIf(!origin);

live("PostgreSQL 17 authentication concurrency (disposable seeded DB)", () => {
  if (!origin) return;
  if (!["localhost", "127.0.0.1", "[::1]"].includes(new URL(origin).hostname)) {
    throw new Error("The live test server must be local.");
  }
  validateDevelopmentSeed({ ...process.env, NODE_ENV: "test" });
  const db = createAuthDatabase();
  afterAll(() => db.$disconnect());

  function call(path: string, { body, cookie, ip = "192.0.2.1" }: {
    body?: object; cookie?: string; ip?: string;
  } = {}) {
    const headers = new Headers({ origin: origin!, "x-real-ip": ip });
    if (cookie) headers.set("cookie", cookie);
    if (body) headers.set("content-type", "application/json");
    return fetch(new URL(path, origin), { headers, method: body ? "POST" : "GET", body: body && JSON.stringify(body) });
  }

  function token(response: Response) {
    const pair = response.headers.get("set-cookie")?.split(";")[0];
    if (!pair) throw new Error(`Missing session cookie (HTTP ${response.status}).`);
    return pair;
  }

  it("accepts concurrent signups and logins and revokes an active session during parallel reads", async () => {
    const suffix = randomUUID().slice(0, 8).replace(/[0-9]/g, (digit) => String.fromCharCode(103 + Number(digit)));
    const before = await db.inviteCode.findUniqueOrThrow({ where: { codeHash: digest(demoInvite) } });
    const expiredKey = randomUUID();
    await db.authRateLimit.create({ data: { key: expiredKey, count: 1, expiresAt: new Date(0) } });
    const signups = await Promise.all(Array.from({ length: 8 }, (_, i) => call("/api/auth/signup", {
      body: { nickname: `live_${suffix}_${i}`, inviteCode: demoInvite, password: demoPassword, avatarPreset: "kiwi" },
      ip: `192.0.2.${i + 2}`,
    })));
    expect(signups.map((response) => response.status)).toEqual(Array(8).fill(201));
    expect(await db.authRateLimit.findUnique({ where: { key: expiredKey } })).toBeNull();
    const after = await db.inviteCode.findUniqueOrThrow({ where: { id: before.id } });
    expect(after.usedCount - before.usedCount).toBe(8);

    const logins = await Promise.all(Array.from({ length: 20 }, (_, i) => call("/api/auth/login", {
      body: { nickname: "kiwi_mia", password: demoPassword }, ip: `198.51.100.${i + 1}`,
    })));
    expect(logins.map((response) => response.status)).toEqual(Array(20).fill(200));
    const memberCookie = token(logins[0]);
    const memberSessionHash = digest(memberCookie.split("=")[1]);
    await db.session.update({
      where: { tokenHash: memberSessionHash }, data: { lastActiveAt: new Date(Date.now() - 61_000) },
    });
    const firstMe = await call("/api/auth/me", { cookie: memberCookie });
    expect(firstMe.status).toBe(200);
    const { user } = await firstMe.json();
    await db.session.update({
      where: { tokenHash: memberSessionHash }, data: { lastActiveAt: new Date(Date.now() - 61_000) },
    });

    const profile = {
      avatarPreset: "wave", nativeLanguage: "en", learningLanguage: "ko", languageLevel: "beginner",
      timeZone: "Pacific/Auckland", interests: ["music", "food"],
    };
    const saves = await Promise.all(logins.slice(0, 6).map((response) =>
      call("/api/profile", { cookie: token(response), body: profile })));
    expect(saves.map((response) => response.status)).toEqual(Array(6).fill(200));
    expect(await (await call("/api/profile", { cookie: memberCookie })).json()).toMatchObject({
      nickname: "kiwi_mia", avatarPreset: "wave", settings: { timeZone: "Pacific/Auckland", interests: ["food", "music"] },
    });
    expect(await db.profile.count({ where: { userId: user.id } })).toBe(1);
    expect(await db.auditLog.count({ where: { actorId: user.id, action: "PROFILE_UPDATED" } })).toBeGreaterThanOrEqual(6);
    for (const invalid of [
      { learningLanguage: "en" }, { timeZone: "Europe/London" }, { interests: ["free text"] },
    ]) {
      await expect(db.profile.update({ where: { userId: user.id }, data: invalid })).rejects.toThrow();
    }

    const challenge = await call("/api/auth/login", { body: { nickname: "admin_james", password: demoPassword } });
    expect(challenge.status).toBe(200);
    const admin = await call("/api/auth/mfa/verify", {
      cookie: token(challenge), body: { code: totpCode(demoTotpSecret, Math.floor(Date.now() / 30_000)) },
    });
    expect(admin.status).toBe(200);
    const adminCookie = token(admin);
    const safetyPath = "/api/safety/check";
    const flagsPath = "/api/admin/safety/flags";
    const blockedText = "synthetic@example.invalid";
    const checks = await Promise.all(["diary", "signup_nickname", "comment"].map((context) => call(safetyPath, {
      cookie: memberCookie, body: { text: blockedText, context },
    })));
    expect(checks.map(({ status }) => status)).toEqual([422, 422, 422]);
    const flags = await db.safetyFlag.findMany({ where: { userId: user.id }, orderBy: { attemptCount: "asc" } });
    expect(flags.map(({ attemptCount, escalated }) => [attemptCount, escalated])).toEqual([[1, false], [2, false], [3, true]]);
    expect(flags.map(({ context }) => context)).toEqual(Array(3).fill("safety_check"));
    expect(flags[2]).toMatchObject({ categories: ["email"], contentLength: blockedText.length });
    for (const invalid of [{ context: "untrusted" }, { contentLength: -1 }, { attemptCount: 0 },
      { categories: [blockedText] }, { reviewNote: blockedText }]) {
      await expect(db.safetyFlag.update({ where: { id: flags[2].id }, data: invalid })).rejects.toThrow();
    }
    expect((await call(flagsPath, { cookie: memberCookie })).status).toBe(403);
    const queue = await (await call(flagsPath, { cookie: adminCookie })).json();
    expect(queue).toMatchObject({ openCount: 3, escalatedCount: 1, filter: "open", limit: 20, total: 3 });
    expect(queue.flags[0].user.nickname).toBe("kiwi_mia");
    const list = async (query: string) => (await call(`${flagsPath}?${query}`, { cookie: adminCookie })).json();
    const firstPage = await list("filter=all&limit=2");
    const secondPage = await list("filter=all&limit=2&offset=2");
    expect(firstPage).toMatchObject({ limit: 2, offset: 0, total: 3, hasMore: true });
    expect(firstPage.flags).toHaveLength(2);
    expect(firstPage.flags[0].id).toBe(flags[2].id);
    expect(secondPage).toMatchObject({ limit: 2, offset: 2, total: 3, hasMore: false });
    expect(secondPage.flags).toHaveLength(1);
    expect(new Set([...firstPage.flags, ...secondPage.flags].map(({ id }) => id))).toEqual(new Set(flags.map(({ id }) => id)));
    expect(await list("filter=escalated")).toMatchObject({ flags: [{ id: flags[2].id }], total: 1 });
    expect(await list("limit=1000")).toMatchObject({ limit: 50 });
    expect((await call(`${flagsPath}?offset=-1`, { cookie: adminCookie })).status).toBe(400);
    expect((await call(safetyPath, { cookie: adminCookie, body: { text: blockedText, dryRun: true } })).status).toBe(200);
    const reviewPath = `${flagsPath}/${flags[2].id}`;
    const reviews = await Promise.all(Array.from({ length: 2 }, () => call(reviewPath, {
      cookie: adminCookie, body: { status: "REVIEWED", reason: "POLICY_VIOLATION", ignoredText: blockedText },
    })));
    expect(reviews.map(({ status }) => status).sort()).toEqual([200, 404]);
    expect(await db.safetyFlag.findUnique({ where: { id: flags[2].id } })).toMatchObject({
      status: "REVIEWED", reviewNote: "POLICY_VIOLATION",
    });
    expect(await list("filter=all&limit=1")).toMatchObject({ flags: [{ status: "OPEN" }], total: 3 });
    expect(await list("filter=escalated")).toMatchObject({ flags: [], total: 0, openCount: 2, escalatedCount: 0 });
    expect(await list("filter=reviewed")).toMatchObject({ flags: [{ id: flags[2].id, context: "safety_check" }], total: 1 });
    const safetyAudit = await db.auditLog.findMany({ where: { action: "SAFETY_FLAG_REVIEWED" } });
    expect(safetyAudit).toHaveLength(1);
    expect(safetyAudit[0].metadata).toEqual({ flagId: flags[2].id, status: "REVIEWED" });
    expect(JSON.stringify({ safetyAudit, flags, queue })).not.toContain(blockedText);

    const learningPath = "/api/learning";
    const adminLearningPath = "/api/admin/learning";
    const seeded = await (await call(learningPath, { cookie: memberCookie })).json();
    expect(seeded).toMatchObject({ limit: 50, topics: expect.any(Array), phrases: expect.any(Array), quizzes: expect.any(Array) });
    expect(seeded.featuredDaily).toMatchObject({ cadence: "DAILY" });
    expect(seeded.featuredWeekly).toMatchObject({ cadence: "WEEKLY" });
    expect(seeded.topics.map(({ id }: { id: string }) => id)).not.toContain(seeded.featuredDaily.id);
    expect(seeded.topics.map(({ id }: { id: string }) => id)).not.toContain(seeded.featuredWeekly.id);
    expect(seeded.quizzes.length).toBeGreaterThan(0);
    expect(Object.keys(seeded.quizzes[0]).sort()).toEqual(["choices", "id", "promptEn", "promptKo"]);
    expect((await call(adminLearningPath, { cookie: memberCookie })).status).toBe(403);
    const editing = await (await call(adminLearningPath, { cookie: adminCookie })).json();
    const quiz = editing.quizzes[0];
    const attempt = { questionId: quiz.id, selectedIndex: quiz.correctIndex };
    expect(await (await call(learningPath + "/quiz/grade", { cookie: memberCookie, body: attempt })).json())
      .toMatchObject({ correct: true, correctIndex: quiz.correctIndex });
    const quizPath = adminLearningPath + "/quizzes";
    expect((await call(quizPath, { cookie: adminCookie, body: { ...quiz, explanationEn: blockedText } })).status).toBe(422);
    expect(await db.safetyFlag.count({ where: { context: "learning_quiz" } })).toBe(1);
    expect((await call(quizPath, { cookie: adminCookie, body: { id: quiz.id, active: false } })).status).toBe(200);
    expect((await call(learningPath + "/quiz/grade", { cookie: memberCookie, body: attempt })).status).toBe(404);
    expect((await call(quizPath, { cookie: adminCookie, body: { id: quiz.id, active: true } })).status).toBe(200);
    const quizAudits = await db.auditLog.findMany({ where: { action: "QUIZ_QUESTION_SAVED" } });
    expect(quizAudits.map(({ metadata }) => metadata)).toEqual(expect.arrayContaining([
      { learningId: quiz.id, active: false }, { learningId: quiz.id, active: true },
    ]));
    expect(quizAudits).toHaveLength(2);
    for (const data of [{ choices: ["only one"] }, { choices: ["a", "b", "c", "d", "e"] }, { correctIndex: -1 }, { correctIndex: 3 }]) {
      await expect(db.quizQuestion.update({ where: { id: quiz.id }, data })).rejects.toThrow();
    }
    await expect(db.topicCard.update({ where: { id: seeded.topics[0].id }, data: { cadence: "MONTHLY" } })).rejects.toThrow();
    await expect(db.phraseCard.update({ where: { id: seeded.phrases[0].id }, data: { category: "SPORT" } })).rejects.toThrow();

    const groupResponse = await call("/api/admin/groups", { cookie: adminCookie, body: { name: `Live ${suffix}` } });
    expect(groupResponse.status).toBe(201);
    const { group } = await groupResponse.json();
    const membershipPath = `/api/admin/groups/${group.id}/members`;
    expect((await call(membershipPath, { cookie: adminCookie, body: { userId: user.id, action: "add" } })).status).toBe(200);
    expect(await db.groupMembership.findUnique({ where: { groupId_userId: { groupId: group.id, userId: user.id } } })).not.toBeNull();
    expect((await call(membershipPath, { cookie: adminCookie, body: { userId: user.id, action: "remove" } })).status).toBe(200);
    const newInvite = await call("/api/admin/invites", {
      cookie: adminCookie, body: { label: "Live test", groupName: group.name, maxUses: 1, expiresInDays: 2 },
    });
    expect(newInvite.status).toBe(201);
    const { code, invite } = await newInvite.json();
    expect(await db.inviteCode.findUnique({ where: { id: invite.id } })).toMatchObject({ codeHash: digest(code) });
    const originalSettings = await (await call("/api/admin/settings", { cookie: adminCookie })).json();
    const settingsPath = "/api/admin/settings";
    expect((await call(settingsPath, { cookie: adminCookie, body: { ...originalSettings, signupsPaused: true } })).status).toBe(200);
    const newApplication = { nickname: `invite_${suffix}`, password: demoPassword, avatarPreset: "kiwi", inviteCode: code };
    expect(await (await call("/api/auth/signup", { body: newApplication })).json()).toEqual({ error: "SIGNUPS_PAUSED" });
    expect((await call(settingsPath, { cookie: adminCookie, body: originalSettings })).status).toBe(200);
    expect((await call("/api/auth/signup", { body: newApplication })).status).toBe(201);
    expect((await call(`/api/admin/invites/${invite.id}/revoke`, { cookie: adminCookie, body: {} })).status).toBe(200);
    const adminOverview = await (await call("/api/admin/members", { cookie: adminCookie })).json();
    expect(adminOverview.audit.map(({ action }: { action: string }) => action)).toEqual(expect.arrayContaining([
      "GROUP_CREATED", "GROUP_MEMBER_ADDED", "GROUP_MEMBER_REMOVED", "INVITE_CREATED", "INVITE_REVOKED", "SETTINGS_UPDATED",
    ]));
    const loginFlood = (network: string) => Array.from({ length: 8 }, (_, i) => (async () => {
      const statuses = [];
      for (let round = 0; round < 3; round++) {
        statuses.push((await call("/api/auth/login", {
          body: { nickname: "kiwi_mia", password: demoPassword }, ip: `${network}.${i + 1}`,
        })).status);
      }
      return statuses;
    })());
    const [revoked, ...revokeLogins] = await Promise.all([
      call(`/api/admin/members/${user.id}/revoke-sessions`, { cookie: adminCookie, body: {} }),
      ...loginFlood("203.0.113"),
    ]);
    expect(revoked.status).toBe(200);
    expect(revokeLogins.flat().every((status) => [200, 401, 429].includes(status))).toBe(true);
    expect((await call("/api/auth/me", { cookie: memberCookie })).status).toBe(401);

    const fresh = await call("/api/auth/login", {
      body: { nickname: "kiwi_mia", password: demoPassword }, ip: "198.51.100.200",
    });
    expect(fresh.status).toBe(200);
    const freshCookie = token(fresh);
    await db.session.update({
      where: { tokenHash: digest(freshCookie.split("=")[1]) }, data: { lastActiveAt: new Date(Date.now() - 61_000) },
    });
    const reads = Array.from({ length: 12 }, () => (async () => {
      const statuses = [];
      for (let i = 0; i < 5; i++) statuses.push((await call("/api/auth/me", { cookie: freshCookie })).status);
      return statuses;
    })());
    const suspendLogins = loginFlood("203.0.114");
    const suspend = call(`/api/admin/members/${user.id}/suspend`, { cookie: adminCookie, body: {} });
    const [suspended, ...during] = await Promise.all([suspend, ...reads]);
    expect(suspended.status).toBe(200);
    expect(during.flat().every((status) => status === 200 || status === 401)).toBe(true);
    expect((await Promise.all(suspendLogins)).flat().every((status) => [200, 401, 403, 429].includes(status))).toBe(true);
    expect((await call("/api/auth/me", { cookie: freshCookie })).status).toBe(401);
    expect(await db.session.count({ where: { userId: user.id } })).toBe(0);
  }, 60_000);

  it("persists blocks and keeps report evidence immutable", async () => {
    const login = async (nickname: string, ip: string) =>
      token(await call("/api/auth/login", { body: { nickname, password: demoPassword }, ip }));
    const liam = await login("kiwi_liam", "198.51.100.210");
    const jina = await login("seoul_jina", "198.51.100.211");
    const target = { targetType: "MESSAGE", targetId: "demo-message" };
    await db.userBlock.deleteMany();
    const flagged = { ...target, scope: "CONTENT", reason: "BULLYING" };
    const sent = await Promise.all(Array.from({ length: 5 }, () => call("/api/reports", { cookie: liam, body: flagged })));
    expect(sent.map((response) => response.status)).toEqual(Array(5).fill(201));
    const where = { reporterId: "demo-2", targetId: "demo-message", status: "OPEN" } as const;
    expect(await db.safetyReport.count({ where })).toBe(1);
    const member = { ...flagged, scope: "MEMBER" };
    for (const body of [{ ...flagged, reason: "OTHER" }, member, member,
      { ...member, targetType: "THREAD", targetId: "demo-thread" }]) {
      expect((await call("/api/reports", { cookie: liam, body })).status).toBe(201);
    }
    expect(await db.safetyReport.count({ where: { reporterId: "demo-2", status: "OPEN" } })).toBe(4);
    const blocked = await Promise.all(Array.from({ length: 5 }, () => call("/api/blocks", { cookie: jina, body: target })));
    expect(blocked.map((response) => response.status)).toEqual(Array(5).fill(201));
    expect(await db.userBlock.count({ where: { blockerId: "demo-3", blockedId: "demo-1" } })).toBe(1);
    expect((await call("/api/messages?threadId=demo-thread", { cookie: jina })).status).toBe(403);
    const { items } = await (await call("/api/blocks", { cookie: jina })).json();
    expect((await call(`/api/blocks/${items[0].id}/remove`, { cookie: jina, body: {} })).status).toBe(200);
    expect((await call("/api/messages?threadId=demo-thread", { cookie: jina })).status).toBe(200);
    expect((await call("/api/blocks", { cookie: jina, body: target })).status).toBe(201);
    expect(await db.safetyReport.count({ where: { kind: "BLOCK", reporterId: "demo-3", status: "OPEN" } })).toBe(1);
    expect(await db.auditLog.count({ where: { actorId: "demo-3", action: "USER_BLOCKED" } })).toBe(2);

    const report = await db.safetyReport.findFirstOrThrow({ where });
    const update = (data: object) => db.safetyReport.update({ where: { id: report.id }, data });
    await expect(update({ evidence: {} })).rejects.toThrow();
    await expect(update({ reportedUserId: "demo-4" })).rejects.toThrow();
    await expect(db.safetyReport.delete({ where: { id: report.id } })).rejects.toThrow();
    await expect(db.$executeRawUnsafe('TRUNCATE "SafetyReport"')).rejects.toThrow();
    await update({ status: "DISMISSED" });
    await expect(update({ status: "OPEN" })).rejects.toThrow();
    await expect(db.userBlock.create({ data: { blockerId: "demo-2", blockedId: "demo-2" } })).rejects.toThrow();
  }, 60_000);

  it("enforces voice constraints and preserves report audio after source deletion", async () => {
    const sender = token(await call("/api/auth/login", {
      body: { nickname: "seoul_jina", password: demoPassword }, ip: "198.51.100.212",
    }));
    const reporter = token(await call("/api/auth/login", {
      body: { nickname: "kiwi_liam", password: demoPassword }, ip: "198.51.100.213",
    }));
    const { thread } = await (await call("/api/messages", { cookie: sender,
      body: { groupId: "demo-group", title: "Voice practice", body: "Practice reply" } })).json();
    const pcm = silentWave(1);
    const form = new FormData();
    form.set("threadId", thread.id);
    form.set("durationSec", "30");
    form.set("audio", new Blob([pcm], { type: "audio/wav" }), "test.wav");
    const send = () => fetch(new URL("/api/voice", origin), {
      method: "POST", headers: { origin, cookie: sender, "x-real-ip": "198.51.100.212" }, body: form,
    });
    expect((await send()).status).toBe(403);
    await db.appSettings.update({ where: { id: "default" }, data: { enableVoiceClips: true } });
    const posted = await send();
    expect(posted.status).toBe(201);
    const { message } = await posted.json();
    const { id } = message.voiceClip;
    const path = `/api/voice/${id}`;
    const streamed = await call(path, { cookie: reporter });
    expect(streamed.status).toBe(200);
    const bytes = new Uint8Array(await streamed.arrayBuffer());
    expect(bytes.length).toBe(32_044);
    const row = await db.voiceClip.findUniqueOrThrow({ where: { id } });
    expect(row).toMatchObject({ messageId: message.id, durationSec: 1, byteSize: bytes.length, mimeType: "audio/wav" });
    expect(row.audioData).toEqual(bytes);
    for (const data of [{ mimeType: "text/html" }, { durationSec: 0 }, { durationSec: 31 },
      { byteSize: 0 }, { byteSize: 1_048_577 }, { byteSize: 1 }]) {
      await expect(db.voiceClip.update({ where: { id }, data })).rejects.toThrow();
    }
    await expect(db.voiceClip.create({ data: { ...row, id: randomUUID() } })).rejects.toThrow();

    expect((await call("/api/reports", { cookie: reporter,
      body: { scope: "CONTENT", targetType: "MESSAGE", targetId: message.id, reason: "OTHER" } })).status).toBe(201);
    const report = await db.safetyReport.findFirstOrThrow({ where: { targetId: message.id } });
    expect(report.evidenceAudio).toEqual(bytes);
    expect(report.evidenceAudioMime).toBe("audio/wav");
    for (const data of [{ evidenceAudio: null }, { evidenceAudioMime: "audio/ogg" }]) {
      await expect(db.safetyReport.update({ where: { id: report.id }, data })).rejects.toThrow();
    }

    const adminToken = randomCredential();
    const now = new Date();
    await db.session.create({ data: { userId: "demo-0", tokenHash: digest(adminToken), tokenVersion: 0,
      mfaVerified: true, expiresAt: new Date(now.getTime() + 60_000), lastActiveAt: now } });
    const proofPath = `/api/admin/safety/reports/${report.id}/voice`;
    await db.appSettings.update({ where: { id: "default" }, data: { enableVoiceClips: false } });
    await db.message.delete({ where: { id: message.id } });
    expect(await db.voiceClip.findUnique({ where: { id } })).toBeNull();
    expect((await call(path, { cookie: reporter })).status).toBe(404);
    expect((await call(proofPath, { cookie: reporter })).status).toBe(403);
    const proof = await call(proofPath, { cookie: `nzkr_session=${adminToken}` });
    expect(proof.status).toBe(200);
    expect(new Uint8Array(await proof.arrayBuffer())).toEqual(bytes);
    expect(await db.auditLog.count({ where: { action: "SAFETY_REPORT_VOICE_VIEWED", targetUserId: "demo-3" } })).toBe(1);
  }, 60_000);
});
