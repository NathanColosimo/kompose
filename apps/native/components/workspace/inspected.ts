/** Opens over any page, which may hold an edit of its own. */
const FAILED_SAVE = "failed-save";

/**
 * The root pages drawn in the inspector, beside the workspace, not over it,
 * each with the pages it opens in the inspector over itself: a tag's page
 * opens its tasks, which open a task. Any other page opened while the
 * inspector shows one takes that one's place, as picking another event in
 * a calendar app shows that one instead.
 */
const INSPECTED: Record<string, readonly string[]> = {
  event: [],
  [FAILED_SAVE]: [],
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
  const opensOver = INSPECTED[open.at(-1)?.name ?? ""] ?? [];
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
      built.filter((route) => opensOver.includes(route.name))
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
    top.name === FAILED_SAVE ||
    INSPECTED[below.name]?.includes(top.name)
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
