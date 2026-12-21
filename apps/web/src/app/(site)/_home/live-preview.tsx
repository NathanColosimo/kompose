"use client";

import { getTaskRecurrenceDisplayText } from "@kompose/state/task-recurrence";
import {
  QueryClient,
  QueryClientProvider,
  useIsFetching,
} from "@tanstack/react-query";
import { CalendarDays, Clock3, Flag, Inbox, Repeat, Tag } from "lucide-react";
import { useState } from "react";
import { useMagicTask } from "@/lib/use-magic-task";

const tags = ["home", "work", "garden"].map((name) => ({ id: name, name }));

function Reading({ text }: { text: string }) {
  const { parse } = useMagicTask(text, tags);
  const loading = useIsFetching();
  const task = parse.task;
  if (!task) {
    return (
      <p>
        {loading || parse.status === "reading"
          ? "Reading task…"
          : "Couldn’t read this task."}
      </p>
    );
  }
  const date = task.startDate?.toLocaleString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
  });
  const hour = task.startTime?.toLocaleString("en-US", {
    hour: "numeric",
    minute: "2-digit",
  });
  const start = [date, hour].filter(Boolean).join(" at ");
  return (
    <>
      <h3>{task.title || "Untitled task"}</h3>
      <div>
        {start ? <CalendarDays size={19} /> : <Inbox size={19} />}
        {start || "Inbox"}
      </div>
      {task.durationMinutes && (
        <div>
          <Clock3 size={19} />
          {task.durationMinutes} min
        </div>
      )}
      {task.dueDate && (
        <div>
          <Flag size={19} />
          Due{" "}
          {task.dueDate.toLocaleString("en-US", {
            month: "short",
            day: "numeric",
          })}
        </div>
      )}
      {task.recurrence && (
        <div>
          <Repeat size={19} />
          {getTaskRecurrenceDisplayText(task.recurrence)}
        </div>
      )}
      {task.tags.map((tag) => (
        <div key={tag.id}>
          <Tag size={19} />
          {tag.name}
        </div>
      ))}
    </>
  );
}

// The homepage lives outside the app providers. Load the worker only on an edit.
export default function LivePreview({ text }: { text: string }) {
  const [client] = useState(() => new QueryClient());
  return (
    <QueryClientProvider client={client}>
      <Reading text={text} />
    </QueryClientProvider>
  );
}
