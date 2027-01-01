/**
 * A camp's own shelf (app/door/web-shelf.ts), over the real Worker: every kind of row kept, changed,
 * deleted and read back; only what changed sent; and what it says when a save fails.
 */
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { KEPT_KINDS } from "../../screens/records/kept-camp.ts";
import type { KeptCamp } from "../../screens/records/setup-in-memory.ts";
import { LIST_KINDS } from "../../screens/records/setup.ts";
import type { Send } from "../../screens/records/web.ts";
import type { KeptRow } from "../app/door/shared/kept.ts";
import type { KeptAs, KeptKind } from "../app/door/shared/kept-kinds.ts";
import type { Save, Shelf } from "../app/door/shared/shelf.ts";
import { benchCamp } from "../local/made-up.ts";
// First of the app's: it says where the app's `c/` names are.
import "./app-doors.ts";
import { startPlace, type Place } from "./place.ts";

const { KeptInTab } = await import("../app/door/shared/kept.ts");
const { KINDS } = await import("../app/door/shared/kept-kinds.ts");
const { NewerCamp } = await import("../app/door/shared/shelf.ts");
const { openWebShelf } = await import("../app/door/web-shelf.ts");

let place: Place;
before(async () => {
  place = await startPlace();
});
after(() => place.stop());

/** One made-up camp of the Worker's, as one page after another opens it. */
function site(name: string) {
  const local = place.campNamed(name);
  const bodies: Sent[] = [];
  const send: Send = (address, init) => {
    bodies.push(JSON.parse(init.body as string) as Sent);
    return local.send(address, init);
  };
  return {
    local,
    bodies,
    open: (): Promise<Shelf> => openWebShelf(place.server().url, send)
  };
}
interface Sent {
  readonly camp?: {
    readonly seasons: readonly { setup: { season: { id: string } } }[];
    readonly schedules: readonly unknown[];
    readonly goneSeasons: readonly string[];
    readonly goneSchedules: readonly unknown[];
  } | null;
  readonly rows?: readonly { id: string }[];
}

const nothing: KeptCamp = {
  format: 1,
  campWords: [],
  seasons: [],
  schedules: [],
  saves: []
};
const save = (
  rows: readonly KeptRow[],
  camp: KeptCamp | null = null,
  isCampNew = camp !== null
): Save => ({ camp, isCampNew, rows, file: null, all: () => rows });
const gone = (kind: KeptKind, id: string): KeptRow => ({
  kind,
  id,
  row: null
});

