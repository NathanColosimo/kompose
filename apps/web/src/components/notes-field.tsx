"use client";

import type { NotePart } from "@kompose/state/notes";
import { useState } from "react";
import { FIELD, TEXT } from "@/components/editor-row";
import { rowsOf } from "@/lib/one-line-field";
import { cn } from "@/lib/utils";

/** Notes as text, with their links to press. */
export function NotesText({
  className,
  parts,
}: {
  className?: string;
  parts: NotePart[];
}) {
  // Each part is keyed by where it starts in the text.
  let start = 0;
  return (
    <p className={cn(TEXT, "whitespace-pre-wrap", className)} dir="auto">
      {parts.map(({ href, text }) => {
        const key = start;
        start += text.length;
        return href ? (
          <a
            className="pointer-events-auto underline underline-offset-2"
            href={href}
            key={key}
            rel="noreferrer"
            target="_blank"
          >
            {text}
          </a>
        ) : (
          text
        );
      })}
    </p>
  );
}

/**
 * An editor's notes. A field can't hold links, so notes that open with one lie
 * as text over the field, until a press beside the links gets through to it.
 */
export function NotesField({
  onChange,
  parts,
  value,
}: {
  onChange: (notes: string) => void;
  parts: NotePart[];
  value: string;
}) {
  const [reading, setReading] = useState(() => parts.some(({ href }) => href));
  return (
    <div className="hover:bg-muted relative rounded-md">
      {/* First, so Tab gets to the links before the field. */}
      {reading ? (
        <NotesText className="pointer-events-none relative z-1" parts={parts} />
      ) : null}
      <textarea
        aria-label="Notes"
        // Hidden, it mustn't scroll: it would take the wheel from the form.
        className={cn(
          FIELD,
          reading && "absolute inset-0 overflow-hidden opacity-0"
        )}
        dir="auto"
        onChange={(e) => onChange(e.target.value)}
        onFocus={() => setReading(false)}
        placeholder="Add notes"
        rows={rowsOf(value, 42)}
        value={value}
      />
    </div>
  );
}
