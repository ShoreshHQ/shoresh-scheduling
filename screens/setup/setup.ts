/**
 * What a season's setup holds that this first version sets up, as plain records in Shoresh's own
 * terms (the fields of `records/records.ts`). `programs` and each row's program are here because
 * `CampWeek` holds one program at a time and setup holds them all.
 */
import type { Of } from "../records/shape.ts";
import type { setupKinds } from "../records/records.ts";
import type { Weekday } from "./weekdays.ts";

export type Division = Of<typeof setupKinds.divisions> & {
  readonly program: string;
};
export type Group = Of<typeof setupKinds.groups>;
export type TimeBlock = Of<typeof setupKinds.timeBlocks> & {
  readonly program: string;
};
export type Activity = Of<typeof setupKinds.activities>;

export interface Season {
  readonly id: string;
  readonly name: string;
  readonly startDate: string;
  readonly endDate: string;
  readonly numberedDays: boolean;
  readonly shrinkShortWeek: boolean;
}

export interface Program {
  readonly id: string;
  readonly name: string;
  readonly days: readonly Weekday[];
  readonly sortOrder: number | null;
}

export interface Week {
  readonly id: string;
  readonly name: string;
  readonly startDate: string;
  readonly endDate: string;
  readonly sortOrder: number | null;
}

/** The season's setup, the kinds this version sets up. */
export interface Setup {
  readonly season: Season;
  readonly weeks: readonly Week[];
  readonly programs: readonly Program[];
  readonly divisions: readonly Division[];
  readonly groups: readonly Group[];
  readonly timeBlocks: readonly TimeBlock[];
  readonly activities: readonly Activity[];
}
