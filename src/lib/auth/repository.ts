import { randomInt, randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { Prisma, type AppSettings, type AuditLog, type Group, type GroupMembership, type InviteCode, type Profile,
  type SafetyFlag, type Session, type User } from "@prisma/client";
import { getMode } from "../env";
import type { LearningContent, LearningKind, TopicCadence } from "../learning";
import { safetyFlagStatuses, type SafetyCategory, type SafetyContext, type SafetyFlagFilter,
  type SafetyReviewReason, type SafetyReviewStatus } from "../safety-filter";
import { createAuthDatabase } from "./database";
import { demoData } from "./demo";
import { mockExchange, prismaExchange, type ExchangeData, type ExchangeStore } from "./exchange-store";
import { defaultSettings, type AdminSettings } from "./public";
import { mockReports, prismaReports, type ReportData, type ReportStore } from "./report-store";

type UserChanges = Partial<Pick<User, "passwordHash" | "status" | "tokenVersion" | "mustChangePassword" |
  "tempPasswordUsed" | "tempPasswordExpiresAt" | "lastTotpStep" | "approvedById" | "approvedAt" | "avatarPreset">>;
type NewUser = Pick<User, "nickname" | "avatarPreset" | "passwordHash" | "inviteCodeId">;
type NewSession = Omit<Session, "id">;
type NewAudit = Omit<AuditLog, "id" | "metadata"> & { metadata?: Prisma.InputJsonObject };
type NewInvite = Omit<InviteCode, "id" | "usedCount" | "revokedAt">;
type NewGroup = Omit<Group, "id">;
type MemberRow = User & { groupMemberships: { group: Pick<Group, "id" | "name"> }[]; inviteCode: { groupName: string } | null };
type NewSafetyFlag = Pick<SafetyFlag, "userId" | "contentLength" | "createdAt"> &
  { context: SafetyContext; categories: SafetyCategory[] };
type SafetyFlagRow = SafetyFlag & { user: Pick<User, "nickname" | "avatarPreset"> | null };
type SafetyReview = { flagId: string; adminId: string; status: SafetyReviewStatus; reason: SafetyReviewReason | null; now: Date };
type LearningWrite = { active: boolean; updatedById: string; updatedAt: Date };
type LearningRow<T> = T & LearningWrite & { id: string; sortOrder: number; createdAt: Date };
type LearningStore<T> = {
  list(offset: number, limit: number, activeOnly: boolean, excludeIds?: string[]): Promise<LearningRow<T>[]>;
  count(activeOnly: boolean, excludeIds?: string[]): Promise<number>;
  find(id: string, activeOnly?: boolean): Promise<LearningRow<T> | null>;
  create(content: T, metadata: LearningWrite & { sortOrder: number; createdAt: Date }): Promise<LearningRow<T>>;
  update(id: string, metadata: LearningWrite & { sortOrder?: number }, content?: T): Promise<LearningRow<T>>;
};
const learningOrder = [{ sortOrder: "asc" as const }, { id: "asc" as const }];
const safetyWindow = 24 * 60 * 60_000;
const safetyCriteria: Record<SafetyFlagFilter, Partial<Pick<SafetyFlag, "status" | "escalated">>> = {
  open: { status: "OPEN" },
  escalated: { status: "OPEN", escalated: true },
  reviewed: { status: "REVIEWED" },
  dismissed: { status: "DISMISSED" },
  all: {},
};

function matchesSafetyFilter(flag: SafetyFlag, filter: SafetyFlagFilter) {
  const { status, escalated } = safetyCriteria[filter];
  return (status === undefined || flag.status === status) && (escalated === undefined || flag.escalated === escalated);
}

export interface AuthTransaction {
  exchange: ExchangeStore;
  reports: ReportStore;
  learning: { [K in LearningKind]: LearningStore<LearningContent[K]> };
  featuredTopic(cadence: TopicCadence, rotation: number): Promise<LearningRow<LearningContent["topics"]> | null>;
  userByNickname(nickname: string): Promise<User | null>;
  userById(id: string): Promise<User | null>;
  lockUser(id: string): Promise<void>;
  profileByUserId(userId: string): Promise<Profile | null>;
  saveProfile(profile: Profile): Promise<Profile>;
  members(): Promise<MemberRow[]>;
  addUser(user: NewUser): Promise<User>;
  updateUser(id: string, changes: UserChanges): Promise<User>;
  inviteByHash(codeHash: string): Promise<InviteCode | null>;
  inviteById(id: string): Promise<InviteCode | null>;
  listInvites(): Promise<InviteCode[]>;
  addInvite(data: NewInvite): Promise<InviteCode>;
  revokeInvite(id: string, now: Date): Promise<boolean>;
  consumeInvite(id: string): Promise<void>;
  readSettings(): Promise<AppSettings>;
  saveSettings(settings: AdminSettings, actorId: string, now: Date): Promise<AppSettings>;
  listGroups(): Promise<Group[]>;
  groupById(id: string): Promise<Group | null>;
  groupByName(name: string): Promise<Group | null>;
  addGroup(data: NewGroup): Promise<Group>;
  addMembership(data: Omit<GroupMembership, "id">): Promise<boolean>;
  removeMembership(groupId: string, userId: string): Promise<boolean>;
  sessionByHash(tokenHash: string): Promise<Session | null>;
  addSession(session: NewSession): Promise<void>;
  removeSession(tokenHash: string): Promise<void>;
  removeUserSessions(userId: string): Promise<void>;
  addAudit(audit: NewAudit): Promise<void>;
  recentAudit(): Promise<AuditLog[]>;
  recordSafetyFlag(data: NewSafetyFlag): Promise<SafetyFlag>;
  listSafetyFlags(filter: SafetyFlagFilter, offset: number, limit: number): Promise<SafetyFlagRow[]>;
  countSafetyFlags(filter: SafetyFlagFilter): Promise<number>;
  reviewSafetyFlag(data: SafetyReview): Promise<SafetyFlag | null>;
  chargeAttempt(key: string, now: Date, windowMs: number, limit: number): Promise<boolean>;
  reserveAttempt(key: string, now: Date, windowMs: number, limit: number): Promise<number | null>;
  attempts(key: string, now: Date): Promise<number>;
  clearAttempts(key: string): Promise<void>;
}

export interface AuthRepository {
  transaction<T>(work: (tx: AuthTransaction) => Promise<T>, isolation?: "snapshot" | "committed"): Promise<T>;
  touchSession(id: string, now: Date, cutoff: Date): Promise<void>;
  pruneExpiredAttempts(now: Date): Promise<void>;
}

function prismaTransaction(db: Prisma.TransactionClient): AuthTransaction {
  const learning: AuthTransaction["learning"] = {
    topics: {
      list: (offset, limit, activeOnly, excludeIds: string[] = []) => db.topicCard.findMany({
        where: { active: activeOnly ? true : undefined, id: { notIn: excludeIds } },
        skip: offset, take: limit, orderBy: learningOrder,
      }),
      count: (activeOnly, excludeIds: string[] = []) => db.topicCard.count({
        where: { active: activeOnly ? true : undefined, id: { notIn: excludeIds } },
      }),
      find: (id, activeOnly) => db.topicCard.findUnique({ where: { id, active: activeOnly ? true : undefined } }),
      create: (content, metadata) => db.topicCard.create({ data: { ...content, ...metadata } }),
      update: (id, metadata, content) => db.topicCard.update({ where: { id }, data: { ...content, ...metadata } }),
    },
    phrases: {
      list: (offset, limit, activeOnly, excludeIds = []) => db.phraseCard.findMany({
        where: { active: activeOnly ? true : undefined, id: { notIn: excludeIds } },
        skip: offset, take: limit, orderBy: learningOrder,
      }),
      count: (activeOnly, excludeIds = []) => db.phraseCard.count({
        where: { active: activeOnly ? true : undefined, id: { notIn: excludeIds } },
      }),
      find: (id, activeOnly) => db.phraseCard.findUnique({ where: { id, active: activeOnly ? true : undefined } }),
      create: (content, metadata) => db.phraseCard.create({ data: { ...content, ...metadata } }),
      update: (id, metadata, content) => db.phraseCard.update({ where: { id }, data: { ...content, ...metadata } }),
    },
    quizzes: {
      list: (offset, limit, activeOnly, excludeIds = []) => db.quizQuestion.findMany({
        where: { active: activeOnly ? true : undefined, id: { notIn: excludeIds } },
        skip: offset, take: limit, orderBy: learningOrder,
      }),
      count: (activeOnly, excludeIds = []) => db.quizQuestion.count({
        where: { active: activeOnly ? true : undefined, id: { notIn: excludeIds } },
      }),
      find: (id, activeOnly) => db.quizQuestion.findUnique({ where: { id, active: activeOnly ? true : undefined } }),
      create: (content, metadata) => db.quizQuestion.create({ data: { ...content, ...metadata } }),
      update: (id, metadata, content) => db.quizQuestion.update({ where: { id }, data: { ...content, ...metadata } }),
    },
  };
  async function reserveAttempt(key: string, now: Date, windowMs: number, limit: number) {
    const expiresAt = new Date(now.getTime() + windowMs);
    await db.authRateLimit.createMany({ data: { key, count: 0, expiresAt }, skipDuplicates: true });
    const reset = await db.authRateLimit.updateMany({
      where: { key, expiresAt: { lte: now } }, data: { count: 1, expiresAt },
    });
    if (reset.count) return 1;
    const [charged] = await db.authRateLimit.updateManyAndReturn({
      where: { key, count: { lt: limit } }, data: { count: { increment: 1 } }, select: { count: true },
    });
    return charged?.count ?? null;
  }
  return {
    learning,
    exchange: prismaExchange(db),
    reports: prismaReports(db),
    async featuredTopic(cadence, rotation) {
      const where = { cadence, active: true };
      const count = await db.topicCard.count({ where });
      return count ? db.topicCard.findFirst({ where, skip: rotation % count, orderBy: learningOrder }) : null;
    },
    userByNickname: (nickname) => db.user.findUnique({ where: { nickname } }),
    userById: (id) => db.user.findUnique({ where: { id } }),
    async lockUser(id) {
      await db.user.updateMany({ where: { id }, data: { tokenVersion: { increment: 0 } } });
    },
    profileByUserId: (userId) => db.profile.findUnique({ where: { userId } }),
    saveProfile: (data) => db.profile.upsert({ where: { userId: data.userId }, create: data, update: data }),
    members: () => db.user.findMany({
      where: { role: "MEMBER" }, orderBy: { createdAt: "desc" },
      include: {
        groupMemberships: { select: { group: { select: { id: true, name: true } } }, orderBy: { createdAt: "asc" } },
        inviteCode: { select: { groupName: true } },
      },
    }),
    addUser: (data) => db.user.create({ data }),
    updateUser: (id, data) => db.user.update({ where: { id }, data }),
    inviteByHash: (codeHash) => db.inviteCode.findUnique({ where: { codeHash } }),
    inviteById: (id) => db.inviteCode.findUnique({ where: { id } }),
    listInvites: () => db.inviteCode.findMany({ orderBy: { createdAt: "desc" } }),
    addInvite: (data) => db.inviteCode.create({ data }),
    async revokeInvite(id, revokedAt) {
      return (await db.inviteCode.updateMany({ where: { id, revokedAt: null }, data: { revokedAt } })).count > 0;
    },
    async consumeInvite(id) {
      await db.inviteCode.update({ where: { id }, data: { usedCount: { increment: 1 } } });
    },
    readSettings: () => db.appSettings.findUniqueOrThrow({ where: { id: "default" } }),
    saveSettings: (settings, updatedById, updatedAt) => db.appSettings.update({
      where: { id: "default" }, data: { ...settings, updatedById, updatedAt },
    }),
    listGroups: () => db.group.findMany({ orderBy: { name: "asc" } }),
    groupById: (id) => db.group.findUnique({ where: { id } }),
    groupByName: (name) => db.group.findUnique({ where: { name } }),
    addGroup: (data) => db.group.create({ data }),
    async addMembership(data) {
      return (await db.groupMembership.createMany({ data, skipDuplicates: true })).count > 0;
    },
    async removeMembership(groupId, userId) {
      return (await db.groupMembership.deleteMany({ where: { groupId, userId } })).count > 0;
    },
    sessionByHash: (tokenHash) => db.session.findUnique({ where: { tokenHash } }),
    async addSession(data) {
      await db.session.deleteMany({ where: { userId: data.userId, expiresAt: { lte: data.createdAt } } });
      await db.session.create({ data });
    },
    async removeSession(tokenHash) {
      await db.session.deleteMany({ where: { tokenHash } });
    },
    async removeUserSessions(userId) {
      await db.session.deleteMany({ where: { userId } });
    },
    async addAudit(data) {
      await db.auditLog.create({ data });
    },
    recentAudit: () => db.auditLog.findMany({ take: 50, orderBy: { createdAt: "desc" } }),
    async recordSafetyFlag({ userId, context, categories, contentLength, createdAt }) {
      const attemptCount = 1 + (userId === null ? 0 : await db.safetyFlag.count({
        where: { userId, createdAt: { gt: new Date(createdAt.getTime() - safetyWindow), lte: createdAt } },
      }));
      return db.safetyFlag.create({ data: { userId, context, categories, contentLength, createdAt,
        attemptCount, escalated: attemptCount >= 3 } });
    },
    listSafetyFlags: (filter, offset, limit) => db.safetyFlag.findMany({
      where: safetyCriteria[filter], skip: offset, take: limit,
      orderBy: [{ status: "asc" }, { escalated: "desc" }, { createdAt: "desc" }, { id: "desc" }],
      include: { user: { select: { nickname: true, avatarPreset: true } } },
    }),
    countSafetyFlags: (filter) => db.safetyFlag.count({ where: safetyCriteria[filter] }),
    async reviewSafetyFlag({ flagId, adminId, status, reason, now }) {
      const [flag] = await db.safetyFlag.updateManyAndReturn({
        where: { id: flagId, status: "OPEN" },
        data: { status, reviewedById: adminId, reviewedAt: now, reviewNote: reason },
      });
      return flag ?? null;
    },
    async chargeAttempt(key, now, windowMs, limit) {
      return (await reserveAttempt(key, now, windowMs, limit)) !== null;
    },
    reserveAttempt,
    async attempts(key, now) {
      const rate = await db.authRateLimit.findUnique({ where: { key } });
      return rate && rate.expiresAt > now ? rate.count : 0;
    },
    async clearAttempts(key) {
      await db.authRateLimit.deleteMany({ where: { key } });
    },
  };
}

export function retryableAuthConflict(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  if ("code" in error && ["P2034", "P2002"].includes(String(error.code))) return true;
  if (error.name !== "DriverAdapterError") return false;
  const cause = error.cause;
  return (typeof cause === "object" && cause !== null && "originalCode" in cause &&
    ["40001", "40P01", "23505"].includes(String(cause.originalCode))) ||
    /could not serialize access|deadlock detected/i.test(error.message);
}

export class PrismaAuthRepository implements AuthRepository {
  private readonly db = createAuthDatabase();
  private nextRatePrune = 0;

  async transaction<T>(work: (tx: AuthTransaction) => Promise<T>, isolation?: "snapshot" | "committed"): Promise<T> {
    for (let attempt = 0; ; attempt += 1) {
      try {
        return await this.db.$transaction((db) => work(prismaTransaction(db)), {
          maxWait: 10_000,
          timeout: 10_000,
          isolationLevel: isolation === "snapshot" ? Prisma.TransactionIsolationLevel.RepeatableRead :
            isolation === "committed" ? Prisma.TransactionIsolationLevel.ReadCommitted : Prisma.TransactionIsolationLevel.Serializable,
        });
      } catch (error) {
        if (attempt >= 7 || !retryableAuthConflict(error)) throw error;
        await delay(Math.min(20 * 2 ** attempt, 400) + randomInt(26));
      }
    }
  }

  async touchSession(id: string, lastActiveAt: Date, cutoff: Date) {
    await this.db.session.updateMany({ where: { id, lastActiveAt: { lte: cutoff } }, data: { lastActiveAt } });
  }

  async pruneExpiredAttempts(now: Date) {
    if (now.getTime() < this.nextRatePrune) return;
    this.nextRatePrune = now.getTime() + 60_000;
    await this.db.authRateLimit.deleteMany({ where: { expiresAt: { lte: now } } });
  }
}

type MockState = {
  exchange: ExchangeData;
  safety: ReportData;
  learning: { [K in LearningKind]: LearningRow<LearningContent[K]>[] };
  users: User[];
  profiles: Profile[];
  invites: InviteCode[];
  settings: AppSettings;
  groups: Group[];
  memberships: GroupMembership[];
  sessions: Session[];
  audit: AuditLog[];
  safetyFlags: SafetyFlag[];
  rates: Map<string, { count: number; expiresAt: Date }>;
};

function compareLearningRows(a: { id: string; sortOrder: number }, b: { id: string; sortOrder: number }) {
  return a.sortOrder - b.sortOrder || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
}

function mockLearningStore<T extends object>(rows: LearningRow<T>[]): LearningStore<T> {
  const visible = (activeOnly: boolean, excludeIds: string[] = []) =>
    rows.filter((row) => (!activeOnly || row.active) && !excludeIds.includes(row.id));
  return {
    async list(offset, limit, activeOnly, excludeIds) {
      return visible(activeOnly, excludeIds)
        .sort(compareLearningRows)
        .slice(offset, offset + limit);
    },
    async count(activeOnly, excludeIds) { return visible(activeOnly, excludeIds).length; },
    async find(id, activeOnly = false) { return visible(activeOnly).find((row) => row.id === id) ?? null; },
    async create(content, metadata) {
      const row = { ...content, ...metadata, id: randomUUID() };
      rows.push(row);
      return row;
    },
    async update(id, metadata, content) {
      const row = rows.find((row) => row.id === id);
      if (!row) throw new Error("Missing learning item.");
      return Object.assign(row, content, metadata);
    },
  };
}

function mockTransaction(state: MockState): AuthTransaction {
  const recent = <T extends { createdAt: Date }>(records: T[]) =>
    records.toReversed().sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());

  function reserveAttempt(key: string, now: Date, windowMs: number, limit: number) {
    const previous = state.rates.get(key);
    if (!previous || previous.expiresAt <= now) {
      state.rates.set(key, { count: 1, expiresAt: new Date(now.getTime() + windowMs) });
      return 1;
    }
    if (previous.count >= limit) return null;
    return ++previous.count;
  }
  return {
    exchange: mockExchange(state),
    reports: mockReports(state),
    learning: {
      topics: mockLearningStore<LearningContent["topics"]>(state.learning.topics),
      phrases: mockLearningStore<LearningContent["phrases"]>(state.learning.phrases),
      quizzes: mockLearningStore<LearningContent["quizzes"]>(state.learning.quizzes),
    },
    async featuredTopic(cadence, rotation) {
      const topics = state.learning.topics.filter((row) => row.active && row.cadence === cadence).sort(compareLearningRows);
      return topics.length ? topics[rotation % topics.length] ?? null : null;
    },
    async userByNickname(nickname) { return state.users.find((user) => user.nickname === nickname) ?? null; },
    async userById(id) { return state.users.find((user) => user.id === id) ?? null; },
    async lockUser() {},
    async profileByUserId(userId) { return state.profiles.find((profile) => profile.userId === userId) ?? null; },
    async saveProfile(data) {
      state.profiles = [...state.profiles.filter(({ userId }) => userId !== data.userId), data];
      return data;
    },
    async members() {
      return recent(state.users.filter((user) => user.role === "MEMBER")).map((user) => ({
        ...user,
        groupMemberships: state.memberships.filter(({ userId }) => userId === user.id)
          .map(({ groupId }) => ({ group: state.groups.find(({ id }) => id === groupId)! })),
        inviteCode: state.invites.find(({ id }) => id === user.inviteCodeId) ?? null,
      }));
    },
    async addUser(data) {
      const now = new Date();
      const user: User = {
        ...data, id: randomUUID(), role: "MEMBER", status: "PENDING", tokenVersion: 0,
        mustChangePassword: false, tempPasswordUsed: false, tempPasswordExpiresAt: null, totpSecret: null, lastTotpStep: null,
        approvedAt: null, approvedById: null, createdAt: now, updatedAt: now,
      };
      state.users.push(user);
      return user;
    },
    async updateUser(id, changes) {
      const index = state.users.findIndex((user) => user.id === id);
      if (index === -1) throw new Error("User not found.");
      const user = { ...state.users[index], ...changes, updatedAt: new Date() };
      state.users[index] = user;
      return user;
    },
    async inviteByHash(hash) { return state.invites.find((invite) => invite.codeHash === hash) ?? null; },
    async inviteById(id) { return state.invites.find((invite) => invite.id === id) ?? null; },
    async listInvites() { return recent(state.invites); },
    async addInvite(data) {
      const invite = { id: randomUUID(), usedCount: 0, revokedAt: null, ...data };
      state.invites.push(invite);
      return invite;
    },
    async revokeInvite(id, now) {
      const invite = state.invites.find((invite) => invite.id === id);
      if (!invite || invite.revokedAt) return false;
      invite.revokedAt = now;
      return true;
    },
    async consumeInvite(id) {
      const invite = state.invites.find((invite) => invite.id === id);
      if (!invite) throw new Error("Invite not found.");
      invite.usedCount += 1;
    },
    async readSettings() { return state.settings; },
    async saveSettings(settings, updatedById, updatedAt) {
      return state.settings = { ...settings, id: "default", updatedById, updatedAt };
    },
    async listGroups() { return state.groups.toSorted((a, b) => a.name.localeCompare(b.name)); },
    async groupById(id) { return state.groups.find((group) => group.id === id) ?? null; },
    async groupByName(name) { return state.groups.find((group) => group.name === name) ?? null; },
    async addGroup(data) {
      const group = { id: randomUUID(), ...data };
      state.groups.push(group);
      return group;
    },
    async addMembership(data) {
      if (state.memberships.some(({ groupId, userId }) => groupId === data.groupId && userId === data.userId)) return false;
      state.memberships.push({ id: randomUUID(), ...data });
      return true;
    },
    async removeMembership(groupId, userId) {
      const index = state.memberships.findIndex((row) => row.groupId === groupId && row.userId === userId);
      if (index === -1) return false;
      state.memberships.splice(index, 1);
      return true;
    },
    async sessionByHash(hash) { return state.sessions.find((session) => session.tokenHash === hash) ?? null; },
    async addSession(data) {
      state.sessions = state.sessions.filter((session) => session.userId !== data.userId || session.expiresAt > data.createdAt);
      state.sessions.push({ ...data, id: randomUUID() });
    },
    async removeSession(hash) { state.sessions = state.sessions.filter((session) => session.tokenHash !== hash); },
    async removeUserSessions(id) { state.sessions = state.sessions.filter((session) => session.userId !== id); },
    async addAudit(data) {
      state.audit.push({ ...data, id: randomUUID(), metadata: (data.metadata ?? null) as Prisma.JsonValue });
    },
    async recentAudit() { return recent(state.audit).slice(0, 50); },
    async recordSafetyFlag({ userId, context, categories, contentLength, createdAt }) {
      const cutoff = createdAt.getTime() - safetyWindow;
      const attemptCount = 1 + (userId === null ? 0 : state.safetyFlags.filter((flag) =>
        flag.userId === userId && flag.createdAt.getTime() > cutoff && flag.createdAt <= createdAt).length);
      const flag: SafetyFlag = { id: randomUUID(), userId, context, categories, contentLength, createdAt,
        attemptCount, escalated: attemptCount >= 3, status: "OPEN", reviewedById: null, reviewedAt: null, reviewNote: null };
      state.safetyFlags.push(flag);
      return flag;
    },
    async listSafetyFlags(filter, offset, limit) {
      const flags = state.safetyFlags.filter((flag) => matchesSafetyFilter(flag, filter)).sort((a, b) =>
        safetyFlagStatuses.indexOf(a.status) - safetyFlagStatuses.indexOf(b.status) ||
        Number(b.escalated) - Number(a.escalated) || b.createdAt.getTime() - a.createdAt.getTime() ||
        (a.id === b.id ? 0 : a.id < b.id ? 1 : -1));
      return flags.slice(offset, offset + limit).map((flag) => {
        const user = state.users.find(({ id }) => id === flag.userId);
        return { ...flag, user: user ? { nickname: user.nickname, avatarPreset: user.avatarPreset } : null };
      });
    },
    async countSafetyFlags(filter) {
      return state.safetyFlags.filter((flag) => matchesSafetyFilter(flag, filter)).length;
    },
    async reviewSafetyFlag({ flagId, adminId, status, reason, now }) {
      const flag = state.safetyFlags.find(({ id, status }) => id === flagId && status === "OPEN");
      if (!flag) return null;
      return Object.assign(flag, { status, reviewedById: adminId, reviewedAt: now, reviewNote: reason });
    },
    async chargeAttempt(key, now, windowMs, limit) {
      return reserveAttempt(key, now, windowMs, limit) !== null;
    },
    async reserveAttempt(key, now, windowMs, limit) { return reserveAttempt(key, now, windowMs, limit); },
    async attempts(key, now) {
      const rate = state.rates.get(key);
      return rate && rate.expiresAt > now ? rate.count : 0;
    },
    async clearAttempts(key) { state.rates.delete(key); },
  };
}

