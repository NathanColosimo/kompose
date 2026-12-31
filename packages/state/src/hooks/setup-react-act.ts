import { afterAll, beforeAll } from "bun:test";

export function setupReactAct() {
  const key = "IS_REACT_ACT_ENVIRONMENT";
  let previous: PropertyDescriptor | undefined;
  beforeAll(() => {
    previous = Object.getOwnPropertyDescriptor(globalThis, key);
    Reflect.set(globalThis, key, true);
  });
  afterAll(() => {
    if (previous) {
      Object.defineProperty(globalThis, key, previous);
    } else {
      Reflect.deleteProperty(globalThis, key);
    }
  });
}
