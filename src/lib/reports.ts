import type { SafetyReport, UserBlock } from "@prisma/client";
import { exchangeId, type ExchangeAuthor, type ExchangePage } from "./exchange";
import { safetyReviewReasons, type SafetyFlagFilter, type SafetyReviewReason } from "./safety-filter";
import type { VoiceMetadata } from "./voice";

export const reportTargets = ["THREAD", "MESSAGE", "ENTRY", "NOTE"] as const;
export const reportScopes = ["CONTENT", "MEMBER"] as const;
export const reportReasons = ["BULLYING", "INAPPROPRIATE", "PERSONAL_INFO", "EXTERNAL_CONTACT", "OTHER"] as const;
export const reportFilters = ["open", "reviewed", "dismissed", "all"] as const satisfies readonly SafetyFlagFilter[];

export type ReportTarget = (typeof reportTargets)[number];
export type ReportReason = (typeof reportReasons)[number];
export type ReportFilter = (typeof reportFilters)[number];
export type ContentReference = { targetType: ReportTarget; targetId: string };

export type ReportEvidence = {
  author: ExchangeAuthor;
  reporter: ExchangeAuthor;
  content: {
    type: ReportTarget; id: string; createdAt: string;
    parentTitle?: string; title?: string; body?: string; language?: string; kind?: string;
    originalExcerpt?: string; suggestedText?: string;
    voiceClip?: VoiceMetadata;
  };
};

export type BlockEntry = { id: string; createdAt: string; member: ExchangeAuthor };
export type BlockList = ExchangePage<BlockEntry>;

export type ReportEntry = {
  id: string;
  kind: "REPORT" | "BLOCK";
  targetType: ReportTarget | "MEMBER";
  groupId: string;
  reason: ReportReason | null;
  status: SafetyReport["status"];
  createdAt: string;
  reviewedAt: string | null;
  reviewNote: SafetyReviewReason | null;
  evidence: ReportEvidence;
  member: { id: string; role: "MEMBER" | "ADMIN"; status: string } | null;
};
export type ReportPage = {
  reports: ReportEntry[]; filter: ReportFilter; offset: number; limit: number;
  total: number; openCount: number; hasMore: boolean;
};

function contentReference(input: Record<string, unknown>): ContentReference | null {
  const targetType = reportTargets.find((option) => option === input.targetType);
  const targetId = exchangeId(input.targetId);
  return targetType && targetId ? { targetType, targetId } : null;
}

export function reportInput(input: Record<string, unknown>) {
  const reference = contentReference(input);
  const scope = reportScopes.find((option) => option === input.scope);
  const reason = reportReasons.find((option) => option === input.reason);
  const keys = ["targetType", "targetId", "scope", "reason"];
  return reference && scope && reason && Object.keys(input).every((key) => keys.includes(key))
    ? { ...reference, scope, reason } : null;
}

export function blockInput(input: Record<string, unknown>) {
  const reference = contentReference(input);
  return reference && Object.keys(input).every((key) => key === "targetType" || key === "targetId") ? reference : null;
}

export function blockDto({ id, createdAt, blocked }: UserBlock & { blocked: ExchangeAuthor }): BlockEntry {
  return { id, createdAt: createdAt.toISOString(),
    member: { nickname: blocked.nickname, avatarPreset: blocked.avatarPreset } };
}

export function reportDto(row: Omit<SafetyReport, "evidenceAudio" | "evidenceAudioMime"> & { member: ReportEntry["member"] }): ReportEntry {
  const { id, kind, targetType, groupId, reason, status, createdAt, reviewedAt, reviewNote, evidence, member } = row;
  return {
    id, kind: kind as ReportEntry["kind"], targetType: targetType as ReportEntry["targetType"], groupId,
    reason: reason as ReportReason | null, status, createdAt: createdAt.toISOString(),
    reviewedAt: reviewedAt?.toISOString() ?? null,
    reviewNote: safetyReviewReasons.find((option) => option === reviewNote) ?? null,
    evidence: evidence as unknown as ReportEvidence, member,
  };
}
