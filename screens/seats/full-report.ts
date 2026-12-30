/**
 * The Full Report: Camper schedules, Rosters (who is where, a row per camper, the count once), Problems
 * (what needs a look, by kind, in the counter's words) and the Summary (the run in counts). From the
 * desktop's exportActivityRoster.js, exportRunExceptions.js and exportRunSummary.js; unordered choices
 * are never counted as a rank.
 */
import { camperScheduleRows } from "./camper-schedules.ts";
import { guarded, type Cell, type FilesRead, type Sheet } from "./files.ts";
import { isInOrder, ordinal } from "./words.ts";

const RANK_NAMES: Readonly<Record<number, string>> = {
  1: "First",
  2: "Second",
  3: "Third",
  4: "Fourth",
  5: "Fifth"
};
const firstName = (name: string | null): string =>
  (name ?? "").split(" ")[0] ?? "";

/** Who is where, a row per camper, the count once. */
function rosterRows(read: FilesRead): readonly (readonly Cell[])[] {
  const { words } = read;
  const body = read.board.offeringRows.flatMap(({ offering, cells }) =>
    cells
      .filter(({ offered }) => offered)
      .flatMap(({ column: { time }, roster }) => {
        const seats = offering.noLimit
          ? "No limit"
          : // Blank or 0: no limit, its seats not chosen (ELECT-4.1).
            offering.seats === null || offering.seats === 0
            ? ""
            : offering.seats;
        return roster
          .toSorted((a, b) => read.byBunkThenName(a.camper, b.camper))
          .map(({ camper, seat }, i): Cell[] => [
            read.says.day(time.day),
            time.blockName,
            read.offeringName(seat),
            camper.name,
            read.bunkOf(camper, seat),
            i === 0 ? roster.length : "",
            i === 0 ? seats : ""
          ]);
      })
  );
  return [
    [
      "Day",
      words.sFirst("TimeBlock"),
      words.sFirst("Activity"),
      words.sFirst("Camper"),
      words.sFirst("Group"),
      "Count",
      words.pFirst("Seats")
    ],
    ...body
  ];
}

/** What needs a look, by kind. */
function problemRows(read: FilesRead): readonly (readonly Cell[])[] {
  const { words: t, board, run, says } = read;
  const p = board.problems;
  const body: (readonly Cell[])[] = [
    ...p.unplaced.map(({ camper, column }) => [
      "Couldn't be placed",
      camper.name,
      column.words,
      ""
    ]),
    ...p.dropped.map(({ offering, column, dropped }) => [
      "Dropped below minimum",
      "",
      column.words,
      `${offering.name}: had ${String(dropped.had)} of ${String(dropped.needed)}`
    ]),
    ...p.belowMinimum.map(({ offering, column, count }) => [
      "Kept below minimum",
      "",
      column.words,
      `${offering.name}: ${String(count)} of ${String(offering.minimum ?? 0)}`
    ]),
    ...p.overSeats.map(({ offering, column, count, seats }) => [
      `Over its ${t.pIn("Seats")}`,
      "",
      column.words,
      `${offering.name}: ${String(count)} of ${String(seats)}`
    ]),
    // Blank or 0 seats, seated with no limit: "needs its seats chosen" (ELECT-4.1).
    ...p.noSeats.map(({ name }) => [
      `Needs its ${t.pIn("Seats")} chosen`,
      "",
      "",
      `Choose how many ${t.pIn("Seats")} "${name}" has`
    ]),
    // Linked choices: not given in full, given one period at a time, and asked for where they don't apply.
    ...p.linked.map(({ name, text }) => [
      `${t.sFirst("LinkedChoice")} not given in full`,
      "",
      "",
      `${name}: ${text}`
    ]),
    ...p.split.map((one) => [
      `Given their ${t.sIn("LinkedChoice")} one ${t.sIn("TimeBlock")} at a time`,
      one.camper.name,
      // The period it shares with a linked choice kept as a set; none when absent or locked.
      (one.reason === "shared" ? board.columnByKey.get(one.timeKey) : undefined)
        ?.words ?? "",
      one.text
    ]),
    ...p.uncovered.map(({ camper, text }) => [
      `${t.sFirst("LinkedChoice")} not for their ${t.sIn("Division")}`,
      camper.name,
      "",
      text
    ]),
    ...p.stray.map(({ camper }) => [
      "Lock no longer applies",
      camper.name,
      "",
      ""
    ]),
    ...p.noOfferings.map(({ words }) => ["Nothing offered", "", words, ""]),
    ...[...board.seatAt.values()]
      .filter(({ ranked }) => board.chosen.known && ranked === null)
      .map(({ camper, time, seat }) => [
        "Not one they chose",
        camper.name,
        says.timeWords(time),
        read.offeringName(seat)
      ])
  ];
  const named = new Map(run.campers.map((camper) => [camper.id, camper]));
  run.campers.forEach((camper) => {
    if (!camper.groupId) {
      body.push([`No ${t.sIn("Group")} on the sheet`, camper.name, "", ""]);
    } else if (run.timesOf(camper).length === 0) {
      body.push([
        `${t.sFirst("Group")} has no ${t.sIn("ElectiveSet")} this ${t.sIn("Week")}`,
        camper.name,
        "",
        ""
      ]);
    }
    // ELECT-2.10: choices that can't be read are never "No choices".
    const { outcome } = board.chosen.of(camper.id);
    if (outcome === "unreadable") {
      body.push([says.unread, camper.name, "", ""]);
    } else if (outcome === "none") {
      body.push(["No choices", camper.name, "", ""]);
    }
  });
  p.unmatched.forEach(({ camperId, text }) => {
    body.push([
      "Choice not matched",
      named.get(camperId)?.name ?? "",
      "",
      text
    ]);
  });
  if (read.view.scheduleChanged) {
    body.push([
      "Changed since",
      "",
      "",
      "Schedule changed since it was finalized"
    ]);
  }
  return [["Problem", t.sFirst("Camper"), "Time", "Detail"], ...body];
}

