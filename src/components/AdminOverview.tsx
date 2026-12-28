"use client";

import type { AdminOverview as Overview, SafeUser } from "../lib/auth/public";
import { useLocale } from "./LocaleProvider";

export function AdminOverview({ initial, admin }: { initial: Overview; admin: SafeUser }) {
  const { locale, messages: { auth: t, admin: a, profile: p, safety: s, learning: l, reports: r } } = useLocale();
  const auditNames: Record<string, string> = {
    APPROVE: t.approve, REJECT: t.reject, SUSPEND: t.suspend, TEMP_PASSWORD: t.tempPassword,
    REVOKE_SESSIONS: t.revokeSessions, MFA_VERIFIED: t.mfa, PASSWORD_CHANGED: t.changePassword,
    INVITE_CREATED: a.inviteCreated, INVITE_REVOKED: a.inviteRevoked, SETTINGS_UPDATED: a.settingsUpdated,
    GROUP_CREATED: a.groupCreated, GROUP_MEMBER_ADDED: a.groupMemberAdded, GROUP_MEMBER_REMOVED: a.groupMemberRemoved,
    PROFILE_UPDATED: p.auditUpdated,
    SAFETY_FLAG_REVIEWED: s.auditReviewed,
    REPORT_SUBMITTED: r.auditSubmitted, USER_BLOCKED: r.auditBlocked, USER_UNBLOCKED: r.auditUnblocked,
    SAFETY_REPORTS_VIEWED: r.auditViewed, SAFETY_REPORT_REVIEWED: r.auditReviewed,
    TOPIC_CARD_SAVED: l.auditTopic, PHRASE_CARD_SAVED: l.auditPhrase, QUIZ_QUESTION_SAVED: l.auditQuiz,
  };
  const date = new Intl.DateTimeFormat(locale, {
    year: "numeric", month: "short", day: "numeric", hour: "numeric", minute: "2-digit",
    timeZone: "UTC", timeZoneName: "short",
  });
  const names = new Map([admin, ...initial.members].map(({ id, nickname }) => [id, nickname]));
  return (
    <>
      <h1 className="text-3xl font-bold text-teal-950">{a.overview}</h1>
      <p className="mt-3">{a.memberCount}: {initial.members.length}</p>
      <p className="mt-2">{s.openCount}: {initial.safety.openCount} · {s.escalatedCount}: {initial.safety.escalatedCount}</p>
      <p className="mt-2">{r.openCount}: {initial.openReports}</p>
      <h2 className="mb-4 mt-8 text-xl font-bold">{t.audit}</h2>
      {!initial.audit.length && <p>{t.noAudit}</p>}
      <ul className="space-y-2 text-sm">
        {initial.audit.map((record) => (
          <li key={record.id} className="rounded-lg border border-slate-200 bg-white p-3 [overflow-wrap:anywhere]">
            <time dateTime={record.createdAt}>{date.format(new Date(record.createdAt))}</time>
            {" · "}{auditNames[record.action] ?? record.action}
            {" · "}{names.get(record.actorId) ?? record.actorId}
            {record.actorId !== record.targetUserId && <> → {names.get(record.targetUserId) ?? record.targetUserId}</>}
            {record.resource && <> · {record.resource}</>}
          </li>
        ))}
      </ul>
    </>
  );
}
