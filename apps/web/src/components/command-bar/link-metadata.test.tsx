import { expect, test } from "bun:test";
import type { LinkMeta } from "@kompose/api/routers/task/contract";
import type { StateConfig } from "@kompose/state/config";
import { stateConfigAtom } from "@kompose/state/config";
import { useLinkMetadata } from "@kompose/state/hooks/use-link-metadata";
import { parsedTask } from "@kompose/task-parser/parser";
import { parseMarkup } from "@kompose/task-parser/spans";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createStore, Provider } from "jotai";
import { renderToString } from "react-dom/server";
import { Temporal } from "temporal-polyfill";
import { buildTaskDataFromParsed } from "./command-bar-create-task";

test("the first pasted link fills the task even when both links resolve to one post", () => {
  const shared = "https://substack.com/redirect?post_id=123";
  const post = "https://example.substack.com/p/notes";
  const first: LinkMeta = {
    durationSeconds: 601,
    fetchedAt: "2026-11-10T00:00:00Z",
    provider: "substack",
    title: "Notes",
    url: post,
    wordCount: 2400,
  };
  const updated = { ...first, durationSeconds: 1200, title: "Updated notes" };
  const { text, spans } = parseMarkup(`[L:${shared}] [L:${post}]`);
  const now = Temporal.Now.zonedDateTimeISO();
  const parsed = parsedTask(text, now, spans, [], []);
  const task = buildTaskDataFromParsed(parsed, {
    [shared]: first,
    [post]: updated,
  });

  expect(task).toMatchObject({ durationMinutes: 11, title: "Notes" });
  expect(task.links).toEqual([updated]);
});

test("a link preview fills the title and duration only for the submitted URL", () => {
  const video = "https://youtu.be/abcdefghijk";
  const preview: LinkMeta = {
    durationSeconds: 600,
    fetchedAt: "2026-11-10T00:00:00Z",
    provider: "youtube",
    title: "First video",
    url: "https://www.youtube.com/watch?v=abcdefghijk",
  };
  function submit(url: string) {
    const { text, spans } = parseMarkup(`[L:${url}]`);
    const now = Temporal.Now.zonedDateTimeISO();
    const parsed = parsedTask(text, now, spans, [], []);
    return buildTaskDataFromParsed(parsed, { [video]: preview });
  }

  expect(submit("https://example.org/read")).toMatchObject({
    durationMinutes: 30,
    links: [{ provider: "unknown", url: "https://example.org/read" }],
    title: "example.org",
  });
  expect(submit(video)).toMatchObject({
    durationMinutes: 10,
    links: [preview],
    title: "First video",
  });
});

function Previews({
  urls,
  onChange,
}: {
  urls: string[];
  onChange: (value: ReturnType<typeof useLinkMetadata>) => void;
}) {
  onChange(useLinkMetadata(urls));
  return null;
}

// Render the real hook to register its queries without a browser or DOM shim.
test("two link previews settle independently when the second finishes first", async () => {
  const first = Promise.withResolvers<LinkMeta>();
  const second = Promise.withResolvers<LinkMeta>();
  const urls: [string, string] = [
    "https://youtu.be/first",
    "https://youtu.be/second",
  ];
  const meta: LinkMeta = {
    durationSeconds: 600,
    fetchedAt: "2026-11-10T00:00:00Z",
    provider: "youtube",
    title: "First video",
    url: urls[0],
  };
  const store = createStore();
  // Only the remote metadata service is needed by this hook.
  const orpc = {
    tasks: {
      parseLink: ({ url }: { url: string }) =>
        url === urls[0] ? first.promise : second.promise,
    },
  } as StateConfig["orpc"];
  store.set(stateConfigAtom, {
    orpc,
  });
  const client = new QueryClient();
  let previews: ReturnType<typeof useLinkMetadata> = [];
  const render = () =>
    renderToString(
      <Provider store={store}>
        <QueryClientProvider client={client}>
          <Previews
            onChange={(value) => {
              previews = value;
            }}
            urls={urls}
          />
        </QueryClientProvider>
      </Provider>
    );
  try {
    render();
    const queries = client.getQueryCache().getAll();
    expect(queries).toHaveLength(2);
    const requests = queries.map((query) => query.fetch());
    second.resolve({ ...meta, title: "Second video", url: urls[1] });
    await requests[1];
    render();
    expect(previews.map((preview) => preview.isPending)).toEqual([true, false]);
    first.resolve(meta);
    await requests[0];
    render();
    expect(previews.map((preview) => preview.data?.title)).toEqual([
      "First video",
      "Second video",
    ]);
    expect(previews.some((preview) => preview.isPending)).toBe(false);
  } finally {
    client.clear();
  }
});
