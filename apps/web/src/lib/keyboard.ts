/**
 * Enter or Space on a focused card opens its editor, as on a button. An
 * event card is a div (it holds a lock's tooltip, which a button can't),
 * so the browser doesn't do this for it.
 */
export function openOnEnterOrSpace(event: React.KeyboardEvent<HTMLElement>) {
  if (
    event.target !== event.currentTarget ||
    !(event.key === "Enter" || event.key === " ")
  ) {
    return;
  }
  event.preventDefault();
  event.currentTarget.click();
}

/** With a modifier it's a shortcut, as Cmd+Enter is Save. */
export function isPlainEnter(event: React.KeyboardEvent) {
  return (
    event.key === "Enter" &&
    !(event.altKey || event.ctrlKey || event.metaKey || event.shiftKey)
  );
}

/**
 * Call this on every key in a question that Enter agrees to. Whether you're
 * typing on past it, as in a new event's title: that ends with an Enter, too,
 * so from the first letter only the question's buttons answer. Space isn't
 * typing, as it picks a choice.
 */
export function isTypedOn({
  currentTarget: { dataset },
  key,
}: React.KeyboardEvent<HTMLElement>) {
  if (key.length === 1 && key !== " ") {
    dataset.typed = "true";
  }
  return Boolean(dataset.typed);
}
