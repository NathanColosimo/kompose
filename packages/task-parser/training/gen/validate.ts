/**
 * Checks final labels against the spec and writes clean examples.
 * Usage: bun gen/validate.ts <name>
 * Reads data/final/<name>/, writes data/clean/<name>.final.jsonl (and the
 * rejected items to .final.rejects.jsonl) and prints a report.
 */
import { mkdir, readFile } from "node:fs/promises";
import { parseDuration } from "../../src/duration";
import { resolveFields } from "../../src/fields";
import type { Span } from "../../src/spans";
import { parseMarkup } from "../../src/spans";
import { resolveWhen } from "../../src/when";
import { jsonFiles, REFERENCE_NOW as now, ROOT, writeJsonl } from "./common";

const LEADING_CUE =
  /^(?:by|due|due on|due by|before|for|on|at|starting|from|until|takes|about|around)\s+/iu;
const TRAILING_PUNCT = /[\s.,;:!?]+$/u;
const DETACHED_MARK = /[#@]\s?$/u;
const LEADING_JUNK = /^[\s\-–—:;,.>•*)]+/u;
const MERIDIEM = /^\s?(?:a\.m\.|p\.m\.|am|pm)\b/iu;
const CONNECTORS = new Set(
  "a an the and or but so to for of on at in by with from due before after until till about around also then just maybe probably when if is it i me my we our you your this that this next please pls thx thanks ok okay hey um uh like".split(
    " "
  )
);
const LINK = /^(?:https?:\/\/)?[\w-]+(?:\.[\w-]+)+(?:\/\S*)?$/iu;

/**
 * Move cue words out of date and duration spans, punctuation off span edges,
 * and a following "am"/"pm" into a time span.
 */
export function tidy(span: Span, fullText: string): Span {
  if (span.label === "L") {
    return span;
  }
  let { start, end, text } = span;
  // "#"/"@" belong to a tag mention; pull a detached one in ("# work").
  if (span.label === "G") {
    const before = DETACHED_MARK.exec(fullText.slice(0, start));
    if (before) {
      start -= before[0].length;
      text = fullText.slice(start, end);
    }
  }
  const junk = LEADING_JUNK.exec(text);
  if (junk) {
    start += junk[0].length;
    text = text.slice(junk[0].length);
  }
  const meridiem = MERIDIEM.exec(fullText.slice(end));
  if (meridiem && "SUR".includes(span.label)) {
    end += meridiem[0].length;
    text = fullText.slice(start, end);
  }
  if ("SUM".includes(span.label)) {
    for (let cue = LEADING_CUE.exec(text); cue; cue = LEADING_CUE.exec(text)) {
      start += cue[0].length;
      text = text.slice(cue[0].length);
    }
  }
  const trailing = TRAILING_PUNCT.exec(text);
  if (trailing) {
    end -= trailing[0].length;
    text = text.slice(0, -trailing[0].length);
  }
  return { ...span, end, start, text };
}

