import { randomInt, randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { Prisma, type AuditLog, type InviteCode, type Session, type User } from "@prisma/client";
import { getMode } from "../env";
import { createAuthDatabase } from "./database";
import { demoData } from "./demo";

type UserChanges = Partial<Pick<User, "passwordHash" | "status" | "tokenVersion" | "mustChangePassword" |
  "tempPasswordUsed" | "tempPasswordExpiresAt" | "lastTotpStep" | "approvedById" | "approvedAt">>;
type NewUser = Pick<User, "nickname" | "avatarPreset" | "passwordHash" | "inviteCodeId">;
type NewSession = Omit<Session, "id">;
type NewAudit = Omit<AuditLog, "id" | "metadata"> & { metadata?: Prisma.InputJsonObject };

export interface AuthTransaction {
  userByNickname(nickname: string): Promise<User | null>;
  userById(id: string): Promise<User | null>;
  lockUser(id: string): Promise<void>;
  members(): Promise<User[]>;
  addUser(user: NewUser): Promise<User>;
  updateUser(id: string, changes: UserChanges): Promise<User>;
  inviteByHash(codeHash: string): Promise<InviteCode | null>;
  consumeInvite(id: string): Promise<void>;
  sessionByHash(tokenHash: string): Promise<Session | null>;
  addSession(session: NewSession): Promise<void>;
  removeSession(tokenHash: string): Promise<void>;
  removeUserSessions(userId: string): Promise<void>;
  addAudit(audit: NewAudit): Promise<void>;
  recentAudit(): Promise<AuditLog[]>;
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
    userByNickname: (nickname) => db.user.findUnique({ where: { nickname } }),
    userById: (id) => db.user.findUnique({ where: { id } }),
    async lockUser(id) {
      await db.user.updateMany({ where: { id }, data: { tokenVersion: { increment: 0 } } });
    },
    members: () => db.user.findMany({ where: { role: "MEMBER" }, orderBy: { createdAt: "desc" } }),
    addUser: (data) => db.user.create({ data }),
    updateUser: (id, data) => db.user.update({ where: { id }, data }),
    inviteByHash: (codeHash) => db.inviteCode.findUnique({ where: { codeHash } }),
    async consumeInvite(id) {
      await db.inviteCode.update({ where: { id }, data: { usedCount: { increment: 1 } } });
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
  users: User[];
  invites: InviteCode[];
  sessions: Session[];
  audit: AuditLog[];
  rates: Map<string, { count: number; expiresAt: Date }>;
};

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
    async userByNickname(nickname) { return state.users.find((user) => user.nickname === nickname) ?? null; },
    async userById(id) { return state.users.find((user) => user.id === id) ?? null; },
    async lockUser() {},
    async members() { return recent(state.users.filter((user) => user.role === "MEMBER")); },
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
    async consumeInvite(id) {
      const invite = state.invites.find((invite) => invite.id === id);
      if (!invite) throw new Error("Invite not found.");
      invite.usedCount += 1;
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

  constructor(seed = demoData()) {
    this.state = seed.then(({ users, inviteCode }) => ({
      users, invites: [inviteCode], sessions: [], audit: [], rates: new Map(),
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
