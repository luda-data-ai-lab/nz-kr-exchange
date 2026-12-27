import { createHmac } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import type { Session, User } from "@prisma/client";
import { digest, hashPassword, randomCredential, verifyPassword } from "./credentials";
import { avatars, type AdminAction, type SafeUser } from "./public";
import { getAuthRepository, type AuthRepository, type AuthTransaction } from "./repository";
import { verifyTotp } from "./totp";

const hour = 3_600_000;
const day = 24 * hour;
const activityInterval = 60_000;
const loginFailureWindow = 60_000;
const loginFailureLimit = 20;
const loginBackoffWindow = 2_000;
const dummyHash = "$2b$12$KvAGYBfoMvQkhN7qcLzcqeuV9HWRj2HYGXZIJetlaQYTh5gsg39hy";

export class AuthError extends Error {
  constructor(readonly status: number, readonly code: string) {
    super(code);
  }
}

function fail(status: number, code: string): never {
  throw new AuthError(status, code);
}

function text(value: unknown, max: number): string {
  if (typeof value !== "string" || !value || Buffer.byteLength(value) > max) fail(400, "INVALID_INPUT");
  return value;
}

function nicknameOf(value: unknown) {
  const name = text(value, 64).trim().toLowerCase();
  if (!/^[a-z][a-z0-9_]{2,23}$/.test(name) || /[0-9]{4}/.test(name)) fail(400, "INVALID_NICKNAME");
  return name;
}

function newPassword(value: unknown) {
  const password = text(value, 72);
  if (Array.from(password).length < 12 || !password.trim()) fail(400, "INVALID_PASSWORD");
  return password;
}

function safeUser(user: User): SafeUser {
  const { id, nickname, avatarPreset, role, status, mustChangePassword } = user;
  return { id, nickname, avatarPreset, role, status, mustChangePassword };
}

function checkStatus(user: User) {
  if (user.status !== "APPROVED") fail(403, `ACCOUNT_${user.status}`);
}

function checkTempPasswordExpiry(user: User, now: Date) {
  if (user.mustChangePassword && (!user.tempPasswordExpiresAt || user.tempPasswordExpiresAt <= now)) {
    fail(403, "TEMP_PASSWORD_EXPIRED");
  }
}

async function issueSession(tx: AuthTransaction, user: User, now: Date, mfaVerified: boolean) {
  const token = randomCredential();
  const maxAge = (user.role === "ADMIN" ? (mfaVerified ? 8 * hour : 5 * 60_000) : 7 * day) / 1000;
  await tx.addSession({
    tokenHash: digest(token), userId: user.id, tokenVersion: user.tokenVersion,
    mfaVerified, createdAt: now, lastActiveAt: now, expiresAt: new Date(now.getTime() + maxAge * 1000),
  });
  return { token, maxAge, user: safeUser(user), mfaRequired: user.role === "ADMIN" && !mfaVerified };
}

async function activeSession(tx: AuthTransaction, token: string | undefined, now: Date) {
  if (!token || !/^[\w-]{43}$/.test(token)) fail(401, "UNAUTHENTICATED");
  const session = await tx.sessionByHash(digest(token));
  const user = session && await tx.userById(session.userId);

  if (!session || !user || session.tokenVersion !== user.tokenVersion || session.expiresAt <= now ||
      (user.role === "MEMBER" && now.getTime() - session.lastActiveAt.getTime() >= day)) {
    fail(401, "UNAUTHENTICATED");
  }

  checkStatus(user);
  return { user, session };
}

async function requireApprovedUser(tx: AuthTransaction, token: string | undefined, now: Date, allowPasswordChange = false) {
  const { user, session } = await activeSession(tx, token, now);
  if (user.role === "ADMIN" && !session.mfaVerified) fail(403, "MFA_REQUIRED");
  if (user.mustChangePassword && !allowPasswordChange) fail(403, "PASSWORD_CHANGE_REQUIRED");
  return { user, session };
}

