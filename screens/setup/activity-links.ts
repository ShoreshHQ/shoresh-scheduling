/**
 * What an activity links to: its location and its rain plan (another activity). Salesforce refuses
 * a link across seasons (`ActivityTriggerHandler`), a rain plan that is itself outdoors, and an
 * activity that is its own rain plan (`ActivityDetails.ownRainPlanProblem`). Order, as Salesforce
 * meets them: its own rain plan is refused first, alone and unnamed, before anything is written
 * (`ScreenSaves.refuseWhatCannotBeSaved`); then the write's triggers say the outdoor rain plan and
 * then each other-season link, named.
 */
import { otherSeason, sameSeason } from "./links.ts";
import { named } from "./names.ts";
import type { SetupWords } from "./words.ts";

export interface ActivityLinks {
  readonly id: string | null;
  readonly name: string;
  readonly season: string;
  readonly outdoor: boolean;
  readonly location: string | null;
  readonly rainPlan: string | null;
}

/**
 * What the far end of a link is: its season and, for a rain plan, whether it is outdoors as this
 * same save leaves it (`outdoorsAfterSave`: its own change counts when it is saved with this one,
 * else the value saved).
 */
export interface LinkTargets {
  readonly locationSeason: string | null;
  readonly rainPlanSeason: string | null;
  readonly rainPlanOutdoor: boolean;
}

export interface ActivityLinkRefusal {
  readonly field: "rainPlan" | "location";
  readonly says: string;
}

/** `ownRainPlanProblem`: "Choose a different rain plan: an activity cannot be its own." */
export function ownRainPlan(words: SetupWords): string {
  return `Choose a different ${words.sIn("RainPlan")}: an ${words.sIn("Activity")} cannot be its own.`;
}

/** `outdoorRainPlan`: "The rain plan has to be indoors. Pick an indoor one, or choose None." */
export function outdoorRainPlan(words: SetupWords): string {
  return `The ${words.sIn("RainPlan")} has to be indoors. Pick an indoor one, or choose None.`;
}

/**
 * The first thing refused about an activity's links, or none. `savedName`: the name a saved
 * activity has, which a refused rename is said with. `editing`: whether the save changes the
 * activity's own fields (a week tick or who-can-do-it row saved with it is no edit and its rain
 * plan is not looked at, `editsTheActivity`); `keepsRainPlans`: a copy or an undo puts rain plans
 * back as they were (`SetupWrite.keepsRainPlans`), so an outdoor one already chosen stays.
 */
export function activityLinkRefusal(
  activity: ActivityLinks,
  targets: LinkTargets,
  words: SetupWords,
  options: {
    readonly savedName?: string;
    readonly editing?: boolean;
    readonly keepsRainPlans?: boolean;
  } = {}
): ActivityLinkRefusal | null {
  const says = (message: string): string =>
    named(options.savedName ?? activity.name, message);
  if (activity.id !== null && activity.rainPlan === activity.id) {
    return { field: "rainPlan", says: ownRainPlan(words) };
  }
  if (
    activity.rainPlan !== null &&
    options.keepsRainPlans !== true &&
    options.editing !== false &&
    targets.rainPlanOutdoor
  ) {
    return { field: "rainPlan", says: says(outdoorRainPlan(words)) };
  }
  if (!sameSeason(activity.season, targets.locationSeason)) {
    return {
      field: "location",
      says: says(otherSeason(words, "Location", "Activity"))
    };
  }
  if (!sameSeason(activity.season, targets.rainPlanSeason)) {
    return {
      field: "rainPlan",
      says: says(otherSeason(words, "RainPlan", "Activity"))
    };
  }
  return null;
}
