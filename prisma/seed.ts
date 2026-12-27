import "dotenv/config";
import { createAuthDatabase } from "../src/lib/auth/database";
import { demoData } from "../src/lib/auth/demo";

if (process.env.NODE_ENV === "production") {
  throw new Error("Database seeding is disabled in production.");
}

async function seed() {
  const db = createAuthDatabase();
  try {
    const { inviteCode, users } = await demoData();
    await db.$transaction(async (tx) => {
      await tx.inviteCode.upsert({ where: { id: inviteCode.id }, create: inviteCode, update: {} });
      for (const user of users) {
        await tx.user.upsert({ where: { id: user.id }, create: user, update: {} });
      }
    });
  } finally {
    await db.$disconnect();
  }
}

seed().catch(() => {
  console.error("Development seed failed.");
  process.exitCode = 1;
});
