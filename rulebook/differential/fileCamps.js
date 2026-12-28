/**
 * Seeded random synthetic final runs as the files are made from them (`runDownload`): boardCamps.js's runs,
 * final, with the names a camp really has (commas, quotes, accents, a leading = + - @, very long ones),
 * kept offering and bunk names, a week of the bunks' schedules a day at a time, and, now and then, over a
 * hundred campers. For `cloudflare/test/seats-files-as-today.test.ts`, which holds the typed files
 * (`screens/seats/files.ts`) to today's `downloads.js`.
 */
import { Draw } from "./draw";
import { runViewOfSeed } from "./boardCamps";

const NAMES = [
  "Smith, Jo",
  "+Jo",
  "-Jo",
  "@Jo",
  "=1+1",
  "'=x",
  "''@x",
  "\tTabbed",
  "Zoë Ñandú",
  "Ångström",
  'Quote "Q" O\'Hara',
  "a,b,c",
  "Line\nBreak",
  " padded ",
  "Bea O'Stone",
  "חיים",
  "<b>Kit</b>",
  "x".repeat(300)
];
const OTHERS = ["Swim", "=Swim", "Lunch, early", "Arts & Crafts", "+Free"];

export function downloadOfSeed(seed) {
  const made = runViewOfSeed(seed);
  const r = new Draw(seed + 0x30000000);
  const { view } = made;
  const grow = seed % 9 === 4 ? 40 : 1;
  const campers = Array.from({ length: grow }, (_, copy) =>
    view.campers.map((one) => ({
      ...one,
      id: copy === 0 ? one.id : `${one.id}~${copy}`
    }))
  ).flat();
  const seats = Array.from({ length: grow }, (_, copy) =>
    view.seats.map((one) => ({
      ...one,
      id: copy === 0 ? one.id : `${one.id}~${copy}`,
      camperId:
        copy === 0 || one.camperId === "left"
          ? one.camperId
          : `${one.camperId}~${copy}`
    }))
  ).flat();
  const named = campers.map((one, i) => ({
    ...one,
    name: r.chance(0.6) ? r.pick(NAMES) : one.name,
    // Now and then, choices that are not a list at all (ELECT-2.10).
    choices: seed % 13 === 5 && i === 0 ? "{not a list" : one.choices,
    camperNumber: r.pick([null, null, "12", "=7", "", "A-3"]),
    // A comment is never in a file.
    comment: "A comment"
  }));
  const kept = seats.map((one) => ({
    ...one,
    activityName: r.chance(0.2)
      ? null
      : (one.activityName ?? (r.chance(0.3) ? "=Archery" : null)),
    groupName: r.chance(0.3) ? null : one.groupName
  }));
  const times = view.times;
  const days = [...new Set(times.map(({ day }) => day))].map((day) => {
    const today = times.filter((time) => time.day === day);
    const blocks = [
      ...new Map(today.map((time) => [time.blockId, time])).values()
    ];
    return {
      day,
      blocks: blocks.map(({ blockId, blockName, startTime }) => ({
        id: blockId,
        name: blockName,
        startTime
      })),
      bunks: view.groups
        .filter(() => r.chance(0.9))
        .map(({ id, divisionId }) => ({
          groupId: id,
          cells: blocks.flatMap((time) => {
            if (r.chance(0.1)) return [];
            const mine = today.some(
              (one) =>
                one.blockId === time.blockId && one.divisionId === divisionId
            );
            return [
              {
                blockId: time.blockId,
                name: mine ? "Chugim" : r.pick(OTHERS),
                kind: mine ? "E" : "A",
                blocks: 1 + r.below(2),
                thisSet: mine && r.chance(0.8)
              }
            ];
          })
        }))
    };
  });
  return {
    words: made.words,
    naming: made.naming,
    download: {
      view: {
        ...view,
        run: {
          ...view.run,
          status: "Final",
          finalizedAt: r.pick([
            "2027-07-01T12:00:00.000Z",
            "2027-07-14",
            "",
            null
          ]),
          finalizedBy: r.pick([null, "Dana Levy", "Mo", ""])
        },
        // A linked choice's name a spreadsheet would take for a formula.
        linkedChoices: (view.linkedChoices ?? []).map((one) =>
          r.chance(0.3) ? { ...one, name: `=${one.name ?? "Linked"}` } : one
        ),
        setName: r.pick([
          "Chugim",
          "Chugim, Level 2",
          'The "Big" Set',
          "=Set",
          ""
        ]),
        sourceFile: r.pick([null, null, "choices.xlsx", "=file.xlsx"]),
        // A long name is cut for a sheet's tab, and two cut alike are told apart.
        offerings: view.offerings.map((one, i) => ({
          ...one,
          name: r.chance(0.3)
            ? `${"Long elective name ".repeat(3)}${i % 2 === 0 ? "A" : "B"}`
            : one.name
        })),
        campers: named,
        seats: kept
      },
      weekName: r.pick([
        "Week 1",
        "Week 3 = Color War",
        'Week "4"',
        "Shavua, 2",
        "",
        null
      ]),
      days
    }
  };
}
