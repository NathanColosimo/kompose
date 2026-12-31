import { mock, onTestFinished } from "bun:test";
import type { ReactElement, ReactNode } from "react";
import { act } from "react";

// The native workspace ships React DOM without its optional type package.
export const render = (
  require("react-dom/server") as {
    renderToStaticMarkup: (tree: ReactElement) => string;
  }
).renderToStaticMarkup;

interface TestRoot {
  render: (tree: ReactNode) => void;
  unmount: () => void;
}

/** React DOM needs only an event target because no host views are drawn. */
export function createTestRoot(): TestRoot {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  // oxlint-disable-next-line typescript/no-extraneous-class -- a stand-in, never used
  Reflect.set(globalThis, "window", { HTMLIFrameElement: class {} });
  const { createRoot } = require("react-dom/client") as {
    createRoot: (container: object) => TestRoot;
  };
  const root = createRoot({
    nodeType: 9,
    addEventListener: mock(),
  });
  onTestFinished(() => {
    try {
      act(() => root.unmount());
    } finally {
      Reflect.deleteProperty(globalThis, "window");
      Reflect.deleteProperty(globalThis, "IS_REACT_ACT_ENVIRONMENT");
    }
  });
  return root;
}