async function requireAdminMfa(tx: AuthTransaction, token: string | undefined, now: Date) {
  const context = await requireApprovedUser(tx, token, now);
  if (context.user.role !== "ADMIN") fail(403, "FORBIDDEN");
  return context;
}

function rateKey(action: string, value: string) {
  return createHmac("sha256", process.env.SESSION_SECRET ?? "mock-rate-key")
    .update(`${action}:${value}`).digest("hex");
}

async function invalidate(tx: AuthTransaction, user: User) {
  const updated = await tx.updateUser(user.id, { tokenVersion: user.tokenVersion + 1 });
  await tx.removeUserSessions(user.id);
  return updated;
}

export class AuthService {
  constructor(private readonly repository: AuthRepository, private readonly clock = () => new Date()) {}

  private async touch(session: Session, now: Date) {
    const cutoff = new Date(now.getTime() - activityInterval);
    if (session.lastActiveAt > cutoff) return;
    await this.repository.touchSession(session.id, now, cutoff).catch(() => {
      console.warn("Unable to refresh session activity; details suppressed.");
    });
  }

  private async rateLimit(action: string, ip: string, identifier: string, limit: number) {
    const now = this.clock();
    await this.repository.pruneExpiredAttempts(now);
    const allowed = await this.repository.transaction(async (tx) => {
      const ipAllowed = await tx.chargeAttempt(rateKey(action, `ip:${ip}`), now, 15 * 60_000, limit * 4);
      return ipAllowed && await tx.chargeAttempt(rateKey(action, `id:${identifier}`), now, 15 * 60_000, limit);
    }, "committed");
    if (!allowed) fail(429, "RATE_LIMITED");
  }

  async signup(body: Record<string, unknown>, ip: string) {
    const nickname = nicknameOf(body.nickname);
    const avatarPreset = text(body.avatarPreset, 16);
    if (!Object.hasOwn(avatars, avatarPreset)) fail(400, "INVALID_AVATAR");
    const password = newPassword(body.password);
    const inviteHash = digest(text(body.inviteCode, 256).trim());
    await this.rateLimit("signup", ip, nickname, 5);
    const checkInvite = async (tx: AuthTransaction, now: Date) => {
      const invite = await tx.inviteByHash(inviteHash);
      if (!invite || invite.revokedAt || invite.expiresAt <= now || invite.usedCount >= invite.maxUses) {
        fail(400, "INVALID_INVITE");
      }
      const existing = await tx.userByNickname(nickname);
      if (existing) {
        if (existing.status === "PENDING" || existing.status === "REJECTED") checkStatus(existing);
        fail(409, "NICKNAME_UNAVAILABLE");
      }
      return invite;
    };
    await this.repository.transaction((tx) => checkInvite(tx, this.clock()), "snapshot");
    const passwordHash = await hashPassword(password);
    return this.repository.transaction(async (tx) => {
      const invite = await checkInvite(tx, this.clock());
      const user = await tx.addUser({ nickname, avatarPreset, passwordHash, inviteCodeId: invite.id });
      await tx.consumeInvite(invite.id);
      return { status: user.status };
    });
  }