export class MockAuthRepository implements AuthRepository {
  private queue: Promise<void> = Promise.resolve();
  private state: Promise<MockState>;

  constructor(seed: Promise<Pick<Awaited<ReturnType<typeof demoData>>, "users" | "inviteCode"> &
    Partial<Awaited<ReturnType<typeof demoData>>>> = demoData()) {
    this.state = seed.then(({ users, inviteCode, group, memberships, settings, learning, exchange }) => ({
      users, profiles: [], invites: [inviteCode], sessions: [], audit: [], safetyFlags: [], rates: new Map(),
      safety: { blocks: [], reports: [] },
      groups: group ? [group] : [], memberships: memberships ?? [],
      settings: settings ?? { ...defaultSettings, id: "default", updatedAt: new Date(), updatedById: null },
      learning: learning ?? { topics: [], phrases: [], quizzes: [] },
      exchange: exchange ?? { threads: [], messages: [], entries: [], notes: [], voiceClips: [] },
    }));
  }

  async touchSession(id: string, now: Date, cutoff: Date) {
    const result = this.queue.then(async () => {
      const session = (await this.state).sessions.find((session) => session.id === id);
      if (session && session.lastActiveAt <= cutoff) session.lastActiveAt = now;
    });
    this.queue = result.then(() => undefined, () => undefined);
    await result;
  }

  async pruneExpiredAttempts(now: Date) {
    const result = this.queue.then(async () => {
      const { rates } = await this.state;
      for (const [key, rate] of rates) if (rate.expiresAt <= now) rates.delete(key);
    });
    this.queue = result.then(() => undefined, () => undefined);
    await result;
  }

  transaction<T>(work: (tx: AuthTransaction) => Promise<T>): Promise<T> {
    const result = this.queue.then(async () => {
      const state = structuredClone(await this.state);
      const value = await work(mockTransaction(state));
      this.state = Promise.resolve(state);
      return structuredClone(value);
    });
    this.queue = result.then(() => undefined, () => undefined);
    return result;
  }
}

const repositories = globalThis as typeof globalThis & {
  nzkrMockAuth?: AuthRepository;
  nzkrLiveAuth?: AuthRepository;
};

export function getAuthRepository(): AuthRepository {
  if (getMode() === "mock") {
    if (process.env.NODE_ENV === "production") throw new Error("Mock authentication is disabled in production.");
    return repositories.nzkrMockAuth ??= new MockAuthRepository();
  }
  return repositories.nzkrLiveAuth ??= new PrismaAuthRepository();
}
