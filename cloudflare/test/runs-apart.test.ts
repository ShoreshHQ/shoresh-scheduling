/**
 * A camp opened without its runs' seats and choices (app/door/shared/kept.ts, `bring`), over the real
 * Worker: everything that reads or changes them does as it would with all of them there, and what isn't
 * here is never shown as none, saved over, or taken as deleted. Also the packing of a large save.
 */
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { gzipSync } from "node:zlib";
import {
  MOST_SAVE_BYTES,
  type KeptCampRow
} from "../../screens/records/kept-camp.ts";
import type { Send } from "../../screens/records/web.ts";
import type { CampInTab, KeptRow } from "../app/door/shared/camp.ts";
import type { FromServer } from "../app/door/shared/errors.ts";
import type { Shelf } from "../app/door/shared/shelf.ts";
import { summer, wholeSave, type Summer } from "../bench/big-camp.ts";
import { atTheSet } from "../bench/lines.ts";
import type { LocalCamp } from "../local/camp.ts";
// First of the app's: it says where the app's `c/` names are.
import { doorOver, hereIn, ownCampOver, rootsSeats } from "./app-doors.ts";
import { startPlace, type Place } from "./place.ts";

const { CHANGED_MEANWHILE, openWebShelf, PUT_BACK, UNREACHED } =
  await import("../app/door/web-shelf.ts");
const { KeptInTab } = await import("../app/door/shared/kept.ts");

let place: Place;
before(async () => {
  place = await startPlace();
});
after(() => place.stop());

/** One camper in nine, so several camps are quick to save; their weeks, groups and choices whole. */
function smaller(n: number): Summer {
  const one = atTheSet(summer(n));
  const few = (rows: readonly KeptCampRow[]): KeptCampRow[] =>
    rows.filter(({ kind, row }) => {
      const its = row as Record<string, string> | null;
      const camper = kind === "campers" ? its?.["id"] : its?.["camper"];
      return camper === undefined || Number(/\d+/.exec(camper)?.[0]) % 9 === 0;
    });
  return {
    ...one,
    imported: few(one.imported),
    assigned: few(one.assigned),
    finalized: few(one.finalized)
  };
}
/** With ids no other summer has, in its setup and wherever they are named, as a real camp's are. */
function ownIds(one: Summer): Summer {
  const ids = new Set<string>();
  const find = (value: unknown): void => {
    if (typeof value === "object" && value !== null) {
      if ("id" in value && typeof value.id === "string") {
        ids.add(value.id);
      }
      Object.values(value).forEach(find);
    }
  };
  const { season, ...lists } = one.season.setup as { season: object };
  assert.ok(season);
  find(lists);
  return JSON.parse(JSON.stringify(one), (_, value: unknown) =>
    typeof value !== "string"
      ? value
      : ids.has(value)
        ? `${value}-own`
        : value.startsWith("generated-program-")
          ? value.replace("program", "program-own").concat("-own")
          : value
  ) as Summer;
}
const SUMMERS = [smaller(1), ownIds(smaller(2))];
const RUNS = SUMMERS.flatMap(({ imported }) =>
  imported.flatMap(({ kind, id }) => (kind === "electiveRuns" ? [id] : []))
);
const inRun = ({ kind }: { readonly kind: string }): boolean =>
  kind === "seats" || kind === "camperChoices";

async function post(
  local: LocalCamp,
  address: string,
  body: string | Uint8Array<ArrayBuffer>
): Promise<{
  answer?: { revision: number; rows: KeptCampRow[]; next?: object };
  failure?: { problem?: { says: string } };
}> {
  const response = await local.send(`${place.server().url}/camp/${address}`, {
    method: "POST",
    body
  });
  return (await response.json()) as Awaited<ReturnType<typeof post>>;
}

async function campOfTwo(): Promise<LocalCamp> {
  const local = place.camp();
  let from = 0;
  for (const one of SUMMERS) {
    const reply = await post(
      local,
      "save",
      JSON.stringify(wholeSave(from, one))
    );
    assert.ok(reply.answer, JSON.stringify(reply));
    from = reply.answer.revision;
  }
  return local;
}

