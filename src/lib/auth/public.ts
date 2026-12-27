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

export type AdminOverview = {
  members: SafeUser[];
  audit: { id: string; actorId: string; targetUserId: string; action: string; reason: string; createdAt: string }[];
};
