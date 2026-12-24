import { expect, test } from "bun:test";
import type { Task } from "@kompose/api/routers/task/contract";
import { ORPCError } from "@orpc/client";
import type { FailedSave } from "./config";
import { saveAll } from "./save-all";

const tasks = ["Rent", "Milk", "Taxes"].map(
  (title) => ({ id: title, title }) as Task
);
const offline = new TypeError("fetch failed");
const gone = Object.assign(new ORPCError("NOT_FOUND", { message: "Gone." }), {
  defined: true,
});

/** Saves the three, each answered as `answers` says, and returns what's told. */
async function save(answers: Record<string, Error | undefined>) {
  const sent: string[] = [];
  const told: { error: Error; failed?: FailedSave }[] = [];
  await saveAll(
    (error, failed) => told.push({ error, failed }),
    "complete",
    tasks,
    ({ id }) => {
      sent.push(id);
      const error = answers[id];
      return error ? Promise.reject(error) : Promise.resolve();
    }
  );
  return { sent, told };
}

test("says once which of several failed, and sends only those again", async () => {
  const answers: Record<string, Error | undefined> = {
    Milk: offline,
    Rent: gone,
  };
  const { sent, told } = await save(answers);
  expect(told).toHaveLength(1);
  expect(told[0]?.failed?.title).toBe("Couldn't complete “Rent”, “Milk”");
  expect(told[0]?.error).toBe(offline);
  answers.Milk = undefined;
  await told[0]?.failed?.tryAgain();
  // Not Rent: the server would refuse it again.
  expect(sent).toEqual(["Rent", "Milk", "Taxes", "Milk"]);
  expect(told).toHaveLength(1);
});

test("sends a subtask again that was refused because its task's save was lost", async () => {
  const [trip, ride] = [
    { id: "trip", parentTaskId: null, title: "Trip" },
    { id: "ride", parentTaskId: "trip", title: "Ride" },
  ] as [Task, Task];
  const sent: string[] = [];
  let tryAgain: (() => void) | undefined;
  await saveAll(
    (_error, failed) => {
      tryAgain = failed?.tryAgain;
    },
    "move",
    [trip, ride],
    ({ id }) => {
      sent.push(id);
      return Promise.reject(id === "trip" ? offline : gone);
    }
  );
  await tryAgain?.();
  expect(sent).toEqual(["trip", "ride", "trip", "ride"]);
});

test("offers no second try when the server refused them all", async () => {
  const { told } = await save({ Rent: gone });
  expect(told[0]?.error.message).toBe("Couldn't complete “Rent”. Gone.");
  expect(told[0]?.failed).toBeUndefined();
});
