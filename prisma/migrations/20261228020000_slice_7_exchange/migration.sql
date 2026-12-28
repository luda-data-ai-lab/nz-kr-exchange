CREATE TABLE "MessageThread" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "groupId" TEXT NOT NULL REFERENCES "Group"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    "authorId" TEXT NOT NULL REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    "title" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL
);

CREATE TABLE "Message" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "threadId" TEXT NOT NULL REFERENCES "MessageThread"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    "authorId" TEXT NOT NULL REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    "body" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE "DiaryEntry" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "groupId" TEXT NOT NULL REFERENCES "Group"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    "authorId" TEXT NOT NULL REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    "language" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "DiaryEntry_language_check" CHECK ("language" IN ('ko', 'en'))
);

CREATE TABLE "DiaryNote" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "entryId" TEXT NOT NULL REFERENCES "DiaryEntry"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    "authorId" TEXT NOT NULL REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    "kind" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "originalExcerpt" TEXT,
    "suggestedText" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "DiaryNote_kind_check" CHECK ("kind" IN ('ENCOURAGEMENT', 'CORRECTION'))
);

CREATE INDEX "MessageThread_groupId_updatedAt_id_idx" ON "MessageThread"("groupId", "updatedAt", "id");
CREATE INDEX "Message_threadId_createdAt_id_idx" ON "Message"("threadId", "createdAt", "id");
CREATE INDEX "DiaryEntry_groupId_createdAt_id_idx" ON "DiaryEntry"("groupId", "createdAt", "id");
CREATE INDEX "DiaryNote_entryId_createdAt_id_idx" ON "DiaryNote"("entryId", "createdAt", "id");
