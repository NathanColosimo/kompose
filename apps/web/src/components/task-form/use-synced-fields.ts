import { keepUnchanged } from "@kompose/state/keep-unchanged";
import type { TaskFormValues } from "@kompose/state/task-reading";
import { useEffect, useRef } from "react";
import type { UseFormReturn } from "react-hook-form";

/**
 * What changes elsewhere while the editor is open, such as a tag set on the
 * phone, shows in every field not edited here. Save writes the fields that
 * differ from `saved`, so it would put the old values back.
 *
 * The form's own `values` option with `keepDirtyValues` can't do this: it
 * finds no difference between two Temporal values, so it would write over an
 * edited date.
 */
export function useSyncedFields(
  saved: TaskFormValues,
  { getValues, setValue }: UseFormReturn<TaskFormValues>
) {
  const lastSaved = useRef(saved);
  useEffect(() => {
    const last = lastSaved.current;
    lastSaved.current = saved;
    for (const name of Object.keys(saved) as (keyof TaskFormValues)[]) {
      if (keepUnchanged(last[name], getValues(name)) === last[name]) {
        setValue(name, saved[name]);
      }
    }
  }, [getValues, saved, setValue]);
}
