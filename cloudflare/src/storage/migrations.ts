/**
 * The camp's tables, as numbered steps. A camp that updates a year late runs every step it missed,
 * in order, before its first request is answered.
 *
 * - A step already released is never edited: add the next one.
 * - Each step and its number are written together or not at all, so a step cut off is run again
 *   whole, and running them twice does nothing.
 * - A step changes tables and little else. Rewriting a camp's every row could pass the free plan's
 *   rows a day, so a day's cells carry their `format` and are read either way instead.
 * - A step takes nothing away that a camp typed.
 * - There is no going back over a step: the version before refuses tables it doesn't know. A bad
 *   update is fixed by the next one, after a backup.
 */

/**
 * Every setup record's key starts with its season, so reading a season touches only its own rows
 * and needs no index, and a record can't point into another season. `WITHOUT ROWID` keeps each row
 * in its key's own order: one row written for one record.
 */
const SETUP = `
CREATE TABLE "season" (
  "id" TEXT PRIMARY KEY,
  "name" TEXT NOT NULL UNIQUE COLLATE NOCASE,
  "startDate" TEXT NOT NULL,
  "endDate" TEXT NOT NULL CHECK ("endDate" >= "startDate"),
  "numberedDays" INTEGER NOT NULL CHECK ("numberedDays" IN (0, 1)),
  "shrinkShortWeek" INTEGER NOT NULL CHECK ("shrinkShortWeek" IN (0, 1)),
  "revision" TEXT NOT NULL
) STRICT, WITHOUT ROWID;

CREATE TABLE "campWord" (
  "term" TEXT PRIMARY KEY,
  "singular" TEXT NOT NULL,
  "plural" TEXT NOT NULL
) STRICT, WITHOUT ROWID;

CREATE TABLE "program" (
  "season" TEXT NOT NULL REFERENCES "season",
  "id" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "days" TEXT NOT NULL CHECK (json_type("days") = 'array'),
  PRIMARY KEY ("season", "id")
) STRICT, WITHOUT ROWID;

CREATE TABLE "week" (
  "season" TEXT NOT NULL REFERENCES "season",
  "id" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "startDate" TEXT NOT NULL,
  "endDate" TEXT NOT NULL CHECK ("endDate" >= "startDate"),
  PRIMARY KEY ("season", "id")
) STRICT, WITHOUT ROWID;

CREATE TABLE "division" (
  "season" TEXT NOT NULL,
  "id" TEXT NOT NULL,
  "program" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "noDivision" INTEGER NOT NULL CHECK ("noDivision" IN (0, 1)),
  "sortOrder" INTEGER,
  PRIMARY KEY ("season", "id"),
  FOREIGN KEY ("season", "program") REFERENCES "program"
) STRICT, WITHOUT ROWID;

CREATE TABLE "group" (
  "season" TEXT NOT NULL,
  "id" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "division" TEXT NOT NULL,
  "availability" TEXT NOT NULL
    CHECK ("availability" IN ('AllDay', 'MorningOnly', 'AfternoonOnly')),
  "sortOrder" INTEGER,
  PRIMARY KEY ("season", "id"),
  FOREIGN KEY ("season", "division") REFERENCES "division"
) STRICT, WITHOUT ROWID;

CREATE TABLE "timeBlock" (
  "season" TEXT NOT NULL,
  "id" TEXT NOT NULL,
  "program" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "startTime" TEXT NOT NULL CHECK (
    "startTime" GLOB '[01][0-9]:[0-5][0-9]' OR "startTime" GLOB '2[0-3]:[0-5][0-9]'
  ),
  "endTime" TEXT NOT NULL CHECK (
    "endTime" GLOB '[01][0-9]:[0-5][0-9]' OR "endTime" GLOB '2[0-3]:[0-5][0-9]'
  ),
  "partOfDay" TEXT NOT NULL CHECK ("partOfDay" IN ('Morning', 'Afternoon')),
  "sortOrder" INTEGER,
  PRIMARY KEY ("season", "id"),
  FOREIGN KEY ("season", "program") REFERENCES "program"
) STRICT, WITHOUT ROWID;

CREATE TABLE "location" (
  "season" TEXT NOT NULL REFERENCES "season",
  "id" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "groupsThatFit" INTEGER CHECK ("groupsThatFit" >= 1),
  "area" TEXT,
  "sortOrder" INTEGER,
  PRIMARY KEY ("season", "id")
) STRICT, WITHOUT ROWID;

CREATE TABLE "activity" (
  "season" TEXT NOT NULL REFERENCES "season",
  "id" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "location" TEXT,
  "length" INTEGER CHECK ("length" >= 1),
  "timesPerWeekMin" INTEGER CHECK ("timesPerWeekMin" >= 0),
  "timesPerWeekMax" INTEGER CHECK ("timesPerWeekMax" >= 0),
  "noWeeklyMax" INTEGER NOT NULL CHECK ("noWeeklyMax" IN (0, 1)),
  "groupsAtOnce" INTEGER CHECK ("groupsAtOnce" >= 1),
  "noGroupLimit" INTEGER NOT NULL CHECK ("noGroupLimit" IN (0, 1)),
  "sameDivisionOnly" INTEGER NOT NULL CHECK ("sameDivisionOnly" IN (0, 1)),
  "priority" TEXT CHECK ("priority" IN ('High', 'Low')),
  "earlyWeekCount" INTEGER CHECK ("earlyWeekCount" >= 0),
  "earlyWeekByDay" TEXT,
  "outdoor" INTEGER NOT NULL CHECK ("outdoor" IN (0, 1)),
  "rainPlan" TEXT,
  "sortOrder" INTEGER,
  PRIMARY KEY ("season", "id"),
  FOREIGN KEY ("season", "location") REFERENCES "location",
  FOREIGN KEY ("season", "rainPlan") REFERENCES "activity"
) STRICT, WITHOUT ROWID;

CREATE TABLE "eligibility" (
  "season" TEXT NOT NULL,
  "id" TEXT NOT NULL,
  "activity" TEXT NOT NULL,
  "division" TEXT,
  "group" TEXT,
  PRIMARY KEY ("season", "id"),
  FOREIGN KEY ("season", "activity") REFERENCES "activity" ON DELETE CASCADE,
  FOREIGN KEY ("season", "division") REFERENCES "division",
  FOREIGN KEY ("season", "group") REFERENCES "group",
  CHECK (("division" IS NULL) <> ("group" IS NULL))
) STRICT, WITHOUT ROWID;

CREATE TABLE "offTime" (
  "season" TEXT NOT NULL,
  "id" TEXT NOT NULL,
  "activity" TEXT NOT NULL,
  "day" TEXT,
  "timeBlock" TEXT,
  PRIMARY KEY ("season", "id"),
  FOREIGN KEY ("season", "activity") REFERENCES "activity" ON DELETE CASCADE,
  FOREIGN KEY ("season", "timeBlock") REFERENCES "timeBlock",
  CHECK ("day" IS NOT NULL OR "timeBlock" IS NOT NULL)
) STRICT, WITHOUT ROWID;

CREATE TABLE "staffMember" (
  "season" TEXT NOT NULL REFERENCES "season",
  "id" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "sortOrder" INTEGER,
  PRIMARY KEY ("season", "id")
) STRICT, WITHOUT ROWID;

CREATE TABLE "leader" (
  "season" TEXT NOT NULL,
  "id" TEXT NOT NULL,
  "activity" TEXT NOT NULL,
  "staffMember" TEXT NOT NULL,
  PRIMARY KEY ("season", "id"),
  FOREIGN KEY ("season", "activity") REFERENCES "activity" ON DELETE CASCADE,
  FOREIGN KEY ("season", "staffMember") REFERENCES "staffMember"
) STRICT, WITHOUT ROWID;

CREATE TABLE "fixedActivity" (
  "season" TEXT NOT NULL,
  "id" TEXT NOT NULL,
  "program" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "location" TEXT,
  "sortOrder" INTEGER,
  PRIMARY KEY ("season", "id"),
  FOREIGN KEY ("season", "program") REFERENCES "program",
  FOREIGN KEY ("season", "location") REFERENCES "location"
) STRICT, WITHOUT ROWID;

CREATE TABLE "recurringActivity" (
  "season" TEXT NOT NULL,
  "id" TEXT NOT NULL,
  "program" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "location" TEXT,
  "sortOrder" INTEGER,
  PRIMARY KEY ("season", "id"),
  FOREIGN KEY ("season", "program") REFERENCES "program",
  FOREIGN KEY ("season", "location") REFERENCES "location"
) STRICT, WITHOUT ROWID;

CREATE TABLE "electiveSet" (
  "season" TEXT NOT NULL REFERENCES "season",
  "id" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  PRIMARY KEY ("season", "id")
) STRICT, WITHOUT ROWID;

CREATE TABLE "offering" (
  "season" TEXT NOT NULL,
  "id" TEXT NOT NULL,
  "electiveSet" TEXT NOT NULL,
  "activity" TEXT NOT NULL,
  "proposed" INTEGER NOT NULL CHECK ("proposed" IN (0, 1)),
  "seats" INTEGER CHECK ("seats" >= 0),
  "noSeatLimit" INTEGER NOT NULL CHECK ("noSeatLimit" IN (0, 1)),
  PRIMARY KEY ("season", "id"),
  FOREIGN KEY ("season", "electiveSet") REFERENCES "electiveSet",
  FOREIGN KEY ("season", "activity") REFERENCES "activity"
) STRICT, WITHOUT ROWID;

CREATE TABLE "weekException" (
  "season" TEXT NOT NULL,
  "week" TEXT NOT NULL,
  "id" TEXT NOT NULL,
  "activity" TEXT,
  "location" TEXT,
  "group" TEXT,
  "fixedActivity" TEXT,
  "recurringActivity" TEXT,
  PRIMARY KEY ("season", "week", "id"),
  FOREIGN KEY ("season", "week") REFERENCES "week",
  FOREIGN KEY ("season", "activity") REFERENCES "activity",
  FOREIGN KEY ("season", "location") REFERENCES "location",
  FOREIGN KEY ("season", "group") REFERENCES "group",
  FOREIGN KEY ("season", "fixedActivity") REFERENCES "fixedActivity",
  FOREIGN KEY ("season", "recurringActivity") REFERENCES "recurringActivity",
  CHECK (
    ("activity" IS NOT NULL) + ("location" IS NOT NULL) + ("group" IS NOT NULL)
    + ("fixedActivity" IS NOT NULL) + ("recurringActivity" IS NOT NULL) = 1
  )
) STRICT, WITHOUT ROWID;
`;

