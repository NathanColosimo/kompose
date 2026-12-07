/**
 * Checks final labels against the spec and writes clean examples.
 * Usage: bun gen/validate.ts <name>
 * Reads data/final/<name>/, writes data/clean/<name>.final.jsonl (and the
 * rejected items to .final.rejects.jsonl) and prints a report.
 */
import { mkdir } from "node:fs/promises";
import type { Span } from "../../src/spans";
import { parseMarkup } from "../../src/spans";
import { jsonFiles, ROOT, readJson, writeJsonl } from "./common";

const LEADING_CUE =
  /^(?:by|due|before|for|on|at|starting|from|until|takes|about|around)\s+/iu;
const TRAILING_PUNCT = /[\s.,;:!?]+$/u;
const DETACHED_MARK = /[#@]\s?$/u;
const LEADING_JUNK = /^[\s\-–—:;,.>•*)]+/u;
const MERIDIEM = /^\s?(?:a\.m\.|p\.m\.|am|pm)\b/iu;
const CONNECTORS = new Set(
  "a an the and or but so to for of on at in by with from due before after until till about around also then just maybe probably when if is it i me my we our you your this that next please pls thx thanks ok okay hey um uh like".split(
    " "
  )
);
/**
 * Move cue words out of date and duration spans, punctuation off span edges,
 * and a following "am"/"pm" into a time span.
 */
function tidy(span: Span, fullText: string): Span {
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

export function cleanMarkup(marked: string) {
  const { spans, text } = parseMarkup(marked);
  return { spans: spans.map((s) => tidy(s, text)).filter((s) => s.text), text };
}

/** The clean example, or why it was rejected. */
function check(marked: string, tags: string[], tagList: string[]) {
  let parsed: ReturnType<typeof cleanMarkup>;
  try {
    parsed = cleanMarkup(marked);
  } catch (error) {
    return `markup: ${(error as Error).message}`;
  }
  const { spans, text } = parsed;
  // Long unlabelled stretches mean the generator skipped part of the task.
  let cursor = 0;
  for (const span of [...spans, { end: text.length, start: text.length }]) {
    const gap = text.slice(cursor, span.start).toLowerCase();
    const words = gap.match(/[\p{L}']+/gu) ?? [];
    if (words.filter((word) => !CONNECTORS.has(word)).length >= 4) {
      return `unlabelled: ${gap.trim()}`;
    }
    cursor = span.end;
  }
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
  return {
    spans,
    tagList,
    tags: [...new Set(fixedTags)],
    text,
  };
}

if (import.meta.main) {
  const name = process.argv[2];
  if (!name) {
    throw new Error("Usage: bun gen/validate.ts <name>");
  }
  const dir = `${ROOT}data/final/${name}/`;
  const files = await jsonFiles(dir);
  const clean: object[] = [];
  const rejectLog: object[] = [];
  const seenText = new Set<string>();
  let duplicates = 0;
  for (const file of files) {
    const { items } = await readJson<{
      items: { marked: string; tagList: string[]; tags: string[] }[];
    }>(dir + file);
    for (const [index, item] of items.entries()) {
      const example = check(item.marked, item.tags, item.tagList);
      if (typeof example === "string") {
        rejectLog.push({ ...item, reason: example });
        continue;
      }
      const key = example.text.toLowerCase();
      if (seenText.has(key)) {
        duplicates += 1;
        continue;
      }
      seenText.add(key);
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
    `${clean.length} accepted, ${rejectLog.length} rejected, ${duplicates} duplicates`
  );
}
