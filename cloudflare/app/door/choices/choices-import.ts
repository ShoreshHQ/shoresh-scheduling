/**
 * Campers' choices brought in from a sheet the screen has read (Apex ChoicesImport): the campers, one
 * committed run for the set, week and schedule, and what each camper chose, all or none of it. What a
 * person changed by hand stays, and campers who aren't on the sheet keep theirs.
 */
import type { CampInTab, KeptRow } from "../shared/camp.ts";
import { campersAfter } from "./choices-campers.ts";
import {
  matched,
  oneSpaced,
  questions,
  refuseUnsettled
} from "./choices-match.ts";
import { areSame, isBlank, isByHand, merged } from "./choices-merge.ts";
import { activitiesAdded, pointed, readable } from "./choices-names.ts";
import {
  placeOf,
  refuseUnlessOpen,
  runAfter,
  schedulesOf,
  type Place
} from "./choices-place.ts";
import {
  reload,
  sheetIn,
  type Sheet,
  type SheetCamper
} from "./choices-sheet.ts";
import type { Camper, CamperChoices } from "../shared/elective-rows.ts";
import { byText, runsOn } from "../elective-run.ts";
import { refusalFromServer } from "../shared/errors.ts";
import type { Row } from "../shared/here.ts";
import { answersFor, answersKept } from "../import/import-answers.ts";
import { weeksIn } from "../import/import-lists.ts";
import { changing, newId } from "../shared/setup-edit.ts";
import { fullSetup, type FullSetup } from "../shared/setup-rows.ts";
import { setupWordsOf } from "../shared/words.ts";

/** Remembered answers about a name the season has no activity of. */
const ABOUT_NAMES = "choiceName|";
const MOST_QUESTION = 200;

const seasonGone = () =>
  refusalFromServer("That season is no longer there. Reload the page.");
function seasonIn({ seasonId }: Sheet): string {
  if (seasonId === null) {
    throw refusalFromServer("Choose the season first.");
  }
  return seasonId;
}

/** The season's elective sets with what each offers, its runs, and the answers about names. */
export async function choicesSetup(
  camp: CampInTab,
  seasonId: unknown
): Promise<Row> {
  const now = fullSetup(await camp.setup(seasonId, seasonGone()), camp);
  const schedules = schedulesOf(camp, now, await weeksIn(camp, now.season.id));
  return {
    sets: byText(
      now.electiveSets,
      ({ name, id }) => `${name.toLowerCase()} ${id}`
    ).map(({ id, name }) => ({
      id,
      name,
      activityIds: byText(
        now.offerings.filter(({ electiveSet }) => electiveSet === id),
        (one) => one.id
      ).map(({ activity }) => activity)
    })),
    runs: runsOn(camp, schedules).map((run) => ({
      id: run.id,
      name: run.name,
      setId: run.electiveSet,
      weekId: run.week,
      scheduleId: run.schedule,
      status: run.status,
      revision: run.revision
    })),
    answers: answersFor(camp).filter(({ key }) =>
      String(key).startsWith(ABOUT_NAMES)
    )
  };
}

const choicesIn = async (
  camp: CampInTab,
  run: string | undefined
): Promise<Map<string, CamperChoices>> => {
  const its = run === undefined ? [] : [run];
  await camp.bring(its);
  return new Map(
    camp.inRuns("camperChoices", its).map((one) => [one.camper, one])
  );
};

/** What bringing the sheet in would do (Apex ChoicesCheckCount). Nothing is saved. */
export async function checkChoices(
  camp: CampInTab,
  sent: unknown
): Promise<Row> {
  const sheet = sheetIn(sent);
  const season = await camp.setup(seasonIn(sheet), seasonGone());
  const weeks = await weeksIn(camp, season.season.id);
  const now = fullSetup(season, camp);
  const words = setupWordsOf(now.campWords);
  const { campers, run, finalRun } = placeOf(
    camp,
    { now, weeks, words },
    sheet
  );
  const matches = matched(camp, now, campers, words);
  const saved = await choicesIn(camp, run?.id);
  const here = matches.flatMap(({ row, camper }, index) =>
    camper === null ? [] : [{ row, camper, index, had: saved.get(camper.id) }]
  );
  const byHand = here.filter(({ had }) => had !== undefined && isByHand(had));
  return {
    runId: run?.id ?? null,
    runName: run?.name ?? finalRun,
    runRevision: run?.revision ?? null,
    isFinal: finalRun !== null,
    known: here.length,
    added: matches.filter((one) => one.camper === null && !one.isUnsettled)
      .length,
    handChanged: byHand.map(({ index }) => index),
    differs: byHand
      .filter(({ had, row }) => !areSame(had?.choices ?? [], row.choices ?? []))
      .map(({ index }) => index),
    renamed: here
      .filter(({ row, camper }) => isRenamed(row, camper))
      .map(({ index, camper }) => ({ index, savedName: camper.name })),
    notOnSheet: saved.size - here.filter(({ had }) => had !== undefined).length,
    whichCamper: await questions(camp, now, matches)
  };
}

