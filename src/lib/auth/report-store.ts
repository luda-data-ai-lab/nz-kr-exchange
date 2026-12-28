import { randomUUID } from "node:crypto";
import type { Prisma, SafetyReport, User, UserBlock } from "@prisma/client";
import type { ExchangePaging } from "../exchange";
import type { ReportEntry, ReportEvidence, ReportFilter } from "../reports";
import type { SafetyReviewReason, SafetyReviewStatus } from "../safety-filter";

type BlockRow = UserBlock & { blocked: Pick<User, "nickname" | "avatarPreset"> };
type ReportRow = ReportSummary & { member: ReportEntry["member"] };
type EvidenceAudio = Pick<SafetyReport, "evidenceAudio" | "evidenceAudioMime">;
type ReportSummary = Omit<SafetyReport, keyof EvidenceAudio>;
export type NewReport = Pick<SafetyReport, "kind" | "targetType" | "targetId" | "reporterId" | "reportedUserId" |
  "groupId" | "reason" | "createdAt"> & { evidence: ReportEvidence } & EvidenceAudio;
type ReportKey = Pick<SafetyReport, "kind" | "targetType" | "targetId" | "reporterId" | "reason"> &
  { content: Pick<ReportEvidence["content"], "type" | "id"> };
type ReportReview = { id: string; adminId: string; status: SafetyReviewStatus; reason: SafetyReviewReason | null; now: Date };

export type ReportData = { blocks: UserBlock[]; reports: SafetyReport[] };

export interface ReportStore {
  hiddenUserIds(userId: string): Promise<string[]>;
  blocks(blockerId: string, paging: ExchangePaging): Promise<BlockRow[]>;
  findBlock(blockerId: string, blockedId: string): Promise<UserBlock | null>;
  addBlock(data: Omit<UserBlock, "id">): Promise<UserBlock>;
  removeBlock(id: string, blockerId: string): Promise<UserBlock | null>;
  findOpenReport(key: ReportKey): Promise<{ id: string } | null>;
  addReport(data: NewReport): Promise<{ id: string }>;
  voiceEvidence(id: string): Promise<(EvidenceAudio & { reportedUserId: string }) | null>;
  list(filter: ReportFilter, offset: number, limit: number): Promise<ReportRow[]>;
  count(filter: ReportFilter): Promise<number>;
  review(data: ReportReview): Promise<Pick<SafetyReport, "id" | "reportedUserId"> | null>;
}

const statuses = { open: "OPEN", reviewed: "REVIEWED", dismissed: "DISMISSED", all: undefined } as const;
const hiddenFrom = (userId: string, rows: Pick<UserBlock, "blockerId" | "blockedId">[]) =>
  [...new Set(rows.map((row) => row.blockerId === userId ? row.blockedId : row.blockerId))];

function withMembers(rows: ReportSummary[], users: Pick<User, "id" | "role" | "status">[]): ReportRow[] {
  return rows.map((row) => {
    const user = users.find(({ id }) => id === row.reportedUserId);
    return { ...row, member: user ? { id: user.id, role: user.role, status: user.status } : null };
  });
}

export function prismaReports(db: Prisma.TransactionClient): ReportStore {
  return {
    async hiddenUserIds(userId) {
      return hiddenFrom(userId, await db.userBlock.findMany({
        where: { OR: [{ blockerId: userId }, { blockedId: userId }] }, select: { blockerId: true, blockedId: true },
      }));
    },
    blocks: (blockerId, { offset, limit }) => db.userBlock.findMany({
      where: { blockerId }, include: { blocked: { select: { nickname: true, avatarPreset: true } } },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }], skip: offset, take: limit + 1,
    }),
    findBlock: (blockerId, blockedId) => db.userBlock.findUnique({
      where: { blockerId_blockedId: { blockerId, blockedId } },
    }),
    addBlock: (data) => db.userBlock.create({ data }),
    async removeBlock(id, blockerId) {
      const block = await db.userBlock.findFirst({ where: { id, blockerId } });
      if (block) await db.userBlock.delete({ where: { id } });
      return block;
    },
    findOpenReport: ({ content, ...key }) => db.safetyReport.findFirst({
      where: { ...key, status: "OPEN", AND: [
        { evidence: { path: ["content", "type"], equals: content.type } },
        { evidence: { path: ["content", "id"], equals: content.id } },
      ] }, select: { id: true },
    }),
    addReport: (data) => db.safetyReport.create({ data, select: { id: true } }),
    voiceEvidence: (id) => db.safetyReport.findUnique({ where: { id },
      select: { reportedUserId: true, evidenceAudio: true, evidenceAudioMime: true } }),
    async list(filter, offset, limit) {
      const rows = await db.safetyReport.findMany({
        where: { status: statuses[filter] }, orderBy: [{ status: "asc" }, { createdAt: "desc" }, { id: "desc" }],
        skip: offset, take: limit, omit: { evidenceAudio: true, evidenceAudioMime: true },
      });
      return withMembers(rows, await db.user.findMany({
        where: { id: { in: rows.map((row) => row.reportedUserId) } }, select: { id: true, role: true, status: true },
      }));
    },
    count: (filter) => db.safetyReport.count({ where: { status: statuses[filter] } }),
    async review({ id, adminId, status, reason, now }) {
      const changed = await db.safetyReport.updateMany({
        where: { id, status: "OPEN" }, data: { status, reviewedById: adminId, reviewedAt: now, reviewNote: reason },
      });
      return changed.count ? db.safetyReport.findUnique({ where: { id }, select: { id: true, reportedUserId: true } }) : null;
    },
  };
}

