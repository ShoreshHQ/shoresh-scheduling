/**
 * Deleting a row of setup: what to ask first, or why it can't be yet, and the delete (Apex SetupDelete).
 * A delete is held to its question: once the camp would ask another one, nothing is deleted.
 */
import { setupKind } from "c/setupKinds";
import {
  archivedRefusal,
  BRING_IT_BACK
} from "../../../../screens/setup/season.ts";
import { sayWeekday } from "../../../../screens/setup/day-words.ts";
import type { Sent } from "../shared/calls.ts";
import type { CampInTab } from "../shared/camp.ts";
import {
  changedFromServer,
  refusalFromServer,
  refuseTheRest,
  stillUsed
} from "../shared/errors.ts";
import type { Term } from "../shared/fields.ts";
import { schedulesNow, type Built, type Here } from "../shared/here.ts";
import { listed, type Listed } from "../shared/version-rows.ts";
import { changing, found, type Whole } from "../shared/setup-edit.ts";
import { runsIn, runsOfSeason } from "../elective-uses.ts";
import { isWhoASetIsFor, whyInUse } from "./setup-in-use.ts";
import {
  fullSetup,
  knownToCamp,
  type FullSetup
} from "../shared/setup-rows.ts";
import { goesWithSeason, inSeason } from "../import/season-contents.ts";
import { isNamedIn } from "./setup-placed.ts";
import { andList, setupWordsOf, type Words } from "../shared/words.ts";

export const ASKED_SINCE =
  "Something changed since you were asked. Look again, then delete.";

interface Preview {
  readonly refusal: string | null;
  readonly label: string;
  readonly confirmLabel: string | null;
  readonly message: string | null;
  readonly lines: readonly string[] | null;
  readonly archivable: boolean;
}

const gone = (): ReturnType<typeof refusalFromServer> =>
  refusalFromServer("That is no longer there. Reload the page.");

function toDelete(now: FullSetup, id: unknown): { term: Term; row: Whole } {
  const there = found(now, id);
  if (there === null) {
    throw gone();
  }
  if (there.term !== "LinkedChoice" && setupKind(there.term) === undefined) {
    throw refusalFromServer("These screens can't delete that.");
  }
  return there;
}

const counted = (words: Words, count: number, term: string): string =>
  `${String(count)} ${count === 1 ? words.sIn(term) : words.pIn(term)}`;

/** Its name, with what it is part of when another of the season has the same one. */
function shown(now: FullSetup, term: Term, row: Whole): string {
  const name = String(row["name"]);
  const isRepeated = (rows: readonly { readonly name: string }[]): boolean =>
    rows.filter((one) => one.name === name).length > 1;
  const parent =
    term === "Group" && isRepeated(now.groups)
      ? now.divisions.find(({ id }) => id === row["division"])
      : term === "Division" &&
          isRepeated(now.divisions.filter((one) => !one.noDivision))
        ? now.programs.find(({ id }) => id === row["program"])
        : undefined;
  return parent === undefined ? name : `${name} (${parent.name})`;
}

function savedSchedules(words: Words, schedules: readonly Built[]): string {
  const count = (
    of: (one: Built) => boolean,
    one: string,
    many: string
  ): string[] => {
    const { length } = schedules.filter(of);
    return length === 0
      ? []
      : [length === 1 ? one : `${String(length)} ${many}`];
  };
  const isDraft =
    (origin: string) =>
    (one: Built): boolean =>
      one.status === "Draft" && one.origin === origin;
  const parts = [
    ...count(isDraft("Manual"), "its Manual Build", "Manual Builds"),
    ...count(
      isDraft("Generated"),
      "its Generated Schedule",
      "Generated Schedules"
    ),
    ...count(
      ({ status }) => status === "Version",
      `1 saved ${words.sIn("Version")}`,
      `saved ${words.pIn("Version")}`
    )
  ];
  return parts.length === 0 ? "" : ` That includes ${andList(parts)}.`;
}

