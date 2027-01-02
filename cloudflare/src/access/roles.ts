/**
 * Who may do what: Shoresh's roles for people, as they are on Salesforce
 * (docs/conversion/core.md, section 5). This table is the only place that says it, and `rightsOf`
 * the only thing that reads it.
 *
 * - `scheduler` is Salesforce's Shoresh Scheduler permission set: everything the screens offer.
 * - `admin` is the camp's Salesforce admin: accepts the terms, chooses who may use Shoresh, and opens
 *   a camp file, which replaces the camp, published weeks and all.
 */
export type Role = "admin" | "scheduler";

export type Action =
  "seeCamp" | "changeCamp" | "acceptTerms" | "choosePeople" | "openCampFile";

const MAY: Readonly<Record<Role, Readonly<Record<Action, boolean>>>> = {
  admin: {
    seeCamp: true,
    changeCamp: true,
    acceptTerms: true,
    choosePeople: true,
    openCampFile: true
  },
  scheduler: {
    seeCamp: true,
    changeCamp: true,
    acceptTerms: false,
    choosePeople: false,
    openCampFile: false
  }
};

export function rightsOf(role: Role): Readonly<Record<Action, boolean>> {
  return MAY[role];
}

/** The role a kept word names; null for any other word, so a slip never lets anyone in. */
export function roleNamed(word: string): Role | null {
  return word === "admin" || word === "scheduler" ? word : null;
}
