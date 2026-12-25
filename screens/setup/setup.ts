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

/** The other kinds of setup (`setupKinds`), and the fields their rules need that it doesn't hold yet. */
export type Location = Of<typeof setupKinds.locations>;
export type Eligibility = Of<typeof setupKinds.eligibilities>;
export type OffTime = Of<typeof setupKinds.offTimes>;
export type StaffMember = Of<typeof setupKinds.staffMembers>;
export type Leader = Of<typeof setupKinds.leaders>;
export type ElectiveSet = Of<typeof setupKinds.electiveSets>;
export type WeekException = Of<typeof setupKinds.weekExceptions>;

/**
 * A fixed activity as the rules see it: `setupKinds` holds its name, place and order only; its
 * length and time block are in Salesforce today (`FixedActivity__c`), so the rules ask for them here.
 */
export interface FixedActivity {
  readonly id: string;
  readonly name: string;
  readonly location: string | null;
  readonly length: number | null;
  readonly timeBlock: string | null;
  readonly sortOrder: number | null;
}

/** A recurring activity: a fixed one on the days ticked. */
export interface RecurringActivity extends FixedActivity {
  readonly days: readonly Weekday[];
}

/** An offering as the rules see it: `setupKinds` leaves out `minimumToRun`. */
export interface Offering {
  readonly id: string;
  readonly electiveSet: string;
  readonly activity: string;
  readonly proposed: boolean;
  readonly seats: number | null;
  readonly noSeatLimit: boolean;
  readonly minimumToRun: number | null;
}

/** One of the camp's own words for a term (`CampLabel__c`). */
export interface CampLabel {
  readonly id: string;
  readonly term: string;
  readonly singular: string;
  readonly plural: string;
}
