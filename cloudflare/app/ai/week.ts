/**
 * Which week, and which of its two schedules, an AI means (Apex AgentWeeks, AgentSchedules), and that week
 * as its screen reads it (AgentChecks).
 */
import type { SeasonSetup } from "../../../screens/records/setup.ts";
import { fold } from "../door/choices-merge.ts";
import { draftOf } from "../door/here.ts";
import { manualDraftOf } from "../door/manual-draft.ts";
import { asSeen } from "../door/restore.ts";
import { setupWordsOf, type Words } from "../door/words.ts";
import { namesSaid, oneNamed } from "./names.ts";
import { textIn, type Body, type Opened } from "./opened.ts";
import { changedSince, Refused } from "./refused.ts";
import { seasonCalled } from "./seasons.ts";

const [GENERATED, MANUAL] = ["Generated Schedule", "Manual Build"];

/** Who and where, as every address about a week takes it. */
export const WEEK_FIELDS = ["season", "week", "program", "schedule"] as const;

export interface WeekAsked {
  readonly setup: SeasonSetup;
  readonly words: Words;
  readonly week: { readonly id: string; readonly name: string };
  readonly program: { readonly id: string; readonly name: string };
  readonly isManual: boolean;
  /** "Generated Schedule" or "Manual Build". */
  readonly screen: string;
  /** Its schedule's id. */
  readonly draft: string;
}

const nameOf = ({ name }: { readonly name: string }): string => name;

function weekIn(
  { season, weeks }: SeasonSetup,
  asked: string,
  { sIn, pIn }: Words
): WeekAsked["week"] {
  if (asked === "") {
    throw new Refused("Say which week (week).");
  }
  return oneNamed(weeks, asked, {
    nameOf,
    things: pIn("Week"),
    none: () =>
      `There is no ${sIn("Week")} called "${asked.slice(0, 80)}" in ${season.name}. ${
        weeks.length === 0
          ? `It has no ${pIn("Week")} yet.`
          : `Its ${pIn("Week")}: ${weeks.map(nameOf).join(", ")}.`
      }`
  });
}

function programIn(
  { season, programs }: SeasonSetup,
  asked: string,
  { sIn, pIn }: Words
): WeekAsked["program"] {
  const [only, ...more] = programs;
  if (asked !== "") {
    return oneNamed(programs, asked, {
      nameOf,
      things: pIn("Program"),
      none: () =>
        `There is no ${sIn("Program")} called "${asked.slice(0, 80)}" that you can see. ${namesSaid(pIn("Program"), programs.map(nameOf))}`
    });
  }
  if (only !== undefined && more.length === 0) {
    return only;
  }
  throw new Refused(
    only === undefined
      ? `${season.name} has no ${pIn("Program")} yet.`
      : `Say which ${sIn("Program")} (program): ${programs.map(nameOf).join(", ")}.`
  );
}

/** Whether the schedule asked for is Manual Build's; null when none was named. */
function isManualAsked(asked: string): boolean | null {
  if (asked === "") {
    return null;
  }
  const isManual = fold(asked) === fold(MANUAL);
  if (!isManual && fold(asked) !== fold(GENERATED)) {
    throw new Refused(
      `There is no schedule called "${asked.slice(0, 80)}". Say ${GENERATED} or ${MANUAL} (schedule).`
    );
  }
  return isManual;
}

/**
 * The week asked for and its schedule; one the week doesn't have is refused, and with both, neither is
 * picked. `never`: what a week not built yet has none of, for a read to say.
 */
export async function weekAsked(
  on: Opened,
  body: Body,
  never?: string
): Promise<WeekAsked> {
  const { here } = on;
  const setup = await seasonCalled(on, textIn(body, "season"));
  on.uses(setup.season.name);
  const words = setupWordsOf(await here.camp.campWords());
  const week = weekIn(setup, textIn(body, "week"), words);
  const program = programIn(setup, textIn(body, "program"), words);
  const built = draftOf(program.id, week.id);
  const generated = (await here.schedules()).find(({ id }) => id === built)?.id;
  const manual = manualDraftOf(here, program.id, week.id)?.id;
  const asked = isManualAsked(textIn(body, "schedule"));
  if (asked === null && generated !== undefined && manual !== undefined) {
    throw new Refused(
      `${week.name} has a ${GENERATED} and a ${MANUAL} for ${program.name}. Say which (schedule): ${GENERATED} or ${MANUAL}.`
    );
  }
  const isManual = asked ?? manual !== undefined;
  const draft = isManual ? manual : generated;
  if (draft === undefined) {
    throw new Refused(
      isManual
        ? `${week.name} hasn't been started on ${MANUAL} for ${program.name} yet.`
        : `${week.name} hasn't been built for ${program.name} yet${never === undefined ? "." : `, so it has no ${never}.`}`
    );
  }
  const screen = isManual ? MANUAL : GENERATED;
  return { setup, words, week, program, isManual, screen, draft };
}

const SAY_SEEN =
  "Say what the week was when you read it (seen), as read_week_checks gives it, so a change someone made since isn't undone.";

/** The week as the AI read it: left out it is asked for, never read here in its place (AgentSeen). */
export function ticketIn(body: Body, field: string): string {
  const seen = textIn(body, field);
  if (seen === "") {
    throw new Refused(SAY_SEEN);
  }
  return seen;
}

/** Refuses a change to a built week someone saved since it was read. The save itself looks again. */
export async function refuseUnlessAsSeen(
  { here }: Opened,
  { draft }: WeekAsked,
  seen: string
): Promise<void> {
  if (!asSeen(await here.ofSchedule(draft), seen)) {
    throw changedSince();
  }
}

/** What the week's screen reads: its schedule, its setup, what setup changed since, and the lines accepted. */
export async function readWeek(
  { call }: Opened,
  asked: WeekAsked
): Promise<object> {
  const { setup, week, program, isManual, draft } = asked;
  const which = { programId: program.id, weekId: week.id };
  const sent = { scheduleId: draft };
  return {
    setup: await call("SeasonSetupController.getSeasonSetupInCamp", {
      seasonId: setup.season.id
    }),
    labels: await call("SeasonSetupController.getLabels", {}),
    ...(isManual
      ? { draft: await call("ManualBuildController.getDraft", which) }
      : {
          inputs: await call("GeneratedScheduleController.getInputs", which)
        }),
    setup_changes: await call("SetupMatchController.getSetupChanges", sent),
    accepted: await call("WeekAccepts.accepted", sent),
    week_name: week.name
  };
}
