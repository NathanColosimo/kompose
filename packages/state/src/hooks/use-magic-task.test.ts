/// <reference types="bun" />

import { expect, test } from "bun:test";
import { endsInHalfADateWord } from "./use-magic-task";

test("only a date word that isn't finished is one to wait for", () => {
  for (const text of ["Lunch satu", "Lunch Frid", "Trip wed-fr", "Gym ever"]) {
    expect(endsInHalfADateWord(text)).toBe(true);
  }
  for (const text of [
    // Read as they are.
    "Lunch sat",
    "Lunch tomo",
    "Lunch may",
    "Lunch saturday",
    "Gym every week",
    "Dinner christmas eve",
    // Not a date's.
    "Lunch with Sam",
    "Gym for 30m",
    // Nothing is shown yet that could go away.
    "Satu",
  ]) {
    expect(endsInHalfADateWord(text)).toBe(false);
  }
});
