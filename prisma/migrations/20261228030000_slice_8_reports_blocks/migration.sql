CREATE TABLE "UserBlock" (
    "id" TEXT NOT NULL,
    "blockerId" TEXT NOT NULL,
    "blockedId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "UserBlock_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "UserBlock_not_self_check" CHECK ("blockerId" <> "blockedId")
);

CREATE TABLE "SafetyReport" (
    "id" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "targetType" TEXT NOT NULL,
    "targetId" TEXT NOT NULL,
    "reporterId" TEXT NOT NULL,
    "reportedUserId" TEXT NOT NULL,
    "groupId" TEXT NOT NULL,
    "reason" TEXT,
    "evidence" JSONB NOT NULL,
    "status" "SafetyFlagStatus" NOT NULL DEFAULT 'OPEN',
    "reviewedById" TEXT,
    "reviewedAt" TIMESTAMP(3),
    "reviewNote" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SafetyReport_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "SafetyReport_kind_check" CHECK ("kind" IN ('REPORT', 'BLOCK')),
    CONSTRAINT "SafetyReport_targetType_check"
        CHECK ("targetType" IN ('THREAD', 'MESSAGE', 'ENTRY', 'NOTE', 'MEMBER')),
    CONSTRAINT "SafetyReport_reason_check" CHECK (
        ("kind" = 'BLOCK' AND "reason" IS NULL) OR
        ("kind" = 'REPORT' AND "reason" IS NOT NULL AND
         "reason" IN ('BULLYING', 'INAPPROPRIATE', 'PERSONAL_INFO', 'EXTERNAL_CONTACT', 'OTHER'))
    ),
    CONSTRAINT "SafetyReport_reviewNote_check"
        CHECK ("reviewNote" IN ('POLICY_VIOLATION', 'FALSE_POSITIVE', 'NO_ACTION_NEEDED'))
);

CREATE UNIQUE INDEX "UserBlock_blockerId_blockedId_key" ON "UserBlock"("blockerId", "blockedId");
CREATE INDEX "UserBlock_blockedId_idx" ON "UserBlock"("blockedId");
CREATE INDEX "SafetyReport_status_createdAt_id_idx" ON "SafetyReport"("status", "createdAt", "id");
CREATE INDEX "SafetyReport_reporterId_targetId_idx" ON "SafetyReport"("reporterId", "targetId");

ALTER TABLE "UserBlock" ADD CONSTRAINT "UserBlock_blockerId_fkey"
    FOREIGN KEY ("blockerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "UserBlock" ADD CONSTRAINT "UserBlock_blockedId_fkey"
    FOREIGN KEY ("blockedId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE FUNCTION protect_safety_report_evidence() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    IF TG_OP = 'UPDATE' AND OLD."status" = 'OPEN' AND
       to_jsonb(OLD) - ARRAY['status', 'reviewedById', 'reviewedAt', 'reviewNote'] =
       to_jsonb(NEW) - ARRAY['status', 'reviewedById', 'reviewedAt', 'reviewNote'] THEN
        RETURN NEW;
    END IF;
    RAISE EXCEPTION 'SafetyReport evidence is immutable';
END;
$$;

CREATE TRIGGER safety_report_evidence_immutable
BEFORE UPDATE OR DELETE ON "SafetyReport"
FOR EACH ROW EXECUTE FUNCTION protect_safety_report_evidence();

CREATE TRIGGER safety_report_no_truncate
BEFORE TRUNCATE ON "SafetyReport"
FOR EACH STATEMENT EXECUTE FUNCTION protect_safety_report_evidence();
