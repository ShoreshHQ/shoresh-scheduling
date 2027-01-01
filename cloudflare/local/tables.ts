/** A made-up camp as the statements that put it in a camp's tables. For a developer's computer only. */
import type { CampWeek } from "../../screens/records/records.ts";
import { otherProgramsOf } from "./other-programs.ts";

export type Value = string | number | null;

export interface Statement {
  readonly query: string;
  readonly values: Value[];
}

function insert(
  table: string,
  row: Readonly<Record<string, string | number | boolean | null>>
): Statement {
  const names = Object.keys(row);
  return {
    query: `INSERT INTO "${table}" (${names.map((name) => `"${name}"`).join(", ")}) VALUES (${names.map(() => "?").join(", ")})`,
    values: Object.values(row).map((value) =>
      typeof value === "boolean" ? Number(value) : value
    )
  };
}

/** Its other programs come with it, by their recurring activities: these tables hold nothing published. */
export function statementsFor(camp: CampWeek): Statement[] {
  const others = otherProgramsOf(camp);
  if (others === null || others.published.length > 0) {
    throw new Error("the camp's tables can't hold what its other programs do");
  }
  const { rows: their } = others;
  const season = camp.season.id;
  const program = camp.program.id;
  const week = camp.week.id;
  const inSeason = (
    table: string,
    rows: readonly Readonly<Record<string, string | number | boolean | null>>[],
    also: Readonly<Record<string, string>> = {}
  ): Statement[] =>
    rows.map((row) => insert(table, { season, ...also, ...row }));
  return [
    insert("season", { ...camp.season, revision: "made-up" }),
    ...camp.campWords.map((word) => insert("campWord", word)),
    ...inSeason("program", [
      { ...camp.program, days: JSON.stringify(camp.program.days) },
      ...their.programs.map((one) => ({
        ...one,
        days: JSON.stringify(one.days)
      }))
    ]),
    ...inSeason("week", [camp.week]),
    ...inSeason("division", camp.divisions, { program }),
    ...inSeason("division", their.divisions),
    ...inSeason("group", [...camp.groups, ...their.groups]),
    ...inSeason("timeBlock", camp.timeBlocks, { program }),
    ...inSeason("timeBlock", their.timeBlocks),
    ...inSeason("location", camp.locations),
    ...inSeason("activity", camp.activities),
    ...inSeason("eligibility", camp.eligibilities),
    ...inSeason("offTime", camp.offTimes),
    ...inSeason("staffMember", camp.staffMembers),
    ...inSeason("leader", camp.leaders),
    ...inSeason("fixedActivity", camp.fixedActivities, { program }),
    ...inSeason("recurringActivity", camp.recurringActivities, { program }),
    ...inSeason(
      "recurringActivity",
      their.recurringActivities.map((one) => ({
        ...one,
        days: JSON.stringify(one.days)
      }))
    ),
    ...inSeason("whoRow", their.whoRows),
    ...inSeason("electiveSet", camp.electiveSets),
    ...inSeason("offering", camp.offerings),
    ...inSeason("weekException", camp.weekExceptions, { week }),
    ...inSeason("schedule", [
      {
        program,
        week,
        revision: "made-up",
        option: camp.schedule.option,
        notes: camp.schedule.notes && JSON.stringify(camp.schedule.notes)
      }
    ]),
    ...inSeason(
      "scheduleDay",
      camp.schedule.days.map((day) => ({
        date: day.date,
        format: 1,
        blocks: JSON.stringify(day.blocks),
        groups: JSON.stringify(day.groups),
        items: JSON.stringify(day.items),
        rows: JSON.stringify(day.rows),
        locks: JSON.stringify(day.locks)
      })),
      { program, week }
    )
  ];
}

/** Puts a person on a camp's list. */
export const onTheList = (email: string, role: string): Statement => ({
  query: `INSERT INTO "person" ("email", "role") VALUES (?, ?)`,
  values: [email, role]
});
