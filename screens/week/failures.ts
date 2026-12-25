/**
 * What a person reads when something didn't happen: what didn't, then why, in the words of today's
 * screens (force-app/main/default/lwc/errors, generatedSchedule, and the server's own refusals).
 */
import type { Failure, Problem } from "../records/failure.ts";
import type { CampWeek } from "../records/records.ts";
import type { CampWords } from "./camp-words.ts";

const TRY_AGAIN = "Try again.";

/** Why, when it is about the person or the camp's Shoresh and not this week. */
const ABOUT_THE_PERSON: Readonly<Record<string, string>> = {
  signInNeeded: "Sign in to use Shoresh. If you just did, reload the page.",
  cantCheckSignIn:
    "Shoresh can't check your sign-in right now. Try again in a minute.",
  notSetUp:
    "Shoresh isn't ready to use yet. Ask whoever looks after Shoresh at your camp to finish setting it up.",
  notOnTheList:
    "You're signed in, but you don't have access to Shoresh. Ask whoever looks after Shoresh at your camp to add you.",
  notAllowed: "Only a Shoresh admin at your camp can do that.",
  fromAnotherSite:
    "That didn't come from Shoresh's own page, so nothing was done. Open Shoresh and try again.",
  savedByNewerVersion:
    "A newer Shoresh saved this. Reload the page to use the newer one."
};

/** Why a week can't be opened, when it is about the week. */
const ABOUT_THE_WEEK: Readonly<Record<string, string>> = {
  noSuchWeek: "That week isn't in Shoresh any more.",
  weekNotStarted: "That week has no schedule yet.",
  otherProgramsNotReadYet:
    "This season has more than one program, and Shoresh can't build those here yet."
};

export function needsFreshPage(failure: Failure): boolean {
  return (
    failure.kind === "refused" &&
    ["signInNeeded", "savedByNewerVersion"].includes(failure.problem.says)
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
      : "Someone else changed this schedule since you opened it.";
  }
  if (failure.kind === "refused") {
    const cell = cellIn(failure.problem, week, dayName);
    if (failure.problem.says === "cellLocked" && cell !== "") {
      return `${name} isn't saved. ${cell} is locked.`;
    }
    if (failure.problem.says === "requestTooBig") {
      return `${name} isn't saved. It holds more than Shoresh can save at once.`;
    }
  }
  return `${name} isn't saved. ${whyOf(failure)}`;
}
