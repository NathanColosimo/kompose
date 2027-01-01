import { describe, expect, test } from "bun:test";
import { taskTable } from "@kompose/db/schema/task";
import { eq } from "drizzle-orm";
import { Temporal } from "temporal-polyfill";
import type { TaskChanges } from "./contract";
import { newUser } from "./user-fixture.test";

async function update(
  api: Awaited<ReturnType<typeof newUser>>,
  id: string,
  task: TaskChanges
) {
  const [updated] = await api.update({ id, scope: "this", task });
  return updated ?? expect.unreachable();
}

// Run with a migrated scratch DATABASE_URL.
describe.skipIf(!process.env.DATABASE_URL)("task router", () => {
  test("stamps the update time", async () => {
    const api = await newUser();
    const before = await api.create({ title: "Buy milk" });
    const done = await update(api, before.id, { status: "done" });
    expect(done.updatedAt.equals(before.updatedAt)).toBe(false);
  });

  test("a save names the app that sent it, so that app can skip its update", async () => {
    const api = await newUser();
    await api.create({ title: "Buy milk" });
    expect(JSON.parse(api.publish.mock.calls[0]?.[1] ?? "")).toEqual({
      clientId: "phone",
      payload: {},
      type: "tasks",
    });
  });

  test("completedAt follows status changes and nothing else", async () => {
    const api = await newUser();
    const task = await api.create({ title: "File taxes" });
    expect(task.completedAt).toBeNull();

    const done = await update(api, task.id, { status: "done" });
    const { completedAt } = done;
    if (!completedAt) {
      throw new Error("Marking done should record when");
    }

    // Edits that keep the status, even ones resending it, don't move it.
    const renamed = await update(api, task.id, {
      status: "done",
      title: "File the taxes",
    });
    expect(renamed.completedAt?.equals(completedAt)).toBe(true);

    const reopened = await update(api, task.id, { status: "todo" });
    expect(reopened.completedAt).toBeNull();
  });

  test("a task created done is stamped", async () => {
    const api = await newUser();
    const done = await api.create({ status: "done", title: "Already done" });
    expect(done.completedAt).not.toBeNull();
  });

  test("each link keeps its first position and last metadata across edits", async () => {
    const api = await newUser();
    const first = {
      fetchedAt: "2026-12-07T05:00:00Z",
      provider: "unknown",
      url: "https://example.com/first",
    } as const;
    const second = { ...first, url: "https://example.com/second" };
    const titled = { ...first, title: "First" };
    const task = await api.create({
      links: [first, second, titled],
      title: "Read",
    });
    expect(task.links).toEqual([titled, second]);
    const renamed = await update(api, task.id, { title: "Read later" });
    expect(renamed.links).toEqual([titled, second]);
    const edited = await update(api, task.id, {
      links: [titled, second, first],
    });
    expect(edited.links).toEqual([first, second]);
  });

  test("completedAtMin and completedAtMax bound completion inclusively, at any offset", async () => {
    const { create, db, search } = await newUser();
    const at = async (title: string, completedAt: string) => {
      const task = await create({ title });
      // Only the server sets completedAt, so seed the exact boundary here.
      await db
        .update(taskTable)
        .set({
          completedAt: Temporal.Instant.from(completedAt),
          status: "done",
        })
        .where(eq(taskTable.id, task.id));
    };
    // 23:59 on Dec 6 and 00:00 on Dec 7 in New York.
    await at("filter: Dec 6", "2026-12-07T04:59:00Z");
    await at("filter: Dec 7", "2026-12-07T05:00:00Z");
    await at("filter: Dec 8", "2026-12-08T17:00:00Z");
    const titles = async (params: Parameters<typeof search>[0]) =>
      (await search({ ...params, query: "filter:" }))
        .map((task) => task.title)
        .sort();

    expect(
      await titles({
        completedAtMax: "2026-12-07T00:00:00-05:00",
        completedAtMin: "2026-12-07T00:00:00-05:00",
      })
    ).toEqual(["filter: Dec 7"]);
    expect(await titles({ completedAtMin: "2026-12-07T05:00:00Z" })).toEqual([
      "filter: Dec 7",
      "filter: Dec 8",
    ]);
  });
});
