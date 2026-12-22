/// <reference types="bun" />

import { expect, test } from "bun:test";
import { matchParts } from "./match-parts";

const plain = (text: string) => ({ isMatch: false, text });
const match = (text: string) => ({ isMatch: true, text });

test("cuts a text at each place the search is found", () => {
  expect(matchParts("Book flights, then book a hotel", "book")).toEqual([
    match("Book"),
    plain(" flights, then "),
    match("book"),
    plain(" a hotel"),
  ]);
  expect(matchParts("Call the bank", " BANK ")).toEqual([
    plain("Call the "),
    match("bank"),
  ]);
});

test("marks the words where they are, or only the whole text where it is", () => {
  expect(matchParts("Denver trip plan", "plan  denver")).toEqual([
    match("Denver"),
    plain(" trip "),
    match("plan"),
  ]);
  expect(matchParts("Drop the car at the garage", "the garage")).toEqual([
    plain("Drop the car at "),
    match("the garage"),
  ]);
  // The longer of two words that start at the same place.
  expect(matchParts("Planning", "plan planning")).toEqual([match("Planning")]);
});

test("a blank search, or one not found, leaves the text whole", () => {
  expect(matchParts("Call the bank", "  ")).toEqual([plain("Call the bank")]);
  expect(matchParts("Call the bank", "dentist")).toEqual([
    plain("Call the bank"),
  ]);
  expect(matchParts("", "bank")).toEqual([plain("")]);
});

test("matches across accents, and keeps the text's own letters", () => {
  expect(matchParts("Réserver le café", "cafe")).toEqual([
    plain("Réserver le "),
    match("café"),
  ]);
  // An accent written as its own character stays with its letter.
  expect(matchParts("café list", "café")).toEqual([
    match("café"),
    plain(" list"),
  ]);
  expect(matchParts("😀 Émile", "emi")).toEqual([
    plain("😀 "),
    match("Émi"),
    plain("le"),
  ]);
});

test("the parts always join back into the text", () => {
  for (const [text, search] of [
    ["aaaa", "aa"],
    ["İstanbul trip", "i"],
    ["Straße", "SS"],
    ["Émile at the café", "cafe e"],
  ] as const) {
    expect(
      matchParts(text, search)
        .map((part) => part.text)
        .join("")
    ).toBe(text);
  }
});
