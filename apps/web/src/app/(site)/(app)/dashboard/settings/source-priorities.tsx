import {
  useSourceEditor,
  useSourcePriorities,
} from "@kompose/state/hooks/use-source-priorities";
import type { SourceScope } from "@kompose/state/source-priorities";
import { ArrowDown, ArrowUp } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  SettingsEmpty,
  SettingsRowSkeleton,
  SettingsSection,
} from "./settings-section";

function SourceEditor({
  scope,
  close,
}: {
  scope: SourceScope;
  close: () => void;
}) {
  const editor = useSourceEditor(scope, close);
  return (
    <>
      <DialogHeader>
        <DialogTitle>{scope.title}</DialogTitle>
        <DialogDescription>
          {scope.current
            ? null
            : "Priorities differ. Start from the default order. "}
          {scope.description} The first source with data for each day wins.
        </DialogDescription>
      </DialogHeader>
      <ol aria-live="polite" className="divide-y rounded-lg border">
        {editor.rows.map(({ id, name, coverage, up, down }, index) => (
          <li className="flex items-center gap-2 px-3 py-2" key={id}>
            <span className="text-muted-foreground tabular-nums">
              {index + 1}
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-sm">{name}</p>
              {coverage ? (
                <p className="text-muted-foreground">{coverage}</p>
              ) : null}
            </div>
            <Button
              aria-label={`Move ${name} up`}
              disabled={!up || editor.pending}
              onClick={up}
              size="icon-lg"
              variant="outline"
            >
              <ArrowUp />
            </Button>
            <Button
              aria-label={`Move ${name} down`}
              disabled={!down || editor.pending}
              onClick={down}
              size="icon-lg"
              variant="outline"
            >
              <ArrowDown />
            </Button>
          </li>
        ))}
      </ol>
      <p className="text-muted-foreground">Default · {editor.defaultLabel}</p>
      {editor.error ? (
        <p className="text-destructive" role="alert">
          {editor.error}
        </p>
      ) : null}
      <DialogFooter>
        <Button
          className="sm:mr-auto"
          disabled={editor.pending || editor.isDefault}
          onClick={editor.reset}
          variant="ghost"
        >
          Use default
        </Button>
        <Button onClick={close} variant="outline">
          Cancel
        </Button>
        <Button disabled={!editor.canApply} onClick={editor.apply}>
          {editor.pending ? "Saving…" : editor.applyLabel}
        </Button>
      </DialogFooter>
    </>
  );
}

function SourceRow({ scope }: { scope: SourceScope }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="flex items-center gap-3 px-4 py-3">
      <div className="min-w-0 flex-1">
        <p
          className={
            scope.metrics.length > 1 ? "text-sm font-medium" : "text-sm"
          }
        >
          {scope.title}
        </p>
        <p className="text-muted-foreground text-xs">{scope.summary}</p>
      </div>
      <Dialog onOpenChange={setOpen} open={open}>
        <DialogTrigger asChild>
          <Button size="sm" variant="outline">
            Edit<span className="sr-only"> {scope.title}</span>
          </Button>
        </DialogTrigger>
        <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-md">
          <SourceEditor
            close={() => setOpen(false)}
            key={scope.editorKey}
            scope={scope}
          />
        </DialogContent>
      </Dialog>
    </div>
  );
}

export function SourcePriorities() {
  const query = useSourcePriorities();
  if (query.data?.length === 0 && !query.isError) {
    return null;
  }
  return (
    <SettingsSection
      description="Choose which plugin to try first for each day. If it has no reading, the calendar tries the next one."
      title="Metric sources"
    >
      {query.isPending ? <SettingsRowSkeleton /> : null}
      {query.isError ? (
        <SettingsEmpty>
          Couldn’t load metric sources.{" "}
          <Button onClick={() => query.refetch()} variant="link">
            Retry
          </Button>
        </SettingsEmpty>
      ) : null}
      {query.data?.map((scope) => (
        <SourceRow key={scope.id} scope={scope} />
      ))}
    </SettingsSection>
  );
}