const at = "2026-06-01T12:00:00.000Z";
const who = { byYou: true, byName: null };
/** A row of every kind: a new kind doesn't compile here until it has one. */
const EVERY: { readonly [K in KeptKind]: KeptAs<K> } = {
  schedules: {
    id: "schedules-1",
    program: "program-1",
    week: "week-1",
    status: "Version",
    origin: "Manual",
    name: "Before Rebuild",
    revision: 1,
    option: null,
    notes: null,
    days: []
  },
  scheduleFacts: {
    id: "schedules-1",
    savedAt: at,
    reason: "SavedByHand",
    publishedAt: null
  },
  publishedSpecials: { id: "schedules-1", specials: [] },
  rainMarks: {
    id: "schedules-1",
    days: [{ date: "2026-06-22", cells: ["group-1|block-1|activity-1"] }]
  },
  acceptedLines: { id: "schedules-1", lines: [{ k: "open", s: null, n: 1 }] },
  campNamed: { id: "camp", name: "Maple Grove" },
  archivedSeasons: { id: "season-1" },
  copiedFrom: { id: "season-2", season: "season-1" },
  locationTypes: {
    id: "type-1",
    season: "season-1",
    name: "Field",
    sortOrder: 1
  },
  goneHolders: { id: "holder-1" },
  setupMore: { id: "location-1", locationType: "type-1", notes: "אגם" },
  learned: {
    id: "answer-1",
    question: "Is Gym the Big Gym?",
    answer: "Yes",
    shape: null,
    fromSuggestion: false,
    fromLearned: false,
    guess: null,
    savedAt: at,
    answeredOn: "2026-06-01",
    ...who,
    inBin: false
  },
  learnedEvents: {
    id: "event-1",
    what: "answered",
    question: "Is Gym the Big Gym?",
    answer: "Yes",
    shape: null,
    fromSuggestion: false,
    answerId: "answer-1",
    savedAt: at,
    answeredOn: "2026-06-01",
    ...who
  },
  campers: {
    id: "camper-1",
    season: "season-1",
    name: "Made Up",
    camperNumber: null,
    comment: null,
    withdrawn: false
  },
  electiveRuns: {
    id: "run-1",
    season: "season-1",
    name: "Choice Time",
    electiveSet: "set-1",
    week: "week-1",
    schedule: "schedules-1",
    status: "Committed",
    revision: 1,
    createdAt: at,
    sourceFile: null,
    sourceFingerprint: null,
    timesFingerprint: null,
    dropped: [],
    finalSchedule: null,
    finalizedAt: null,
    newVersionOf: null
  },
  camperChoices: {
    id: "choices-1",
    run: "run-1",
    camper: "camper-1",
    group: null,
    choices: [],
    importedChoices: null,
    manualChange: false
  },
  seats: {
    id: "seat-1",
    run: "run-1",
    camper: "camper-1",
    group: null,
    date: "2026-06-22",
    timeBlock: "block-1",
    offering: "offering-1",
    linkedChoice: null,
    locked: false,
    byHand: false,
    activityName: null,
    locationName: null,
    groupName: null
  },
  linkedChoices: {
    id: "linked-1",
    name: "Boats",
    electiveSet: "set-1",
    offering: "offering-1",
    appliesTo: "All",
    sortOrder: null,
    divisions: [],
    periods: []
  },
  imports: {
    id: "import-1",
    season: "season-1",
    files: "camp.xlsx",
    createdAt: at,
    undoneAt: null,
    made: [],
    changed: [],
    versions: [],
    left: [],
    open: []
  },
  importFiles: { id: "import-1", text: "[]" }
};
/** What changes in each; null where its id is all it has. A new kind doesn't compile without one. */
const CHANGED: { readonly [K in KeptKind]: Partial<KeptAs<K>> | null } = {
  schedules: { name: "Before Start Over", revision: 2 },
  scheduleFacts: { publishedAt: at },
  publishedSpecials: {
    specials: [
      {
        kind: "D",
        id: "special-1",
        name: "Color War",
        notes: null,
        date: "2026-06-22",
        plan: null
      }
    ]
  },
  rainMarks: { days: [] },
  acceptedLines: { lines: [] },
  campNamed: { name: "Cedar Hill" },
  archivedSeasons: null,
  copiedFrom: { season: "season-3" },
  locationTypes: { name: "Court" },
  goneHolders: null,
  setupMore: { notes: null },
  learned: { answer: "No" },
  learnedEvents: { answer: "No" },
  campers: { name: "Made Up Too" },
  electiveRuns: { name: "Second Choice Time" },
  camperChoices: { manualChange: true },
  seats: { locked: true },
  linkedChoices: { name: "Canoes" },
  imports: { undoneAt: at },
  importFiles: { text: "[1]" }
};
const everyRow: KeptRow[] = (Object.keys(EVERY) as KeptKind[]).map((kind) => ({
  kind,
  id: EVERY[kind].id,
  row: EVERY[kind]
}));
const byKind = (rows: readonly KeptRow[]): KeptRow[] =>
  [...rows].sort((a, b) => a.kind.localeCompare(b.kind));

/** The rows a page that opens the camp now reads, checked as the app checks them. */
async function readBack(open: () => Promise<Shelf>): Promise<KeptRow[]> {
  const kept = new KeptInTab(
    "own",
    await open(),
    () => [],
    () => undefined
  );
  assert.equal(kept.howLost, null);
  return byKind(kept.rows.filter(({ row }) => row !== null));
}

const made = benchCamp("small");
const seasonNamed = (id: string): KeptCamp["seasons"][number] => ({
  setup: {
    ...(Object.fromEntries(
      LIST_KINDS.map((kind) => [kind, []])
    ) as unknown as KeptCamp["seasons"][number]["setup"]),
    season: { ...made.season, id },
    campWords: []
  },
  revision: "r1"
});
const weekOf = (season: string): KeptCamp["schedules"][number] => ({
  season,
  program: "program-1",
  week: "week-1",
  rev: 1,
  option: null,
  notes: null,
  days: []
});

