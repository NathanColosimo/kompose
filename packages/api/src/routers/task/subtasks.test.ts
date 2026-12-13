import { describe, expect, test } from "bun:test";
import { Temporal } from "temporal-polyfill";
import type { ParentDates, SubtaskSchedule } from "./subtasks";
import {
  isSubtaskInsideParent,
  moveSubtaskInsideParent,
  subtaskNestingError,
} from "./subtasks";

const day = (date: string) => Temporal.PlainDate.from(date);

const parent = (
  startDate: string | null,
  dueDate: string | null
): ParentDates => ({
  dueDate: dueDate ? day(dueDate) : null,
  startDate: startDate ? day(startDate) : null,
});

const subtask = ({
  dueDate = null,
  durationMinutes = 30,
  startDate = null,
  startTime = null,
}: {
  dueDate?: string | null;
  durationMinutes?: number;
  startDate?: string | null;
  startTime?: string | null;
}): SubtaskSchedule => ({
  dueDate: dueDate ? day(dueDate) : null,
  durationMinutes,
  startDate: startDate ? day(startDate) : null,
  startTime: startTime ? Temporal.PlainTime.from(startTime) : null,
});

const englishProject = parent("2026-12-10", "2026-12-20");

describe("isSubtaskInsideParent", () => {
  test("both ends of the parent's range are inside", () => {
    expect(
      isSubtaskInsideParent(
        subtask({ dueDate: "2026-12-20", startDate: "2026-12-10" }),
        englishProject
      )
    ).toBe(true);
  });

  test("a day before the start or after the due date is outside", () => {
    for (const dates of [
      { startDate: "2026-12-09" },
      { startDate: "2026-12-21" },
      { dueDate: "2026-12-09" },
      { dueDate: "2026-12-21" },
    ]) {
      expect(isSubtaskInsideParent(subtask(dates), englishProject)).toBe(false);
    }
  });

  test("a subtask with no dates fits any parent", () => {
    expect(isSubtaskInsideParent(subtask({}), englishProject)).toBe(true);
  });

  test("an end the parent leaves unset doesn't bound", () => {
    const fromTenth = parent("2026-12-10", null);
    expect(
      isSubtaskInsideParent(subtask({ dueDate: "2030-01-01" }), fromTenth)
    ).toBe(true);
    expect(
      isSubtaskInsideParent(subtask({ startDate: "2026-12-09" }), fromTenth)
    ).toBe(false);

    const untilTwentieth = parent(null, "2026-12-20");
    expect(
      isSubtaskInsideParent(
        subtask({ startDate: "2020-01-01" }),
        untilTwentieth
      )
    ).toBe(true);
    expect(
      isSubtaskInsideParent(subtask({ dueDate: "2026-12-21" }), untilTwentieth)
    ).toBe(false);
  });

  test("a block may end at midnight after the due day, not later", () => {
    const endsAtMidnight = subtask({
      durationMinutes: 60,
      startDate: "2026-12-20",
      startTime: "23:00:00",
    });
    expect(isSubtaskInsideParent(endsAtMidnight, englishProject)).toBe(true);
    expect(
      isSubtaskInsideParent(
        { ...endsAtMidnight, durationMinutes: 61 },
        englishProject
      )
    ).toBe(false);
  });

  test("a block crossing midnight before the due day is inside", () => {
    expect(
      isSubtaskInsideParent(
        subtask({
          durationMinutes: 120,
          startDate: "2026-12-19",
          startTime: "23:00:00",
        }),
        englishProject
      )
    ).toBe(true);
  });

  test("blocks are measured in wall-clock time, even when clocks change at midnight", () => {
    // Chile's clocks went back from midnight to 23:00 on 2026-04-04, so an
    // hour from 23:30 really ended at 23:30 that day. The rule has no time
    // zone and counts 00:30 the next day, as the server does.
    expect(
      isSubtaskInsideParent(
        subtask({
          durationMinutes: 60,
          startDate: "2026-04-04",
          startTime: "23:30:00",
        }),
        parent("2026-04-04", "2026-04-04")
      )
    ).toBe(false);
  });
});

describe("moveSubtaskInsideParent", () => {
  test("moves each date to the nearest day of the range", () => {
    expect(
      moveSubtaskInsideParent(
        subtask({ dueDate: "2026-12-25", startDate: "2026-12-01" }),
        englishProject
      )
    ).toEqual(subtask({ dueDate: "2026-12-20", startDate: "2026-12-10" }));
  });

  test("leaves dates already inside, and unset ones, alone", () => {
    const inside = subtask({ startDate: "2026-12-15" });
    expect(moveSubtaskInsideParent(inside, englishProject)).toEqual(inside);
  });

  test("keeps a block's time and length, starting it earlier to end by midnight", () => {
    expect(
      moveSubtaskInsideParent(
        subtask({
          durationMinutes: 120,
          startDate: "2026-12-22",
          startTime: "23:00:00",
        }),
        englishProject
      )
    ).toEqual(
      subtask({
        durationMinutes: 120,
        startDate: "2026-12-19",
        startTime: "23:00:00",
      })
    );
  });

  test("cuts a block that can't fit at its time to end at midnight", () => {
    expect(
      moveSubtaskInsideParent(
        subtask({
          durationMinutes: 120,
          startDate: "2026-12-10",
          startTime: "23:00:00",
        }),
        parent("2026-12-10", "2026-12-10")
      )
    ).toEqual(
      subtask({
        durationMinutes: 60,
        startDate: "2026-12-10",
        startTime: "23:00:00",
      })
    );
  });

  test("every moved schedule is inside", () => {
    const parents = [
      englishProject,
      parent("2026-12-10", "2026-12-10"),
      parent("2026-12-10", null),
      parent(null, "2026-12-20"),
    ];
    const subtasks = [
      subtask({ dueDate: "2027-01-01", startDate: "2026-11-01" }),
      subtask({
        durationMinutes: 600,
        startDate: "2026-12-31",
        startTime: "20:00:00",
      }),
      subtask({
        durationMinutes: 3000,
        startDate: "2026-12-10",
        startTime: "08:00:00",
      }),
      subtask({ dueDate: "2026-12-01", startTime: "09:00:00" }),
    ];
    for (const p of parents) {
      for (const s of subtasks) {
        expect(isSubtaskInsideParent(moveSubtaskInsideParent(s, p), p)).toBe(
          true
        );
      }
    }
  });
});

describe("subtaskNestingError", () => {
  const project = { id: "project", parentTaskId: null, seriesMasterId: null };
  const plain = { hasSubtasks: false, id: "task", recurring: false };

  test("a plain task can go under a plain task", () => {
    expect(subtaskNestingError(plain, project)).toBeNull();
    expect(
      subtaskNestingError({ hasSubtasks: false, recurring: false }, project)
    ).toBeNull();
  });

  test("refuses each way to break one plain level", () => {
    expect(subtaskNestingError({ ...plain, id: "project" }, project)).toBe(
      "ownParent"
    );
    expect(
      subtaskNestingError(plain, { ...project, parentTaskId: "other" })
    ).toBe("parentIsSubtask");
    expect(subtaskNestingError({ ...plain, hasSubtasks: true }, project)).toBe(
      "hasSubtasks"
    );
    expect(subtaskNestingError({ ...plain, recurring: true }, project)).toBe(
      "recurring"
    );
    expect(
      subtaskNestingError(plain, { ...project, seriesMasterId: "project" })
    ).toBe("recurring");
  });
});
