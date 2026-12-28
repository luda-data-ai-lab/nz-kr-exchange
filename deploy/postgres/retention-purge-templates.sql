-- DBA/migration owner only. Do not schedule this file as-is. Review the policy,
-- preview eligible IDs (never payloads), exclude legal holds, and lock in the
-- approved IDs before executing each transaction in a maintenance window.
-- Empty approval tables intentionally purge nothing.
\set ON_ERROR_STOP on

BEGIN;
CREATE TEMP TABLE approved_flags (id text PRIMARY KEY) ON COMMIT DROP;
-- INSERT INTO approved_flags VALUES ('APPROVED_FLAG_ID');
WITH purged AS (
    DELETE FROM public."SafetyFlag" AS f USING approved_flags AS approved
    WHERE f.id = approved.id AND f.status IN ('REVIEWED', 'DISMISSED')
      AND f."reviewedAt" < (NOW() AT TIME ZONE 'UTC') - INTERVAL '180 days'
    RETURNING 1
)
INSERT INTO public."AuditLog" (id, "actorId", action, "targetUserId", reason, metadata)
SELECT gen_random_uuid()::text, session_user, 'SAFETY_RETENTION_PURGE', 'SafetyFlag',
       'Authorized retention purge', jsonb_build_object('rows', count(*))
FROM purged HAVING count(*) > 0;
COMMIT;

BEGIN;
SET LOCAL lock_timeout = '5s';
CREATE TEMP TABLE approved_reports (id text PRIMARY KEY) ON COMMIT DROP;
-- INSERT INTO approved_reports VALUES ('APPROVED_REPORT_ID');
-- ALTER TABLE holds an exclusive lock until COMMIT. On any error, ROLLBACK;
-- the trigger state and data changes roll back together. Never disable TRUNCATE protection.
ALTER TABLE public."SafetyReport" DISABLE TRIGGER safety_report_evidence_immutable;
WITH purged AS (
    UPDATE public."SafetyReport" AS r
    SET "evidenceAudio" = NULL, "evidenceAudioMime" = NULL,
        evidence = r.evidence #- '{content,voiceClip}'
    FROM approved_reports AS approved
    WHERE r.id = approved.id AND r.status IN ('REVIEWED', 'DISMISSED')
      AND r."reviewedAt" < (NOW() AT TIME ZONE 'UTC') - INTERVAL '365 days'
      AND r."evidenceAudio" IS NOT NULL
    RETURNING 1
)
INSERT INTO public."AuditLog" (id, "actorId", action, "targetUserId", reason, metadata)
SELECT gen_random_uuid()::text, session_user, 'SAFETY_RETENTION_PURGE', 'SafetyReport.evidenceAudio',
       'Authorized retention purge', jsonb_build_object('rows', count(*))
FROM purged HAVING count(*) > 0;
ALTER TABLE public."SafetyReport" ENABLE TRIGGER safety_report_evidence_immutable;
COMMIT;

-- If policy separately authorizes purging entire reports, use the same report
-- transaction with DELETE FROM public."SafetyReport" AS r USING approved_reports AS approved
-- in place of UPDATE/SET/FROM. Keep the ID, status, and reviewedAt predicates;
-- remove only the evidenceAudio IS NOT NULL predicate and audit as 'SafetyReport'.
