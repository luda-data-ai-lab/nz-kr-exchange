import "dotenv/config";
import { createAuthDatabase } from "../src/lib/auth/database";
import { demoData } from "../src/lib/auth/demo";
import { validateDevelopmentSeed } from "./seed-guard";

validateDevelopmentSeed(process.env);

async function seed() {
  const db = createAuthDatabase();
  try {
    const { inviteCode, users, group, memberships, settings, learning, exchange } = await demoData();
    await db.$transaction(async (tx) => {
      await tx.inviteCode.upsert({ where: { id: inviteCode.id }, create: inviteCode, update: {} });
      for (const user of users) {
        await tx.user.upsert({ where: { id: user.id }, create: user, update: {} });
      }
      const seededGroup = await tx.group.upsert({ where: { name: group.name }, create: group, update: {} });
      await tx.groupMembership.createMany({
        data: memberships.map((membership) => ({ ...membership, groupId: seededGroup.id })),
        skipDuplicates: true,
      });
      await tx.appSettings.upsert({ where: { id: settings.id }, create: settings, update: {} });
      await tx.topicCard.createMany({ data: learning.topics, skipDuplicates: true });
      await tx.phraseCard.createMany({ data: learning.phrases, skipDuplicates: true });
      await tx.quizQuestion.createMany({ data: learning.quizzes, skipDuplicates: true });
      await tx.messageThread.createMany({
        data: exchange.threads.map((row) => ({ ...row, groupId: seededGroup.id })), skipDuplicates: true,
      });
      await tx.message.createMany({ data: exchange.messages, skipDuplicates: true });
      await tx.diaryEntry.createMany({
        data: exchange.entries.map((row) => ({ ...row, groupId: seededGroup.id })), skipDuplicates: true,
      });
      await tx.diaryNote.createMany({ data: exchange.notes, skipDuplicates: true });
    });
  } finally {
    await db.$disconnect();
  }
}

seed().catch(() => {
  console.error("Development seed failed.");
  process.exitCode = 1;
});