/** Every row the server has, asked for as a page made before asks. */
async function rowsThere(local: LocalCamp): Promise<KeptCampRow[]> {
  const rows: KeptCampRow[] = [];
  let next: object | undefined;
  do {
    const { answer }: Awaited<ReturnType<typeof post>> = await post(
      local,
      "read",
      JSON.stringify({ what: "camp", ...(next && { next }) })
    );
    assert.ok(answer);
    rows.push(...answer.rows);
    next = answer.next;
  } while (next !== undefined);
  return rows;
}

interface Opened {
  readonly camp: CampInTab;
  readonly shelf: Shelf;
  readonly ask: <T = unknown>(call: string, sent?: object) => Promise<T>;
}
async function opened(
  send: Send,
  signIn?: Parameters<typeof openWebShelf>[2]
): Promise<Opened> {
  const shelf = await openWebShelf(place.server().url, send, signIn);
  const camp = ownCampOver(shelf);
  const door = doorOver(camp);
  return {
    camp,
    shelf,
    ask: (call, sent = {}) => {
      const answer = door[call];
      assert.ok(answer, call);
      return answer(sent as Record<string, unknown>) as Promise<never>;
    }
  };
}
const saidBy = (error: unknown): string => (error as FromServer).body.message;
const isSaid = (words: string) => (error: unknown) => {
  assert.equal(saidBy(error), words);
  return true;
};

const WEEK = "week-1";
const RUN = `run-${WEEK}-s1`;
const firstSetup = SUMMERS[0]?.season.setup as Record<
  "groups" | "divisions" | "timeBlocks" | "offerings" | "electiveSets",
  { id: string }[]
> & { season: { id: string } };
const seasonOf = (n: number): string =>
  (SUMMERS[n - 1]?.season.setup as typeof firstSetup).season.id;

