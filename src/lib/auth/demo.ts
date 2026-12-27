import { digest, hashPassword } from "./credentials";
import { defaultSettings } from "./public";

export const demoPassword = "Demo-only-NZKR-2026";
export const demoInvite = "NZKR-MOCK-2026-INVITE";
export const demoTotpSecret = "3132333435363738393031323334353637383930";
export const demoTotpBase32 = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ";

const demoAccounts = [
  ["admin_james", "star"],
  ["kiwi_mia", "kiwi"],
  ["kiwi_liam", "wave"],
  ["seoul_jina", "cloud"],
  ["seoul_minho", "star"],
  ["pending_hana", "cloud"],
] as const;

export async function demoData() {
  const passwordHash = await hashPassword(demoPassword);
  const now = new Date();
  const inviteCode = {
    id: "demo-invite", codeHash: digest(demoInvite), label: "Development only",
    groupName: "NZ-KR Demo", maxUses: 100, usedCount: 0, revokedAt: null,
    expiresAt: new Date(now.getTime() + 365 * 86_400_000), createdById: "demo-0", createdAt: now,
  };
  const users = demoAccounts.map(([nickname, avatarPreset], index) => ({
    id: `demo-${index}`, nickname, avatarPreset, passwordHash,
    role: index === 0 ? "ADMIN" as const : "MEMBER" as const,
    status: index === 5 ? "PENDING" as const : "APPROVED" as const,
    tokenVersion: 0, mustChangePassword: false, tempPasswordUsed: false, tempPasswordExpiresAt: null,
    totpSecret: index === 0 ? demoTotpSecret : null, lastTotpStep: null,
    inviteCodeId: index === 0 ? null : inviteCode.id,
    approvedAt: index === 5 ? null : now, approvedById: index === 5 ? null : "demo-0",
    createdAt: now, updatedAt: now,
  }));
  const group = {
    id: "demo-group", name: inviteCode.groupName, description: "",
    createdById: "demo-0", createdAt: now, updatedAt: now,
  };
  const memberships = users.filter(({ role, status }) => role === "MEMBER" && status === "APPROVED")
    .map(({ id }) => ({
      id: `group-${id}`, groupId: group.id, userId: id, assignedById: "demo-0", createdAt: now,
    }));
  const settings = { ...defaultSettings, id: "default", updatedById: null, updatedAt: now };
  return { inviteCode, users, group, memberships, settings };
}