/**
 * The run in counts: what it is, how many were placed, seats by how they were chosen (an unordered choice
 * is "One of their choices", never a rank), and how many campers were in one offering more than once
 * (repeats are normal; the plan reports them).
 */
export function summaryRows(read: FilesRead): readonly (readonly Cell[])[] {
  const { words: t, board, view, says } = read;
  const placed = [...board.seatAt.values()];
  const byRank = new Map<number, number>();
  let oneOf = 0;
  let notChosen = 0;
  placed.forEach(({ ranked }) => {
    if (ranked === null) {
      // Not known how they were chosen: said below, never counted.
      notChosen += board.chosen.known ? 1 : 0;
    } else if (!isInOrder(ranked)) {
      oneOf += 1;
    } else {
      byRank.set(ranked.rank, (byRank.get(ranked.rank) ?? 0) + 1);
    }
  });
  const offeringsOf = Map.groupBy(placed, ({ camper }) => camper.id);
  const repeats = [...offeringsOf.values()].filter(
    (mine) =>
      new Set(mine.map(({ seat }) => seat.offeringId)).size < mine.length
  ).length;
  const finalWhen = [
    says.shortDate(view.run.finalizedAt ?? ""),
    firstName(view.run.finalizedBy)
  ]
    .filter(Boolean)
    .join(" · ");
  const { problems } = board;
  return [
    [t.pFirst("Seats"), view.run.name],
    ["Final", view.scheduleChanged ? "Changed since" : finalWhen],
    [t.sFirst("ElectiveSet"), read.setName],
    [t.sFirst("Week"), read.weekName],
    ...(view.sourceFile ? [["Choices from", view.sourceFile]] : []),
    [t.pFirst("Camper"), board.counter.total],
    [
      "Placed",
      `${String(board.counter.placed)} of ${String(board.counter.total)}`
    ],
    // Lines that only count something to look at are left out at 0 (word walk W3).
    ...(problems.unplaced.length > 0
      ? [["Couldn't be placed", problems.unplaced.length]]
      : []),
    ...[...byRank.keys()]
      .toSorted((a, b) => a - b)
      .map((rank) => [
        `${RANK_NAMES[rank] ?? ordinal(rank)} choice`,
        byRank.get(rank) ?? 0
      ]),
    ...(!board.chosen.known && problems.unreadable.length > 0
      ? [[says.unread, problems.unreadable.length]]
      : []),
    ...(oneOf > 0 ? [["One of their choices", oneOf]] : []),
    ...(notChosen > 0 ? [["Not one they chose", notChosen]] : []),
    ...(repeats > 0
      ? [[`In one ${t.sIn("Elective")} more than once`, repeats]]
      : [])
  ];
}

export const fullReportSheets = (read: FilesRead): readonly Sheet[] => [
  {
    name: `${read.words.sFirst("Camper")} schedules`,
    rows: guarded(camperScheduleRows(read), read.says),
    widths: [24, 12, 12, 14, 8, 22, 14, 8]
  },
  {
    name: "Rosters",
    rows: guarded(rosterRows(read), read.says),
    widths: [12, 14, 22, 24, 12, 8, 8]
  },
  {
    // Word walk 2026-11-12: "Problems", never the accounting word "Exceptions".
    name: "Problems",
    rows: guarded(problemRows(read), read.says),
    widths: [30, 24, 22, 40]
  },
  {
    name: "Summary",
    rows: guarded(summaryRows(read), read.says),
    widths: [30, 30]
  }
];