/**
 * One program's week as built. A day is one row: it is always read and written whole, and a large
 * camp's week is 840 cells. The time blocks, groups and locks are in columns of their own, which a
 * build's save never writes.
 */
const SCHEDULE = `
CREATE TABLE "schedule" (
  "season" TEXT NOT NULL,
  "program" TEXT NOT NULL,
  "week" TEXT NOT NULL,
  "revision" TEXT NOT NULL,
  "option" INTEGER CHECK ("option" BETWEEN 1 AND 9999),
  "notes" TEXT CHECK (json_valid("notes")),
  "savedBy" TEXT,
  "savedAt" TEXT,
  PRIMARY KEY ("season", "program", "week"),
  FOREIGN KEY ("season", "program") REFERENCES "program",
  FOREIGN KEY ("season", "week") REFERENCES "week"
) STRICT, WITHOUT ROWID;

CREATE TABLE "scheduleDay" (
  "season" TEXT NOT NULL,
  "program" TEXT NOT NULL,
  "week" TEXT NOT NULL,
  "date" TEXT NOT NULL,
  "format" INTEGER NOT NULL,
  "blocks" TEXT NOT NULL CHECK (json_valid("blocks")),
  "groups" TEXT NOT NULL CHECK (json_valid("groups")),
  "items" TEXT NOT NULL CHECK (json_valid("items")),
  "rows" TEXT NOT NULL CHECK (json_valid("rows")),
  "locks" TEXT NOT NULL CHECK (json_valid("locks")),
  PRIMARY KEY ("season", "program", "week", "date"),
  FOREIGN KEY ("season", "program", "week") REFERENCES "schedule" ON DELETE CASCADE
) STRICT, WITHOUT ROWID;
`;

