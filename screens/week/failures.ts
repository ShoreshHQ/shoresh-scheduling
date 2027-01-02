/**
 * What a person reads when something didn't happen: what didn't, then why, in the words of today's
 * screens (force-app/main/default/lwc/errors, generatedSchedule, and the server's own refusals).
 */
import type { Failure, Problem } from "../records/failure.ts";
import type { CampWeek, Item } from "../records/records.ts";
import type { CampWords } from "./camp-words.ts";
import type { LockChoice } from "./offers.ts";

const TRY_AGAIN = "Try again.";
/** A save that was done, and can't be shown (CORE-6.25). */
export const DONE_UNSHOWN =
  "Done, but the screen couldn't show it yet. Reload the page.";
/** A file this page needs went with an update (cloudflare/page/core-in-background.ts). */
export const UPDATED = "Shoresh was updated. Reload the page.";
export const CHANGED_SINCE =
  "Someone else changed this schedule since you opened it.";

/** Why, when it is about the person or the camp's Shoresh and not this week. */
export const ABOUT_THE_PERSON: Readonly<Record<string, string>> = {
  signInNeeded: "Sign in to use Shoresh. If you just did, reload the page.",
  cantCheckSignIn:
    "Shoresh can't check your sign-in right now. Try again in a minute.",
  signInNotSetUp:
    "Shoresh isn't ready to use yet. Ask whoever looks after Shoresh at your camp to finish setting it up.",
  notOnTheList:
    "You're signed in, but you don't have access to Shoresh. Ask whoever looks after Shoresh at your camp to add you.",
  notAllowed: "Only a Shoresh admin at your camp can do that.",
  fromAnotherSite:
    "That didn't come from Shoresh's own page, so nothing was done. Open Shoresh and try again.",
  savedByNewerVersion:
    "A newer Shoresh saved this. Reload the page to use the newer one.",
  appUpdated: UPDATED
};

/** Why a week can't be opened, when it is about the week. */
const ABOUT_THE_WEEK: Readonly<Record<string, string>> = {
  noSuchWeek: "That week isn't in Shoresh any more.",
  weekNotStarted: "That week has no schedule yet."
};

export function needsFreshPage(failure: Failure): boolean {
  return (
    failure.kind === "refused" &&
    ["signInNeeded", "savedByNewerVersion", "appUpdated"].includes(
      failure.problem.says
    )
  );
}

function whyOf(failure: Exclude<Failure, { kind: "noAnswer" }>): string {
  if (failure.kind === "unexplained") {
    return failure.code === undefined
      ? TRY_AGAIN
      : `${TRY_AGAIN} For support: ${failure.code}.`;
  }
  return ABOUT_THE_PERSON[failure.problem.says] ?? TRY_AGAIN;
}

export function notOpened(failure: Failure): string {
  if (failure.kind === "noAnswer") {
    return "Shoresh didn't answer, so the week couldn't be opened. Check your connection and try again.";
  }
  const { says, field } =
    failure.kind === "refused" ? failure.problem : { says: "" };
  if (field !== undefined) {
    // What was asked for can't be a week's: an address cut short or typed wrong.
    return "That week isn't in Shoresh.";
  }
  const aboutTheWeek = ABOUT_THE_WEEK[says];
  if (aboutTheWeek !== undefined) {
    return aboutTheWeek;
  }
  return `The week couldn't be opened. ${whyOf(failure)}`;
}

/** A week not generated because the core couldn't be started. */
export function notGenerated(failure: Failure, week: string): string {
  const why =
    failure.kind === "noAnswer"
      ? "Shoresh didn't answer. Check your connection and try again."
      : whyOf(failure);
  return `${week} wasn't generated. ${why}`;
}

/** The cell a refusal is about: "Bunk 1 · Monday · Period 2", or "" when it names none. */
function cellIn(
  problem: Problem,
  week: CampWeek,
  dayName: (date: string) => { readonly long: string }
): string {
  const day = week.schedule.days.find(({ date }) => date === problem["day"]);
  const group = day?.groups.find(({ id }) => id === problem["group"]);
  const block = day?.blocks.find(({ id }) => id === problem["timeBlock"]);
  return day === undefined || group === undefined || block === undefined
    ? ""
    : `${group.name} · ${dayName(day.date).long} · ${block.name}`;
}