  async login(body: Record<string, unknown>, ip: string, previousToken?: string) {
    const nickname = nicknameOf(body.nickname);
    const password = text(body.password, 72);
    await this.rateLimit("login", ip, `${ip}:${nickname}`, 10);
    const accountKey = rateKey("login", `account:${nickname}`);
    const backoffKey = rateKey("login", `backoff:${nickname}`);
    const attempt = await this.repository.transaction(async (tx) => {
      const now = this.clock();
      const reserved = await tx.reserveAttempt(accountKey, now, loginFailureWindow, loginFailureLimit);
      if (reserved === loginFailureLimit) await tx.chargeAttempt(backoffKey, now, loginBackoffWindow, 1);
      if (reserved !== null) return reserved;
      return await tx.chargeAttempt(backoffKey, now, loginBackoffWindow, 1) ? loginFailureLimit + 1 : null;
    }, "committed");
    if (attempt === null) fail(429, "RATE_LIMITED");
    if (attempt > 12) await delay(50 * (attempt - 12));
    const checked = await this.repository.transaction((tx) => tx.userByNickname(nickname), "snapshot");
    if (!(await verifyPassword(password, checked?.passwordHash ?? dummyHash)) || !checked) {
      fail(401, "INVALID_CREDENTIALS");
    }
    return this.repository.transaction(async (tx) => {
      await tx.lockUser(checked.id);
      const now = this.clock();
      let user = await tx.userById(checked.id);
      if (!user || user.passwordHash !== checked.passwordHash || user.tokenVersion !== checked.tokenVersion ||
          (user.mustChangePassword && user.tempPasswordUsed)) fail(401, "INVALID_CREDENTIALS");
      checkStatus(user);
      if (user.role === "ADMIN" && !user.totpSecret) fail(403, "MFA_NOT_CONFIGURED");
      checkTempPasswordExpiry(user, now);
      if (user.mustChangePassword) user = await tx.updateUser(user.id, { tempPasswordUsed: true });
      await tx.clearAttempts(accountKey);
      await tx.clearAttempts(backoffKey);
      if (previousToken) await tx.removeSession(digest(previousToken));
      return issueSession(tx, user, now, false);
    }, "committed");
  }

  async mfa(token: string | undefined, body: Record<string, unknown>, ip: string) {
    const code = text(body.code, 6);
    const id = await this.repository.transaction(async (tx) => {
      const { user, session } = await activeSession(tx, token, this.clock());
      if (user.role !== "ADMIN" || session.mfaVerified || !user.totpSecret) fail(403, "FORBIDDEN");
      return user.id;
    }, "snapshot");
    await this.rateLimit("mfa", ip, id, 8);
    return this.repository.transaction(async (tx) => {
      const now = this.clock();
      const { user, session } = await activeSession(tx, token, now);
      if (user.role !== "ADMIN" || session.mfaVerified || !user.totpSecret) fail(403, "FORBIDDEN");
      const step = verifyTotp(user.totpSecret, code, now.getTime(), user.lastTotpStep);
      if (step === null) fail(401, "INVALID_TOTP");
      await tx.updateUser(user.id, { lastTotpStep: step });
      await tx.removeSession(session.tokenHash);
      const result = await issueSession(tx, user, now, true);
      await tx.addAudit({
        actorId: user.id, targetUserId: user.id, action: "MFA_VERIFIED", reason: "ADMIN_LOGIN", createdAt: now,
      });
      return result;
    });
  }

  async me(token: string | undefined) {
    const now = this.clock();
    const { user, session } = await this.repository.transaction((tx) => requireApprovedUser(tx, token, now, true), "snapshot");
    if (user.role === "MEMBER") await this.touch(session, now);
    return safeUser(user);
  }

  async logout(token: string | undefined) {
    if (token) await this.repository.transaction((tx) => tx.removeSession(digest(token)));
  }

  async changePassword(token: string | undefined, body: Record<string, unknown>, ip: string) {
    const currentPassword = text(body.currentPassword, 72);
    const password = newPassword(body.password);
    const checked = await this.repository.transaction(async (tx) => {
      const now = this.clock();
      const { user } = await requireApprovedUser(tx, token, now, true);
      checkTempPasswordExpiry(user, now);
      return user;
    }, "snapshot");
    await this.rateLimit("change-password", ip, checked.id, 10);
    if (!(await verifyPassword(currentPassword, checked.passwordHash))) fail(401, "INVALID_CREDENTIALS");
    if (password === currentPassword) fail(400, "INVALID_PASSWORD");
    const passwordHash = await hashPassword(password);
    return this.repository.transaction(async (tx) => {
      const now = this.clock();
      const { user, session } = await requireApprovedUser(tx, token, now, true);
      if (user.passwordHash !== checked.passwordHash) fail(401, "INVALID_CREDENTIALS");
      checkTempPasswordExpiry(user, now);
      await tx.updateUser(user.id, { passwordHash, mustChangePassword: false, tempPasswordUsed: false, tempPasswordExpiresAt: null });
      const updated = await invalidate(tx, user);
      await tx.addAudit({
        actorId: user.id, targetUserId: user.id, action: "PASSWORD_CHANGED", reason: "USER_REQUEST", createdAt: now,
      });
      return issueSession(tx, updated, now, session.mfaVerified);
    });
  }