/** ' It takes "Field Day" off Tuesday.' (SetupDeleteContents.specialDaysTakenOff) */
function takenOff(now: FullSetup, week: string): string {
  const off = [...now.specialDays, ...now.specialEvents].flatMap(
    ({ id, name }) => {
      const days = now.specialDates
        .filter(
          (one) =>
            one.week === week &&
            (one.specialDay === id || one.specialEvent === id)
        )
        .map(({ day }) => sayWeekday(now, day));
      return days.length === 0 ? [] : [`"${name}" off ${andList(days)}`];
    }
  );
  return off.length === 0 ? "" : ` It takes ${andList(off)}.`;
}

/** What else goes, or stays without it. */
function inside(
  now: FullSetup,
  words: Words,
  term: Term,
  id: string,
  schedules: readonly Built[]
): string {
  if (term === "Division") {
    const { length } = now.groups.filter(({ division }) => division === id);
    return length === 0
      ? ""
      : `Its ${counted(words, length, "Group")} ${length === 1 ? "is" : "are"} deleted too.`;
  }
  if (term === "LocationType") {
    const { length } = now.locations.filter(
      ({ locationType }) => locationType === id
    );
    return length === 0
      ? ""
      : `Its ${counted(words, length, "Location")} ${length === 1 ? "stays" : "stay"}, with no ${words.sIn("LocationType")}.`;
  }
  if (term === "ElectiveSet") {
    return "Anything inside it is deleted too.";
  }
  return term === "Program" || term === "Week"
    ? `Anything inside it is deleted too.${savedSchedules(
        words,
        schedulesOf(now, term, id, schedules)
      )}${term === "Week" ? takenOff(now, id) : ""}`
    : "";
}

/** PublishedHistory: a season, program or week whose schedule was ever published is kept as history. */
function whyKept(
  words: Words,
  term: Term,
  row: Whole,
  schedules: readonly Listed[]
): string | null {
  const isHistory = ({ status, publishedAt }: Listed): boolean =>
    status === "Published" || publishedAt !== null;
  if (!schedules.some(isHistory)) {
    return null;
  }
  const says = `"${String(row["name"])}" has ${words.pIn("PublishedSchedule")}, which are kept as history, so this ${words.sIn(term)} can't be deleted.`;
  return term === "Season" ? `${says} Archive it instead.` : says;
}

/** The schedules that go with a season, program or week; none with anything else. */
const schedulesOf = <T extends Pick<Built, "program" | "week">>(
  now: FullSetup,
  term: Term,
  id: string,
  all: readonly T[]
): T[] =>
  all.filter(({ program, week }) =>
    term === "Season"
      ? now.programs.some((one) => one.id === program)
      : (term === "Program" && program === id) ||
        (term === "Week" && week === id)
  );