/** A built week that wasn't saved, or may not have been. */
export function notSaved(
  failure: Failure,
  week: CampWeek,
  words: CampWords,
  dayName: (date: string) => { readonly long: string }
): string {
  const { name } = week.week;
  if (failure.kind === "noAnswer") {
    return `Shoresh can't tell whether ${name} was saved.`;
  }
  if (failure.kind === "changedSince") {
    return failure.problem.says === "setupChangedSince"
      ? `Setup changed since you opened this ${words.oneIn("Week")}.`
      : CHANGED_SINCE;
  }
  if (failure.kind === "refused") {
    const cell = cellIn(failure.problem, week, dayName);
    if (failure.problem.says === "cellLocked" && cell !== "") {
      return `${name} isn't saved. Locked: ${cell}`;
    }
    if (failure.problem.says === "cellByHand" && cell !== "") {
      return `${name} isn't saved. Changed by hand: ${cell}. Reload the page and try again.`;
    }
    if (failure.problem.says === "requestTooBig") {
      return `${name} isn't saved. It holds more than Shoresh can save at once.`;
    }
  }
  return `${name} isn't saved. ${whyOf(failure)}`;
}

/** How a change's own words begin, and the same while it was being made. */
const DOING = [
  ["Placed ", "placing "],
  ["Moved ", "moving "],
  ["Swapped ", "swapping "],
  ["Cleared ", "clearing "]
] as const;

/** "Placed Swim · Bunk 1 · Monday · Period 2" as "placing Swim for Bunk 1, Monday, Period 2". */
function doing(label: string): string {
  const parts = label.split(" · ");
  const [did, now] =
    DOING.find(([start]) => label.startsWith(start)) ?? ([] as const);
  if (did === undefined) {
    return `your change (${parts.join(", ")})`;
  }
  const [what = "", ...where] = parts;
  const thing = `${now}${what.slice(did.length)}`;
  return did === "Placed " && where.length > 0
    ? `${thing} for ${where.join(", ")}`
    : [thing, ...where].join(", ");
}

const READ_AGAIN =
  "The week is read again: check it before making the change again.";

function whyNotChanged(
  failure: Exclude<Failure, { kind: "noAnswer" }>
): string {
  return failure.kind === "changedSince" ? CHANGED_SINCE : whyOf(failure);
}

/**
 * A change made by hand that wasn't saved, or may not have been. `label`: its own words; `items`:
 * what it would have put in the week.
 */
export function notChanged(
  label: string,
  failure: Failure,
  items: readonly Item[]
): string {
  if (failure.kind === "noAnswer") {
    return `Shoresh can't tell whether ${doing(label)} was saved. ${READ_AGAIN}`;
  }
  const gone =
    failure.kind === "refused" && failure.problem.says === "notSetUp"
      ? items.find(({ id }) => id === failure.problem["activity"])
      : undefined;
  const why =
    gone === undefined
      ? whyNotChanged(failure)
      : `${gone.name} was not found. It may have been deleted.`;
  return `Your change wasn't saved: ${label}. ${why}`;
}

/** A Lock or Unlock that wasn't made, or may not have been. */
export function notLocked(choice: LockChoice, failure: Failure): string {
  const done = choice.change.lock ? "locked" : "unlocked";
  return failure.kind === "noAnswer"
    ? `Shoresh can't tell whether ${choice.name} was ${done}. ${READ_AGAIN}`
    : `${choice.name} wasn't ${done}. ${whyNotChanged(failure)}`;
}

/** A Lock or Unlock not sent: it waited behind a save after which the week couldn't be read. */
export function notLockedUnread(choice: LockChoice): string {
  const done = choice.change.lock ? "locked" : "unlocked";
  return `${choice.name} wasn't ${done}: the week couldn't be read again. Reload the page and try again.`;
}

/** A change refused as changed since, on a week that couldn't be read after a done save. */
export function notChangedUnread(label: string): string {
  return `Your change wasn't saved: ${label}. Shoresh can't tell what the week holds now. Reload the page and try again.`;
}
