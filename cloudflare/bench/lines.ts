/** What the speed of a large camp is measured on (bench/speed.ts, bench/speed-chrome.ts). */
import type { Summer } from "./big-camp.ts";

export interface Line {
  readonly name: string;
  /** Megabits a second each way, and milliseconds there and back; null: as fast as this computer. */
  readonly up: number | null;
  readonly down: number | null;
  readonly ms: number;
}
export const LINES: readonly Line[] = [
  { name: "no line", up: null, down: null, ms: 0 },
  { name: "fast line (100 down, 20 up)", up: 20, down: 100, ms: 20 },
  { name: "camp line (10 down, 3 up)", up: 3, down: 10, ms: 40 }
];

export const middle = (numbers: readonly number[]): number =>
  [...numbers].sort((a, b) => a - b)[Math.floor(numbers.length / 2)] ?? 0;

/**
 * The summer with its elective set on its weeks, where its seats are (Tuesday and Thursday, period 5), and
 * with no limit of seats, so that Assign takes every camper.
 */
export function atTheSet(one: Summer): Summer {
  const setup = one.season.setup as {
    electiveSets: { id: string; name: string }[];
    offerings: object[];
  };
  const [set] = setup.electiveSets;
  if (set === undefined) {
    throw new Error("the made-up camp has no electives");
  }
  return {
    ...one,
    season: {
      ...one.season,
      setup: {
        ...setup,
        offerings: setup.offerings.map((offering) => ({
          ...offering,
          seats: null,
          noSeatLimit: true
        }))
      }
    },
    weeks: one.weeks.map((week) => ({
      ...week,
      days: week.days.map((day, d) => {
        if (d !== 1 && d !== 3) {
          return day;
        }
        const at = day.blocks.findIndex(({ id }) => id === "period-period-5");
        const items = [
          ...day.items,
          { kind: "E" as const, id: set.id, name: set.name }
        ];
        return {
          ...day,
          items,
          rows: day.rows.map((row) =>
            row
              .split(",")
              .map((cell, b) => (b === at ? String(items.length) : cell))
              .join(",")
          )
        };
      })
    }))
  };
}