export function mockReports(state: { safety: ReportData; users: User[] }): ReportStore {
  const data = state.safety;
  const newest = (a: { id: string; createdAt: Date }, b: { id: string; createdAt: Date }) =>
    b.createdAt.getTime() - a.createdAt.getTime() || (a.id === b.id ? 0 : a.id < b.id ? 1 : -1);
  const order = ["OPEN", "REVIEWED", "DISMISSED"];
  const matching = (filter: ReportFilter) =>
    data.reports.filter((row) => statuses[filter] === undefined || row.status === statuses[filter]);
  return {
    async hiddenUserIds(userId) {
      return hiddenFrom(userId, data.blocks.filter((row) => row.blockerId === userId || row.blockedId === userId));
    },
    async blocks(blockerId, { offset, limit }) {
      return data.blocks.filter((row) => row.blockerId === blockerId).sort(newest)
        .slice(offset, offset + limit + 1).map((row) => {
          const { nickname, avatarPreset } = state.users.find(({ id }) => id === row.blockedId)!;
          return { ...row, blocked: { nickname, avatarPreset } };
        });
    },
    async findBlock(blockerId, blockedId) {
      return data.blocks.find((row) => row.blockerId === blockerId && row.blockedId === blockedId) ?? null;
    },
    async addBlock(block) {
      const row = { ...block, id: randomUUID() };
      data.blocks.push(row);
      return row;
    },
    async removeBlock(id, blockerId) {
      const index = data.blocks.findIndex((row) => row.id === id && row.blockerId === blockerId);
      return index === -1 ? null : data.blocks.splice(index, 1)[0];
    },
    async findOpenReport({ content, ...key }) {
      return data.reports.find((row) => {
        const saved = (row.evidence as unknown as ReportEvidence).content;
        return row.status === "OPEN" && saved.type === content.type && saved.id === content.id &&
          (Object.keys(key) as (keyof typeof key)[]).every((field) => row[field] === key[field]);
      }) ?? null;
    },
    async addReport(report) {
      const row: SafetyReport = { ...report, id: randomUUID(), evidence: report.evidence as unknown as Prisma.JsonValue,
        evidenceAudio: report.evidenceAudio?.slice() ?? null, status: "OPEN", reviewedById: null, reviewedAt: null, reviewNote: null };
      data.reports.push(row);
      return row;
    },
    async voiceEvidence(id) {
      const row = data.reports.find((report) => report.id === id);
      return row ? { reportedUserId: row.reportedUserId, evidenceAudio: row.evidenceAudio?.slice() ?? null,
        evidenceAudioMime: row.evidenceAudioMime } : null;
    },
    async list(filter, offset, limit) {
      const rows = matching(filter).sort((a, b) => order.indexOf(a.status) - order.indexOf(b.status) || newest(a, b));
      return withMembers(rows.slice(offset, offset + limit), state.users);
    },
    async count(filter) { return matching(filter).length; },
    async review({ id, adminId, status, reason, now }) {
      const row = data.reports.find((report) => report.id === id && report.status === "OPEN");
      return row ? Object.assign(row, { status, reviewedById: adminId, reviewedAt: now, reviewNote: reason }) : null;
    },
  };
}
