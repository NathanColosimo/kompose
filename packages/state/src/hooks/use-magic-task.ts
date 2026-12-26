"use client";

import type { ParsedTask, TagOption } from "@kompose/task-parser/parser";
import {
  keepPreviousData,
  queryOptions,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { Temporal } from "temporal-polyfill";

/** Live parser state; previous results remain visible while newer text is parsed. */
export interface MagicParse {
  /**
   * "off": no text, the model is unavailable, or parsing failed.
   * "reading": running; `task` is the result for earlier text, if any.
   */
  status: "off" | "reading" | "done";
  task: ParsedTask | null;
}

/** A loaded model: the web's worker client, or the phone's own parser. */
export interface MagicParser {
  parse: (input: {
    now: Temporal.ZonedDateTime;
    tags: TagOption[];
    text: string;
  }) => ParsedTask | Promise<ParsedTask>;
}

const PARSER_QUERY_SCOPE = "task-parser";

export function taskParserQuery(loadParser: () => Promise<MagicParser>) {
  return queryOptions({
    gcTime: Number.POSITIVE_INFINITY,
    queryFn: loadParser,
    queryKey: [PARSER_QUERY_SCOPE, "model"],
    retry: 1,
    staleTime: Number.POSITIVE_INFINITY,
  });
}

type ParserQuery = ReturnType<typeof taskParserQuery>;

function parseQuery(parserQuery: ParserQuery, text: string, tags: TagOption[]) {
  // Relative phrases ("tomorrow", "in 2 hours") depend on the current time.
  const minute = Math.floor(Date.now() / 60_000);
  return queryOptions({
    gcTime: 60_000,
    queryFn: async ({ client }) => {
      const parser = await client.fetchQuery(parserQuery);
      return parser.parse({ now: Temporal.Now.zonedDateTimeISO(), tags, text });
    },
    queryKey: [PARSER_QUERY_SCOPE, "parse", minute, tags, text],
    // The model runs here, so it parses offline too; paused, a Save that
    // waits for the reading would wait for the network.
    networkMode: "always",
    retry: false,
    staleTime: Number.POSITIVE_INFINITY,
  });
}

/**
 * Parses `text` (if any) with the user's tags for the live preview.
 * `resolve` returns the parse for submit, waiting for the model if it is
 * still loading.
 */
export function useMagicParse(
  parserQuery: ParserQuery,
  text: string,
  tags: TagOption[],
  isWanted = true
) {
  const queryClient = useQueryClient();
  const { data: parser } = useQuery({ ...parserQuery, enabled: isWanted });
  const query = useQuery({
    ...parseQuery(parserQuery, text, tags),
    enabled: isWanted && parser !== undefined && text !== "",
    placeholderData: keepPreviousData,
  });

  // Its form has closed by then, and what was typed is nowhere else. As a
  // mutation the wait counts as unsaved.
  const { mutateAsync: read } = useMutation({
    mutationFn: (parsing: ReturnType<typeof parseQuery>) =>
      queryClient.fetchQuery(parsing),
    networkMode: "always",
  });
  const resolve = async (): Promise<ParsedTask | null> => {
    if (!(isWanted && text)) {
      return null;
    }
    try {
      return await read(parseQuery(parserQuery, text, tags));
    } catch {
      return null;
    }
  };

  let parse: MagicParse = { status: "off", task: null };
  if (isWanted && parser && text && !query.isError) {
    const task = query.data ?? null;
    const done = task && !(query.isFetching || query.isPlaceholderData);
    parse = { status: done ? "done" : "reading", task };
  }
  return { parse, resolve };
}
