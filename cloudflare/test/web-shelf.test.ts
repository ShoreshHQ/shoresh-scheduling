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
import type { FromServer } from "../app/door/shared/errors.ts";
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
const { ARRIVED_LATE, NEWER, openWebShelf, UNREACHED } =
  await import("../app/door/web-shelf.ts");
const { ABOUT_THE_PERSON } = await import("../../screens/week/failures.ts");
type SignInFor = import("../app/door/web-shelf.ts").SignInFor;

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

/** A page that has looked at every run's seats and choices, which it opens without. */
async function looked(open: () => Promise<Shelf>): Promise<Shelf> {
  const shelf = await open();
  await shelf.bring?.(shelf.had?.apart ?? []);
  return shelf;
}

/** The rows a page that opens the camp now reads, checked as the app checks them. */
async function readBack(open: () => Promise<Shelf>): Promise<KeptRow[]> {
  const kept = new KeptInTab(
    "own",
    await open(),
    () => [],
    () => undefined
  );
  assert.equal(kept.howLost, null);
  await kept.bring(["run-1", "run-2"]);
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
const saysNo = (words: RegExp | string) => (error: unknown) => {
  const said = (error as FromServer).body.message;
  if (typeof words === "string") {
    assert.equal(said, words);
  } else {
    assert.match(said, words);
  }
  return true;
};
/** Which kind of failure it is, for a test that isn't about its words. */
const isNo = (kind: FromServer["kind"]) => (error: unknown) => {
  assert.equal((error as FromServer).kind, kind);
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
    const again = await looked(open);
    const changed = everyRow.map((one): KeptRow => ({
      ...one,
      row: { ...one.row, ...CHANGED[one.kind] }
    }));
    await again.keep(save(changed));
    assert.deepEqual(await readBack(open), byKind(changed));

    await (
      await looked(open)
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
    // The same week of two programs is two weeks.
    const secondProgram = { ...weekOf("season-1"), program: "program-2" };
    const word = { term: "Group", singular: "Bunk", plural: "Bunks" };
    await shelf.keep(
      save([], {
        ...nothing,
        seasons: [seasonNamed("season-1"), seasonNamed("season-2")],
        schedules: [weekOf("season-1"), secondProgram]
      })
    );
    const now: KeptCamp = {
      ...nothing,
      campWords: [word],
      seasons: [seasonNamed("season-1")],
      schedules: [{ ...weekOf("season-1"), rev: 2 }, secondProgram],
      saves: [
        {
          season: "season-1",
          from: "r0",
          print: "print-1",
          answer: { seen: null, weeksFollowed: null }
        }
      ]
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

  it("can't tell, when a save is answered as done in a shape the page can't read", async () => {
    const { local } = site("unreadable-yes");
    let isOdd = false;
    const line: string[] = [];
    const shelf = await openWebShelf(place.server().url, (address, init) => {
      line.push(address.split("/").slice(-2).join("/"));
      if (isOdd && address.endsWith("camp/save")) {
        isOdd = false;
        return Promise.resolve(Response.json({ answer: {} }));
      }
      return local.send(address, init);
    });
    isOdd = true;
    await assert.rejects(
      shelf.keep(save(everyRow)),
      saysNo(/^Disconnected or Canceled$/)
    );
    await shelf.readAgain?.();
    assert.deepEqual(line, ["camp/read", "camp/save", "camp/read"]);
  });

  it("says why a camp didn't open, when it isn't the connection", async () => {
    const opening = (response: () => Response): Promise<Shelf> =>
      openWebShelf(place.server().url, () => Promise.resolve(response()));
    await assert.rejects(
      opening(() => new Response(null, { status: 302 })),
      saysNo(ABOUT_THE_PERSON["signInNeeded"] ?? "")
    );
    await assert.rejects(
      opening(() => Response.json({ failure: { kind: "unexplained" } })),
      isNo("unexplained")
    );
    // No answer at all: the page's own words, about the connection.
    await assert.rejects(
      opening(() => {
        throw new TypeError("Failed to fetch");
      }),
      (error: unknown) => !Object.hasOwn(error as object, "body")
    );
  });

  it("says so to someone taken off the camp's list, as the page opens and as it saves", async () => {
    const { local } = site("taken-off");
    let isOff = true;
    const { access } = place.server();
    const send: Send = (address, init) =>
      local.send(address, {
        ...init,
        headers: {
          ...(init.headers as Record<string, string>),
          ...(isOff && {
            "cf-access-jwt-assertion": access.signIn("was@camp.example")
          })
        }
      });
    const open = () => openWebShelf(place.server().url, send);
    const saysTheServers = saysNo(
      /^You're signed in, but you don't have access to Shoresh\. Ask whoever looks after Shoresh at your camp to add you\.$/
    );
    await assert.rejects(open(), saysTheServers);
    isOff = false;
    const shelf = await open();
    isOff = true;
    await assert.rejects(shelf.keep(save(everyRow)), saysTheServers);
  });

  it("says a camp kept by a newer Shoresh is, and a save too big", async () => {
    const { open, local } = site("newer");
    const shelf = await open();
    // A request over the limit, as the Worker answers it.
    const refusing = await openWebShelf(place.server().url, (address, init) =>
      address.endsWith("/camp/save")
        ? Promise.resolve(
            Response.json(
              {
                failure: {
                  kind: "refused",
                  problem: { says: "requestTooBig" }
                }
              },
              { status: 413 }
            )
          )
        : local.send(address, init)
    );
    await assert.rejects(
      refusing.keep(save(everyRow)),
      saysNo(/more than can be saved at once/)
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
      (await looked(open)).keep(save([under("run-2")])),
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
    const change = save(
      byKind(everyRow).filter(({ kind }) => kind === "campers")
    );
    await assert.rejects(stale.keep(save(everyRow)), isNo("changedSince"));
    // And each time after: trying again must never put it over theirs.
    await assert.rejects(stale.keep(save(everyRow)), isNo("changedSince"));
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
      signedOut.keep(change),
      saysNo(ABOUT_THE_PERSON["signInNeeded"] ?? "")
    );
    // No answer: it may be saved, so the screens are told there was none (errors.ts, NO_REPLY).
    const cut = await openWebShelf(
      place.server().url,
      answers(() => {
        throw new TypeError("Failed to fetch");
      })
    );
    await assert.rejects(
      cut.keep(change),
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
    await assert.rejects(keep("Cedar Hill"), isNo("changedSince"));
    assert.deepEqual(kept.rows, [name("Maple Grove")]);
  });
});

/** What becomes of one request on its way: see `wire`. */
type Fate =
  /** Done and answered. */
  | "fine"
  /** Done, and the answer never comes. */
  | "answer lost"
  /** Never gets there, and never will. */
  | "lost"
  /** Gets no answer now, and gets there later (`arrive`), whatever was done meanwhile. */
  | "late"
  /** The camp's sign-in answers in Shoresh's place. */
  | "signed out";

/** A connection to one made-up camp that does to each request what `next` says. */
function wire(name: string, next: () => Fate) {
  const { local, open } = site(name);
  const late: (() => Promise<unknown>)[] = [];
  const sent: { address: string; body: string }[] = [];
  const send: Send = async (address, init) => {
    sent.push({ address, body: init.body as string });
    const fate = next();
    if (fate === "signed out") {
      return new Response(null, { status: 302 });
    }
    if (fate === "late") {
      late.push(async () => (await local.send(address, init)).arrayBuffer());
    }
    if (fate === "fine" || fate === "answer lost") {
      const response = await local.send(address, init);
      if (fate === "fine") {
        return response;
      }
      await response.arrayBuffer();
    }
    throw new TypeError("Failed to fetch");
  };
  return {
    open,
    local,
    sent,
    send,
    late,
    /** Every request held back gets there now, the last sent first. */
    arrive: async (): Promise<void> => {
      for (const one of late.splice(0).reverse()) {
        await one();
      }
    }
  };
}

/** One page: the camp as the app holds it, over a connection. */
async function page(
  send: Send,
  signIn?: (isStillOut: boolean, of: SignInFor) => Promise<boolean>
) {
  const kept = new KeptInTab(
    "own",
    await openWebShelf(place.server().url, send, signIn),
    () => [],
    () => undefined
  );
  return {
    kept,
    save: (...rows: KeptRow[]): Promise<void> =>
      kept.whole(() => {
        kept.keep(null, rows);
        return Promise.resolve();
      })
  };
}
const holder = (id: string): KeptRow => ({
  kind: "goneHolders",
  id,
  row: { id }
});
const campName = (to: string): KeptRow => ({
  kind: "campNamed",
  id: "camp",
  row: { id: "camp", name: to }
});
const saidBy = (error: unknown): string =>
  (error as { body: { message: string } }).body.message;
const CANT_TELL = "Disconnected or Canceled";

/** The fates in order, then all is well. */
const inOrder = (...fates: Fate[]): (() => Fate) => {
  return () => fates.shift() ?? "fine";
};

describe("a save that got no answer", () => {
  it("has the camp read again before the next save, which is then made", async () => {
    // The read and a save; then one done twice over with neither answer coming.
    const line = wire(
      "reads-again",
      inOrder("fine", "fine", "answer lost", "answer lost")
    );
    const one = await page(line.send);
    await one.save(holder("before"));
    await assert.rejects(one.save(holder("first")), saysNo(/^Disconnected/));
    await one.save(holder("second"));
    assert.deepEqual(
      line.sent.map(({ address }) => address.split("/").slice(-2).join("/")),
      [
        "camp/read",
        "camp/save",
        "camp/save",
        "camp/save",
        "camp/read",
        "camp/save"
      ]
    );
    const all = [holder("before"), holder("first"), holder("second")];
    assert.deepEqual(await readBack(line.open), all);
    assert.deepEqual(byKind(one.kept.rows), all);
  });

  it("changes nothing while the camp can't be read again", async () => {
    let isCut = false;
    const line = wire("cant-read-again", () => (isCut ? "lost" : "fine"));
    const one = await page(line.send);
    await one.save(holder("first"));
    isCut = true;
    await assert.rejects(one.save(holder("second")), saysNo(/^Disconnected/));
    let isWorked = false;
    await assert.rejects(
      one.kept.whole(() => {
        isWorked = true;
        return Promise.resolve();
      }),
      saysNo(UNREACHED)
    );
    assert.equal(isWorked, false);
    isCut = false;
    await one.save(holder("third"));
    assert.deepEqual(await readBack(line.open), [
      holder("first"),
      holder("third")
    ]);
  });

  it("is done once if it arrives after the camp was read again, and the next save puts nothing over it", async () => {
    const line = wire("arrives-late", inOrder("fine", "late", "late"));
    const one = await page(line.send);
    await assert.rejects(one.save(campName("Late")), saysNo(/^Disconnected/));
    // Read again, without it; then it gets there, both times it was sent.
    await one.kept.whole(() => Promise.resolve());
    await line.arrive();
    await assert.rejects(one.save(campName("Next")), saysNo(ARRIVED_LATE));
    assert.deepEqual(await readBack(line.open), [campName("Late")]);
  });

  it("is not done again when another copy of it arrives after later saves", async () => {
    const line = wire("copy-late", inOrder("fine", "answer lost", "lost"));
    const one = await page(line.send);
    await assert.rejects(one.save(campName("First")), saysNo(/^Disconnected/));
    await one.save(campName("Second"));
    const copy = line.sent[1] ?? assert.fail("no save was sent");
    const again = await line.local.send(copy.address, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: copy.body
    });
    // Answered as it was the first time: the revision the next save was made from.
    const next = JSON.parse(line.sent.at(-1)?.body ?? "") as { from: number };
    assert.ok(next.from > 0);
    assert.deepEqual(await again.json(), { answer: { revision: next.from } });
    assert.deepEqual(await readBack(line.open), [campName("Second")]);
  });

  it("says a camp read again was saved by a newer Shoresh, and changes nothing", async () => {
    const line = wire("newer-again", inOrder("fine", "lost", "lost"));
    const one = await page(line.send);
    await assert.rejects(one.save(holder("first")), saysNo(/^Disconnected/));
    await (await line.open()).keep(save([holder("theirs")]));
    await line.local.run({
      query: `UPDATE "keptCamp" SET "format" = 2`,
      values: []
    });
    await assert.rejects(one.save(holder("second")), saysNo(NEWER));
  });
});

describe("a save to a camp a newer Shoresh has saved", () => {
  it("is refused in plain words, with nothing overwritten", async () => {
    const line = wire("newer-save", () => "fine");
    const one = await page(line.send);
    await one.save(holder("first"));
    await line.local.run({
      query: `UPDATE "keptCamp" SET "format" = 2`,
      values: []
    });
    await assert.rejects(one.save(holder("second")), saysNo(NEWER));
    assert.deepEqual(one.kept.rows, [holder("first")]);
  });
});

describe("a save when the sign-in has ended", () => {
  /** Answers as the person would, and counts what was asked. */
  function person(...answers: boolean[]) {
    const asked: boolean[] = [];
    /** What each asking was for, which the question on the screen says. */
    const about: string[] = [];
    return {
      asked,
      about,
      signIn: (isStillOut: boolean, of: SignInFor): Promise<boolean> => {
        asked.push(isStillOut);
        about.push(of);
        return Promise.resolve(answers.shift() ?? false);
      }
    };
  }

  it("keeps the change, and finishes it once they have signed in", async () => {
    const line = wire(
      "signs-in",
      inOrder("fine", "signed out", "signed out", "fine")
    );
    const them = person(true, true);
    const one = await page(line.send, them.signIn);
    const first = one.save(holder("first"));
    // Waiting behind it, and made too.
    const second = one.save(holder("second"));
    await first;
    await second;
    assert.deepEqual(them.asked, [false, true]);
    assert.deepEqual(them.about, ["unsaved", "unsaved"]);
    const both = [holder("first"), holder("second")];
    assert.deepEqual(await readBack(line.open), both);
    assert.deepEqual(byKind(one.kept.rows), both);
    // The very same save each time.
    assert.equal(
      new Set(line.sent.slice(1, 4).map(({ body }) => body)).size,
      1
    );
  });

  it("is not saved when they choose not to sign in, and says so", async () => {
    const line = wire("stays-out", inOrder("fine", "signed out"));
    const them = person(false);
    const one = await page(line.send, them.signIn);
    await assert.rejects(
      one.save(holder("first")),
      saysNo(ABOUT_THE_PERSON["signInNeeded"] ?? "")
    );
    assert.deepEqual(one.kept.rows, []);
    assert.deepEqual(await readBack(line.open), []);
  });

  it("is saved once when no answer came before the sign-in ended", async () => {
    const line = wire(
      "lost-then-out",
      inOrder("fine", "answer lost", "signed out")
    );
    const them = person(true);
    const one = await page(line.send, them.signIn);
    await one.save(campName("Once"));
    // The first sending may have been done, so "not saved" wouldn't be true.
    assert.deepEqual(them.about, ["unsure"]);
    await one.save(holder("next"));
    assert.deepEqual(await readBack(line.open), [
      campName("Once"),
      holder("next")
    ]);
  });

  it("can't tell, when no answer came and they don't sign in", async () => {
    const line = wire(
      "lost-and-out",
      inOrder("fine", "answer lost", "signed out")
    );
    const one = await page(line.send, person(false).signIn);
    await assert.rejects(
      one.save(campName("Maybe")),
      saysNo(/^Disconnected or Canceled$/)
    );
  });

  it("asks for a sign-in to read the camp again, before the next change is worked out", async () => {
    const line = wire(
      "out-to-read",
      inOrder("fine", "answer lost", "answer lost", "signed out")
    );
    const them = person(true);
    const one = await page(line.send, them.signIn);
    await assert.rejects(one.save(holder("first")), saysNo(/^Disconnected/));
    await one.save(holder("second"));
    assert.deepEqual(them.asked, [false]);
    // Nothing waits on the page: the unanswered change was already put back.
    assert.deepEqual(them.about, ["read"]);
    assert.deepEqual(await readBack(line.open), [
      holder("first"),
      holder("second")
    ]);
  });
});

describe("saves over a bad connection, many times over", () => {
  /** The same numbers for the same seed (mulberry32). */
  function random(seed: number): () => number {
    let a = seed;
    return () => {
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  const FATES: readonly Fate[] = [
    "fine",
    "fine",
    "fine",
    "answer lost",
    "lost",
    "late",
    "signed out"
  ];

  it("keeps what it said was saved, once, and never puts an older save over a newer", async () => {
    const seen = { saved: 0, unsure: 0, no: 0 };
    for (let seed = 1; seed <= 60; seed += 1) {
      const next = random(seed);
      let isCalm = true;
      const line = wire(`bad-line-${String(seed)}`, () =>
        isCalm ? "fine" : (FATES[Math.floor(next() * FATES.length)] ?? "fine")
      );
      const signIn = (): Promise<boolean> => Promise.resolve(next() < 0.7);
      let one = await page(line.send, signIn);
      isCalm = false;
      const done = new Set<number>();
      const refused = new Set<number>();
      for (let n = 1; n <= 12; n += 1) {
        try {
          await one.save(holder(`h${String(n)}`), campName(String(n)));
          done.add(n);
          seen.saved += 1;
        } catch (error) {
          const said = saidBy(error);
          if (said === CANT_TELL) {
            seen.unsure += 1;
          } else {
            refused.add(n);
            seen.no += 1;
            if (said.includes("to see it")) {
              isCalm = true;
              one = await page(line.send, signIn);
              isCalm = false;
            }
          }
        }
        if (next() < 0.25) {
          await line.arrive();
        }
      }
      await line.arrive();
      const rows = await readBack(line.open);
      const there = rows
        .filter(({ kind }) => kind === "goneHolders")
        .map(({ id }) => Number(id.slice(1)));
      const why = `seed ${String(seed)}`;
      for (const n of done) {
        assert.ok(there.includes(n), `${why}: ${String(n)} was lost`);
      }
      for (const n of refused) {
        assert.ok(!there.includes(n), `${why}: ${String(n)} was refused`);
      }
      const name = rows.find(({ kind }) => kind === "campNamed");
      assert.equal(
        (name?.row as { name: string } | undefined)?.name,
        there.length === 0 ? undefined : String(Math.max(...there)),
        why
      );
    }
    // All three happened, or this proved less than it says.
    assert.ok(
      seen.saved > 100 && seen.unsure > 20 && seen.no > 20,
      JSON.stringify(seen)
    );
  });
});

describe("a camp read again", () => {
  /** A page with one save made and one done but unanswered, and how often it was told to start over. */
  async function unsure(name: string, ...then: Fate[]) {
    const line = wire(
      name,
      inOrder("fine", "fine", "answer lost", "answer lost", ...then)
    );
    let undone = 0;
    const kept = new KeptInTab(
      "own",
      await openWebShelf(place.server().url, line.send),
      () => [],
      () => {
        undone += 1;
      }
    );
    const save = (row: KeptRow): Promise<void> =>
      kept.whole(() => {
        kept.keep(null, [row]);
        return Promise.resolve();
      });
    await save(holder("before"));
    await assert.rejects(save(holder("first")), saysNo(/^Disconnected/));
    return { line, kept, save, undone: () => undone };
  }

  it("is read once for two changes made at once, and both are kept", async () => {
    const one = await unsure("read-once");
    await Promise.all([one.save(holder("second")), one.save(holder("third"))]);
    const all = ["before", "first", "second", "third"].map(holder);
    assert.deepEqual(await readBack(one.line.open), all);
    assert.deepEqual(byKind(one.kept.rows), all);
  });

  it("is what a refused save goes back to", async () => {
    const one = await unsure("goes-back-to-read", "fine", "signed out");
    await assert.rejects(one.save(holder("second")), saysNo(/^Sign in/));
    assert.deepEqual(one.kept.rows, [holder("before"), holder("first")]);
  });

  it("is told as a change, so nothing made from the camp before is used", async () => {
    const one = await unsure("told");
    const before = [one.kept.saves, one.undone()];
    await one.kept.whole(() => Promise.resolve());
    assert.deepEqual(
      [one.kept.saves, one.undone()],
      before.map((n) => n + 1)
    );
  });

  it("is still asked for after a read that failed", async () => {
    const one = await unsure("still-asked", "lost", "lost");
    const look = (): Promise<void> => one.kept.whole(() => Promise.resolve());
    await assert.rejects(look(), saysNo(UNREACHED));
    await assert.rejects(look(), saysNo(UNREACHED));
    await look();
    assert.deepEqual(one.kept.rows, [holder("before"), holder("first")]);
  });
});
