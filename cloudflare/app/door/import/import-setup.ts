/**
 * Saves the setup and last year's weeks a file proposed (Apex ImportSetupSaves and its writes): what it
 * adds, the few changes the person chose, what they took out, their answers and what was guessed, all in
 * one step or none of it. What depends on a question left open was never sent.
 *
 * All of it is worked out first, from the camp as the review read it, since what a guess was is the
 * core's to say. It is saved only if the camp is still exactly that when its turn comes.
 */
import { printOf } from "../../../../screens/records/setup-store.ts";
import type { CampInTab, KeptRow } from "../shared/camp.ts";
import { refusalFromServer } from "../shared/errors.ts";
import type { Row } from "../shared/fields.ts";
import { answersKept } from "./import-answers.ts";
import { changedSince, Keys } from "./import-entry.ts";
import { filesKept, openThatFit } from "./import-files.ts";
import { guessesOf, guessRows } from "./import-guesses.ts";
import { kindOf, type ImportTerm } from "./import-kinds.ts";
import {
  recorded,
  seasonOf,
  weeksIn,
  reviewedLastYear,
  type ImportSaved
} from "./import-lists.ts";
import { keptImport } from "./import-log.ts";
import { unreadable, wordIn } from "./import-plan.ts";
import { takeOutRemoved } from "./import-removals.ts";
import {
  dayIn,
  setupPlanIn,
  withoutStale,
  type Item,
  type ListName,
  type SetupPlan
} from "./import-setup-plan.ts";
import { saveSpecialDays } from "./import-special-days.ts";
import { plansIn } from "./import-uses.ts";
import { untouchedIn } from "./import-standing.ts";
import { Versions } from "./import-versions.ts";
import { fillWeeks, followDays } from "./import-weeks.ts";
import { rowsFor, whoTerm, type Owner } from "./import-who.ts";
import { Writer, type Saving } from "./import-writer.ts";
import { askerOf } from "../shared/learned-core.ts";
import { blankRow, changing, newId } from "../shared/setup-edit.ts";
import { Draft } from "../shared/setup-draft.ts";
import { fullSetup } from "../shared/setup-rows.ts";
import { setupWordsOf, type Words } from "../shared/words.ts";

const TOO_BIG =
  "This import is too big to be undone later, so nothing was saved. Import its weeks a few at a time.";

/** One list of the plan, as rows of one kind. */
interface Listed {
  readonly list: ListName;
  readonly term: ImportTerm;
  /** What it says of a row: a new one, or the few things of one that is there. */
  readonly added: (one: Item, keys: Keys) => Row;
  readonly changed?: (one: Item, keys: Keys) => Row;
}

const setTime = (one: Item, keys: Keys): Row => ({
  timeBlock: keys.of(one.text("blockKey"), "TimeBlock"),
  length: one.whole("length")
});
const newSetTime = (one: Item, keys: Keys): Row => ({
  program: keys.must(one.text("programKey"), "Program"),
  name: one.name(),
  location: keys.of(one.text("locationKey"), "Location"),
  ...setTime(one, keys)
});
/** An early end (INGEST-4.13): that day it starts earlier, to its usual end. */
const earlyDay = (one: Item): Row => ({
  earlyDay: one.text("earlyDay"),
  earlyBlocks: one.whole("earlyBlocks")
});
const times = (one: Item): Row => ({
  startTime: clockOf(one, "start"),
  endTime: clockOf(one, "end")
});
const clockOf = (one: Item, name: string): string =>
  (one.text(name) ?? "").padStart(5, "0");
const named = (one: Item): Row => ({
  name: one.name(),
  sortOrder: one.whole("sortOrder")
});