/**
 * Who may use Shoresh, each with a role in the words of roles.ts. Capitals make no difference to an
 * email (NOCASE is A to Z alone, as `emailOf` has it), so nobody is on it twice.
 */
const PEOPLE = `
CREATE TABLE "person" (
  "email" TEXT PRIMARY KEY COLLATE NOCASE,
  "role" TEXT NOT NULL CHECK ("role" IN ('admin', 'scheduler'))
) STRICT, WITHOUT ROWID;
`;

/**
 * An early-week count is 1 or more, as Salesforce has it (EarlyWeekCountAtLeastOne). A column's
 * check can't be changed in place, so a new column takes over its name; making the table again would
 * delete what hangs on its activities. A 0 becomes empty, which says the same: no early-week goal.
 * It rewrites activities alone, a few hundred rows at most.
 */
const EARLY_WEEK_COUNT = `
ALTER TABLE "activity" ADD COLUMN "atLeastOne" INTEGER CHECK ("atLeastOne" >= 1);
UPDATE "activity" SET "atLeastOne" = "earlyWeekCount" WHERE "earlyWeekCount" >= 1;
ALTER TABLE "activity" DROP COLUMN "earlyWeekCount";
ALTER TABLE "activity" RENAME COLUMN "atLeastOne" TO "earlyWeekCount";
`;

