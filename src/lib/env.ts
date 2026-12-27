type AppEnvironment = {
  NODE_ENV?: string;
  MOCK_MODE?: string;
  SESSION_SECRET?: string;
};

const sessionSecretPlaceholder = "REPLACE_WITH_32_CHAR_RANDOM_SECRET";

export function getMode(env: AppEnvironment = process.env): "mock" | "live" {
  if (env.MOCK_MODE === undefined || env.MOCK_MODE === "") {
    return env.NODE_ENV === "production" ? "live" : "mock";
  }

  if (env.MOCK_MODE === "true") return "mock";
  if (env.MOCK_MODE === "false") return "live";
  throw new Error("MOCK_MODE must be true or false.");
}

export function validateProductionEnvironment(env: AppEnvironment): void {
  if (env.NODE_ENV !== "production") {
    throw new Error("Production server requires NODE_ENV=production.");
  }

  if (getMode(env) === "mock") {
    throw new Error("MOCK_MODE must not be enabled in production.");
  }

  const secret = env.SESSION_SECRET?.trim();
  if (!secret || secret === sessionSecretPlaceholder) {
    throw new Error("Set a non-placeholder SESSION_SECRET before starting production.");
  }
}