/** Each after what it points at (ImportStructureWrites, ImportItemWrites, ImportElectiveWrites). */
const SAVED: readonly Listed[] = [
  {
    list: "programs",
    term: "Program",
    added: (one) => ({ ...named(one), days: one.days() }),
    changed: (one) => ({ days: one.days() })
  },
  {
    list: "timeBlocks",
    term: "TimeBlock",
    added: (one, keys) => ({
      ...named(one),
      program: keys.must(one.text("programKey"), "Program"),
      ...times(one),
      partOfDay: one.text("partOfDay")
    }),
    changed: times
  },
  {
    list: "divisions",
    term: "Division",
    added: (one, keys) => ({
      ...named(one),
      program: keys.must(one.text("programKey"), "Program"),
      // DIV-1.1: the row that holds a group in no division.
      noDivision: one.has("noDivision")
    })
  },
  {
    list: "groups",
    term: "Group",
    added: (one, keys) => ({
      ...named(one),
      division: keys.must(one.text("divisionKey"), "Division"),
      // INGEST-2.9: a group the file shows for part of the day.
      availability: one.text("availability") ?? "AllDay"
    }),
    changed: (one, keys) => ({
      division: keys.must(one.text("divisionKey"), "Division")
    })
  },
  {
    list: "locations",
    term: "Location",
    added: (one) => ({
      name: one.name(),
      groupsThatFit: one.whole("groupsThatFit")
    })
  },
  {
    list: "activities",
    term: "Activity",
    added: (one, keys) => ({
      ...named(one),
      location: keys.of(one.text("locationKey"), "Location"),
      length: one.whole("length"),
      timesPerWeekMin: one.whole("min"),
      timesPerWeekMax: one.whole("max"),
      groupsAtOnce: one.whole("groupsAtOnce"),
      // INGEST-3.19: shared only within one division in the file.
      sameDivisionOnly: one.isTicked("sameDivision")
    }),
    changed: (one) => ({ length: one.whole("length") })
  },
  {
    list: "fixedActivities",
    term: "FixedActivity",
    added: (one, keys) => ({ ...newSetTime(one, keys), ...earlyDay(one) }),
    // A change that names no early day leaves the person's own as it is.
    changed: (one, keys) => ({
      ...setTime(one, keys),
      ...(one.has("earlyDay") && earlyDay(one))
    })
  },
  {
    list: "recurringActivities",
    term: "RecurringActivity",
    added: (one, keys) => ({ ...newSetTime(one, keys), days: one.days() }),
    changed: (one, keys) => ({ ...setTime(one, keys), days: one.days() })
  },
  {
    list: "electiveSets",
    term: "ElectiveSet",
    // Its time as the file shows it; none when it shows none (ELECT-7.2, 7.5).
    added: (one, keys) => ({
      name: one.name(),
      ...(hasTime(one) && {
        timeBlock: keys.of(one.text("blockKey"), "TimeBlock"),
        lastTimeBlock: keys.of(one.text("lastBlockKey"), "TimeBlock"),
        days: one.days()
      })
    })
  },
  {
    list: "offerings",
    term: "Offering",
    added: (one, keys) => ({
      electiveSet: keys.must(one.text("setKey"), "ElectiveSet"),
      activity: keys.must(one.text("activityKey"), "Activity"),
      proposed: true
    })
  },
  {
    list: "linkedChoices",
    term: "LinkedChoice",
    added: (one, keys) => ({
      name: wordIn(one.value("name")),
      electiveSet: keys.must(one.text("setKey"), "ElectiveSet"),
      offering: keys.must(one.text("offeringKey"), "Offering"),
      appliesTo: "All",
      sortOrder: one.whole("sortOrder"),
      divisions: [],
      periods: one.rows("times").map((time) => ({
        weekday: dayIn(time["weekday"]),
        timeBlock: keys.must(time["blockKey"], "TimeBlock")
      }))
    })
  }
];

/** What a linked choice links is offered in its own set (LinkedChoiceTriggers). */
function refuseOtherSets({ draft }: Saving, words: Words): void {
  const isApart = draft
    .rows("LinkedChoice")
    .some(
      ({ electiveSet, offering }) =>
        draft.row("Offering", offering)?.["electiveSet"] !== electiveSet
    );
  if (isApart) {
    throw refusalFromServer(
      `This ${words.sIn("Offering")} is in a different ${words.sIn("ElectiveSet")} than the ${words.sIn("LinkedChoice")}.`
    );
  }
}
const hasTime = (one: Item): boolean =>
  (one.text("blockKey") ?? "").trim() !== "";

/** Who a new one is for: none named means everyone. */
function saveWho(
  { draft, keys, writer }: Saving,
  owner: Owner,
  id: string,
  one: Item
): void {
  const targets = [
    ...new Set(
      one.texts("who").map((key) => keys.must(key, "Division", "Group"))
    )
  ];
  for (const row of rowsFor(draft, owner, id, targets)) {
    writer.add(whoTerm(owner), { id: newId() }, row);
  }
}

/** The weeks a new activity is off, as its cells named the weeks it runs in (INGEST-2.34). */
function saveWeeksOff({ keys, writer }: Saving, id: string, one: Item): void {
  for (const week of new Set(one.texts("offWeeks"))) {
    writer.add(
      "WeekException",
      { ...kindOf("WeekException").starts, id: newId() },
      { week: keys.must(week, "Week"), activity: id }
    );
  }
}