/**
 * An off time is one box of the When it runs grid, a time block on a day: today's setup can't make a
 * row with only one (ActivityOffTimes.of ignores it), so none may be kept. A row with only one, which
 * nothing here could have written, is left behind: it never made an activity not run.
 *
 * This step does drop such a row without a word, which the rule above ("takes nothing away that a camp
 * typed") would forbid. It is allowed once, for this reason: no camp is stored anywhere yet (nothing
 * has been released that could write a half row, and no store holds a camp's data), so there is no
 * typed row to lose. Once a camp is stored, a step like this one must tell, not drop.
 */
const WHOLE_OFF_TIMES = `
CREATE TABLE "offTimeWhole" (
  "season" TEXT NOT NULL,
  "id" TEXT NOT NULL,
  "activity" TEXT NOT NULL,
  "day" TEXT NOT NULL,
  "timeBlock" TEXT NOT NULL,
  PRIMARY KEY ("season", "id"),
  FOREIGN KEY ("season", "activity") REFERENCES "activity" ON DELETE CASCADE,
  FOREIGN KEY ("season", "timeBlock") REFERENCES "timeBlock"
) STRICT, WITHOUT ROWID;

INSERT INTO "offTimeWhole"
  SELECT "season", "id", "activity", "day", "timeBlock" FROM "offTime"
  WHERE "day" IS NOT NULL AND "timeBlock" IS NOT NULL;

DROP TABLE "offTime";
ALTER TABLE "offTimeWhole" RENAME TO "offTime";
`;

/**
 * What saving setup needs: the order programs and weeks are shown in, none for those a camp has
 * already; and every save made of a season's setup, so the same one sent again is known. A season's
 * revision is saved from once, so its row says who saved what, and when, too. A season that went
 * leaves its rows here: its delete may be sent again.
 */
const SETUP_SAVES = `
ALTER TABLE "program" ADD COLUMN "sortOrder" INTEGER;
ALTER TABLE "week" ADD COLUMN "sortOrder" INTEGER;

CREATE TABLE "setupSave" (
  "season" TEXT NOT NULL,
  "from" TEXT NOT NULL,
  "print" TEXT NOT NULL,
  "answer" TEXT NOT NULL CHECK (json_valid("answer")),
  "savedBy" TEXT NOT NULL,
  "savedAt" TEXT NOT NULL,
  PRIMARY KEY ("season", "from")
) STRICT, WITHOUT ROWID;
`;

