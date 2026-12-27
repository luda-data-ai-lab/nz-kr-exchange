import { randomUUID } from "node:crypto";
import { Prisma, type AuditLog, type InviteCode, type Session, type User } from "@prisma/client";
import { getMode } from "../env";
import { createAuthDatabase } from "./database";
import { demoData } from "./demo";

type UserChanges = Partial<Pick<User, "passwordHash" | "status" | "tokenVersion" | "mustChangePassword" |
  "tempPasswordUsed" | "lastTotpStep" | "approvedById" | "approvedAt">>;
type NewUser = Pick<User, "nickname" | "avatarPreset" | "passwordHash" | "inviteCodeId">;
type NewSession = Omit<Session, "id">;
type NewAudit = Omit<AuditLog, "id" | "metadata"> & { metadata?: Prisma.InputJsonObject };

export interface AuthTransaction {
  userByNickname(nickname: string): Promise<User | null>;
  userById(id: string): Promise<User | null>;
  members(): Promise<User[]>;
  addUser(user: NewUser): Promise<User>;
  updateUser(id: string, changes: UserChanges): Promise<User>;
  inviteByHash(codeHash: string): Promise<InviteCode | null>;
  consumeInvite(id: string): Promise<void>;
  sessionByHash(tokenHash: string): Promise<Session | null>;
  addSession(session: NewSession): Promise<void>;
  touchSession(id: string, now: Date): Promise<void>;
  removeSession(tokenHash: string): Promise<void>;
  removeUserSessions(userId: string): Promise<void>;
  addAudit(audit: NewAudit): Promise<void>;
  recentAudit(): Promise<AuditLog[]>;
  chargeAttempt(key: string, now: Date, windowMs: number, limit: number): Promise<boolean>;
}

export interface AuthRepository {
  transaction<T>(work: (tx: AuthTransaction) => Promise<T>): Promise<T>;
}

function prismaTransaction(db: Prisma.TransactionClient): AuthTransaction {
  return {
    userByNickname: (nickname) => db.user.findUnique({ where: { nickname } }),
    userById: (id) => db.user.findUnique({ where: { id } }),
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
    async touchSession(id, lastActiveAt) {
      await db.session.update({ where: { id }, data: { lastActiveAt } });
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
      await db.authRateLimit.deleteMany({ where: { expiresAt: { lte: now } } });
      const previous = await db.authRateLimit.findUnique({ where: { key } });
      if (previous && previous.count >= limit) return false;
      await db.authRateLimit.upsert({
        where: { key },
        create: { key, count: 1, expiresAt: new Date(now.getTime() + windowMs) },
        update: { count: { increment: 1 } },
      });
      return true;
    },
  };
}

export class PrismaAuthRepository implements AuthRepository {
  private readonly db = createAuthDatabase();

  async transaction<T>(work: (tx: AuthTransaction) => Promise<T>): Promise<T> {
    for (let attempt = 0; ; attempt += 1) {
      try {
        return await this.db.$transaction((db) => work(prismaTransaction(db)), {
          isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
        });
      } catch (error) {
        if (attempt >= 4 || !(error instanceof Prisma.PrismaClientKnownRequestError) ||
            !["P2034", "P2002"].includes(error.code)) throw error;
      }
    }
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

  return {
    async userByNickname(nickname) { return state.users.find((user) => user.nickname === nickname) ?? null; },
    async userById(id) { return state.users.find((user) => user.id === id) ?? null; },
    async members() { return recent(state.users.filter((user) => user.role === "MEMBER")); },
    async addUser(data) {
      const now = new Date();
      const user: User = {
        ...data, id: randomUUID(), role: "MEMBER", status: "PENDING", tokenVersion: 0,
        mustChangePassword: false, tempPasswordUsed: false, totpSecret: null, lastTotpStep: null,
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
    async touchSession(id, now) {
      const session = state.sessions.find((session) => session.id === id);
      if (session) session.lastActiveAt = now;
    },
    async removeSession(hash) { state.sessions = state.sessions.filter((session) => session.tokenHash !== hash); },
    async removeUserSessions(id) { state.sessions = state.sessions.filter((session) => session.userId !== id); },
    async addAudit(data) {
      state.audit.push({ ...data, id: randomUUID(), metadata: (data.metadata ?? null) as Prisma.JsonValue });
    },
    async recentAudit() { return recent(state.audit).slice(0, 50); },
    async chargeAttempt(key, now, windowMs, limit) {
      for (const [key, value] of state.rates) if (value.expiresAt <= now) state.rates.delete(key);
      const previous = state.rates.get(key);
      if (previous) {
        if (previous.count >= limit) return false;
        previous.count += 1;
      } else {
        state.rates.set(key, { count: 1, expiresAt: new Date(now.getTime() + windowMs) });
      }
      return true;
    },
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
