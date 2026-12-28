-- Dedicated app database only. Run with psql as the migration owner after
-- migrations; a DBA must first create the fresh, membership-free role:
-- CREATE ROLE nzkr_app LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
-- Set its password interactively with \password nzkr_app, not in SQL or shell history.
\set ON_ERROR_STOP on
BEGIN;

REVOKE CREATE ON SCHEMA public FROM PUBLIC, nzkr_app;
GRANT USAGE ON SCHEMA public TO nzkr_app;
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM PUBLIC, nzkr_app;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM PUBLIC, nzkr_app;

GRANT SELECT, INSERT ON TABLE public."AuditLog" TO nzkr_app;
GRANT SELECT, INSERT, UPDATE ON TABLE public."SafetyReport" TO nzkr_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE
    public."AppSettings", public."AuthRateLimit", public."DiaryEntry",
    public."DiaryNote", public."Group", public."GroupMembership", public."InviteCode",
    public."Message", public."MessageThread", public."Profile", public."QuizQuestion",
    public."SafetyFlag", public."Session", public."TopicCard", public."PhraseCard",
    public."User", public."UserBlock", public."VoiceClip"
TO nzkr_app;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO nzkr_app;

COMMIT;
