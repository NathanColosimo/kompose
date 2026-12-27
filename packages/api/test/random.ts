import { test } from "bun:test";

/** Seeded choices (the "minimal standard" generator), the same on every run. */
export class Random {
  private state = 20_261_227;

  int(min: number, max: number): number {
    this.state = (this.state * 48_271) % 2_147_483_647;
    return min + Math.floor((this.state / 2_147_483_647) * (max - min + 1));
  }
  pick<const T>(values: readonly T[]): T {
    return values[this.int(0, values.length - 1)] as T;
  }
  maybe<T>(make: () => T): T | undefined {
    return this.int(0, 3) === 0 ? undefined : make();
  }
  list<T>(min: number, max: number, make: () => T): T[] {
    return Array.from({ length: this.int(min, max) }, make);
  }
}

/** Checks a rule on 300 inputs, and names the first input that breaks it. */
export function loop<T>(
  name: string,
  make: (random: Random) => T,
  rule: (input: T) => void
) {
  test(name, () => {
    const random = new Random();
    for (let run = 1; run <= 300; run += 1) {
      const input = make(random);
      try {
        rule(input);
      } catch (error) {
        const shown = JSON.stringify(input);
        throw new Error(`Input ${run}: ${shown}\n${error}`, { cause: error });
      }
    }
  });
}