/**
 * When a fixed or recurring activity and an elective set meet, the fewest campers an offering runs
 * with, and who a recurring activity or a set is for. A table made again is the only way to add a
 * link, and what points at it has to be made again after it. Rows a camp has already get no time:
 * nobody has said theirs, and the rules ask for it when the row is next saved.
 */
const WHEN_THEY_MEET = `
ALTER TABLE "weekException" RENAME TO "weekExceptionWas";
ALTER TABLE "offering" RENAME TO "offeringWas";
ALTER TABLE "fixedActivity" RENAME TO "fixedActivityWas";
ALTER TABLE "recurringActivity" RENAME TO "recurringActivityWas";
ALTER TABLE "electiveSet" RENAME TO "electiveSetWas";

CREATE TABLE "fixedActivity" (
  "season" TEXT NOT NULL,
  "id" TEXT NOT NULL,
  "program" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "timeBlock" TEXT,
  "lastTimeBlock" TEXT,
  "length" INTEGER CHECK ("length" >= 1),
  "earlyBlocks" INTEGER CHECK ("earlyBlocks" >= 0),
  "earlyDay" TEXT,
  "location" TEXT,
  "sortOrder" INTEGER,
  PRIMARY KEY ("season", "id"),
  FOREIGN KEY ("season", "program") REFERENCES "program",
  FOREIGN KEY ("season", "timeBlock") REFERENCES "timeBlock",
  FOREIGN KEY ("season", "lastTimeBlock") REFERENCES "timeBlock",
  FOREIGN KEY ("season", "location") REFERENCES "location"
) STRICT, WITHOUT ROWID;

CREATE TABLE "recurringActivity" (
  "season" TEXT NOT NULL,
  "id" TEXT NOT NULL,
  "program" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "days" TEXT NOT NULL DEFAULT '[]' CHECK (json_type("days") = 'array'),
  "timeBlock" TEXT,
  "lastTimeBlock" TEXT,
  "length" INTEGER CHECK ("length" >= 1),
  "location" TEXT,
  "sortOrder" INTEGER,
  PRIMARY KEY ("season", "id"),
  FOREIGN KEY ("season", "program") REFERENCES "program",
  FOREIGN KEY ("season", "timeBlock") REFERENCES "timeBlock",
  FOREIGN KEY ("season", "lastTimeBlock") REFERENCES "timeBlock",
  FOREIGN KEY ("season", "location") REFERENCES "location"
) STRICT, WITHOUT ROWID;

CREATE TABLE "electiveSet" (
  "season" TEXT NOT NULL REFERENCES "season",
  "id" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "timeBlock" TEXT,
  "lastTimeBlock" TEXT,
  "days" TEXT NOT NULL DEFAULT '[]' CHECK (json_type("days") = 'array'),
  PRIMARY KEY ("season", "id"),
  FOREIGN KEY ("season", "timeBlock") REFERENCES "timeBlock",
  FOREIGN KEY ("season", "lastTimeBlock") REFERENCES "timeBlock",
  CHECK ("timeBlock" IS NOT NULL OR "lastTimeBlock" IS NULL)
) STRICT, WITHOUT ROWID;

CREATE TABLE "offering" (
  "season" TEXT NOT NULL,
  "id" TEXT NOT NULL,
  "electiveSet" TEXT NOT NULL,
  "activity" TEXT NOT NULL,
  "proposed" INTEGER NOT NULL CHECK ("proposed" IN (0, 1)),
  "seats" INTEGER CHECK ("seats" >= 0),
  "noSeatLimit" INTEGER NOT NULL CHECK ("noSeatLimit" IN (0, 1)),
  "minimumToRun" INTEGER CHECK ("minimumToRun" >= 1),
  PRIMARY KEY ("season", "id"),
  FOREIGN KEY ("season", "electiveSet") REFERENCES "electiveSet",
  FOREIGN KEY ("season", "activity") REFERENCES "activity"
) STRICT, WITHOUT ROWID;

CREATE TABLE "whoRow" (
  "season" TEXT NOT NULL,
  "id" TEXT NOT NULL,
  "recurringActivity" TEXT,
  "electiveSet" TEXT,
  "division" TEXT,
  "group" TEXT,
  PRIMARY KEY ("season", "id"),
  FOREIGN KEY ("season", "recurringActivity") REFERENCES "recurringActivity",
  FOREIGN KEY ("season", "electiveSet") REFERENCES "electiveSet",
  FOREIGN KEY ("season", "division") REFERENCES "division",
  FOREIGN KEY ("season", "group") REFERENCES "group",
  CHECK (("recurringActivity" IS NULL) <> ("electiveSet" IS NULL)),
  CHECK (("division" IS NULL) <> ("group" IS NULL))
) STRICT, WITHOUT ROWID;

CREATE TABLE "weekException" (
  "season" TEXT NOT NULL,
  "week" TEXT NOT NULL,
  "id" TEXT NOT NULL,
  "activity" TEXT,
  "location" TEXT,
  "group" TEXT,
  "fixedActivity" TEXT,
  "recurringActivity" TEXT,
  PRIMARY KEY ("season", "week", "id"),
  FOREIGN KEY ("season", "week") REFERENCES "week",
  FOREIGN KEY ("season", "activity") REFERENCES "activity",
  FOREIGN KEY ("season", "location") REFERENCES "location",
  FOREIGN KEY ("season", "group") REFERENCES "group",
  FOREIGN KEY ("season", "fixedActivity") REFERENCES "fixedActivity",
  FOREIGN KEY ("season", "recurringActivity") REFERENCES "recurringActivity",
  CHECK (
    ("activity" IS NOT NULL) + ("location" IS NOT NULL) + ("group" IS NOT NULL)
    + ("fixedActivity" IS NOT NULL) + ("recurringActivity" IS NOT NULL) = 1
  )
) STRICT, WITHOUT ROWID;

INSERT INTO "fixedActivity" ("season", "id", "program", "name", "location", "sortOrder")
  SELECT "season", "id", "program", "name", "location", "sortOrder" FROM "fixedActivityWas";
INSERT INTO "recurringActivity" ("season", "id", "program", "name", "location", "sortOrder")
  SELECT "season", "id", "program", "name", "location", "sortOrder" FROM "recurringActivityWas";
INSERT INTO "electiveSet" ("season", "id", "name")
  SELECT "season", "id", "name" FROM "electiveSetWas";
INSERT INTO "offering"
  SELECT "season", "id", "electiveSet", "activity", "proposed", "seats", "noSeatLimit", NULL
  FROM "offeringWas";
INSERT INTO "weekException"
  SELECT "season", "week", "id", "activity", "location", "group", "fixedActivity", "recurringActivity"
  FROM "weekExceptionWas";

DROP TABLE "weekExceptionWas";
DROP TABLE "offeringWas";
DROP TABLE "fixedActivityWas";
DROP TABLE "recurringActivityWas";
DROP TABLE "electiveSetWas";
`;

