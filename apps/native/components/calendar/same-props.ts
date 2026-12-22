import type { ItemsByDay } from "@kompose/state/day-items";
import { Temporal } from "temporal-polyfill";

/**
 * The same props, with a day's lists compared item by item: they are new
 * arrays whenever any day's items change.
 */
export function sameDayProps<Props extends object>(
  previous: Props,
  next: Props
): boolean {
  return (Object.keys({ ...previous, ...next }) as (keyof Props)[]).every(
    (key) => {
      const was = previous[key];
      const is = next[key];
      return (
        was === is ||
        (Array.isArray(was) &&
          Array.isArray(is) &&
          was.length === is.length &&
          was.every((item, index) => item === is[index]))
      );
    }
  );
}

/** The same props, comparing only the week's own days of `items`. */
export function sameWeek<Props extends { items: ItemsByDay; weekKey: string }>(
  previous: Props,
  next: Props
): boolean {
  const first = Temporal.PlainDate.from(next.weekKey);
  const days = Array.from({ length: 7 }, (_, day) =>
    first.add({ days: day }).toString()
  );
  const withItsDays = ({ items, ...props }: Props) => ({
    ...props,
    ...Object.values(items).flatMap((byDay) =>
      days.map((day) => byDay.get(day))
    ),
  });
  return sameDayProps(withItsDays(previous), withItsDays(next));
}
