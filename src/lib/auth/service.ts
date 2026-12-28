import { createHmac } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import type { AppSettings, AuditLog, Group, InviteCode, Profile, Session, User } from "@prisma/client";
import { entryDto, entryInput, exchangeId, exchangeLengths, exchangePage, exchangePageSize, exchangePaging, messageDto,
  messageInput, noteDto, noteInput, threadDto, type DiaryView, type MessagesView } from "../exchange";
import { learningFields, maxChoiceLength, phraseCategories, topicCadences, type AdminLearningCatalog, type LearningCatalog,
  type LearningContent, type LearningKind, type QuizGrade, type StudentTopic } from "../learning";
import { interestPresets, languageLevels, languages, timeZones, type OwnProfile, type ProfileSettings } from "../profile";
import { blockDto, blockInput, reportDto, reportFilters, reportInput, type BlockList, type ContentReference,
  type ReportEvidence, type ReportPage } from "../reports";
import { checkSafety, safetyFlagFilters, safetyReviewReasons, safetyReviewStatuses,
  type SafetyCategory, type SafetyContext, type SafetyFlagEntry, type SafetyFlagPage } from "../safety-filter";
import { matchesVoiceContainer, voiceCaps, voiceMaxBytes, voiceMime } from "../voice";
import { digest, hashPassword, randomCredential, verifyPassword } from "./credentials";
import { avatars, type AdminAction, type AdminGroup, type AdminInvite, type AdminOverview, type AdminSettings, type AdminSettingsSnapshot,
  type PublicSettings, type SafeUser } from "./public";
import { getAuthRepository, type AuthRepository, type AuthTransaction } from "./repository";
import { verifyTotp } from "./totp";
import { normalizeVoiceAudio, VoiceDecoderUnavailable } from "./voice-media";

const hour = 3_600_000;
const day = 24 * hour;
const exchangeLimits = {
  exchange_read: [60, 120], exchange_write: [20, 80], safety_report: [10, 40], safety_block: [20, 80],
} as const;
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