/** Special days and special events, each with its own schedule (`plan`), and the days they are on. */
const SPECIAL_DAYS = `
CREATE TABLE "specialDay" (
  "season" TEXT NOT NULL REFERENCES "season",
  "id" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "notes" TEXT,
  "plan" TEXT CHECK (json_type("plan") = 'object'),
  "sortOrder" INTEGER,
  PRIMARY KEY ("season", "id")
) STRICT, WITHOUT ROWID;

CREATE TABLE "specialEvent" (
  "season" TEXT NOT NULL REFERENCES "season",
  "id" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "notes" TEXT,
  "plan" TEXT CHECK (json_type("plan") = 'object'),
  "sortOrder" INTEGER,
  "location" TEXT,
  PRIMARY KEY ("season", "id"),
  FOREIGN KEY ("season", "location") REFERENCES "location"
) STRICT, WITHOUT ROWID;

CREATE TABLE "specialDate" (
  "season" TEXT NOT NULL,
  "id" TEXT NOT NULL,
  "week" TEXT NOT NULL,
  "day" TEXT NOT NULL,
  "specialDay" TEXT,
  "specialEvent" TEXT,
  PRIMARY KEY ("season", "id"),
  FOREIGN KEY ("season", "week") REFERENCES "week",
  FOREIGN KEY ("season", "specialDay") REFERENCES "specialDay",
  FOREIGN KEY ("season", "specialEvent") REFERENCES "specialEvent",
  CHECK (("specialDay" IS NULL) <> ("specialEvent" IS NULL))
) STRICT, WITHOUT ROWID;
`;