/** What a failed save says, in Apex's shape. */
const saysNo = (words: RegExp) => (error: unknown) => {
  assert.match((error as { body: { message: string } }).body.message, words);
  return true;
};

describe("a camp's own shelf", () => {
  it("has a row of every kind to prove it with", () => {
    assert.deepEqual(Object.keys(EVERY).sort(), Object.keys(KINDS).sort());
    assert.deepEqual(Object.keys(EVERY).sort(), [...KEPT_KINDS].sort());
  });

  it("opens a camp not begun as one, with nothing lost", async () => {
    const shelf = await site("new").open();
    assert.equal(shelf.had, null);
    assert.equal(shelf.isLost, false);
    assert.equal(shelf.isForgetful, false);
  });

  it("keeps, changes, deletes and reads back a row of every kind", async () => {
    const { open } = site("every-kind");
    const shelf = await open();
    await shelf.keep(save(everyRow));
    assert.deepEqual(await readBack(open), byKind(everyRow));

    // Changed by a page that opened it since.
    const again = await open();
    const changed = everyRow.map((one): KeptRow => ({
      ...one,
      row: { ...one.row, ...CHANGED[one.kind] }
    }));
    await again.keep(save(changed));
    assert.deepEqual(await readBack(open), byKind(changed));

    await (
      await open()
    ).keep(save(everyRow.map(({ kind, id }) => gone(kind, id))));
    assert.deepEqual(await readBack(open), []);
  });

  it("sends only the seasons, weeks and rows that changed", async () => {
    const { open, bodies } = site("only-changed");
    const camp = {
      ...nothing,
      seasons: [seasonNamed("season-1"), seasonNamed("season-2")],
      schedules: [weekOf("season-1"), weekOf("season-2")]
    };
    await (await open()).keep(save([], camp));
    const shelf = await open();
    const renamed = { ...seasonNamed("season-2"), revision: "r2" };
    bodies.length = 0;
    await shelf.keep(
      save([], { ...camp, seasons: [seasonNamed("season-1"), renamed] })
    );
    const [one] = bodies;
    assert.deepEqual(
      one?.camp?.seasons.map(({ setup }) => setup.season.id),
      ["season-2"]
    );
    assert.deepEqual(one.camp.schedules, []);
    assert.deepEqual(one.camp.goneSchedules, []);
    // A row alone says nothing of the camp; a season gone takes its weeks.
    await shelf.keep(save(everyRow.slice(0, 1)));
    assert.equal(bodies[1]?.camp, null);
    await shelf.keep(
      save([], { ...nothing, seasons: [seasonNamed("season-1")] })
    );
    assert.deepEqual(bodies[2]?.camp?.goneSeasons, ["season-2"]);
    assert.deepEqual(bodies[2].camp.goneSchedules, [
      { season: "season-1", program: "program-1", week: "week-1" }
    ]);
    const read = (await open()).had?.camp as KeptCamp;
    assert.deepEqual(
      read.seasons.map(({ setup }) => setup.season.id),
      ["season-1"]
    );
    assert.deepEqual(read.schedules, []);
  });

  it("keeps what one page goes on changing of the camp itself", async () => {
    const { open } = site("goes-on");
    const shelf = await open();
    const word = { term: "Group", singular: "Bunk", plural: "Bunks" };
    await shelf.keep(
      save([], {
        ...nothing,
        seasons: [seasonNamed("season-1"), seasonNamed("season-2")],
        schedules: [weekOf("season-1")]
      })
    );
    const now: KeptCamp = {
      ...nothing,
      campWords: [word],
      seasons: [seasonNamed("season-1")],
      schedules: [{ ...weekOf("season-1"), rev: 2 }]
    };
    await shelf.keep(save([], now));
    assert.deepEqual((await open()).had?.camp, now);
  });

  it("sends again all that a failed save didn't keep", async () => {
    const { local } = site("again");
    let isCut = false;
    const shelf = await openWebShelf(place.server().url, (address, init) =>
      isCut
        ? Promise.reject(new TypeError("Failed to fetch"))
        : local.send(address, init)
    );
    const seat: KeptRow = { kind: "seats", id: "seat-1", row: EVERY.seats };
    await shelf.keep(save([seat]));
    const camp = { ...nothing, seasons: [seasonNamed("season-1")] };
    isCut = true;
    await assert.rejects(shelf.keep(save([gone("seats", "seat-1")], camp)));
    isCut = false;
    await shelf.keep(save([gone("seats", "seat-1")], camp));
    const { had } = await site("again").open();
    assert.deepEqual(had?.camp, camp);
    assert.deepEqual(had.rows, []);
  });

  it("asks once more when a save gets no answer, so it is saved once", async () => {
    const { open, local } = site("unanswered");
    let isLost = false;
    const shelf = await openWebShelf(
      place.server().url,
      async (address, init) => {
        const response = await local.send(address, init);
        if (isLost) {
          isLost = false;
          throw new TypeError("Failed to fetch");
        }
        return response;
      }
    );
    const seat: KeptRow = { kind: "seats", id: "seat-1", row: EVERY.seats };
    isLost = true;
    await shelf.keep(save([seat]));
    // From the revision it made, not refused as someone else's.
    await shelf.keep(save([gone("seats", "seat-1")]));
    assert.deepEqual(await readBack(open), []);
  });

  it("says it can't tell when asking again gets no answer that it was saved", async () => {
    for (const second of ["lost", "signed out"] as const) {
      const { local } = site(`unanswered-${second.replace(" ", "-")}`);
      let asked = 0;
      let isOpen = false;
      const shelf = await openWebShelf(
        place.server().url,
        async (address, init) => {
          if (!isOpen) {
            isOpen = true;
            return local.send(address, init);
          }
          asked += 1;
          if (asked === 2 && second === "signed out") {
            return new Response(null, { status: 302 });
          }
          throw new TypeError("Failed to fetch");
        }
      );
      await assert.rejects(
        shelf.keep(save(everyRow)),
        saysNo(/^Disconnected or Canceled$/)
      );
      assert.equal(asked, 2, second);
    }
  });

  it("says why a camp didn't open, when it isn't the connection", async () => {
    const opening = (response: () => Response): Promise<Shelf> =>
      openWebShelf(place.server().url, () => Promise.resolve(response()));
    await assert.rejects(
      opening(() => new Response(null, { status: 302 })),
      saysNo(/^Sign in to use Shoresh\./)
    );
    await assert.rejects(
      opening(() => Response.json({ failure: { kind: "unexplained" } })),
      saysNo(/^That didn't work\. Try again\./)
    );
    // No answer at all: the page's own words, about the connection.
    await assert.rejects(
      opening(() => {
        throw new TypeError("Failed to fetch");
      }),
      (error: unknown) => !Object.hasOwn(error as object, "body")
    );
  });

  it("says a camp kept by a newer Shoresh is, and a save too big", async () => {
    const { open, local } = site("newer");
    const shelf = await open();
    const text = "x".repeat(2_200_000);
    await assert.rejects(
      shelf.keep(
        save([{ kind: "importFiles", id: "i", row: { id: "i", text } }])
      ),
      saysNo(/^That's more than can be saved at once/)
    );
    await shelf.keep(save(everyRow));
    await local.run({
      query: `UPDATE "keptCamp" SET "format" = 2`,
      values: []
    });
    await assert.rejects(open(), NewerCamp);
  });

  it("leaves out a row made and deleted since the last save", async () => {
    const { open } = site("made-and-deleted");
    const shelf = await open();
    const [camper, seat] = [EVERY.campers, EVERY.seats];
    const kept: KeptRow = { kind: "campers", id: camper.id, row: camper };
    // The server refuses the whole save for a delete of a seat it never had.
    await shelf.keep(
      save([
        { kind: "seats", id: seat.id, row: seat },
        kept,
        gone("seats", seat.id),
        gone("camperChoices", "never-there")
      ])
    );
    assert.deepEqual(await readBack(open), [kept]);
    // Once deleted it is no longer there to delete again.
    await shelf.keep(save([{ kind: "seats", id: seat.id, row: seat }]));
    await shelf.keep(save([gone("seats", seat.id)]));
    await shelf.keep(save([gone("seats", seat.id)]));
    assert.deepEqual(await readBack(open), [kept]);
  });

  it("never reads one kind and id back twice", async () => {
    const { open } = site("once");
    const shelf = await open();
    const seat = EVERY.seats;
    const under = (run: string): KeptRow => ({
      kind: "seats",
      id: seat.id,
      row: { ...seat, run }
    });
    await shelf.keep(save([under("run-1"), under("run-1")]));
    // The server would keep it in both runs.
    await assert.rejects(shelf.keep(save([under("run-2")])), saysNo(/nothing/));
    await assert.rejects(
      (await open()).keep(save([under("run-2")])),
      saysNo(/nothing/)
    );
    assert.deepEqual(await readBack(open), [under("run-1")]);
  });

  it("calls a camp whose record is missing lost, never new", async () => {
    const { open, local } = site("missing");
    // Its name alone, before any season, is a camp begun: not lost.
    const named = everyRow.filter(({ kind }) => kind === "campNamed");
    await (await open()).keep(save(named));
    assert.equal((await open()).isLost, false);
    assert.deepEqual(await readBack(open), named);
    // Its record gone, and nothing left beside it.
    await local.run(
      { query: `UPDATE "keptCamp" SET "words" = NULL`, values: [] },
      { query: `DELETE FROM "keptRow"`, values: [] }
    );
    const shelf = await open();
    assert.equal(shelf.isLost, true);
    assert.equal(shelf.had, null);
    // And the other way about: rows, with no record of any save.
    const other = site("headless");
    await (await other.open()).keep(save(named));
    await other.local.run({ query: `DELETE FROM "keptCamp"`, values: [] });
    assert.equal((await other.open()).isLost, true);
  });

  it("says why a save failed, in words that fit", async () => {
    const { open } = site("fails");
    const stale = await open();
    await (await open()).keep(save(everyRow));
    await assert.rejects(
      stale.keep(save(everyRow)),
      saysNo(/^Someone else changed this since you opened it\. Reload/)
    );
    // And each time after: trying again must never put it over theirs.
    await assert.rejects(
      stale.keep(save(everyRow)),
      saysNo(/^Someone else changed/)
    );
    const answers = (response: () => Response): Send => {
      let isOpen = false;
      return async (address, init) => {
        if (!isOpen) {
          isOpen = true;
          return site("fails").local.send(address, init);
        }
        return response();
      };
    };
    const signedOut = await openWebShelf(
      place.server().url,
      answers(
        () => new Response(null, { status: 302, headers: { location: "/in" } })
      )
    );
    await assert.rejects(
      signedOut.keep(save(everyRow)),
      saysNo(/^Sign in to use Shoresh\./)
    );
    // No answer: it may be saved, so the screens are told there was none (errors.ts, NO_REPLY).
    const cut = await openWebShelf(
      place.server().url,
      answers(() => {
        throw new TypeError("Failed to fetch");
      })
    );
    await assert.rejects(
      cut.keep(save(everyRow)),
      saysNo(/^Disconnected or Canceled$/)
    );
  });

  it("goes back to what was last saved when a save fails", async () => {
    const { open } = site("goes-back");
    const shelf = await open();
    const kept = new KeptInTab(
      "own",
      shelf,
      () => [],
      () => undefined
    );
    const name = (to: string): KeptRow => ({
      kind: "campNamed",
      id: "camp",
      row: { id: "camp", name: to }
    });
    const keep = (to: string): Promise<void> =>
      kept.whole(() => {
        kept.keep(null, [name(to)]);
        return Promise.resolve();
      });
    await keep("Maple Grove");
    // Another page saves, so this one's next is from a camp that has moved on.
    await (await open()).keep(save([name("Pine Hill")]));
    await assert.rejects(keep("Cedar Hill"), saysNo(/^Someone else changed/));
    assert.deepEqual(kept.rows, [name("Maple Grove")]);
  });
});
