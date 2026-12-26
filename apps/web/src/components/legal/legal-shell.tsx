import { Temporal } from "temporal-polyfill";
import { SiteFooter, SiteHeader } from "@/components/site-chrome";

interface LegalShellProps {
  /** From `splitLegalBlocks`, without the title and dates. */
  readonly blocks: readonly string[];
  readonly summary: string;
  readonly title: string;
  /** ISO calendar date, YYYY-MM-DD. */
  readonly updatedAt: string;
}

const BLANK_LINE = /\n\s*\n/u;
const LINE_BREAK = /\s*\n/u;
const SECTION_HEADING = /^\d+\.\s/u;

/** Splits a plain-text legal document at its blank lines and drops indentation. */
export function splitLegalBlocks(source: string) {
  return source.split(BLANK_LINE).flatMap((block) => {
    const text = block.replace(/^\s+/gmu, "").trim();
    return text ? [text] : [];
  });
}

function renderBlock(block: string) {
  if (SECTION_HEADING.test(block)) {
    return <h2 className="text-2xl font-semibold tracking-tight">{block}</h2>;
  }

  const lines = block.split(LINE_BREAK);
  if (lines.length === 1) {
    // No key: React sends keys to the browser, so it would repeat the text.
    return <p>{block}</p>;
  }
  return lines.map((line) => <p key={line}>{line}</p>);
}

export function LegalShell({
  title,
  summary,
  updatedAt,
  blocks,
}: LegalShellProps) {
  return (
    <>
      <SiteHeader />
      <main>
        <article className="mx-auto max-w-3xl px-6 pt-10 pb-20 sm:pt-16">
          <header className="flex flex-col gap-3 border-b pb-8">
            <h1 className="text-4xl font-semibold tracking-tight sm:text-5xl">
              {title}
            </h1>
            <p className="text-muted-foreground max-w-2xl text-lg text-pretty">
              {summary}
            </p>
            <p className="text-muted-foreground text-sm">
              Last updated{" "}
              {Temporal.PlainDate.from(updatedAt).toLocaleString("en-US", {
                dateStyle: "long",
              })}
            </p>
          </header>

          <div className="space-y-8 pt-8 text-base leading-7">
            {blocks.map((block) => (
              <section className="space-y-3" key={block}>
                {renderBlock(block)}
              </section>
            ))}
          </div>
        </article>
      </main>
      <SiteFooter />
    </>
  );
}
