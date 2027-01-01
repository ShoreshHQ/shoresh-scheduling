/**
 * Which week, and which of its two schedules, an AI means (Apex AgentWeeks, AgentSchedules), and that week
 * as its screen reads it (AgentChecks).
 */
import type { SeasonSetup } from "../../../screens/records/setup.ts";
import { fold } from "../door/choices/choices-merge.ts";
import { draftOf } from "../door/shared/here.ts";
import { manualDraftOf } from "../door/week/manual-draft.ts";
import { asSeen } from "../door/published/restore.ts";
import { setupWordsOf, type Words } from "../door/shared/words.ts";
import { notNamed, oneNamed } from "./names.ts";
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
  const things = pIn("Week");
  return oneNamed(weeks, asked, nameOf, {
    one: sIn("Week"),
    things,
    where: ` in ${season.name}`,
    there:
      weeks.length === 0
        ? `It has no ${things} yet.`
        : `Its ${things}: ${weeks.map(nameOf).join(", ")}.`
  });
}

function programIn(
  { season, programs }: SeasonSetup,
  asked: string,
  { sIn, pIn }: Words
): WeekAsked["program"] {
  const [only, ...more] = programs;
  if (asked !== "") {
    return oneNamed(programs, asked, nameOf, {
      one: sIn("Program"),
      things: pIn("Program"),
      where: " that you can see"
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
    throw notNamed(asked, [], {
      one: "schedule",
      things: "schedules",
      there: `Say ${GENERATED} or ${MANUAL} (schedule).`
    });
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

/** The start of each `seen` of a camp that was put back: a week's count starts over there. */
const markOf = ({ putBack }: Opened): string =>
  putBack === null ? "" : `${putBack}.`;

/** A week's `seen` as an AI is given it. */
export const seenOut = (on: Opened, seen: unknown): string | null =>
  typeof seen === "string" ? `${markOf(on)}${seen}` : null;

/**
 * The week as the AI read it, as its screen's own save takes it. Left out it is asked for, never read here in
 * its place (AgentSeen). Refused when someone saved the week, or the camp was put back, since; the save
 * itself looks again.
 */
export async function seenIn(
  on: Opened,
  { draft }: WeekAsked,
  body: Body,
  field: string
): Promise<string> {
  const given = textIn(body, field);
  if (given === "") {
    throw new Refused(SAY_SEEN);
  }
  const mark = markOf(on);
  const seen = given.slice(mark.length);
  if (
    !given.startsWith(mark) ||
    !asSeen(await on.here.ofSchedule(draft), seen)
  ) {
    throw changedSince();
  }
  return seen;
}

/** What the week's screen reads: its schedule, its setup, what setup changed since, and the lines accepted. */
export async function readWeek(on: Opened, asked: WeekAsked): Promise<object> {
  const { call } = on;
  const { setup, week, program, isManual, draft } = asked;
  const which = { programId: program.id, weekId: week.id };
  const sent = { scheduleId: draft };
  const inputs = isManual
    ? null
    : await call("GeneratedScheduleController.getInputs", which);
  return {
    setup: await call("SeasonSetupController.getSeasonSetupInCamp", {
      seasonId: setup.season.id
    }),
    labels: await call("SeasonSetupController.getLabels", {}),
    ...(inputs === null
      ? { draft: await call("ManualBuildController.getDraft", which) }
      : { inputs: { ...inputs, revision: seenOut(on, inputs["revision"]) } }),
    setup_changes: await call("SetupMatchController.getSetupChanges", sent),
    accepted: await call("WeekAccepts.accepted", sent),
    week_name: week.name
  };
}