describe("a camp opened without its runs' seats", () => {
  it("leaves them out, says whose they are, and never answers that there are none", async () => {
    const local = await campOfTwo();
    const { camp, shelf } = await opened(local.send);
    const { rows, apart } = shelf.had ?? { rows: [] };
    assert.equal((rows as KeptRow[]).filter(inRun).length, 0);
    assert.deepEqual([...(apart ?? [])].sort(), [...RUNS].sort());
    for (const kind of ["seats", "camperChoices"] as const) {
      assert.throws(() => camp.kept(kind), /here/);
      assert.throws(() => camp.inRuns(kind, [RUN]), /here/);
    }
    await camp.bring([RUN]);
    assert.ok(camp.inRuns("seats", [RUN]).length > 50);
    assert.throws(() => camp.inRuns("seats", RUNS), /here/);
    assert.throws(() => camp.kept("seats"), /here/);
    await camp.bring(RUNS);
    const all = [...camp.kept("seats"), ...camp.kept("camperChoices")];
    const there = (await rowsThere(local)).filter(inRun);
    assert.ok(there.length > 1000);
    assert.deepEqual(
      new Map(all.map((row) => [row.id, row])),
      new Map(there.map(({ id, row }) => [id, row]))
    );
  });

  const READS: readonly (readonly [string, object])[] = [
    ["ElectiveSeatsController.openRun", { runId: RUN }],
    ["ElectiveSeatsController.runDownload", { runId: "run-week-3-s2" }],
    ["ElectiveSeatsController.seatsSetup", { seasonId: seasonOf(1) }],
    ["ElectiveSeatsController.clearPicture", { seasonId: seasonOf(1) }],
    ["ElectiveSeatsController.clearPicture", { seasonId: seasonOf(2) }],
    ["SeasonSetupController.getSeasons", {}],
    [
      "SeasonSetupController.getSeasonSetupInCamp",
      { seasonId: seasonOf(2), campId: null }
    ],
    ["SeasonSetupController.previewCopy", { sourceSeasonId: seasonOf(2) }],
    ...[
      seasonOf(1),
      seasonOf(2),
      WEEK,
      firstSetup.groups[0]?.id,
      firstSetup.divisions[0]?.id,
      firstSetup.timeBlocks[4]?.id,
      firstSetup.offerings[0]?.id,
      firstSetup.electiveSets[0]?.id
    ].map(
      (recordId) =>
        ["SeasonSetupController.deletePreview", { recordId }] as const
    ),
    ["SchedulesController.getSavedSchedules", { seasonId: seasonOf(1) }],
    ["ImportController.getImported", { seasonId: seasonOf(1) }],
    ["LearnedController.getLearned", { seasonId: seasonOf(1) }]
  ];
  it("answers every read as it would with all of them here", async () => {
    const local = await campOfTwo();
    const whole = await opened(local.send);
    await whole.camp.bring(RUNS);
    const answerOf = async (
      { ask }: Opened,
      call: string,
      sent: object
    ): Promise<string> =>
      JSON.stringify(
        await ask(call, sent).catch((error: unknown) => ({
          refused: saidBy(error)
        }))
      );
    const rootsOf = ({ camp }: Opened): Promise<object> =>
      camp.whole(async () =>
        rootsSeats(hereIn(camp), await camp.setup(seasonOf(1)))
      );
    for (const [call, sent] of READS) {
      // Opened again for each, so none is helped by what another brought.
      const apart = await opened(local.send);
      assert.equal(
        await answerOf(apart, call, sent),
        await answerOf(whole, call, sent),
        `${call} ${JSON.stringify(sent)}`
      );
    }
    assert.deepEqual(
      await rootsOf(await opened(local.send)),
      await rootsOf(whole)
    );
    // What keeps a group from being deleted is its seats, which weren't here when it was asked.
    const why = await (
      await opened(local.send)
    ).ask<{ refusal: string | null }>("SeasonSetupController.deletePreview", {
      recordId: firstSetup.groups[0]?.id
    });
    assert.match(why.refusal ?? "", /seats/i);
  });

  it("a season deleted takes every seat of it along, and no other's", async () => {
    const local = await campOfTwo();
    const { ask } = await opened(local.send);
    const sent = { recordId: seasonOf(2) };
    const { refusal } = await ask<{ refusal: string | null }>(
      "SeasonSetupController.deletePreview",
      sent
    );
    assert.equal(refusal, null);
    const before = (await rowsThere(local)).filter(inRun);
    await ask("SeasonSetupController.deleteRecord", sent);
    const left = (await rowsThere(local)).filter(inRun);
    assert.deepEqual(
      left.map(({ id }) => id).sort(),
      before.flatMap(({ id }) => (id.endsWith("-s1") ? [id] : [])).sort()
    );
    assert.ok(left.length > 500);
  });

  it("a season's setup saved without asking for its seats never deletes a row they go with", async () => {
    const local = await campOfTwo();
    const { camp, shelf } = await opened(local.send);
    let brought = 0;
    const quiet: Shelf = {
      ...shelf,
      bring: (runs) => {
        brought += runs.length;
        return shelf.bring?.(runs) ?? Promise.resolve([]);
      }
    };
    const own = ownCampOver(quiet);
    await own.changeSetup(
      () => ({
        rows: [{ do: "delete", kind: "weeks", id: "week-8" }]
      }),
      { of: seasonOf(1) }
    );
    assert.equal(brought, 8);
    const left = (await rowsThere(local)).filter(inRun);
    assert.ok(!left.some(({ bundle }) => bundle === "run-week-8-s1"));
    assert.ok(left.some(({ bundle }) => bundle === "run-week-8-s2"));
    assert.ok(camp);
  });

  it("Clear takes a whole season's away, from a page that had opened none of them", async () => {
    const local = await campOfTwo();
    const { ask } = await opened(local.send);
    const { stamp } = await ask<{ stamp: string }>(
      "ElectiveSeatsController.clearPicture",
      { seasonId: seasonOf(1) }
    );
    const again = await opened(local.send);
    await again.ask("ElectiveSeatsController.clearElectives", {
      request: JSON.stringify({ seasonId: seasonOf(1), weekId: null, stamp })
    });
    const left = (await rowsThere(local)).filter(inRun);
    assert.ok(left.length > 500 && left.every(({ id }) => id.endsWith("-s2")));
  });

  it("nothing is kept to a run that isn't here, by the tab or by its shelf", async () => {
    const local = await campOfTwo();
    const { camp, shelf } = await opened(local.send);
    const [seat] = SUMMERS[0]?.finalized.filter(
      ({ kind, bundle }) => kind === "seats" && bundle === RUN
    ) ?? [undefined];
    assert.ok(seat);
    const was = await rowsThere(local);
    const added = { ...seat.row, id: "seat-new" };
    const rows: readonly KeptRow[][] = [
      [{ kind: "seats", id: "seat-new", row: added }],
      [{ kind: "seats", id: seat.id, row: null }]
    ];
    for (const changed of rows) {
      await assert.rejects(
        camp.whole(() => {
          camp.keep(changed);
          return Promise.resolve();
        }),
        isSaid("That didn't work, and nothing was changed.")
      );
    }
    await assert.rejects(
      shelf.keep({
        camp: null,
        isCampNew: false,
        rows: rows[0] ?? [],
        file: null,
        all: () => []
      }),
      isSaid("That didn't work, and nothing was changed.")
    );
    assert.deepEqual(await rowsThere(local), was);
  });

  it("a copy of the camp an AI works on has them too, and what it keeps is the camp's", async () => {
    const local = await campOfTwo();
    const { camp } = await opened(local.send);
    const { had, bring } = camp.copied();
    const copy = ownCampOver({
      had,
      bring,
      isLost: false,
      isForgetful: false,
      started: 0,
      keep: () => Promise.resolve(),
      clear: () => Promise.resolve()
    });
    assert.throws(() => copy.inRuns("seats", [RUN]), /here/);
    await copy.bring([RUN]);
    assert.ok(copy.inRuns("seats", [RUN]).length > 50);
    assert.deepEqual(copy.inRuns("seats", [RUN]), camp.inRuns("seats", [RUN]));
  });
});