export class SafetyBlockedError extends AuthError {
  constructor(readonly categories: SafetyCategory[], readonly escalated: boolean) {
    super(422, "SAFETY_BLOCKED");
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

function safeInvite({ id, label, groupName, maxUses, usedCount, expiresAt, revokedAt, createdAt }: InviteCode): AdminInvite {
  return { id, label, groupName, maxUses, usedCount, expiresAt: expiresAt.toISOString(),
    revokedAt: revokedAt?.toISOString() ?? null, createdAt: createdAt.toISOString() };
}

function safeGroup({ id, name, description }: Group): AdminGroup {
  return { id, name, description };
}

function publicSettings({
  serviceNameKo, serviceNameEn, announcementKo, announcementEn, safetyNoticeKo, safetyNoticeEn, helpUrl,
}: PublicSettings): PublicSettings {
  return { serviceNameKo, serviceNameEn, announcementKo, announcementEn, safetyNoticeKo, safetyNoticeEn, helpUrl };
}

function safeSettings(settings: AppSettings): AdminSettingsSnapshot {
  const { blockedKeywords, signupsPaused, enableVoiceClips, loginRateLimit, signupRateLimit } = settings;
  return { ...publicSettings(settings), blockedKeywords, signupsPaused, enableVoiceClips, enableFileUploads: false,
    loginRateLimit, signupRateLimit, updatedAt: settings.updatedAt.toISOString() };
}

function settingText(value: unknown, max: number, required = false) {
  if (typeof value !== "string" || value.includes("\0")) fail(400, "INVALID_INPUT");
  const trimmed = value.trim();
  if (trimmed.length > max || (required && !trimmed)) fail(400, "INVALID_INPUT");
  return trimmed;
}

function boundedInt(value: unknown, min: number, max: number) {
  if (typeof value !== "number" || !Number.isInteger(value) || value < min || value > max) fail(400, "INVALID_INPUT");
  return value;
}

function settingsInput(body: Record<string, unknown>): AdminSettings {
  if (typeof body.signupsPaused !== "boolean" || typeof body.enableVoiceClips !== "boolean" ||
      !Array.isArray(body.blockedKeywords) || body.blockedKeywords.length > 50) fail(400, "INVALID_INPUT");
  const helpUrl = settingText(body.helpUrl, 512);
  if (helpUrl) {
    const parsed = URL.parse(helpUrl);
    if (!parsed || !/^https?:\/\//i.test(helpUrl) || parsed.username || parsed.password) fail(400, "INVALID_HELP_URL");
  }
  const blockedKeywords = [...new Set(body.blockedKeywords
    .map((entry) => settingText(typeof entry === "string" ? entry.toLowerCase() : entry, 40)).filter(Boolean))];
  return {
    serviceNameKo: settingText(body.serviceNameKo, 80, true), serviceNameEn: settingText(body.serviceNameEn, 80, true),
    announcementKo: settingText(body.announcementKo, 500), announcementEn: settingText(body.announcementEn, 500),
    safetyNoticeKo: settingText(body.safetyNoticeKo, 500), safetyNoticeEn: settingText(body.safetyNoticeEn, 500),
    helpUrl, blockedKeywords, signupsPaused: body.signupsPaused, enableVoiceClips: body.enableVoiceClips,
    enableFileUploads: false, loginRateLimit: boundedInt(body.loginRateLimit, 3, 60),
    signupRateLimit: boundedInt(body.signupRateLimit, 1, 30),
  };
}

function safeAudit({ id, actorId, targetUserId, action, reason, metadata, createdAt }: AuditLog) {
  const resource = metadata && typeof metadata === "object" && "resource" in metadata &&
    typeof metadata.resource === "string" ? metadata.resource : null;
  return { id, actorId, targetUserId, action, reason, resource, createdAt: createdAt.toISOString() };
}

function oneOf<T extends string>(options: readonly T[], value: unknown): T {
  if (!options.includes(value as T)) fail(400, "INVALID_INPUT");
  return value as T;
}

function pagination(params: URLSearchParams, defaultLimit: number) {
  const rawLimit = params.get("limit") ?? String(defaultLimit);
  const rawOffset = params.get("offset") ?? "0";
  if (!/^\d+$/.test(rawLimit) || !/^\d+$/.test(rawOffset)) fail(400, "INVALID_INPUT");
  return {
    limit: Math.min(boundedInt(Number(rawLimit), 1, Number.MAX_SAFE_INTEGER), 50),
    offset: boundedInt(Number(rawOffset), 0, 2_147_483_647),
  };
}

async function learningPage(tx: AuthTransaction, { offset, limit }: { offset: number; limit: number },
  activeOnly: boolean, featuredIds: string[] = []) {
  const { topics, phrases, quizzes } = tx.learning;
  const [topicRows, phraseRows, quizRows, topicCount, phraseCount, quizCount] = await Promise.all([
    topics.list(offset, limit, activeOnly, featuredIds), phrases.list(offset, limit, activeOnly), quizzes.list(offset, limit, activeOnly),
    topics.count(activeOnly, featuredIds), phrases.count(activeOnly), quizzes.count(activeOnly),
  ]);
  return { topics: topicRows, phrases: phraseRows, quizzes: quizRows, offset, limit,
    hasMore: { topics: offset + limit < topicCount, phrases: offset + limit < phraseCount, quizzes: offset + limit < quizCount } };
}

function studentTopic({ id, cadence, titleKo, titleEn, questionKo, questionEn, starterKo, starterEn }: StudentTopic): StudentTopic {
  return { id, cadence, titleKo, titleEn, questionKo, questionEn, starterKo, starterEn };
}

function copyLearningText<K extends string>(fields: Record<K, number>, body: Record<string, unknown>) {
  return Object.fromEntries((Object.keys(fields) as K[]).map((key) =>
    [key, settingText(body[key], fields[key], true)])) as Record<K, string>;
}

const learningInputs: { [K in LearningKind]: (body: Record<string, unknown>) => LearningContent[K] } = {
  topics: (body) => ({ ...copyLearningText(learningFields.topics, body), cadence: oneOf(topicCadences, body.cadence) }),
  phrases: (body) => ({ ...copyLearningText(learningFields.phrases, body), category: oneOf(phraseCategories, body.category) }),
  quizzes: (body) => {
    if (!Array.isArray(body.choices) || body.choices.length < 2 || body.choices.length > 4) fail(400, "INVALID_INPUT");
    const choices = Array.from(body.choices, (choice) => settingText(choice, maxChoiceLength, true));
    if (new Set(choices.map((choice) => choice.normalize("NFC"))).size !== choices.length) fail(400, "DUPLICATE_QUIZ_CHOICES");
    const correctIndex = boundedInt(body.correctIndex, 0, choices.length - 1);
    return { ...copyLearningText(learningFields.quizzes, body), choices, correctIndex };
  },
};

const learningPolicy = {
  topics: { context: "learning_topic", action: "TOPIC_CARD_SAVED" },
  phrases: { context: "learning_phrase", action: "PHRASE_CARD_SAVED" },
  quizzes: { context: "learning_quiz", action: "QUIZ_QUESTION_SAVED" },
} as const satisfies Record<LearningKind, { context: SafetyContext; action: string }>;

type LearningRowMetadata = { createdAt: Date; updatedAt: Date; updatedById: string };

function editorEntry<T extends LearningRowMetadata>(row: T) {
  return Object.fromEntries(Object.entries(row).filter(([key]) =>
    key !== "createdAt" && key !== "updatedAt" && key !== "updatedById")) as Omit<T, keyof LearningRowMetadata>;
}

// Only these keys are read, so other fields in a request are never stored.
function profileInput(body: Record<string, unknown>): ProfileSettings {
  const nativeLanguage = oneOf(languages, body.nativeLanguage);
  const learningLanguage = oneOf(languages, body.learningLanguage);
  if (nativeLanguage === learningLanguage) fail(400, "SAME_LANGUAGE");
  if (!Array.isArray(body.interests) || body.interests.length > interestPresets.length) fail(400, "INVALID_INPUT");
  const interests = body.interests.map((interest) => oneOf(interestPresets, interest));
  return {
    nativeLanguage, learningLanguage,
    languageLevel: oneOf(languageLevels, body.languageLevel),
    timeZone: oneOf(timeZones, body.timeZone),
    interests: interestPresets.filter((interest) => interests.includes(interest)),
  };
}

function ownProfile({ nickname, avatarPreset }: User, profile: Profile | null): OwnProfile {
  if (!profile) return { nickname, avatarPreset, settings: null };
  const { nativeLanguage, learningLanguage, languageLevel, timeZone, interests } = profile;
  return { nickname, avatarPreset, settings: {
    nativeLanguage, learningLanguage, languageLevel, timeZone, interests,
  } as ProfileSettings };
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

  private async rateLimit(action: string, ip: string, identifier: string, limit: number, ipLimit = limit * 4) {
    const now = this.clock();
    await this.repository.pruneExpiredAttempts(now);
    const allowed = await this.repository.transaction(async (tx) => {
      const ipAllowed = await tx.chargeAttempt(rateKey(action, `ip:${ip}`), now, 15 * 60_000, ipLimit);
      return ipAllowed && await tx.chargeAttempt(rateKey(action, `id:${identifier}`), now, 15 * 60_000, limit);
    }, "committed");
    if (!allowed) fail(429, "RATE_LIMITED");
  }

  async signup(body: Record<string, unknown>, ip: string) {
    const settings = await this.repository.transaction((tx) => tx.readSettings(), "snapshot");
    if (settings.signupsPaused) fail(403, "SIGNUPS_PAUSED");
    const rawNickname = text(body.nickname, 64);
    const avatarPreset = text(body.avatarPreset, 16);
    if (!Object.hasOwn(avatars, avatarPreset)) fail(400, "INVALID_AVATAR");
    const password = newPassword(body.password);
    const inviteHash = digest(text(body.inviteCode, 256).trim());
    await this.rateLimit("signup", ip, rawNickname.trim().toLowerCase(), settings.signupRateLimit);
    const signupInput = async (tx: AuthTransaction, now: Date) => {
      const current = await tx.readSettings();
      if (current.signupsPaused) fail(403, "SIGNUPS_PAUSED");
      const invite = await tx.inviteByHash(inviteHash);
      if (!invite || invite.revokedAt || invite.expiresAt <= now || invite.usedCount >= invite.maxUses) {
        fail(400, "INVALID_INVITE");
      }
      const safety = checkSafety(rawNickname, current.blockedKeywords);
      if (!safety.allowed) {
        const { escalated } = await tx.recordSafetyFlag({ userId: null, context: "signup_nickname",
          categories: safety.categories, contentLength: rawNickname.length, createdAt: now });
        return { blocked: { categories: safety.categories, escalated } } as const;
      }
      const nickname = nicknameOf(rawNickname);
      const existing = await tx.userByNickname(nickname);
      if (existing) {
        if (existing.status === "PENDING" || existing.status === "REJECTED") checkStatus(existing);
        fail(409, "NICKNAME_UNAVAILABLE");
      }
      return { invite, nickname } as const;
    };
    const preflight = await this.repository.transaction((tx) => signupInput(tx, this.clock()), "snapshot");
    if (preflight.blocked) throw new SafetyBlockedError(preflight.blocked.categories, preflight.blocked.escalated);
    const passwordHash = await hashPassword(password);
    const result = await this.repository.transaction(async (tx) => {
      const input = await signupInput(tx, this.clock());
      if (input.blocked) return { blocked: input.blocked };
      const { invite, nickname } = input;
      const user = await tx.addUser({ nickname, avatarPreset, passwordHash, inviteCodeId: invite.id });
      await tx.consumeInvite(invite.id);
      return { status: user.status };
    });
    if (result.blocked) {
      throw new SafetyBlockedError(result.blocked.categories, result.blocked.escalated);
    }
    return { status: result.status };
  }

  async login(body: Record<string, unknown>, ip: string, previousToken?: string) {
    const nickname = nicknameOf(body.nickname);
    const password = text(body.password, 72);
    const { loginRateLimit } = await this.repository.transaction((tx) => tx.readSettings(), "snapshot");
    await this.rateLimit("login", ip, `${ip}:${nickname}`, loginRateLimit);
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

  async profile(token: string | undefined) {
    const now = this.clock();
    const { profile, session, role } = await this.repository.transaction(async (tx) => {
      const { user, session } = await requireApprovedUser(tx, token, now);
      return { profile: ownProfile(user, await tx.profileByUserId(user.id)), session, role: user.role };
    }, "snapshot");
    if (role === "MEMBER") await this.touch(session, now);
    return profile;
  }

  async updateProfile(token: string | undefined, body: Record<string, unknown>, ip: string) {
    const { user: checked } = await this.repository.transaction(
      (tx) => requireApprovedUser(tx, token, this.clock()), "snapshot");
    const settings = profileInput(body);
    const avatarPreset = text(body.avatarPreset, 16);
    if (!Object.hasOwn(avatars, avatarPreset)) fail(400, "INVALID_AVATAR");
    await this.rateLimit("profile", ip, checked.id, 10);
    const { profile, session, role, now } = await this.repository.transaction(async (tx) => {
      await requireApprovedUser(tx, token, this.clock());
      await tx.lockUser(checked.id);
      const now = this.clock();
      const { user, session } = await requireApprovedUser(tx, token, now);
      const updated = await tx.updateUser(user.id, { avatarPreset });
      const profile = await tx.saveProfile({ userId: user.id, ...settings, updatedAt: now });
      await tx.addAudit({
        actorId: user.id, targetUserId: user.id, action: "PROFILE_UPDATED", reason: "USER_REQUEST", createdAt: now,
      });
      return { profile: ownProfile(updated, profile), session, role: user.role, now };
    });
    if (role === "MEMBER") await this.touch(session, now);
    return profile;
  }

  private async adminTransaction<T>(token: string | undefined,
    work: (tx: AuthTransaction, admin: User, now: Date) => Promise<T>, write = false) {
    return this.repository.transaction(async (tx) => {
      const { user } = await requireAdminMfa(tx, token, this.clock());
      if (write) await tx.lockUser(user.id);
      const now = this.clock();
      const admin = write ? (await requireAdminMfa(tx, token, now)).user : user;
      return work(tx, admin, now);
    }, write ? undefined : "snapshot");
  }

  private async exchangeTransaction<T>(token: string | undefined, ip: string, bucket: keyof typeof exchangeLimits,
    work: (tx: AuthTransaction, user: User, now: Date) => Promise<T>) {
    const write = bucket !== "exchange_read";
    const actor = await this.repository.transaction((tx) => requireApprovedUser(tx, token, this.clock()), "snapshot");
    const [limit, ipLimit] = exchangeLimits[bucket];
    await this.rateLimit(bucket, ip, actor.user.id, limit, ipLimit);
    const { value, session, role, now } = await this.repository.transaction(async (tx) => {
      if (write) await tx.lockUser(actor.user.id);
      const now = this.clock();
      const { user, session } = await requireApprovedUser(tx, token, now);
      return { value: await work(tx, user, now), session, role: user.role, now };
    }, write ? undefined : "snapshot");
    if (role === "MEMBER") await this.touch(session, now);
    return value;
  }

  private async exchangeGroup(tx: AuthTransaction, userId: string, groupId: string | null) {
    if (!groupId || !await tx.exchange.isMember(groupId, userId)) fail(403, "FORBIDDEN");
    return groupId;
  }

  private async visibleTo(tx: AuthTransaction, userId: string, authorId: string) {
    if ((await tx.reports.hiddenUserIds(userId)).includes(authorId)) fail(403, "FORBIDDEN");
  }

  private async exchangeSelection(tx: AuthTransaction, userId: string, params: URLSearchParams,
    targetGroupId?: string) {
    const groupsPaging = exchangePaging(params, "groupOffset", "groupLimit");
    const paging = exchangePaging(params);
    const detailPaging = exchangePaging(params, "detailOffset", "detailLimit");
    const requested = params.has("groupId") ? exchangeId(params.get("groupId")) : undefined;
    if (!groupsPaging || !paging || !detailPaging || requested === null) fail(400, "INVALID_INPUT");
    if (requested !== undefined) await this.exchangeGroup(tx, userId, requested);
    if (targetGroupId !== undefined) {
      await this.exchangeGroup(tx, userId, targetGroupId);
      if (requested !== undefined && requested !== targetGroupId) fail(403, "FORBIDDEN");
    }
    const groups = exchangePage(await tx.exchange.groups(userId, groupsPaging), groupsPaging);
    return { groups, groupId: requested ?? targetGroupId ?? groups.items[0]?.id ?? null, paging, detailPaging };
  }

  async messages(token: string | undefined, ip: string, params = new URLSearchParams()): Promise<MessagesView> {
    return this.exchangeTransaction(token, ip, "exchange_read", async (tx, user) => {
      const id = params.has("threadId") ? exchangeId(params.get("threadId")) : undefined;
      if (id === null) fail(400, "INVALID_INPUT");
      const thread = id ? await tx.exchange.thread(id) : null;
      if (id && !thread) fail(403, "FORBIDDEN");
      const hidden = await tx.reports.hiddenUserIds(user.id);
      if (thread && hidden.includes(thread.authorId)) fail(403, "FORBIDDEN");
      const { groups, groupId, paging, detailPaging } = await this.exchangeSelection(tx, user.id, params, thread?.groupId);
      const threads = groupId ? await tx.exchange.threads(groupId, paging, hidden) : [];
      const conversation = thread ? {
        thread: threadDto(thread),
        messages: exchangePage((await tx.exchange.messages(thread.id, detailPaging, hidden)).map(messageDto), detailPaging),
      } : null;
      return { viewer: user.nickname, enableVoiceClips: (await tx.readSettings()).enableVoiceClips,
        groups, groupId, threads: exchangePage(threads.map(threadDto), paging), conversation };
    });
  }

  async diary(token: string | undefined, ip: string, params = new URLSearchParams()): Promise<DiaryView> {
    return this.exchangeTransaction(token, ip, "exchange_read", async (tx, user) => {
      const id = params.has("entryId") ? exchangeId(params.get("entryId")) : undefined;
      if (id === null) fail(400, "INVALID_INPUT");
      const entry = id ? await tx.exchange.entry(id) : null;
      if (id && !entry) fail(403, "FORBIDDEN");
      const hidden = await tx.reports.hiddenUserIds(user.id);
      if (entry && hidden.includes(entry.authorId)) fail(403, "FORBIDDEN");
      const { groups, groupId, paging, detailPaging } = await this.exchangeSelection(tx, user.id, params, entry?.groupId);
      const rows = exchangePage(groupId ? await tx.exchange.entries(groupId, paging, hidden) : [], paging);
      const preview = { offset: 0, limit: exchangePageSize };
      const entries = await Promise.all(rows.items.map(async (row) => ({
        ...entryDto(row), notes: exchangePage((await tx.exchange.notes(row.id, preview, hidden)).map(noteDto), preview),
      })));
      const discussion = entry ? {
        entry: entryDto(entry),
        notes: exchangePage((await tx.exchange.notes(entry.id, detailPaging, hidden)).map(noteDto), detailPaging),
      } : null;
      return { viewer: user.nickname, groups, groupId, entries: { ...rows, items: entries }, discussion };
    });
  }

  private async writeExchange<T>(token: string | undefined, ip: string, context: "message" | "diary" | "comment",
    prepare: (tx: AuthTransaction, user: User, now: Date) => Promise<{
      texts: string[]; save: () => Promise<T>;
    }>) {
    const result = await this.exchangeTransaction(token, ip, "exchange_write", async (tx, user, now) =>
      this.saveFiltered(tx, user, now, context, await prepare(tx, user, now)));
    if (result.blocked) throw new SafetyBlockedError(result.blocked.categories, result.blocked.escalated);
    return result.saved;
  }

  private async saveFiltered<T>(tx: AuthTransaction, user: User, now: Date, context: "message" | "diary" | "comment",
    { texts, save }: { texts: string[]; save: () => Promise<T> }) {
    const keywords = (await tx.readSettings()).blockedKeywords;
    const categories = [...new Set(texts.flatMap((value) => checkSafety(value, keywords).categories))];
    if (categories.length) {
      const { escalated } = await tx.recordSafetyFlag({ userId: user.id, context, categories,
        contentLength: texts.reduce((length, value) => length + value.length, 0), createdAt: now });
      return { blocked: { categories, escalated } } as const;
    }
    return { saved: await save() } as const;
  }

  async postVoice(token: string | undefined, ip: string, readForm: () => Promise<FormData>) {
    const { user: actor } = await this.repository.transaction(async (tx) => {
      const approved = await requireApprovedUser(tx, token, this.clock());
      if (!(await tx.readSettings()).enableVoiceClips) fail(403, "FORBIDDEN");
      return approved;
    }, "snapshot");
    await this.rateLimit("voice_write", ip, actor.id, 10, 40);
    const form = await readForm();
    const threadId = exchangeId(form.get("threadId"));
    const duration = form.get("durationSec");
    const file = form.get("audio");
    const caption = form.get("body") ?? "";
    const keys = [...form.keys()];
    if (keys.length !== new Set(keys).size || !keys.every((key) => ["threadId", "durationSec", "audio", "body"].includes(key)) ||
        !threadId || typeof duration !== "string" || !file || typeof file === "string" ||
        typeof caption !== "string" || caption.length > exchangeLengths.body || caption.includes("\0")) fail(400, "INVALID_INPUT");
    if (file.size > voiceMaxBytes) fail(413, "INVALID_INPUT");
    const mime = voiceMime(file.type);
    if (!mime || !voiceCaps(duration, file.size)) fail(400, "INVALID_INPUT");

    const checkThread = async (tx: AuthTransaction, user: User) => {
      const thread = await tx.exchange.thread(threadId);
      if (!thread) fail(403, "FORBIDDEN");
      await this.exchangeGroup(tx, user.id, thread.groupId);
      await this.visibleTo(tx, user.id, thread.authorId);
      return thread;
    };
    await this.repository.transaction(async (tx) => {
      const { user } = await requireApprovedUser(tx, token, this.clock());
      await checkThread(tx, user);
    }, "snapshot");
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (!matchesVoiceContainer(mime, bytes)) fail(400, "INVALID_INPUT");
    const audio = await normalizeVoiceAudio(bytes, mime).catch((error: unknown) => {
      if (error instanceof VoiceDecoderUnavailable) fail(503, "VOICE_UNAVAILABLE");
      throw error;
    });
    if (!audio) fail(400, "INVALID_INPUT");
    const body = caption.trim();
    const { result, role, session, now } = await this.repository.transaction(async (tx) => {
      await tx.lockUser(actor.id);
      const now = this.clock();
      const { user, session } = await requireApprovedUser(tx, token, now);
      if (!(await tx.readSettings()).enableVoiceClips) fail(403, "FORBIDDEN");
      const thread = await checkThread(tx, user);
      const result = await this.saveFiltered(tx, user, now, "message", { texts: body ? [body] : [], save: async () => {
        const message = await tx.exchange.createMessage({ threadId, authorId: user.id, body, createdAt: now });
        const voiceClip = await tx.exchange.createVoiceClip({
          ...audio, messageId: message.id, groupId: thread.groupId, authorId: user.id,
          mimeType: "audio/wav", byteSize: audio.audioData.byteLength, createdAt: now,
        });
        await tx.addAudit({ actorId: user.id, targetUserId: user.id, action: "VOICE_CLIP_POSTED",
          reason: "USER_REQUEST", metadata: { groupId: thread.groupId, threadId, messageId: message.id, clipId: voiceClip.id },
          createdAt: now });
        return { thread: threadDto({ ...thread, updatedAt: thread.updatedAt < now ? now : thread.updatedAt }),
          message: messageDto({ ...message, voiceClip }) };
      } });
      return { result, role: user.role, session, now };
    });
    if (role === "MEMBER") await this.touch(session, now);
    if (result.blocked) throw new SafetyBlockedError(result.blocked.categories, result.blocked.escalated);
    return result.saved;
  }

  async voice(token: string | undefined, ip: string, id: string) {
    return this.exchangeTransaction(token, ip, "exchange_read", async (tx, user) => {
      const location = exchangeId(id) && await tx.exchange.voiceLocation(id);
      if (!location) fail(404, "VOICE_NOT_FOUND");
      const { message } = location;
      await this.exchangeGroup(tx, user.id, message.thread.groupId);
      const hidden = await tx.reports.hiddenUserIds(user.id);
      if (hidden.includes(message.authorId) || hidden.includes(message.thread.authorId)) fail(403, "FORBIDDEN");
      const audio = await tx.exchange.voiceAudio(id);
      if (!audio) fail(404, "VOICE_NOT_FOUND");
      return audio;
    });
  }

  async safetyReportVoice(token: string | undefined, ip: string, id: string) {
    const adminId = await this.adminTransaction(token, async (_tx, admin) => admin.id);
    await this.rateLimit("voice_evidence_read", ip, adminId, 60, 120);
    return this.adminTransaction(token, async (tx, admin, now) => {
      const report = exchangeId(id) && await tx.reports.voiceEvidence(id);
      if (!report || !report.evidenceAudio || !report.evidenceAudioMime) fail(404, "VOICE_NOT_FOUND");
      await tx.addAudit({ actorId: admin.id, targetUserId: report.reportedUserId, action: "SAFETY_REPORT_VOICE_VIEWED",
        reason: "SAFETY_REVIEW", metadata: { reportId: id }, createdAt: now });
      return { audioData: report.evidenceAudio, mimeType: report.evidenceAudioMime };
    }, true);
  }

  async postMessage(token: string | undefined, body: Record<string, unknown>, ip: string) {
    return this.writeExchange(token, ip, "message", async (tx, user, now) => {
      const input = messageInput(body);
      if (!input) fail(400, "INVALID_INPUT");
      const thread = "threadId" in input ? await tx.exchange.thread(input.threadId) : null;
      const title = "title" in input ? input.title : undefined;
      const groupId = await this.exchangeGroup(tx, user.id, "groupId" in input ? input.groupId : thread?.groupId ?? null);
      if (thread) await this.visibleTo(tx, user.id, thread.authorId);
      return { texts: title ? [title, input.body] : [input.body], save: async () => {
        const parent = title ? await tx.exchange.createThread({
          groupId, title, authorId: user.id, createdAt: now, updatedAt: now,
        }) : thread;
        if (!parent) fail(403, "FORBIDDEN");
        const message = await tx.exchange.createMessage({
          threadId: parent.id, authorId: user.id, body: input.body, createdAt: now,
        });
        const metadata = { groupId, threadId: parent.id, messageId: message.id };
        if (!thread) await tx.addAudit({ actorId: user.id, targetUserId: user.id, action: "MESSAGE_THREAD_CREATED",
          reason: "USER_REQUEST", metadata, createdAt: now });
        await tx.addAudit({ actorId: user.id, targetUserId: user.id, action: "MESSAGE_POSTED",
          reason: "USER_REQUEST", metadata, createdAt: now });
        return { thread: threadDto({ ...parent, updatedAt: parent.updatedAt < now ? now : parent.updatedAt }),
          message: messageDto(message) };
      } };
    });
  }

  async postDiary(token: string | undefined, body: Record<string, unknown>, ip: string) {
    return this.writeExchange(token, ip, "diary", async (tx, user, now) => {
      const input = entryInput(body);
      if (!input) fail(400, "INVALID_INPUT");
      await this.exchangeGroup(tx, user.id, input.groupId);
      return { texts: [input.title, input.body], save: async () => {
        const entry = await tx.exchange.createEntry({ ...input, authorId: user.id, createdAt: now, updatedAt: now });
        await tx.addAudit({ actorId: user.id, targetUserId: user.id, action: "DIARY_ENTRY_CREATED",
          reason: "USER_REQUEST", metadata: { groupId: entry.groupId, entryId: entry.id }, createdAt: now });
        return { entry: entryDto(entry) };
      } };
    });
  }

  async postDiaryNote(token: string | undefined, body: Record<string, unknown>, ip: string) {
    return this.writeExchange(token, ip, "comment", async (tx, user, now) => {
      const input = noteInput(body);
      if (!input) fail(400, "INVALID_INPUT");
      const entry = await tx.exchange.entry(input.entryId);
      const groupId = await this.exchangeGroup(tx, user.id, entry?.groupId ?? null);
      if (entry) await this.visibleTo(tx, user.id, entry.authorId);
      const texts = [input.body, input.originalExcerpt, input.suggestedText].filter((value) => value !== null);
      return { texts, save: async () => {
        const note = await tx.exchange.createNote({ ...input, authorId: user.id, createdAt: now });
        await tx.addAudit({ actorId: user.id, targetUserId: user.id, action: "DIARY_NOTE_CREATED",
          reason: "USER_REQUEST", metadata: { groupId, entryId: input.entryId, noteId: note.id, kind: input.kind },
          createdAt: now });
        return { note: noteDto(note) };
      } };
    });
  }

  // Reports and blocks name a post, so members are only reachable through content in the actor's own group.
  private async reportedContent(tx: AuthTransaction, user: User, { targetType, targetId }: ContentReference) {
    const find = async () => {
      if (targetType === "THREAD") {
        const row = await tx.exchange.thread(targetId);
        return row && { row, groupId: row.groupId, content: { title: row.title } };
      }
      if (targetType === "ENTRY") {
        const row = await tx.exchange.entry(targetId);
        return row && { row, groupId: row.groupId,
          content: { title: row.title, body: row.body, language: row.language } };
      }
      if (targetType === "MESSAGE") {
        const row = await tx.exchange.message(targetId);
        const thread = row && await tx.exchange.thread(row.threadId);
        return row && thread && { row, groupId: thread.groupId,
          content: { parentTitle: thread.title, body: row.body, ...(row.voiceClip && { voiceClip: row.voiceClip }) } };
      }
      const row = await tx.exchange.note(targetId);
      const entry = row && await tx.exchange.entry(row.entryId);
      return row && entry && { row, groupId: entry.groupId, content: {
        parentTitle: entry.title, body: row.body, kind: row.kind,
        ...row.originalExcerpt !== null && { originalExcerpt: row.originalExcerpt },
        ...row.suggestedText !== null && { suggestedText: row.suggestedText },
      } };
    };
    const found = await find();
    const groupId = await this.exchangeGroup(tx, user.id, found?.groupId ?? null);
    if (!found) fail(403, "FORBIDDEN");
    const { row, content } = found;
    if (row.authorId === user.id) fail(400, "OWN_CONTENT");
    const evidence: ReportEvidence = {
      author: { nickname: row.author.nickname, avatarPreset: row.author.avatarPreset },
      reporter: { nickname: user.nickname, avatarPreset: user.avatarPreset },
      content: { type: targetType, id: row.id, createdAt: row.createdAt.toISOString(), ...content },
    };
    return { authorId: row.authorId, groupId, evidence };
  }

  private async reportAudio(tx: AuthTransaction, evidence: ReportEvidence) {
    const clip = evidence.content.voiceClip;
    const audio = clip ? await tx.exchange.voiceAudio(clip.id) : null;
    if (clip && !audio) fail(403, "FORBIDDEN");
    return { evidenceAudio: audio?.audioData ?? null, evidenceAudioMime: audio?.mimeType ?? null };
  }

  async report(token: string | undefined, body: Record<string, unknown>, ip: string) {
    return this.exchangeTransaction(token, ip, "safety_report", async (tx, user, now) => {
      const input = reportInput(body);
      if (!input) fail(400, "INVALID_INPUT");
      const { authorId, groupId, evidence } = await this.reportedContent(tx, user, input);
      const member = input.scope === "MEMBER";
      const key = { kind: "REPORT", targetType: member ? "MEMBER" : input.targetType,
        targetId: member ? authorId : input.targetId, reporterId: user.id, reason: input.reason };
      if (!await tx.reports.findOpenReport({ ...key, content: evidence.content })) {
        const report = await tx.reports.addReport({ ...key, reportedUserId: authorId, groupId,
          evidence, ...await this.reportAudio(tx, evidence), createdAt: now });
        await tx.addAudit({ actorId: user.id, targetUserId: authorId, action: "REPORT_SUBMITTED",
          reason: "USER_REQUEST", metadata: { reportId: report.id, groupId }, createdAt: now });
      }
      return { ok: true };
    });
  }

  async block(token: string | undefined, body: Record<string, unknown>, ip: string) {
    return this.exchangeTransaction(token, ip, "safety_block", async (tx, user, now) => {
      const input = blockInput(body);
      if (!input) fail(400, "INVALID_INPUT");
      const { authorId, groupId, evidence } = await this.reportedContent(tx, user, input);
      if (!await tx.reports.findBlock(user.id, authorId)) {
        const block = await tx.reports.addBlock({ blockerId: user.id, blockedId: authorId, createdAt: now });
        const key = { kind: "BLOCK", targetType: "MEMBER", targetId: authorId, reporterId: user.id, reason: null };
        const alert = await tx.reports.findOpenReport({ ...key, content: evidence.content }) ??
          await tx.reports.addReport({ ...key, reportedUserId: authorId, groupId, evidence,
            ...await this.reportAudio(tx, evidence), createdAt: now });
        await tx.addAudit({ actorId: user.id, targetUserId: authorId, action: "USER_BLOCKED",
          reason: "USER_REQUEST", metadata: { blockId: block.id, reportId: alert.id, groupId }, createdAt: now });
      }
      return { ok: true };
    });
  }

  async blocks(token: string | undefined, ip: string, params = new URLSearchParams()): Promise<BlockList> {
    return this.exchangeTransaction(token, ip, "exchange_read", async (tx, user) => {
      const paging = exchangePaging(params);
      if (!paging) fail(400, "INVALID_INPUT");
      return exchangePage((await tx.reports.blocks(user.id, paging)).map(blockDto), paging);
    });
  }

  async unblock(token: string | undefined, blockId: string, ip: string) {
    return this.exchangeTransaction(token, ip, "safety_block", async (tx, user, now) => {
      const block = await tx.reports.removeBlock(blockId, user.id);
      if (!block) fail(404, "BLOCK_NOT_FOUND");
      await tx.addAudit({ actorId: user.id, targetUserId: block.blockedId, action: "USER_UNBLOCKED",
        reason: "USER_REQUEST", metadata: { blockId: block.id }, createdAt: now });
      return { ok: true };
    });
  }

  async safetyReports(token: string | undefined, params = new URLSearchParams()): Promise<ReportPage> {
    return this.adminTransaction(token, async (tx, admin, now) => {
      const filter = oneOf(reportFilters, params.get("filter") ?? "open");
      const { offset, limit } = pagination(params, 20);
      const reports = (await tx.reports.list(filter, offset, limit)).map(reportDto);
      const openCount = await tx.reports.count("open");
      const total = filter === "open" ? openCount : await tx.reports.count(filter);
      if (reports.length) {
        await tx.addAudit({ actorId: admin.id, targetUserId: admin.id, action: "SAFETY_REPORTS_VIEWED",
          reason: "SAFETY_REVIEW", metadata: { reportIds: reports.map(({ id }) => id) }, createdAt: now });
      }
      return { reports, filter, offset, limit, total, openCount, hasMore: offset + reports.length < total };
    }, true);
  }

  async reviewSafetyReport(token: string | undefined, id: string, body: Record<string, unknown>) {
    return this.adminTransaction(token, async (tx, admin, now) => {
      const status = oneOf(safetyReviewStatuses, body.status);
      const reason = body.reason === undefined ? null : oneOf(safetyReviewReasons, body.reason);
      const report = await tx.reports.review({ id, adminId: admin.id, status, reason, now });
      if (!report) fail(404, "REPORT_NOT_OPEN");
      await tx.addAudit({ actorId: admin.id, targetUserId: report.reportedUserId, action: "SAFETY_REPORT_REVIEWED",
        reason: reason ?? "SAFETY_REVIEW", metadata: { reportId: report.id, status }, createdAt: now });
      return { ok: true };
    }, true);
  }

  async learning(token: string | undefined, ip: string, params = new URLSearchParams()): Promise<LearningCatalog> {
    const { user } = await this.repository.transaction((tx) => requireApprovedUser(tx, token, this.clock()), "snapshot");
    await this.rateLimit("learning_read", ip, user.id, 60, 120);
    const now = this.clock();
    const utcDay = Math.floor(now.getTime() / day);
    const { page, featuredDaily, featuredWeekly, session, role } = await this.repository.transaction(async (tx) => {
      const { user, session } = await requireApprovedUser(tx, token, now);
      const paging = pagination(params, 50);
      const [featuredDaily, featuredWeekly] = await Promise.all([
        tx.featuredTopic("DAILY", utcDay), tx.featuredTopic("WEEKLY", Math.floor((utcDay + 3) / 7)),
      ]);
      const featuredIds = [featuredDaily, featuredWeekly].flatMap((card) => card ? [card.id] : []);
      const page = await learningPage(tx, paging, true, featuredIds);
      return { page, featuredDaily, featuredWeekly, session, role: user.role };
    }, "snapshot");
    if (role === "MEMBER") await this.touch(session, now);
    return {
      offset: page.offset, limit: page.limit, hasMore: page.hasMore,
      featuredDaily: featuredDaily ? studentTopic(featuredDaily) : null,
      featuredWeekly: featuredWeekly ? studentTopic(featuredWeekly) : null,
      topics: page.topics.map(studentTopic),
      phrases: page.phrases.map(({ id, category, phraseKo, phraseEn, pronunciationKo, pronunciationEn, exampleKo, exampleEn }) =>
        ({ id, category, phraseKo, phraseEn, pronunciationKo, pronunciationEn, exampleKo, exampleEn })),
      quizzes: page.quizzes.map(({ id, promptKo, promptEn, choices }) => ({ id, promptKo, promptEn, choices })),
    };
  }

  async gradeQuiz(token: string | undefined, body: Record<string, unknown>, ip: string): Promise<QuizGrade> {
    const { user } = await this.repository.transaction((tx) => requireApprovedUser(tx, token, this.clock()), "snapshot");
    await this.rateLimit("learning_grade", ip, user.id, 60, 120);
    const questionId = settingText(body.questionId, 128, true);
    const selectedIndex = boundedInt(body.selectedIndex, 0, 3);
    const now = this.clock();
    const { grade, session, role } = await this.repository.transaction(async (tx) => {
      const { user, session } = await requireApprovedUser(tx, token, now);
      const question = await tx.learning.quizzes.find(questionId, true);
      if (!question) fail(404, "LEARNING_NOT_FOUND");
      if (selectedIndex >= question.choices.length) fail(400, "INVALID_INPUT");
      const { correctIndex, explanationKo, explanationEn } = question;
      return { grade: { questionId, correct: selectedIndex === correctIndex, correctIndex, explanationKo, explanationEn },
        session, role: user.role };
    }, "snapshot");
    if (role === "MEMBER") await this.touch(session, now);
    return grade;
  }

  async adminLearning(token: string | undefined, ip: string, params = new URLSearchParams()): Promise<AdminLearningCatalog> {
    const adminId = await this.adminTransaction(token, async (_tx, admin) => admin.id);
    await this.rateLimit("admin_learning_read", ip, adminId, 60, 120);
    return this.adminTransaction(token, async (tx) => {
      const page = await learningPage(tx, pagination(params, 20), false);
      return { ...page, topics: page.topics.map(editorEntry), phrases: page.phrases.map(editorEntry),
        quizzes: page.quizzes.map(editorEntry) };
    });
  }

  async saveLearning<K extends LearningKind>(token: string | undefined, kind: K, body: Record<string, unknown>, ip: string) {
    const adminId = await this.adminTransaction(token, async (_tx, admin) => admin.id);
    await this.rateLimit("admin_learning_write", ip, adminId, 30, 90);
    const id = body.id === undefined ? undefined : settingText(body.id, 128, true);
    if (body.active !== undefined && typeof body.active !== "boolean") fail(400, "INVALID_INPUT");
    const toggle = id !== undefined && typeof body.active === "boolean" &&
      ![...Object.keys(learningFields[kind]), "cadence", "category", "choices", "correctIndex", "sortOrder"]
        .some((key) => Object.hasOwn(body, key));
    const content = toggle ? null : learningInputs[kind](body);
    const sortOrder = body.sortOrder === undefined ? undefined : boundedInt(body.sortOrder, 0, 10_000);
    const { context, action } = learningPolicy[kind];
    const result = await this.adminTransaction(token, async (tx, admin, now) => {
      const store = tx.learning[kind];
      const current = id === undefined ? null : await store.find(id);
      if (id !== undefined && !current) fail(404, "LEARNING_NOT_FOUND");
      const active = typeof body.active === "boolean" ? body.active : current?.active ?? true;

      const source = content ?? (active ? current : null);
      if (source) {
        const texts = Object.entries(source).flatMap(([key, value]) => {
          if (Object.hasOwn(learningFields[kind], key) && typeof value === "string") return [value];
          return kind === "quizzes" && key === "choices" ? value as string[] : [];
        });
        const keywords = (await tx.readSettings()).blockedKeywords;
        const categories = [...new Set(texts.flatMap((value) => checkSafety(value, keywords).categories))];
        if (categories.length) {
          const { escalated } = await tx.recordSafetyFlag({ userId: admin.id, context, categories,
            contentLength: texts.reduce((length, value) => length + value.length, 0), createdAt: now });
          return { blocked: { categories, escalated } } as const;
        }
      }

      const metadata = { active, updatedById: admin.id, updatedAt: now };
      const saved = current ? await store.update(current.id, sortOrder === undefined ? metadata : { ...metadata, sortOrder }, content ?? undefined)
        : content && await store.create(content, { ...metadata, sortOrder: sortOrder ?? 0, createdAt: now });
      if (!saved) fail(404, "LEARNING_NOT_FOUND");
      await tx.addAudit({ actorId: admin.id, targetUserId: admin.id, action, reason: "LEARNING_MANAGEMENT",
        metadata: { learningId: saved.id, active }, createdAt: now });
      return { saved: editorEntry(saved) } as const;
    }, true);
    if (result.blocked) throw new SafetyBlockedError(result.blocked.categories, result.blocked.escalated);
    return result.saved;
  }

  async overview(token: string | undefined): Promise<AdminOverview> {
    return this.adminTransaction(token, async (tx) => ({
      members: (await tx.members()).map((member) => ({
        ...safeUser(member),
        groups: member.groupMemberships.map(({ group: { id, name } }) => ({ id, name })),
        invitedGroupName: member.inviteCode?.groupName ?? null,
      })),
      audit: (await tx.recentAudit()).map(safeAudit),
      safety: await this.safetyCounts(tx),
      openReports: await tx.reports.count("open"),
    }));
  }

  async safetyCheck(token: string | undefined, body: Record<string, unknown>, ip: string) {
    const { user: checked } = await this.repository.transaction(
      (tx) => requireApprovedUser(tx, token, this.clock()), "snapshot");
    if (typeof body.text !== "string" || !body.text.trim() || body.text.length > 2_000 ||
        (body.dryRun !== undefined && typeof body.dryRun !== "boolean")) fail(400, "INVALID_INPUT");
    const content = body.text;
    const dryRun = body.dryRun === true;
    if (dryRun && checked.role !== "ADMIN") fail(403, "FORBIDDEN");
    await this.rateLimit("safety_check", ip, checked.id, 30, 100);

    const { safety, escalated, session, role, now } = await this.repository.transaction(async (tx) => {
      await requireApprovedUser(tx, token, this.clock());
      if (!dryRun) await tx.lockUser(checked.id);
      const now = this.clock();
      const { user, session } = await requireApprovedUser(tx, token, now);
      if (dryRun && user.role !== "ADMIN") fail(403, "FORBIDDEN");
      const safety = checkSafety(content, (await tx.readSettings()).blockedKeywords);
      const escalated = !safety.allowed && !dryRun && (await tx.recordSafetyFlag({
        userId: user.id, context: "safety_check", categories: safety.categories, contentLength: content.length, createdAt: now,
      })).escalated;
      return { safety, escalated, session, role: user.role, now };
    }, dryRun ? "snapshot" : undefined);
    if (role === "MEMBER") await this.touch(session, now);
    if (dryRun && !safety.allowed) return { ok: true, allowed: false, categories: safety.categories };
    if (!safety.allowed) throw new SafetyBlockedError(safety.categories, escalated);
    return { ok: true, allowed: true };
  }

  private async safetyCounts(tx: AuthTransaction) {
    return { openCount: await tx.countSafetyFlags("open"), escalatedCount: await tx.countSafetyFlags("escalated") };
  }

  async safetyFlags(token: string | undefined, params = new URLSearchParams()): Promise<SafetyFlagPage> {
    return this.adminTransaction(token, async (tx) => {
      const filter = oneOf(safetyFlagFilters, params.get("filter") ?? "open");
      const rawLimit = params.get("limit") ?? "20";
      const rawOffset = params.get("offset") ?? "0";
      if (!/^\d+$/.test(rawLimit) || !/^\d+$/.test(rawOffset)) fail(400, "INVALID_INPUT");
      const limit = Math.min(boundedInt(Number(rawLimit), 1, Number.MAX_SAFE_INTEGER), 50);
      const offset = boundedInt(Number(rawOffset), 0, 2_147_483_647);
      const flags: SafetyFlagEntry[] = (await tx.listSafetyFlags(filter, offset, limit)).map((flag) => ({
        id: flag.id, context: flag.context as SafetyFlagEntry["context"],
        categories: flag.categories as SafetyCategory[], contentLength: flag.contentLength,
        attemptCount: flag.attemptCount, escalated: flag.escalated, status: flag.status,
        createdAt: flag.createdAt.toISOString(), reviewedAt: flag.reviewedAt?.toISOString() ?? null,
        reviewNote: flag.reviewNote as SafetyFlagEntry["reviewNote"], user: flag.user,
      }));
      const counts = await this.safetyCounts(tx);
      const total = filter === "open" ? counts.openCount :
        filter === "escalated" ? counts.escalatedCount : await tx.countSafetyFlags(filter);
      return { flags, filter, limit, offset, total, hasMore: offset + flags.length < total, ...counts };
    });
  }

  async reviewSafetyFlag(token: string | undefined, flagId: string, body: Record<string, unknown>) {
    return this.adminTransaction(token, async (tx, admin, now) => {
      const status = oneOf(safetyReviewStatuses, body.status);
      const reason = body.reason === undefined ? null : oneOf(safetyReviewReasons, body.reason);
      const flag = await tx.reviewSafetyFlag({ flagId, adminId: admin.id, status, reason, now });
      if (!flag) fail(404, "SAFETY_FLAG_NOT_OPEN");
      await tx.addAudit({
        actorId: admin.id, targetUserId: flag.userId ?? admin.id, action: "SAFETY_FLAG_REVIEWED",
        reason: reason ?? "SAFETY_REVIEW", metadata: { flagId: flag.id, status }, createdAt: now,
      });
      return { ok: true };
    }, true);
  }

  async publicSettings() {
    return this.repository.transaction(async (tx) => publicSettings(await tx.readSettings()), "snapshot");
  }

  async settings(token: string | undefined) {
    return this.adminTransaction(token, async (tx) => safeSettings(await tx.readSettings()));
  }

  async updateSettings(token: string | undefined, body: Record<string, unknown>) {
    return this.adminTransaction(token, async (tx, admin, now) => {
      const current = await tx.readSettings();
      if (body.expectedUpdatedAt !== undefined && body.expectedUpdatedAt !== current.updatedAt.toISOString()) {
        fail(409, "SETTINGS_CONFLICT");
      }
      const updatedAt = new Date(Math.max(now.getTime(), current.updatedAt.getTime() + 1));
      const settings = await tx.saveSettings(settingsInput(body), admin.id, updatedAt);
      await tx.addAudit({ actorId: admin.id, targetUserId: admin.id, action: "SETTINGS_UPDATED",
        reason: "ADMIN_CONFIGURATION", createdAt: now });
      return safeSettings(settings);
    }, true);
  }

  async invites(token: string | undefined) {
    return this.adminTransaction(token, async (tx) => (await tx.listInvites()).map(safeInvite));
  }

  async createInvite(token: string | undefined, body: Record<string, unknown>) {
    return this.adminTransaction(token, async (tx, admin, now) => {
      const label = settingText(body.label, 80, true);
      const requestedName = body.groupName;
      if (typeof requestedName !== "string" || requestedName.includes("\0")) fail(400, "INVALID_INPUT");
      const maxUses = boundedInt(body.maxUses, 1, 100);
      const expiresInDays = boundedInt(body.expiresInDays, 1, 90);
      let group = requestedName ? await tx.groupByName(requestedName) : null;
      if (!group) {
        const name = settingText(requestedName, 80, true);
        if (name !== requestedName) group = await tx.groupByName(name);
      }
      if (!group) fail(404, "GROUP_NOT_FOUND");
      const code = randomCredential();
      const invite = await tx.addInvite({ label, groupName: group.name, maxUses, codeHash: digest(code),
        expiresAt: new Date(now.getTime() + day * expiresInDays), createdAt: now, createdById: admin.id });
      await tx.addAudit({ actorId: admin.id, targetUserId: admin.id, action: "INVITE_CREATED",
        reason: "INVITE_MANAGEMENT", metadata: { inviteId: invite.id, resource: label }, createdAt: now });
      return { invite: safeInvite(invite), code };
    }, true);
  }

  async revokeInvite(token: string | undefined, id: string) {
    return this.adminTransaction(token, async (tx, admin, now) => {
      const invite = await tx.inviteById(id);
      if (!invite) fail(404, "INVITE_NOT_FOUND");
      if (!await tx.revokeInvite(id, now)) fail(409, "INVITE_ALREADY_REVOKED");
      await tx.addAudit({ actorId: admin.id, targetUserId: admin.id, action: "INVITE_REVOKED",
        reason: "INVITE_MANAGEMENT", metadata: { inviteId: invite.id, resource: invite.label }, createdAt: now });
      return { ok: true };
    }, true);
  }

  async groups(token: string | undefined) {
    return this.adminTransaction(token, async (tx) => (await tx.listGroups()).map(safeGroup));
  }

  async createGroup(token: string | undefined, body: Record<string, unknown>) {
    return this.adminTransaction(token, async (tx, admin, now) => {
      const name = settingText(body.name, 80, true);
      const description = settingText(body.description ?? "", 300);
      if (await tx.groupByName(name)) fail(409, "GROUP_NAME_UNAVAILABLE");
      const group = await tx.addGroup({ name, description, createdById: admin.id, createdAt: now, updatedAt: now });
      await tx.addAudit({ actorId: admin.id, targetUserId: admin.id, action: "GROUP_CREATED",
        reason: "GROUP_MANAGEMENT", metadata: { groupId: group.id, resource: group.name }, createdAt: now });
      return safeGroup(group);
    }, true);
  }

  async changeGroupMembership(token: string | undefined, groupId: string, body: Record<string, unknown>) {
    return this.adminTransaction(token, async (tx, admin, now) => {
      const userId = settingText(body.userId, 128, true);
      const action = body.action;
      if (action !== "add" && action !== "remove") fail(400, "INVALID_INPUT");
      if (userId !== admin.id) await tx.lockUser(userId);
      const group = await tx.groupById(groupId);
      if (!group) fail(404, "GROUP_NOT_FOUND");
      const member = await tx.userById(userId);
      if (!member || member.role !== "MEMBER") fail(404, "MEMBER_NOT_FOUND");
      checkStatus(member);
      await this.changeMembership(tx, group, member.id, admin.id, action, now);
      return { ok: true };
    }, true);
  }

  private async changeMembership(tx: AuthTransaction, group: Group, userId: string, adminId: string,
    action: "add" | "remove", now: Date) {
    const changed = action === "add"
      ? await tx.addMembership({ groupId: group.id, userId, assignedById: adminId, createdAt: now })
      : await tx.removeMembership(group.id, userId);
    if (!changed) fail(409, action === "add" ? "ALREADY_IN_GROUP" : "NOT_IN_GROUP");
    await tx.addAudit({ actorId: adminId, targetUserId: userId,
      action: action === "add" ? "GROUP_MEMBER_ADDED" : "GROUP_MEMBER_REMOVED",
      reason: "GROUP_MANAGEMENT", metadata: { groupId: group.id, resource: group.name }, createdAt: now });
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
          if (target.inviteCodeId) {
            const invite = await tx.inviteById(target.inviteCodeId);
            const group = invite && await tx.groupByName(invite.groupName);
            if (group) await this.changeMembership(tx, group, target.id, admin.id, "add", now);
          }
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
