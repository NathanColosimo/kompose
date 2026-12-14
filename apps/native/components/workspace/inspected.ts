/**
 * The root pages drawn in the inspector, beside the workspace, not over it,
 * each with the pages it opens in the inspector over itself: a tag's page
 * opens its tasks, which open a task. Any other page opened while the
 * inspector shows one takes that one's place, as picking another event in
 * a calendar app shows that one instead.
 */
const INSPECTED: Record<string, readonly string[]> = {
  event: [],
  "schedule-task": [],
  "tag/[id]": ["tag/[id]/tasks"],
  "tag/[id]/tasks": ["task/[id]", "task/new"],
  "tag/new": [],
  "task/[id]": [],
  "task/new": [],
  "workout/[id]": [],
};

interface Route {
  key: string;
  name: string;
  params?: object;
}

/**
 * A stack's routes: those up to `index` are open, those after it are built
 * ahead of a press and not yet pushed (`prefetchPage`).
 */
interface Stack<R extends Route> {
  index: number;
  routes: R[];
}

function isInspected(name: string) {
  return Object.hasOwn(INSPECTED, name);
}

/**
 * Whether `top` is a page that `below` opens over itself: one listed for it
 * in `INSPECTED`, or a subtask's page, or a new subtask's, opened from its
 * parent's, which pushes it with `over` set to the parent's ID.
 */
function opensOver(below: Route | undefined, top: Route): boolean {
  if (!below) {
    return false;
  }
  if (INSPECTED[below.name]?.includes(top.name)) {
    return true;
  }
  const over: unknown = top.params && Reflect.get(top.params, "over");
  return (
    below.name === "task/[id]" &&
    (top.name === "task/[id]" || top.name === "task/new") &&
    over !== undefined &&
    over === (below.params && Reflect.get(below.params, "id"))
  );
}

/**
 * The root stack split between the workspace and the inspector. A page
 * built ahead of a press goes in the inspector only where it would open
 * over the inspector's top page; elsewhere it isn't built, as its push
 * draws it afresh in another place.
 */
export function splitRoutes<R extends Route>({ index, routes }: Stack<R>) {
  const open = routes.slice(0, index + 1);
  const built = routes.slice(index + 1);
  let first = open.findIndex((route) => isInspected(route.name));
  if (first === -1) {
    first = open.length;
  }
  const stack = (shown: R[], builtShown: R[]) => ({
    index: shown.length - 1,
    routes: [...shown, ...builtShown],
  });
  return {
    base: stack(
      open.slice(0, first),
      built.filter((route) => !isInspected(route.name))
    ),
    inspected: stack(
      open.slice(first),
      built.filter((route) => opensOver(open.at(-1), route))
    ),
  };
}

/**
 * The root stack after a push, with the inspector's rule applied: a page
 * opened while the inspector has one, and not one that page opens over
 * itself, takes the place of the inspector's pages. Null where the push
 * stands as it is.
 */
export function replaceInspected<R extends Route>(
  before: Stack<R>,
  after: Stack<R>
): Stack<R> | null {
  if (after.index <= before.index) {
    return null;
  }
  const open = after.routes.slice(0, after.index + 1);
  const top = open.at(-1);
  const below = open.at(-2);
  const first = open.findIndex((route) => isInspected(route.name));
  if (
    !(top && below && isInspected(top.name)) ||
    first === open.length - 1 ||
    opensOver(below, top)
  ) {
    return null;
  }
  const routes = [
    ...open.slice(0, first),
    top,
    ...after.routes.slice(after.index + 1),
  ];
  return { index: first, routes };
}