/** What belongs to a new row, saved after the rows it names. */
function saveParts(
  saving: Saving,
  term: ImportTerm,
  rows: readonly { readonly id: string; readonly one: Item }[]
): void {
  for (const { id, one } of rows) {
    if (term === "Activity" || term === "RecurringActivity") {
      saveWho(saving, term, id, one);
    }
    if (term === "ElectiveSet" && hasTime(one)) {
      saveWho(saving, term, id, one);
    }
    if (term === "Activity") {
      saveWeeksOff(saving, id, one);
    }
  }
}

function saveListed(
  saving: Saving,
  { term, added, changed }: Listed,
  items: readonly Item[]
): void {
  const { draft, keys, writer } = saving;
  const fresh: { readonly id: string; readonly one: Item }[] = [];
  for (const one of items) {
    if (one.id === null) {
      const row = term === "LinkedChoice" ? { id: newId() } : blankRow(term);
      writer.add(term, row, added(one, keys));
      keys.add(one.key, term, row.id);
      fresh.push({ id: row.id, one });
      continue;
    }
    if (changed === undefined) {
      throw unreadable();
    }
    const was = draft.row(term, one.id);
    if (was === undefined) {
      throw keys.notHere();
    }
    writer.change(term, was, changed(one, keys));
  }
  saveParts(saving, term, fresh);
}

/** WEEK-2.6: a file that says its days by number makes a season with nothing in it say them so. */
function numberDays({ draft, writer }: Saving): void {
  writer.change("Season", draft.now.season, { numberedDays: true });
}

/** Everything the plan writes, in the order it depends on itself. */
function saveAll(saving: Saving, plan: SetupPlan): void {
  if (plan.numbersDays) {
    numberDays(saving);
  }
  for (const one of SAVED) {
    saveListed(saving, one, plan.lists[one.list]);
  }
}

export async function saveSetup(
  camp: CampInTab,
  clock: () => Date,
  sent: unknown
): Promise<ImportSaved> {
  const asked = setupPlanIn(sent);
  const about = seasonOf(asked);
  const setup = await camp.setup(about.of, about.gone);
  const built = await weeksIn(camp, setup.season.id);
  const now = fullSetup(setup, camp);
  const words = setupWordsOf(setup.campWords);
  const read = reviewedLastYear(camp, now, built);
  if ((await printOf(read)) !== asked.seen) {
    throw changedSince();
  }

  const draft = new Draft(now);
  const untouched = untouchedIn(camp, draft);
  const { plan, leftAsIs } = withoutStale(asked, untouched);
  const writer = new Writer(draft);
  const saving: Saving = { draft, keys: new Keys(draft, words), writer };
  const versions = new Versions(camp, now);
  fillWeeks(saving, plan.fillWeeks, words);
  saveAll(saving, plan);
  refuseOtherSets(saving, words);
  const fresh = versions.bringIn(plan.lists.versions, saving.keys);
  writer.countVersions(fresh.length);
  saveSpecialDays(saving, plan.lists.specialDays);
  takeOutRemoved(plan, {
    writer,
    versions,
    fresh,
    untouched,
    built,
    plans: plansIn(camp, draft, versions.all())
  });
  const guesses = await guessesOf(askerOf(camp), saving, plan.guessed);
  const weeksFollowed = followDays(
    writer,
    [...built, ...versions.all()],
    words
  );
  const open = openThatFit(plan.open);

  const { answer } = await changing(
    camp,
    about,
    ({ now: then, weeks: builtThen, edit }) => {
      if (reviewedLastYear(camp, then, builtThen) !== read) {
        throw changedSince();
      }
      const done = recorded(camp, writer, untouched, {
        files: plan.files,
        createdAt: clock().toISOString(),
        versions: fresh.map(({ id, name }) => ({ id, name: name ?? "" })),
        open,
        tooBig: TOO_BIG
      });
      draft.into(edit, words);
      const answers = answersKept(camp, plan, clock);
      const beside: readonly KeptRow[] = [
        keptImport(done),
        ...versions.changes(),
        ...filesKept(camp, now.season.id, { done, text: plan.fileData }),
        ...answers,
        ...guessRows(camp, guesses, answers, clock)
      ];
      edit.beside.push(...beside);
      const { added, changed, removed } = writer;
      return {
        added,
        changed,
        removed,
        leftAsIs,
        openNotKept: plan.open.length - open.length,
        importId: done.id,
        weeksFollowed,
        seeded: null
      };
    }
  );
  return answer;
}
