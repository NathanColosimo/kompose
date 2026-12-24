/**
 * What a save says when it fails. An event's editor stays open until its
 * save succeeds, so a failure keeps the draft, and this message replaces the
 * server's error, kept as its cause. A new task's form has closed by then:
 * the message heads the notice with its words, above the server's error.
 */
export interface HeldSave {
  /** Null shows nothing: the caller says it. */
  failureMessage?: string | null;
}

/**
 * The network mode of a write an editor can hold open for: it runs at once,
 * online or not. By default a write made offline waits for the connection,
 * and the editor, held until its save settles, would wait with it. This
 * way it fails and the editor keeps the draft.
 */
export const HELD_WRITE_NETWORK_MODE = "always" as const;

export const SAVE_FAILURE_MESSAGE =
  "Couldn't save your changes. They're still here.";
export const EVENT_CREATE_FAILURE_MESSAGE =
  "Couldn't create the event. It's still in the editor.";

/** Report a failed save through the app's error toast. */
export function reportHeldSaveFailure(
  notifyError: ((error: Error) => void) | undefined,
  error: Error,
  { failureMessage }: HeldSave
): void {
  if (failureMessage === null) {
    return;
  }
  notifyError?.(
    failureMessage ? new Error(failureMessage, { cause: error }) : error
  );
}