describe("a run's seats asked for", () => {
  const named = (name: string, revision: number): string =>
    JSON.stringify({
      from: revision,
      saveId: `named-${name}`,
      camp: null,
      rows: [
        {
          format: 1,
          kind: "campNamed",
          id: "camp",
          bundle: null,
          row: { id: "camp", name }
        }
      ]
    });
  const revisionOf = async (local: LocalCamp): Promise<number> =>
    (await post(local, "read", JSON.stringify({ what: "camp", apart: true })))
      .answer?.revision ?? 0;

  it("after someone else saved: a read takes theirs in first, and never mixes the two", async () => {
    const local = await campOfTwo();
    const mine = await opened(local.send);
    assert.ok(
      (await post(local, "save", named("Theirs", await revisionOf(local))))
        .answer
    );
    await assert.rejects(
      mine.camp.whole(() => mine.camp.bring([RUN])),
      isSaid(CHANGED_MEANWHILE)
    );
    assert.throws(() => mine.camp.inRuns("seats", [RUN]), /here/);
    const other = await opened(local.send);
    await post(local, "save", named("Again", await revisionOf(local)));
    const run = await other.ask<{ seats: object[] }>(
      "ElectiveSeatsController.openRun",
      { runId: RUN }
    );
    assert.ok(run.seats.length > 50);
    assert.equal(other.camp.kept("campNamed")[0]?.name, "Again");
  });

  it("is told as gone back, when the camp was put back meanwhile", async () => {
    const local = await campOfTwo();
    const { camp } = await opened(async (address, init) => {
      const response = await local.send(address, init);
      if (!(init.body as string).includes('"run"')) {
        return response;
      }
      const reply = (await response.json()) as { answer: object };
      return Response.json({ answer: { ...reply.answer, putBack: "mark" } });
    });
    const bring = () => camp.whole(() => camp.bring([RUN]));
    await assert.rejects(bring(), isSaid(PUT_BACK));
    await assert.rejects(bring(), isSaid(PUT_BACK));
  });

  it("that don't come are never shown as none, and come the next time", async () => {
    const local = await campOfTwo();
    let isCut = true;
    const { ask, camp } = await opened((address, init) =>
      isCut && (init.body as string).includes('"run"')
        ? Promise.reject(new TypeError("Failed to fetch"))
        : local.send(address, init)
    );
    const open = () =>
      ask<{ seats: object[] }>("ElectiveSeatsController.openRun", {
        runId: RUN
      });
    await assert.rejects(open(), isSaid(UNREACHED));
    assert.throws(() => camp.inRuns("seats", [RUN]), /here/);
    isCut = false;
    assert.ok((await open()).seats.length > 50);
  });

  it("when the sign-in has ended, ask for it, and come", async () => {
    const local = await campOfTwo();
    let isOut = false;
    const asked: string[] = [];
    const { camp } = await opened(
      (address, init) =>
        isOut
          ? Promise.resolve(
              Response.json(
                {
                  failure: {
                    kind: "refused",
                    problem: { says: "signInNeeded" }
                  }
                },
                { status: 403 }
              )
            )
          : local.send(address, init),
      (_, of) => {
        asked.push(of);
        isOut = false;
        return Promise.resolve(true);
      }
    );
    isOut = true;
    await camp.bring([RUN]);
    assert.deepEqual(asked, ["read"]);
    assert.ok(camp.inRuns("seats", [RUN]).length > 50);
  });

  it("wait for a save under way, whose own new revision is no one else's", async () => {
    const local = await campOfTwo();
    const { camp } = await opened(local.send);
    await Promise.all([
      camp.whole(() => {
        camp.keep([
          { kind: "campNamed", id: "camp", row: { id: "camp", name: "Mine" } }
        ]);
        return Promise.resolve();
      }),
      camp.whole(() => camp.bring([RUN, "run-week-2-s1"]))
    ]);
    assert.ok(camp.inRuns("seats", [RUN]).length > 50);
    assert.equal(camp.kept("campNamed")[0]?.name, "Mine");
  });

  it("are asked for again, never taken as none, after a save made before they came fails", async () => {
    const local = await campOfTwo();
    const shelf = await openWebShelf(place.server().url, local.send);
    let saves = 0;
    const kept = new KeptInTab(
      "own",
      {
        ...shelf,
        keep: (save) => {
          saves += 1;
          return saves === 1
            ? shelf.keep(save)
            : Promise.reject(new Error("not written"));
        }
      },
      () => [],
      () => undefined
    );
    const named = (name: string): KeptRow => ({
      kind: "campNamed",
      id: "camp",
      row: { id: "camp", name }
    });
    const coming = kept.bring([RUN]);
    kept.keep(null, [named("Made while they came")]);
    await coming;
    await kept.whole(() => Promise.resolve());
    await assert.rejects(
      kept.whole(() => {
        kept.keep(null, [named("Not written")]);
        return Promise.resolve();
      })
    );
    await kept.bring([RUN]);
    const seats = kept.rows.filter(
      ({ kind, row }) =>
        kind === "seats" && (row as { run: string } | null)?.run === RUN
    );
    assert.ok(!kept.isApart(RUN) && seats.length > 50, String(seats.length));
  });
});

