import path from "node:path";
import { defineConfig } from "drizzle-kit";

// Local CLI runs use the web app's .env when DATABASE_URL isn't provided.
if (!process.env.DATABASE_URL) {
  process.loadEnvFile(path.resolve(import.meta.dirname, "../../apps/web/.env"));
}

export default defineConfig({
  dbCredentials: {
    // oxlint-disable-next-line typescript/no-non-null-assertion -- Ensure DB
    url: process.env.DATABASE_URL!,
  },
  dialect: "postgresql",
  out: "./src/migrations",
  schema: "./src/schema",
});
