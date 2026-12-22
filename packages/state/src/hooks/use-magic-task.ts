"use client";

import {
  ALIASES,
  CORRECTABLE,
  lookup,
  MONTHS,
} from "@kompose/task-parser/datetime/lexicon";
import type { ParsedTask, TagOption } from "@kompose/task-parser/parser";
import {
  keepPreviousData,
  queryOptions,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { Temporal } from "temporal-polyfill";
import { useSettled } from "./use-settled";

/** Live parser state; previous results remain visible while newer text is parsed. */
export interface MagicParse {
  /**
   * "off": no text, the model is unavailable, or parsing failed.
   * "held": the last word is a date's, half typed; `task` as for "reading".
   * "reading": running; `task` is the result for earlier text, if any.
   */
  status: "off" | "held" | "reading" | "done";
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

// The last two are words by themselves, though longer ones start with them.
const DATE_WORDS = [...CORRECTABLE, ...MONTHS, "eve", "week"];
const LAST_WORD = /[\s-](?<word>\p{L}+)$/u;
const HOLD_MS = 500;

/**
 * "Lunch satu": "sat" was a day and "saturday" will be, but nothing between
 * them is. Read letter by letter, the day would come, go and come back.
 */
export function endsInHalfADateWord(text: string): boolean {
  const word = LAST_WORD.exec(text)?.groups?.word?.toLowerCase();
  return (
    word !== undefined &&
    !(lookup(ALIASES, word) || DATE_WORDS.includes(word)) &&
    DATE_WORDS.some((dateWord) => dateWord.startsWith(word))
  );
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
  const isHeld =
    text !== useSettled(text, HOLD_MS) && endsInHalfADateWord(text);
  const query = useQuery({
    ...parseQuery(parserQuery, text, tags),
    enabled: isWanted && parser !== undefined && text !== "" && !isHeld,
    placeholderData: keepPreviousData,
  });

  const resolve = async (): Promise<ParsedTask | null> => {
    if (!(isWanted && text)) {
      return null;
    }
    try {
      return await queryClient.fetchQuery(parseQuery(parserQuery, text, tags));
    } catch {
      return null;
    }
  };

  let parse: MagicParse = { status: "off", task: null };
  if (isWanted && parser && text && !query.isError) {
    const task = query.data ?? null;
    const done = task && !(query.isFetching || query.isPlaceholderData);
    const unfinished = isHeld ? "held" : "reading";
    parse = { status: done ? "done" : unfinished, task };
  }
  return { parse, resolve };
}