/**
 * A whole camp as its app keeps it (kept-camp.ts). `place` is the order each was first kept in.
 * `keptRow`'s `entries` is a list of the families' rows: one, or a part of a bundle's.
 */
const WHOLE_CAMP = `
CREATE TABLE "keptCamp" (
  "one" INTEGER PRIMARY KEY CHECK ("one" = 1),
  "revision" INTEGER NOT NULL,
  "nextPlace" INTEGER NOT NULL,
  "format" INTEGER NOT NULL,
  "words" TEXT CHECK (json_valid("words")),
  "done" TEXT NOT NULL CHECK (json_valid("done")),
  "savedBy" TEXT NOT NULL,
  "savedAt" TEXT NOT NULL
) STRICT;

CREATE TABLE "keptSeason" (
  "id" TEXT PRIMARY KEY,
  "place" INTEGER NOT NULL,
  "kept" TEXT NOT NULL CHECK (json_valid("kept")),
  "savedBy" TEXT NOT NULL,
  "savedAt" TEXT NOT NULL
) STRICT, WITHOUT ROWID;

CREATE TABLE "keptWeek" (
  "season" TEXT NOT NULL,
  "program" TEXT NOT NULL,
  "week" TEXT NOT NULL,
  "place" INTEGER NOT NULL,
  "kept" TEXT NOT NULL CHECK (json_valid("kept")),
  "savedBy" TEXT NOT NULL,
  "savedAt" TEXT NOT NULL,
  PRIMARY KEY ("season", "program", "week")
) STRICT, WITHOUT ROWID;

CREATE TABLE "keptRow" (
  "kind" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "part" INTEGER NOT NULL,
  "entries" TEXT NOT NULL CHECK (json_valid("entries")),
  "savedBy" TEXT NOT NULL,
  "savedAt" TEXT NOT NULL,
  PRIMARY KEY ("kind", "name", "part")
) STRICT, WITHOUT ROWID;
`;

const STEPS: readonly string[] = [
  SETUP,
  SCHEDULE,
  PEOPLE,
  EARLY_WEEK_COUNT,
  WHOLE_OFF_TIMES,
  SETUP_SAVES,
  WHEN_THEY_MEET,
  SPECIAL_DAYS,
  WHOLE_CAMP
];

export const LATEST = STEPS.length;

/** The step the camp's tables are at: 0 for a camp just made. */
function versionOf(sql: SqlStorage): number {
  sql.exec(
    `CREATE TABLE IF NOT EXISTS "migration" (
      "step" INTEGER PRIMARY KEY, "doneAt" TEXT NOT NULL
    ) STRICT`
  );
  const [row] = sql
    .exec<{ step: number | null }>(
      `SELECT max("step") AS "step" FROM "migration"`
    )
    .toArray();
  return row?.step ?? 0;
}

/**
 * Brings the camp's tables up to `to`. False, with nothing touched, when a newer Shoresh made them:
 * an older one put back can't know what it would be spoiling.
 */
export function migrate(storage: DurableObjectStorage, to = LATEST): boolean {
  const { sql } = storage;
  const from = versionOf(sql);
  if (from > to) {
    return false;
  }
  STEPS.slice(from, to).forEach((step, i) => {
    storage.transactionSync(() => {
      sql.exec(step);
      sql.exec(
        `INSERT INTO "migration" ("step", "doneAt") VALUES (?, ?)`,
        from + i + 1,
        new Date().toISOString()
      );
    });
  });
  return true;
}
