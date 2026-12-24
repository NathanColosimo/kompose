import { env } from "@kompose/env";

/**
 * TLS options for both Postgres clients. With `DATABASE_CA_CERT` set, they
 * encrypt the connection and check the server's certificate against that CA.
 * Unset, `DATABASE_URL` decides, which for the local database means no TLS.
 *
 * `sslmode=require` in the URL doesn't work for Supabase, which signs with its
 * own CA: postgres.js skips the check, and `@effect/sql-pg` always checks, so
 * it refuses to connect.
 */
export const databaseSsl =
  env.DATABASE_CA_CERT === undefined ? undefined : { ca: env.DATABASE_CA_CERT };
