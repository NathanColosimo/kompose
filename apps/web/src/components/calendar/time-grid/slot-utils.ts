"use client";

const HOURS = Array.from({ length: 24 }, (_, i) => i);

export function getHoursRange(): number[] {
  return HOURS;
}
