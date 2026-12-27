export function validateDevelopmentSeed(env: { NODE_ENV?: string; ALLOW_DEV_SEED?: string; DATABASE_URL?: string }) {
  if (env.NODE_ENV === "production") throw new Error("Database seeding is disabled in production.");
  if ((env.NODE_ENV !== "development" && env.NODE_ENV !== "test") || env.ALLOW_DEV_SEED !== "true") {
    throw new Error("Database seeding requires NODE_ENV=development or test and ALLOW_DEV_SEED=true.");
  }
  let database: URL | undefined;
  try {
    database = new URL(env.DATABASE_URL ?? "");
  } catch {
    throw new Error("Database seeding requires a local PostgreSQL DATABASE_URL.");
  }
  if (!["postgresql:", "postgres:"].includes(database.protocol) ||
      !["localhost", "127.0.0.1", "[::1]"].includes(database.hostname) ||
      [...database.searchParams.keys()].some((key) => key !== "schema")) {
    throw new Error("Database seeding requires a local PostgreSQL DATABASE_URL with only an optional schema parameter.");
  }
}
