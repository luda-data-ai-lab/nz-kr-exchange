CREATE TYPE "SafetyFlagStatus" AS ENUM ('OPEN', 'REVIEWED', 'DISMISSED');

CREATE TABLE "SafetyFlag" (
    "id" TEXT NOT NULL,
    "userId" TEXT,
    "context" TEXT NOT NULL,
    "categories" TEXT[] NOT NULL,
    "contentLength" INTEGER NOT NULL,
    "attemptCount" INTEGER NOT NULL,
    "escalated" BOOLEAN NOT NULL,
    "status" "SafetyFlagStatus" NOT NULL DEFAULT 'OPEN',
    "reviewedById" TEXT,
    "reviewedAt" TIMESTAMP(3),
    "reviewNote" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "SafetyFlag_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "SafetyFlag_context_check" CHECK ("context" IN ('signup_nickname', 'safety_check', 'message', 'diary', 'comment', 'quiz')),
    CONSTRAINT "SafetyFlag_contentLength_check" CHECK ("contentLength" >= 0),
    CONSTRAINT "SafetyFlag_attemptCount_check" CHECK ("attemptCount" >= 1),
    CONSTRAINT "SafetyFlag_categories_check" CHECK (
        cardinality("categories") > 0 AND "categories" <@ ARRAY['url', 'phone', 'email', 'messenger_id', 'blocked_keyword']::TEXT[]
    ),
    CONSTRAINT "SafetyFlag_reviewNote_check" CHECK ("reviewNote" IN ('POLICY_VIOLATION', 'FALSE_POSITIVE', 'NO_ACTION_NEEDED'))
);

CREATE INDEX "SafetyFlag_userId_createdAt_idx" ON "SafetyFlag"("userId", "createdAt");
CREATE INDEX "SafetyFlag_status_createdAt_idx" ON "SafetyFlag"("status", "createdAt");
CREATE INDEX "SafetyFlag_createdAt_idx" ON "SafetyFlag"("createdAt");

ALTER TABLE "SafetyFlag" ADD CONSTRAINT "SafetyFlag_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