describe("a large save packed", () => {
  const body = JSON.stringify({
    ...wholeSave(0, SUMMERS[0] ?? smaller(1)),
    saveId: "packed"
  });

  it("is sent packed, and read back as it was", async () => {
    const local = place.camp();
    const sizes: number[] = [];
    const shelf = await openWebShelf(place.server().url, (address, init) => {
      if (init.body instanceof Uint8Array) {
        sizes.push(init.body.length);
      }
      return local.send(address, init);
    });
    const rows = (SUMMERS[0]?.imported ?? []).map(
      ({ kind, id, row }): KeptRow => ({ kind, id, row })
    );
    const text = JSON.stringify(rows).length;
    await shelf.keep({
      camp: null,
      isCampNew: false,
      rows,
      file: null,
      all: () => rows
    });
    assert.ok(sizes.length === 1 && (sizes[0] ?? text) < text / 4);
    assert.deepEqual(
      (await rowsThere(local)).map(({ kind, id, row }) => ({ kind, id, row })),
      rows
    );
  });

  it("is the same save, packed or not, and done once", async () => {
    const local = place.camp();
    const first = await post(local, "save", new Uint8Array(gzipSync(body)));
    assert.ok(first.answer, JSON.stringify(first));
    assert.deepEqual(await post(local, "save", body), first);
  });

  it("is refused when it unpacks to more than a save may be, or can't be unpacked", async () => {
    const local = place.camp();
    const says = async (sent: Uint8Array<ArrayBuffer>) =>
      (await post(local, "save", sent)).failure?.problem?.says;
    const packed = new Uint8Array(gzipSync(body));
    assert.equal(
      await says(new Uint8Array(gzipSync(body + " ".repeat(MOST_SAVE_BYTES)))),
      "requestTooBig"
    );
    assert.equal(
      await says(packed.slice(0, packed.length / 2)),
      "requestNotJson"
    );
    assert.equal((await rowsThere(local)).length, 0);
  });
});