  async overview(token: string | undefined) {
    return this.repository.transaction(async (tx) => {
      const now = this.clock();
      await requireAdminMfa(tx, token, now);
      const members = (await tx.members()).map(safeUser);
      const audit = (await tx.recentAudit()).map(({ id, actorId, targetUserId, action, reason, createdAt }) =>
        ({ id, actorId, targetUserId, action, reason, createdAt: createdAt.toISOString() }));
      return { members, audit };
    }, "snapshot");
  }

  async manage(token: string | undefined, targetId: string, action: AdminAction, body: Record<string, unknown>) {
    const context = async (tx: AuthTransaction, now: Date) => {
      const { user: admin } = await requireAdminMfa(tx, token, now);
      const target = await tx.userById(targetId);
      if (!target) fail(404, "MEMBER_NOT_FOUND");
      if (target.role !== "MEMBER" && action !== "revoke-sessions") fail(403, "FORBIDDEN");
      return { admin, target };
    };
    let temporaryPassword: string | undefined;
    let passwordHash: string | undefined;
    if (action === "temp-password") {
      await this.repository.transaction(async (tx) => {
        const { target } = await context(tx, this.clock());
        checkStatus(target);
      }, "snapshot");
      temporaryPassword = randomCredential();
      passwordHash = await hashPassword(temporaryPassword);
    }
    return this.repository.transaction(async (tx) => {
      const { user } = await requireAdminMfa(tx, token, this.clock());
      for (const id of [...new Set([user.id, targetId])].sort()) await tx.lockUser(id);
      const now = this.clock();
      const { admin, target } = await context(tx, now);
      let reason: string;
      let metadata: Record<string, string> | undefined;
      switch (action) {
        case "approve":
          if (target.status !== "PENDING") fail(409, "INVALID_TRANSITION");
          if (body.guardianConsentConfirmed !== true) fail(400, "CONSENT_REQUIRED");
          await tx.updateUser(target.id, { status: "APPROVED", approvedAt: now, approvedById: admin.id });
          reason = "GUARDIAN_CONSENT_CONFIRMED";
          metadata = { guardianConsentConfirmedAt: now.toISOString() };
          break;
        case "reject":
          if (target.status !== "PENDING") fail(409, "INVALID_TRANSITION");
          await tx.updateUser(target.id, { status: "REJECTED" });
          reason = "APPLICATION_REJECTED";
          break;
        case "suspend":
          checkStatus(target);
          await tx.updateUser(target.id, { status: "SUSPENDED" });
          await invalidate(tx, target);
          reason = "ACCOUNT_SAFETY";
          break;
        case "temp-password":
          checkStatus(target);
          await tx.updateUser(target.id, {
            passwordHash, mustChangePassword: true, tempPasswordUsed: false,
            tempPasswordExpiresAt: new Date(now.getTime() + 30 * 60_000),
          });
          await invalidate(tx, target);
          reason = "ACCOUNT_RECOVERY";
          break;
        case "revoke-sessions":
          await invalidate(tx, target);
          reason = "SECURITY_INCIDENT";
          break;
      }
      await tx.addAudit({
        actorId: admin.id, targetUserId: target.id, action: action.toUpperCase().replaceAll("-", "_"),
        reason, metadata, createdAt: now,
      });
      return temporaryPassword ? { temporaryPassword } : { ok: true };
    }, "committed");
  }
}

export function authService() {
  return new AuthService(getAuthRepository());
}