/** Whether a number is saved under another name: Shoresh's is kept, and said. */
const isRenamed = (row: SheetCamper, camper: Camper): boolean =>
  !isBlank(row.name) &&
  oneSpaced(row.name).toLowerCase() !== oneSpaced(camper.name).toLowerCase();

/** Each camper's group is of the schedule's program, and of the division the sheet names for the row. */
function refuseOtherGroups(
  { groups, divisions }: FullSetup,
  { campers, schedule }: Pick<Place, "campers" | "schedule">
): void {
  const inProgram = new Set(
    divisions
      .filter(({ program }) => program === schedule.program)
      .map(({ id }) => id)
  );
  const divisionOf = new Map(
    groups
      .filter(({ division }) => inProgram.has(division))
      .map(({ id, division }) => [id, division])
  );
  const grouped = campers.flatMap((row) =>
    row.groupId === null ? [] : [{ row, division: divisionOf.get(row.groupId) }]
  );
  if (grouped.some(({ division }) => division === undefined)) {
    throw refusalFromServer(
      "A camper's group is not in this schedule's program. Reload the page."
    );
  }
  for (const { row, division } of grouped) {
    if (row.divisionId !== null && row.divisionId !== division) {
      throw reload(row, "the group is not in the row's division.");
    }
  }
}

const kept = (
  kind: "campers" | "camperChoices" | "electiveRuns",
  row: { readonly id: string }
): KeptRow => ({ kind, id: row.id, row });

/** Brings the sheet in: every row it makes goes with one change to setup, so all are kept or none. */
export async function bringInChoices(
  camp: CampInTab,
  clock: () => Date,
  sent: unknown
): Promise<Row> {
  const sheet = sheetIn(sent);
  const about = { of: seasonIn(sheet), gone: seasonGone() };
  const { answer } = await changing(camp, about, async (at) => {
    const { now, words, edit } = at;
    const season = now.season.id;
    const place = placeOf(camp, at, sheet);
    refuseUnlessOpen(place, sheet);
    const { byName, made } = activitiesAdded(
      at,
      place.set.id,
      sheet.addActivities ?? []
    );
    const choices = pointed(now, place, byName).map(readable);
    refuseOtherGroups(now, place);
    const matches = matched(camp, now, place.campers, words);
    refuseUnsettled(matches, words);
    const campers = campersAfter(camp, season, matches, words);
    const run = runAfter(place, sheet, season, clock().toISOString());
    const saved = await choicesIn(camp, place.run?.id);
    const rows = campers.map((camper, i) =>
      merged(
        saved.get(camper.id),
        {
          choices: choices[i] ?? [],
          group: place.campers[i]?.groupId ?? null
        },
        { id: newId(), run: run.id, camper: camper.id }
      )
    );
    edit.beside.push(
      ...campers.map((row) => kept("campers", row)),
      kept("electiveRuns", run),
      ...rows.map(({ row }) => kept("camperChoices", row)),
      ...answersKept(
        camp,
        { remember: aboutNames(sheet), forget: [], autoApplied: [] },
        clock
      )
    );
    return {
      runId: run.id,
      runName: run.name,
      campers: matches.length,
      added: matches.filter(({ camper }) => camper === null).length,
      handKept: rows.filter(({ isKept }) => isKept).length,
      activitiesAdded: made
    };
  });
  return answer;
}

/** Only what was answered about names. */
const aboutNames = ({ remember }: Sheet) =>
  remember.flatMap(({ question, answer }) =>
    question.startsWith(ABOUT_NAMES) && answer !== null && !isBlank(answer)
      ? [
          {
            question: question.slice(0, MOST_QUESTION).toWellFormed(),
            answer,
            shape: null,
            wasSuggested: false
          }
        ]
      : []
  );
