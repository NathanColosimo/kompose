import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as Bun from "bun";

/** One answer per numbered item. */
export function itemsSchema(properties: Record<string, object>) {
  const fields = { item: { type: "integer" }, ...properties };
  return {
    type: "object",
    additionalProperties: false,
    required: ["items"],
    properties: {
      items: {
        type: "array",
        items: {
          type: "object",
          properties: fields,
          required: Object.keys(fields),
          additionalProperties: false,
        },
      },
    },
  };
}

export async function codexJson<T>({
  effort,
  prompt,
  schema,
}: {
  effort: "high" | "xhigh";
  prompt: string;
  schema: object;
}): Promise<T> {
  const dir = await mkdtemp(join(tmpdir(), "codex-"));
  try {
    const output = join(dir, "out.json");
    const stderr = Bun.file(join(dir, "stderr"));
    const schemaFile = join(dir, "schema.json");
    await Bun.write(schemaFile, JSON.stringify(schema));
    const { ELECTRON_RUN_AS_NODE: _, ...env } = process.env;
    const child = Bun.spawn(
      [
        "codex",
        "exec",
        "--ignore-user-config",
        "--ephemeral",
        "--skip-git-repo-check",
        "-m",
        "gpt-6.2-sol",
        "-c",
        `model_reasoning_effort="${effort}"`,
        "-s",
        "read-only",
        "--output-schema",
        schemaFile,
        "-o",
        output,
        "-",
      ],
      {
        cwd: dir,
        env,
        stdin: new Blob([prompt]),
        stdout: "ignore",
        stderr,
        timeout: 30 * 60_000,
        killSignal: "SIGKILL",
      }
    );
    if ((await child.exited) !== 0) {
      const tail = await stderr.slice(Math.max(0, stderr.size - 4000)).text();
      throw new Error(`Codex failed: ${tail}`);
    }
    return await Bun.file(output).json();
  } finally {
    await rm(dir, { force: true, recursive: true });
  }
}

/** Retry failed batches twice and let the rest finish for the next resume. */
export async function pool(
  name: string,
  tasks: (() => Promise<void>)[],
  limit: number
) {
  if (!Number.isSafeInteger(limit) || limit < 1) {
    throw new Error("Concurrency must be a positive integer");
  }
  const pending = tasks.entries();
  let failed = 0;
  async function worker() {
    for (const [index, task] of pending) {
      for (let attempt = 1; attempt <= 3; attempt += 1) {
        try {
          await task();
          break;
        } catch (error) {
          if (attempt === 3) {
            failed += 1;
            console.error(`${name} batch ${index} failed`, error);
          }
        }
      }
    }
  }
  await Promise.all(
    Array.from({ length: Math.min(tasks.length, limit) }, worker)
  );
  if (failed) {
    throw new Error(
      `${failed} batches failed. Rerun with the same arguments to resume.`
    );
  }
}
