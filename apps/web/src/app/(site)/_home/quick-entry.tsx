"use client";
import { CalendarDays, Clock3, Inbox, Tag } from "lucide-react";
import { lazy, Suspense, useState } from "react";

const LivePreview = lazy(() => import("./live-preview"));

interface TaskExample {
  duration?: string;
  label: string;
  tag: string;
  what: string;
  when?: string;
}

const samples: TaskExample[] = [
  {
    label: "Scheduled",
    what: "Pick up the bike",
    when: "Thursday at 5pm",
    duration: "15 min",
    tag: "home",
  },
  {
    label: "Recurring",
    what: "Water the herbs",
    when: "every Sunday at 8am",
    tag: "garden",
  },
  { label: "Inbox", what: "Review the draft", tag: "work" },
];

function exampleText({ what, when, duration, tag }: TaskExample) {
  return [what, when, duration && `for ${duration}`, `#${tag}`]
    .filter(Boolean)
    .join(" ");
}

export function QuickEntry() {
  const [text, setText] = useState(exampleText(samples[0]));
  const phrase = samples.find((item) => exampleText(item) === text);
  const examples = (
    <fieldset aria-label="Task examples" className="examples">
      {samples.map((sample) => (
        <button
          aria-pressed={sample === phrase}
          key={sample.what}
          onClick={() => setText(exampleText(sample))}
          type="button"
        >
          {sample.label}
        </button>
      ))}
    </fieldset>
  );
  return (
    <div className="quick">
      <div className="sentence-grid">
        <div>
          <h2>Tasks in plain English.</h2>
          <p>
            Kompose recognizes dates and times as you type. Tasks without a date
            go to your inbox.
          </p>
          {examples}
          <textarea
            aria-label="Edit task"
            id="task-preview"
            maxLength={260}
            onChange={(event) => setText(event.target.value)}
            placeholder="Water the herbs on Sunday"
            rows={3}
            value={text}
          />
        </div>

        <div aria-live="polite" className="slip app-frame">
          {phrase ? (
            <>
              <h3>{phrase.what}</h3>
              <div>
                {phrase.when ? <CalendarDays size={19} /> : <Inbox size={19} />}
                {phrase.when ?? "Inbox"}
              </div>
              {phrase.duration && (
                <div>
                  <Clock3 size={19} /> {phrase.duration}
                </div>
              )}
              <div>
                <Tag size={19} /> {phrase.tag}
              </div>
            </>
          ) : null}
          {!phrase && text.trim() && (
            <Suspense fallback={<p>Reading task…</p>}>
              <LivePreview text={text.trim()} />
            </Suspense>
          )}
          {!text.trim() && <h3>Untitled task</h3>}
        </div>
      </div>
    </div>
  );
}
