const COMBINING_MARKS = /[\u0300-\u036F]/gu;
const SPACES = /\s+/u;

/** Lower case and without accents, so "Café" and "cafe" are the same text. */
export function fold(text: string): string {
  return text.normalize("NFD").replace(COMBINING_MARKS, "").toLowerCase();
}

/** The words of `search` that are in none of `texts`, not even inside a word. */
export function missingWords(
  texts: (string | null | undefined)[],
  search: string
): string {
  const all = fold(texts.join("\n"));
  return fold(search)
    .split(SPACES)
    .filter((word) => !all.includes(word))
    .join(" ");
}

/** What a search for a task looks through. */
export function taskTexts(task: {
  checklist: readonly { text: string }[];
  description?: string | null;
  tags: readonly { name: string }[];
  title: string;
}): (string | null | undefined)[] {
  return [
    task.title,
    task.description,
    ...task.checklist.map((item) => item.text),
    ...task.tags.map((tag) => tag.name),
  ];
}
