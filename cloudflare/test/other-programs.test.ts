/**
 * The season's other programs, in a camp kept in the tab: every rulebook week that has any, each from a
 * camp whose other programs do just that, opens with them and builds the rulebook's own week.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { asKept } from "../app/camps.ts";
import { campOf } from "../local/made-up.ts";
import { otherProgramsOf } from "../local/other-programs.ts";
import { campInThisBrowser } from "../../screens/records/camp-in-browser.ts";
import { generateRequest } from "../../screens/records/generate.ts";
import { recordsInThisBrowser } from "../../screens/records/in-browser.ts";
import { otherProgramsRequest } from "../../screens/records/other-programs.ts";
import type { CampRecords, CampWeek } from "../../screens/records/records.ts";
import type { KeptCamp } from "../../screens/records/setup-in-memory.ts";
import { answerTo, replyTo } from "./engine.ts";
import { weekOf } from "./place.ts";
import { plain, weekCases, weekFiles, workCounts } from "./rulebook.ts";

const work = workCounts();
const CASES = weekFiles()
  .flatMap((file) => weekCases(file, work))
  .map((one) => ({
    ...one,
    asked: (JSON.parse(one.ask) as { camp: Record<string, unknown> }).camp
  }))
  .filter(
    ({ asked }) => ((asked["otherPrograms"] ?? []) as object[]).length > 0
  );

const askCore = (request: string): Promise<string> =>
  Promise.resolve(replyTo(request));

/** The camp from its own file, which says what they do. */
const fromAFile = (camp: CampWeek): CampRecords =>
  recordsInThisBrowser(
    () => Promise.resolve(camp),
    { read: () => null, write: () => undefined },
    askCore
  );

/** The camp whole, its other programs' setup and published weeks in it. */
function whole(
  camp: CampWeek,
  { rows, published }: NonNullable<ReturnType<typeof otherProgramsOf>>
): CampRecords {
  const noTime = { timeBlock: null, lastTimeBlock: null };
  const kept = asKept({
    ...camp,
    campers: [],
    coverages: [],
    fixedTimes: camp.fixedActivities.map(({ id }) => ({
      id,
      ...noTime,
      length: null,
      earlyDay: null,
      earlyBlocks: null
    })),
    recurringTimes: camp.recurringActivities.map(({ id }) => ({
      id,
      ...noTime,
      length: null,
      days: []
    })),
    electiveTimes: camp.electiveSets.map(({ id }) => ({
      id,
      ...noTime,
      days: []
    }))
  });
  const text = JSON.stringify({
    ...kept,
    seasons: kept.seasons.map((season) => ({
      ...season,
      setup: {
        ...season.setup,
        activities: camp.activities,
        ...Object.fromEntries(
          Object.entries(rows).map(([kind, more]) => [
            kind,
            [...season.setup[kind as keyof typeof rows], ...more]
          ])
        )
      }
    }))
  } satisfies KeptCamp);
  return campInThisBrowser(
    { read: () => text, write: () => undefined },
    askCore,
    () => published
  ).records;
}

it("a published week still counts a fixed or recurring activity whose time was since taken away", () => {
  const row = (id: string): object => ({ id, name: id, sortOrder: 1 });
  const noTime = {
    program: "teens",
    timeBlock: null,
    lastTimeBlock: null,
    length: 1,
    location: "lake"
  };
  const setup = {
    programs: [
      { ...row("main"), days: ["Monday"] },
      { ...row("teens"), days: ["Monday"] }
    ],
    weeks: [
      { ...row("week-1"), startDate: "2026-06-29", endDate: "2026-07-03" }
    ],
    divisions: [{ ...row("cit"), program: "teens" }],
    groups: [{ ...row("teen-1"), division: "cit", availability: "AllDay" }],
    timeBlocks: [],
    locations: [{ ...row("lake"), groupsThatFit: 1 }],
    activities: [],
    fixedActivities: [
      { ...row("flag"), ...noTime, earlyBlocks: 0, earlyDay: null }
    ],
    recurringActivities: [{ ...row("dip"), ...noTime, days: ["Monday"] }],
    whoRows: [],
    weekExceptions: []
  } as unknown as Parameters<typeof otherProgramsRequest>[0];
  const time = { name: "Early", startTime: "08:30", endTime: "09:30" };
  const request = otherProgramsRequest(
    setup,
    { program: "main", week: "week-1" },
    [
      {
        program: "teens",
        days: [
          {
            date: "2026-06-29",
            blocks: [
              { id: "b1", ...time },
              { id: "b2", ...time, startTime: "09:30", endTime: "10:30" }
            ],
            groups: [{ id: "teen-1", name: "teen-1" }],
            items: [
              { kind: "F", id: "flag", name: "flag" },
              { kind: "R", id: "dip", name: "dip" }
            ],
            rows: ["1,2"]
          }
        ]
      }
    ]
  );
  const { answer } = JSON.parse(replyTo(request ?? "")) as {
    answer: { names: string[]; startTime: string }[];
  };
  assert.deepEqual(
    answer.map(({ names, startTime }) => [startTime, ...names]),
    [
      ["08:30", "flag"],
      ["09:30", "dip"]
    ]
  );
});

/** Its own row's place always counts with an activity; these cases say it doesn't. */
const NO_CAMP_COULD = 5;

describe("every rulebook week with other programs", () => {
  const camps = CASES.map((one) => {
    const made = campOf(one.asked);
    assert.ok("camp" in made, `${one.id}: ${JSON.stringify(made)}`);
    return { ...one, camp: made.camp, others: otherProgramsOf(made.camp) };
  });

  it("is here, and all but five are a camp's whole", () => {
    assert.equal(camps.length, 43);
    assert.equal(
      camps.filter(({ others }) => others === null).length,
      NO_CAMP_COULD
    );
  });

  for (const { id, ask, reply, asked, camp, others } of camps) {
    const places: [string, CampRecords][] = [
      ["from a file", fromAFile(camp)],
      ...(others === null
        ? []
        : [["whole", whole(camp, others)] as [string, CampRecords]])
    ];
    for (const [place, records] of places) {
      it(`${id}, ${place}`, async () => {
        const read = await records.read(weekOf(camp));
        assert.ok("answer" in read, JSON.stringify(read));
        const { seen, ...week } = read.answer;
        assert.notEqual(seen, "");
        assert.deepEqual(week, camp);
        const option = Number(asked["option"]) || 1;
        const isBuild =
          asked["mode"] === "full" && (asked["option"] ?? 1) === option;
        assert.deepEqual(
          plain(JSON.stringify(answerTo(generateRequest(read.answer, option)))),
          plain(
            isBuild
              ? JSON.stringify(
                  (JSON.parse(reply) as { answer: unknown }).answer
                )
              : JSON.stringify(
                  answerTo(
                    JSON.stringify({
                      ...(JSON.parse(ask) as object),
                      camp: { ...asked, mode: "full", option }
                    })
                  )
                )
          )
        );
      });
    }
  }
});