/** The clean example, or why it was rejected. */
function check(marked: string, tags: string[], tagList: string[]) {
  let parsed: ReturnType<typeof parseMarkup>;
  try {
    parsed = parseMarkup(marked);
  } catch (error) {
    return `markup: ${(error as Error).message}`;
  }
  const spans = parsed.spans
    .map((span) => tidy(span, parsed.text))
    .filter((span) => span.text.length > 0);
  // Long unlabelled stretches mean the generator skipped part of the task.
  let cursor = 0;
  for (const span of [
    ...spans,
    { end: parsed.text.length, start: parsed.text.length },
  ]) {
    const gap = parsed.text.slice(cursor, span.start).toLowerCase();
    const words = gap.match(/[\p{L}']+/gu) ?? [];
    if (words.filter((word) => !CONNECTORS.has(word)).length >= 4) {
      return `unlabelled: ${gap.trim()}`;
    }
    cursor = span.end;
  }
  const flags: string[] = [];
  if (!spans.some((span) => span.label === "T" || span.label === "L")) {
    return "no title";
  }
  const exact = new Map(tagList.map((tag) => [tag.toLowerCase(), tag]));
  const fixedTags: string[] = [];
  for (const tag of tags) {
    const match = exact.get(tag.toLowerCase());
    if (!match) {
      return `tag not in list: ${tag}`;
    }
    fixedTags.push(match);
  }
  for (const span of spans) {
    if (
      (span.label === "S" || span.label === "U") &&
      !resolveWhen(span.text, { now })
    ) {
      flags.push(`unresolved-${span.label}: ${span.text}`);
    }
    if (span.label === "M" && parseDuration(span.text) === null) {
      flags.push(`unresolved-M: ${span.text}`);
    }
    if (
      span.label === "L" &&
      !LINK.test(span.text.replace(TRAILING_PUNCT, ""))
    ) {
      flags.push(`bad-L: ${span.text}`);
    }
  }
  if (spans.some((span) => span.label === "R")) {
    const fields = resolveFields({ now, spans });
    if (!fields.recurrence) {
      flags.push(
        `unresolved-R: ${spans
          .filter((span) => span.label === "R")
          .map((span) => span.text)
          .join(" ")}`
      );
    }
  }
  return {
    flags,
    spans,
    tagList,
    tags: [...new Set(fixedTags)],
    text: parsed.text,
  };
}

/** What a labelling means for the task's fields: tidied spans other than F, and tags. */
export function meaning({ marked, tags }: { marked: string; tags: string[] }) {
  const { spans, text } = parseMarkup(marked);
  return spanMeaning(spans, text, tags);
}

/** `meaning` of spans over `text` (UTF-16 offsets). */
export function spanMeaning(spans: Span[], text: string, tags: string[]) {
  const kept = spans
    .filter((span) => span.label !== "F")
    .map((span) => tidy(span, text))
    .filter((span) => span.text.length > 0)
    .map((span) => `${span.label}:${span.start}:${span.end}`);
  const tagKey = [...new Set(tags.map((tag) => tag.toLowerCase()))].sort();
  return JSON.stringify([kept, tagKey]);
}

if (import.meta.main) {
  const name = process.argv[2] ?? "train";
  const dir = `${ROOT}data/final/${name}/`;
  const files = await jsonFiles(dir);
  const clean: object[] = [];
  const rejectLog: object[] = [];
  const rejects: Record<string, number> = {};
  const bump = (counts: Record<string, number>, key: string) => {
    counts[key] = (counts[key] ?? 0) + 1;
  };
  const flagCounts: Record<string, number> = {};
  const labelCounts: Record<string, number> = {};
  const seenText = new Set<string>();
  let flagged = 0;
  let total = 0;
  let withTags = 0;
  for (const file of files) {
    const { items } = JSON.parse(await readFile(dir + file, "utf8")) as {
      items: { marked: string; tagList: string[]; tags: string[] }[];
    };
    for (const [index, item] of items.entries()) {
      total += 1;
      const example = check(item.marked, item.tags, item.tagList);
      if (typeof example === "string") {
        rejectLog.push({ ...item, reason: example });
        bump(rejects, example.split(":")[0] ?? "");
        continue;
      }
      const key = example.text.toLowerCase();
      if (seenText.has(key)) {
        bump(rejects, "duplicate");
        continue;
      }
      seenText.add(key);
      for (const flag of example.flags) {
        bump(flagCounts, flag.split(":")[0] ?? "");
      }
      for (const label of new Set(example.spans.map((span) => span.label))) {
        bump(labelCounts, label);
      }
      flagged += example.flags.length > 0 ? 1 : 0;
      withTags += example.tags.length > 0 ? 1 : 0;
      clean.push({
        id: `${name}/${file.replace(".json", "")}/${index + 1}`,
        ...example,
      });
    }
  }
  await mkdir(`${ROOT}data/clean`, { recursive: true });
  await writeJsonl(`${ROOT}data/clean/${name}.final.jsonl`, clean);
  await writeJsonl(`${ROOT}data/clean/${name}.final.rejects.jsonl`, rejectLog);
  console.log(
    JSON.stringify(
      {
        clean: clean.length,
        flagged,
        flags: flagCounts,
        labels: labelCounts,
        rejects,
        total,
        withTags,
      },
      null,
      1
    )
  );
}
