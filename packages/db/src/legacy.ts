import { env } from "@kompose/env";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { relations as dbRelations } from "./schema/relations";
import { databaseSsl } from "./ssl";

const client = postgres(env.DATABASE_URL, {
  prepare: false,
  ssl: databaseSsl,
});

export const db = drizzle({
  client,
  relations: dbRelations,
});
