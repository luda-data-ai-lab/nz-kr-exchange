import type { SafetyCounts } from "../safety-filter";

export const avatars = { kiwi: "●", cloud: "☁", wave: "≈", star: "★" } as const;

export type SafeUser = {
  id: string;
  nickname: string;
  avatarPreset: string;
  role: "MEMBER" | "ADMIN";
  status: "PENDING" | "APPROVED" | "REJECTED" | "SUSPENDED";
  mustChangePassword: boolean;
};

export type AdminAction = "approve" | "reject" | "suspend" | "temp-password" | "revoke-sessions";

export type AdminGroup = { id: string; name: string; description: string };
export type AdminMember = SafeUser & { groups: { id: string; name: string }[]; invitedGroupName: string | null };
export type AdminInvite = {
  id: string; label: string; groupName: string; maxUses: number; usedCount: number;
  expiresAt: string; revokedAt: string | null; createdAt: string;
};

export const defaultSettings = {
  serviceNameKo: "NZ-KR 학생 언어교환", serviceNameEn: "NZ-KR Student Exchange",
  announcementKo: "", announcementEn: "", safetyNoticeKo: "", safetyNoticeEn: "", helpUrl: "",
  blockedKeywords: [] as string[], signupsPaused: false, enableVoiceClips: false, enableFileUploads: false,
  loginRateLimit: 10, signupRateLimit: 5,
};

export type AdminSettings = typeof defaultSettings;
export type AdminSettingsSnapshot = AdminSettings & { updatedAt: string };
export type PublicSettings = Pick<AdminSettings, "serviceNameKo" | "serviceNameEn" |
  "announcementKo" | "announcementEn" | "safetyNoticeKo" | "safetyNoticeEn" | "helpUrl">;

export type AdminOverview = {
  members: AdminMember[];
  safety: SafetyCounts;
  openReports: number;
  audit: { id: string; actorId: string; targetUserId: string; action: string; reason: string;
    resource: string | null; createdAt: string }[];
};
