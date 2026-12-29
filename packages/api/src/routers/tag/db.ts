import { Database } from "@kompose/db";
import type { TagInsertRow, TagUpdate } from "@kompose/db/schema/tag";
import { tagTable } from "@kompose/db/schema/tag";
import { and, eq, sql } from "drizzle-orm";
import { Effect } from "effect";

export const dbSelectTags = Effect.fn("TagDB.selectTags")(function* (
  userId: string
) {
  const db = yield* Database;
  return yield* db
    .select()
    .from(tagTable)
    .where(eq(tagTable.userId, userId))
    // As the apps sort them. Postgres alone puts capitals before small letters.
    .orderBy(sql`${tagTable.name} collate "und-x-icu"`)
    .pipe(Effect.orDie);
});

export const dbSelectTagByName = Effect.fn("TagDB.selectTagByName")(function* (
  userId: string,
  name: string
) {
  const db = yield* Database;
  return yield* db
    .select()
    .from(tagTable)
    .where(and(eq(tagTable.userId, userId), eq(tagTable.name, name)))
    .pipe(Effect.orDie);
});

export const dbSelectTagById = Effect.fn("TagDB.selectTagById")(function* (
  userId: string,
  tagId: string
) {
  const db = yield* Database;
  return yield* db
    .select()
    .from(tagTable)
    .where(and(eq(tagTable.userId, userId), eq(tagTable.id, tagId)))
    .pipe(Effect.orDie);
});

export const dbInsertTag = Effect.fn("TagDB.insertTag")(function* (
  values: TagInsertRow[]
) {
  const db = yield* Database;
  return yield* db
    .insert(tagTable)
    .values(values)
    .returning()
    .pipe(Effect.orDie);
});

export const dbUpdateTag = Effect.fn("TagDB.updateTag")(function* (
  userId: string,
  tagId: string,
  values: TagUpdate
) {
  const db = yield* Database;
  return yield* db
    .update(tagTable)
    .set(values)
    .where(and(eq(tagTable.id, tagId), eq(tagTable.userId, userId)))
    .returning()
    .pipe(Effect.orDie);
});

export const dbDeleteTag = Effect.fn("TagDB.deleteTag")(function* (
  userId: string,
  tagId: string
) {
  const db = yield* Database;
  return yield* db
    .delete(tagTable)
    .where(and(eq(tagTable.id, tagId), eq(tagTable.userId, userId)))
    .returning({ id: tagTable.id })
    .pipe(Effect.orDie);
});
