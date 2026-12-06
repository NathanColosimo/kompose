import type { ReactNode } from "react";

interface DetailListRow {
  /** Muted after the value, such as the day's target: "1,850 / 2,000". */
  goal?: string;
  icon: ReactNode;
  key: string;
  label: string;
  /** Muted after the value, such as "g". */
  unit?: string;
  value: string;
}

/** Labeled numbers, one per row, as in a day's or a workout's popover. */
export function DetailList({ rows }: { rows: DetailListRow[] }) {
  return (
    <dl className="flex flex-col gap-0.5">
      {rows.map(({ goal, icon, key, label, unit, value }) => (
        <div className="flex h-7 items-center gap-2 px-1" key={key}>
          <dt className="text-muted-foreground flex flex-1 items-center gap-2">
            <span className="flex size-3.5 shrink-0 items-center justify-center">
              {icon}
            </span>
            {label}
          </dt>
          <dd className="font-medium tabular-nums">
            {value}
            {goal === undefined ? null : (
              <span className="text-muted-foreground font-normal">
                {" / "}
                {goal}
              </span>
            )}
            {unit ? (
              <span className="text-muted-foreground font-normal">{unit}</span>
            ) : null}
          </dd>
        </div>
      ))}
    </dl>
  );
}
