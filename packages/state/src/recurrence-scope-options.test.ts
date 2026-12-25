import { describe, expect, test } from "bun:test";
import type { EventSaveChanges } from "./recurrence-scope-options";
import {
  chosenScope,
  eventSaveDescription,
  eventSaveDisabledScopes,
} from "./recurrence-scope-options";

const unchanged: EventSaveChanges = {
  calendarMoved: false,
  dateMoved: false,
  patternChanged: false,
  seriesRuleLoaded: true,
};

describe("event save scopes", () => {
  test("offers all three scopes for an edit", () => {
    expect(eventSaveDisabledScopes(unchanged)).toEqual({});
  });
  test("a changed repeat cannot apply to one occurrence", () => {
    const disabled = eventSaveDisabledScopes({
      ...unchanged,
      patternChanged: true,
    });
    expect(chosenScope(null, "this", disabled)).toBe("following");
    expect(disabled).toEqual({ this: true });
  });
  test("a day move cannot apply to the entire series", () => {
    expect(eventSaveDisabledScopes({ ...unchanged, dateMoved: true })).toEqual({
      all: true,
    });
  });
  test("a new day outside the repeat leaves only this occurrence", () => {
    const moved = { ...unchanged, dateMoved: true, patternLost: true };
    expect(eventSaveDisabledScopes(moved)).toEqual({
      all: true,
      following: true,
    });
    expect(eventSaveDescription(moved)).toContain("only this occurrence");
  });
  test("a calendar move applies to the entire series", () => {
    expect(
      eventSaveDisabledScopes({ ...unchanged, calendarMoved: true })
    ).toEqual({ following: true, this: true });
  });
  test("what's left of a series that ends can move alone", () => {
    const ended = { ...unchanged, patternChanged: true, repeatRemoved: true };
    const moved = { ...ended, calendarMoved: true };
    expect(eventSaveDisabledScopes(moved)).toEqual({ this: true });
    // Whatever else changed, it says which events go.
    expect(eventSaveDescription(moved)).toBe(eventSaveDescription(ended));
    expect(eventSaveDescription({ ...moved, dateMoved: true })).toContain(
      "removes every later event"
    );
  });
  test("waits for the series before saving", () => {
    expect(
      eventSaveDisabledScopes({ ...unchanged, seriesRuleLoaded: false })
    ).toEqual({ all: true, following: true, this: true });
  });
  test("keeps the user's available choice", () => {
    expect(chosenScope("all", "this", {})).toBe("all");
    expect(chosenScope("all", "this", { all: true })).toBe("this");
  });
});
