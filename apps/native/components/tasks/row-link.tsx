import { Link } from "expo-router";
import type { ReactNode } from "react";
import type { RowAction } from "@/components/tasks/task-row";

/** One of the menu's items. */
function linkAction(item: RowAction) {
  return (
    <Link.MenuAction
      destructive={item.destructive}
      icon={item.icon}
      key={item.id}
      onPress={item.run}
    >
      {item.title}
    </Link.MenuAction>
  );
}

/** A task row's link to its page. A long press opens its menu. */
export function RowLink({
  children,
  id,
  menu,
  onPress,
}: {
  children: ReactNode;
  /** The task's. */
  id: string;
  menu: { days: RowAction[]; done: RowAction; rest: RowAction[] } | null;
  onPress: () => void;
}) {
  return (
    <Link asChild href={`/task/${id}`} onPress={onPress}>
      <Link.Trigger>{children}</Link.Trigger>
      {menu ? (
        <Link.Menu>
          {linkAction(menu.done)}
          <Link.Menu inline>{menu.days.map(linkAction)}</Link.Menu>
          {menu.rest.map(linkAction)}
        </Link.Menu>
      ) : null}
    </Link>
  );
}
