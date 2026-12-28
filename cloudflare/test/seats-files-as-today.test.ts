/**
 * The elective files and the rosters on paper, as today's `downloads.js` makes them and as `screens/seats/files.ts`
 * does, on made-up final runs (`rulebook/differential/fileCamps.js`): every sheet, every cell, every file
 * name and every printed page, the same, down to a cell that is a number or empty text. Names are of every kind (commas, quotes,
 * accents, a leading = + - @, 300 letters), and one run in nine has over a hundred campers.
 * `SEAT_FILES` runs (default 300; more on GitHub, skills/engine-proof), from `SEAT_FILES_FROM`; one run in five is
 * read with no answer from the core.
 */
import assert from "node:assert/strict";
import { it } from "node:test";
import { limitOf } from "../app/door/elective-core.ts";
import { replyTo } from "./engine.ts";
import { asToday, firstDifference, pageOf } from "./seats-open-run.ts";
import { seatsOnThePage, type SeatsOnThePage } from "./todays-seats.ts";
import {
  filesAsToday,
  filesBeforeTyped,
  filesNow,
  type MadeFiles
} from "./todays-files.ts";

const RUNS = Number(process.env["SEAT_FILES"] ?? 300);
const FROM = Number(process.env["SEAT_FILES_FROM"] ?? 1);
const OPEN = "ElectiveSeatsController.runDownload";
const nothing = (): Promise<never> => Promise.reject(new Error("unasked"));

type Answered = ReturnType<
  Awaited<ReturnType<typeof filesNow>>["downloadOfSeed"]
>;

/** The run as the page's door answers a download: its view with what the core read of the choices. */
async function answered(
  { withLinkedGiven, naming }: SeatsOnThePage,
  run: Answered,
  isSilent: boolean
): Promise<Answered["download"]> {
  const askCoreRaw = (ask: string): Promise<string> =>
    Promise.resolve(replyTo(ask));
  const { view } = run.download;
  const offerings = await Promise.all(
    view.offerings.map(async (one) => ({
      ...one,
      limit: (
        await limitOf(
          { askCoreRaw },
          { seats: one.seats, noSeatLimit: one.noLimit }
        )
      ).limit
    }))
  );
  const door = {
    ...Object.fromEntries(
      [
        "openRun",
        "assignSeats",
        "changeSeat",
        "finalizeRun",
        "startNewVersion"
      ].map((name) => [`ElectiveSeatsController.${name}`, nothing])
    ),
    [OPEN]: () =>
      Promise.resolve({ ...run.download, view: { ...view, offerings } })
  };
  const got = await naming(run.naming, () =>
    Promise.resolve(
      withLinkedGiven(door, isSilent ? nothing : askCoreRaw)[OPEN]?.({})
    )
  );
  return got as Answered["download"];
}

/** As today's own board reads the run: what was dropped is text there. */
const oldOf = (download: Answered["download"]): object => ({
  ...download,
  view: asToday(download.view)
});
const ACTIVITIES = new Map([
  ["a1", "Archery, season's"],
  ["a2", "=Drama"],
  ["a3", ""],
  ["a9", "Not in the set"]
]);
const KINDS = ["rosters", "schedules", "report", "campers"] as const;

