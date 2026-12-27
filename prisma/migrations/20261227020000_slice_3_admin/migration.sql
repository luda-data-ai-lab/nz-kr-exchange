CREATE TABLE "Group" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "Group_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "GroupMembership" (
    "id" TEXT NOT NULL,
    "groupId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "assignedById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "GroupMembership_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "AppSettings" (
    "id" TEXT NOT NULL DEFAULT 'default',
    "serviceNameKo" TEXT NOT NULL DEFAULT 'NZ-KR 학생 언어교환',
    "serviceNameEn" TEXT NOT NULL DEFAULT 'NZ-KR Student Exchange',
    "announcementKo" TEXT NOT NULL DEFAULT '',
    "announcementEn" TEXT NOT NULL DEFAULT '',
    "safetyNoticeKo" TEXT NOT NULL DEFAULT '',
    "safetyNoticeEn" TEXT NOT NULL DEFAULT '',
    "helpUrl" TEXT NOT NULL DEFAULT '',
    "blockedKeywords" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "signupsPaused" BOOLEAN NOT NULL DEFAULT false,
    "enableVoiceClips" BOOLEAN NOT NULL DEFAULT false,
    "enableFileUploads" BOOLEAN NOT NULL DEFAULT false,
    "loginRateLimit" INTEGER NOT NULL DEFAULT 10,
    "signupRateLimit" INTEGER NOT NULL DEFAULT 5,
    "updatedById" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "AppSettings_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "AppSettings_singleton" CHECK ("id" = 'default'),
    CONSTRAINT "AppSettings_uploads_disabled" CHECK (NOT "enableFileUploads")
);

CREATE UNIQUE INDEX "Group_name_key" ON "Group"("name");
CREATE UNIQUE INDEX "GroupMembership_groupId_userId_key" ON "GroupMembership"("groupId", "userId");
CREATE INDEX "GroupMembership_userId_idx" ON "GroupMembership"("userId");
ALTER TABLE "GroupMembership" ADD CONSTRAINT "GroupMembership_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES "Group"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "GroupMembership" ADD CONSTRAINT "GroupMembership_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

INSERT INTO "AppSettings" ("updatedAt") VALUES (CURRENT_TIMESTAMP);

INSERT INTO "Group" ("id", "name", "description", "createdById", "createdAt", "updatedAt")
SELECT DISTINCT ON ("groupName") 'invite-group-' || "id", "groupName", '', "createdById", "createdAt", CURRENT_TIMESTAMP
FROM "InviteCode"
ORDER BY "groupName", "createdAt", "id";

INSERT INTO "GroupMembership" ("id", "groupId", "userId", "assignedById")
SELECT 'invite-member-' || u."id", g."id", u."id", COALESCE(u."approvedById", i."createdById")
FROM "User" u
JOIN "InviteCode" i ON i."id" = u."inviteCodeId"
JOIN "Group" g ON g."name" = i."groupName"
WHERE u."role" = 'MEMBER' AND u."status" = 'APPROVED';
