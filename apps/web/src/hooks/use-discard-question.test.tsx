import { afterEach, beforeEach, expect, mock, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { useDiscardQuestion } from "./use-discard-question";

beforeEach(() => {
  Object.assign(globalThis, {
    document: { querySelector: () => null },
    KeyboardEvent: class extends Event {},
  });
});
afterEach(() => {
  Reflect.deleteProperty(globalThis, "document");
  Reflect.deleteProperty(globalThis, "KeyboardEvent");
});

type Leave = ReturnType<typeof useDiscardQuestion>["onLeave"];

function Editor(props: {
  discard: () => void;
  isOpen: boolean;
  onRender: (leave: Leave) => void;
}) {
  const { discard, isOpen, onRender } = props;
  onRender(
    useDiscardQuestion(isOpen, { discard, hasChanges: () => true }).onLeave
  );
  return null;
}

/** A click outside an editor with changes. */
function clickOutside(isOpen: boolean) {
  const discard = mock();
  const onRender = mock<(leave: Leave) => void>();
  renderToStaticMarkup(
    <Editor discard={discard} isOpen={isOpen} onRender={onRender} />
  );
  const click = new Event("click", { cancelable: true });
  onRender.mock.lastCall?.[0](click);
  return {
    asks: click.defaultPrevented,
    closes: discard.mock.calls.length > 0,
  };
}

test("a click outside asks before it drops changes, but not once the editor is closing", () => {
  expect(clickOutside(true)).toEqual({ asks: true, closes: false });
  expect(clickOutside(false)).toEqual({ asks: false, closes: true });
});