/** What the runs came to, so that none of it passes by never being there. */
function reached(files: MadeFiles): readonly string[] {
  const all = [files.rosters, files.schedules, files.report].flatMap(
    ({ sheets }) => sheets
  );
  const cells = all.flatMap(({ rows }) => rows.flat());
  const text = JSON.stringify(cells);
  return [
    ...(files.paper.pages.length > 0 ? ["pages"] : ["no pages"]),
    ...(files.paper.pages.length > 2 ? ["many pages"] : []),
    ...(typeof files.campers === "string" ? ["campers refused"] : ["campers"]),
    ...(files.rosters.sheets.length === 0 ? ["no roster sheet"] : []),
    ...(files.rosters.sheets.some(({ name }) => / \d$/.test(name))
      ? ["sheet name told apart"]
      : []),
    ...(files.rosters.sheets.some(({ name }) => name.length === 28)
      ? ["sheet name cut"]
      : []),
    ...(cells.some((cell) => typeof cell === "number") ? ["numbers"] : []),
    ...(cells.some((cell) => cell === "") ? ["blanks"] : []),
    ...(cells.some((cell) => typeof cell === "string" && cell.startsWith("'="))
      ? ["guarded ="]
      : []),
    ...(cells.some((cell) => typeof cell === "string" && /^'[+@-]/.test(cell))
      ? ["guarded + - @"]
      : []),
    ...(text.includes("Smith, Jo") ? ["comma"] : []),
    ...(text.includes('\\"Q\\"') ? ["quote"] : []),
    ...(text.includes("Zoë") ? ["accent"] : []),
    ...(text.includes("xxxxxxxxxx") ? ["long name"] : []),
    ...(text.includes("Dropped") ? ["dropped"] : []),
    ...(text.includes("Couldn't be placed") ? ["unplaced"] : []),
    ...(text.includes("Not one they chose") ? ["not chosen"] : []),
    ...(text.includes("Changed since") ? ["changed since"] : []),
    ...(text.includes("Choices couldn't be read") ? ["unreadable"] : []),
    ...(text.includes("No choices") ? ["no choices"] : []),
    ...(text.includes("Choice not matched") ? ["not matched"] : []),
    ...(text.includes("One of their choices") ? ["one of"] : []),
    ...(text.includes("Over its") ? ["over"] : []),
    ...(text.includes("Kept below minimum") ? ["below"] : []),
    ...(text.includes("Lock no longer applies") ? ["stray"] : []),
    ...(text.includes("not given in full") ? ["linked"] : []),
    ...(text.includes("at a time") ? ["split"] : []),
    ...(text.includes("not for their") ? ["uncovered"] : []),
    ...(/Needs its .* chosen/.test(text) ? ["needs seats"] : []),
    ...(text.includes("on the sheet") ? ["no bunk"] : []),
    ...(text.includes("Choices from") ? ["source file"] : []),
    ...(text.includes("Nothing offered") ? ["nothing offered"] : []),
    ...(all.some(({ rows }) => rows.length > 100) ? ["over 100 rows"] : []),
    ...(files.schedules.sheets.some(({ rows }) => rows.length > 3)
      ? ["schedules"]
      : []),
    ...(files.schedules.sheets.some(({ rows }) =>
      rows.some((row) => row[7] === 2)
    )
      ? ["several blocks"]
      : [])
  ];
}

it(`makes ${String(RUNS)} made-up final runs' files as it did before, from ${String(FROM)}`, async (t) => {
  Object.assign(globalThis, { document: pageOf() });
  const [before, today, over, now, page] = await Promise.all([
    filesBeforeTyped(),
    filesAsToday(),
    import("./todays-files.ts").then(({ filesOverTypedBoard }) =>
      filesOverTypedBoard()
    ),
    filesNow(),
    seatsOnThePage()
  ]);
  t.mock.method(console, "warn", () => undefined);
  const got = new Map<string, number>();
  for (let seed = FROM; seed < FROM + RUNS; seed += 1) {
    const isSilent = seed % 5 === 0;
    const run = now.downloadOfSeed(seed);
    const download = await answered(page, run, isSilent);
    const was = before.filesOf(
      oldOf(download),
      run.words,
      run.naming,
      ACTIVITIES
    );
    const is = now.filesOf(download, run.words, run.naming, ACTIVITIES);
    assert.equal(firstDifference(was, is), null, `run ${String(seed)}`);
    assert.deepEqual(
      over.filesOf(download, run.words, run.naming, ACTIVITIES),
      is,
      `over the typed board ${String(seed)}`
    );
    if (!isSilent) {
      assert.equal(
        firstDifference(
          today.filesOf(oldOf(download), run.words, run.naming, ACTIVITIES),
          is
        ),
        null,
        `run ${String(seed)}, today`
      );
    }
    for (const what of new Set(reached(is))) {
      got.set(what, (got.get(what) ?? 0) + 1);
    }
    for (const kind of KINDS) {
      assert.ok(kind in is);
    }
  }
  t.diagnostic(
    [...got]
      .sort()
      .map(([what, n]) => `${what}: ${String(n)}`)
      .join(", ")
  );
  if (RUNS >= 300) {
    const never = [
      "pages",
      "many pages",
      "campers",
      "campers refused",
      "sheet name told apart",
      "numbers",
      "blanks",
      "guarded =",
      "guarded + - @",
      "comma",
      "quote",
      "accent",
      "long name",
      "dropped",
      "unplaced",
      "not chosen",
      "changed since",
      "unreadable",
      "no choices",
      "not matched",
      "one of",
      "over",
      "below",
      "stray",
      "linked",
      "split",
      "uncovered",
      "needs seats",
      "no bunk",
      "source file",
      "nothing offered",
      "over 100 rows",
      "sheet name cut",
      "schedules",
      "several blocks"
    ].filter((what) => !got.has(what));
    assert.deepEqual(never, []);
  }
});