/** The question, of the camp as it is given. */
function previewOf(
  camp: CampInTab,
  now: FullSetup,
  words: Words,
  recordId: unknown,
  all: readonly Built[]
): Preview {
  const { term, row } = toDelete(now, recordId);
  const refusal = camp.isArchived(now.season.id)
    ? `${archivedRefusal(now.season.name)} ${BRING_IT_BACK}`
    : whyInUse(now, words, term, row.id, runsIn(camp, all, now.season.id));
  const asked = (label: string, confirmLabel: string, happens: string) => ({
    refusal,
    label,
    confirmLabel,
    message: `${label} ${happens}`.trim(),
    lines: happens === "" ? [] : [happens],
    archivable: false
  });
  if (term === "Season") {
    const its = schedulesOf(now, term, row.id, all);
    const history = schedulesOf(now, term, row.id, listed(camp));
    const kept = refusal === null ? whyKept(words, term, row, history) : null;
    if (refusal !== null || kept !== null) {
      return {
        refusal: refusal ?? kept,
        label: "Delete",
        confirmLabel: null,
        message: null,
        lines: null,
        archivable: kept !== null
      };
    }
    const lines = inSeason(now, words, its.length, camp);
    const label = `Delete ${now.season.name}?`;
    return {
      ...asked(label, `Delete ${now.season.name}`, ""),
      message: `${label} ${lines.join(", ")}.`,
      lines
    };
  }
  if (term === "Offering") {
    const activity =
      now.activities.find(({ id }) => id === row["activity"])?.name ?? "";
    const set =
      now.electiveSets.find(({ id }) => id === row["electiveSet"])?.name ?? "";
    const kept = `The ${words.sIn("Activity")} is kept.`;
    return {
      ...asked(`Take ${activity} off ${set}?`, `Take ${activity} off`, kept),
      message: `Take "${activity}" off "${set}"? ${kept}`
    };
  }
  if (term === "LinkedChoice") {
    const offering = now.offerings.find(({ id }) => id === row["offering"]);
    const activity = now.activities.find(
      ({ id }) => id === offering?.activity
    )?.name;
    const name = String(row["name"]);
    const counts = `A sheet that names it then counts as ${activity ?? ""}.`;
    return {
      ...asked(`Delete ${name}?`, `Delete ${name}`, counts),
      message: `Delete "${name}"? ${counts}`
    };
  }
  const name = shown(now, term, row);
  const question = asked(
    `Delete ${name}?`,
    `Delete ${name}`,
    inside(now, words, term, row.id, all)
  );
  const isIn =
    term === "Group" || term === "Activity"
      ? all.filter(({ days }) => isNamedIn(days, row.id)).length
      : 0;
  if (isIn === 0) {
    return question;
  }
  const used = `${name} is in ${String(isIn)} ${isIn === 1 ? "schedule" : "schedules"}. Delete anyway?`;
  return { ...question, message: used, lines: [used] };
}

/** One screen's deletes: each question it was answered with, by what it asked about. */
export function deletes(here: Here): {
  readonly preview: (sent: Sent) => Promise<Preview>;
  readonly remove: (sent: Sent) => Promise<null>;
} {
  const { camp, schedules } = here;
  const asked = new Map<unknown, string>();
  return {
    preview: async (sent) => {
      refuseTheRest(sent, ["recordId"]);
      const id = sent["recordId"];
      const setup = await camp.setup(knownToCamp(camp, id), gone());
      await camp.bring(runsOfSeason(camp, setup.season.id));
      const answer = previewOf(
        camp,
        fullSetup(setup, camp),
        setupWordsOf(setup.campWords),
        id,
        await schedules()
      );
      // A refusal asks nothing, so there is nothing to hold a delete to.
      if (answer.refusal === null) {
        asked.set(id, JSON.stringify(answer));
      } else {
        asked.delete(id);
      }
      return answer;
    },
    remove: (sent) => deleteRecord(camp, sent, asked.get(sent["recordId"]))
  };
}

async function deleteRecord(
  camp: CampInTab,
  sent: Sent,
  question: string | undefined
): Promise<null> {
  refuseTheRest(sent, ["recordId"]);
  const about = { of: sent["recordId"], gone: gone(), named: "" };
  await changing(camp, about, async ({ now, words, weeks, edit }) => {
    await camp.bring(runsOfSeason(camp, now.season.id));
    const { term, row } = toDelete(now, sent["recordId"]);
    // Asked in the change's own turn, so nothing is built or published in between. The question
    // before it doesn't say so of a program or a week: today only the delete does.
    const all = schedulesNow(camp, weeks);
    const why =
      whyInUse(now, words, term, row.id, runsIn(camp, all, now.season.id)) ??
      whyKept(words, term, row, schedulesOf(now, term, row.id, listed(camp)));
    if (why !== null) {
      throw refusalFromServer(why);
    }
    if (isWhoASetIsFor(now, term, row.id)) {
      throw stillUsed();
    }
    if (
      question !== undefined &&
      question !==
        JSON.stringify(previewOf(camp, now, words, sent["recordId"], all))
    ) {
      throw changedFromServer(ASKED_SINCE);
    }
    edit.delete(term, row.id);
    if (term === "Season") {
      edit.beside.push(...goesWithSeason(camp, now));
    }
    if (term === "LocationType") {
      for (const place of now.locations.filter(
        ({ locationType }) => locationType === row.id
      )) {
        edit.put("change", "Location", { ...place, locationType: null });
      }
    }
  });
  return null;
}
