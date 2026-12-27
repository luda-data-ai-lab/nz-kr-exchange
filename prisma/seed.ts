if (process.env.NODE_ENV === "production") {
  throw new Error("Database seeding is disabled in production.");
}
