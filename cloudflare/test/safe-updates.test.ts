/**
 * An update never costs a camp its records. test/kept-samples/ holds one camp for each form the records
 * have been kept in, as the camp's object stored it, and every build opens them all (the real Worker,
 * the page's own shelf). A released sample is never edited: a shape that changes gets a new form, a step
 * (app/door/kept-steps.ts) and a sample of its own.
 */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { after, before, describe, it, type TestContext } from "node:test";
import { KEPT_FORMAT } from "../../screens/records/kept-camp.ts";
import type { Send } from "../../screens/records/web.ts";
import {
  notGenerated,
  needsFreshPage,
  UPDATED
} from "../../screens/week/failures.ts";
import type { Step } from "../app/door/kept-steps.ts";
import type { LocalCamp } from "../local/camp.ts";
// First of the app's: it says where the app's `c/` names are.
import "./app-doors.ts";
import { startPlace, type Place } from "./place.ts";

const { openWebShelf } = await import("../app/door/web-shelf.ts");
const { broughtUp, STEPS } = await import("../app/door/kept-steps.ts");
const { KeptInTab } = await import("../app/door/shared/kept.ts");
const { KINDS } = await import("../app/door/shared/kept-kinds.ts");
const { NewerCamp } = await import("../app/door/shared/shelf.ts");
const { asked } = await import("../app/door/elective-core.ts");
const { askedOf } = await import("../app/door/shared/start-week.ts");
const { coreInBackground } = await import("../page/core-in-background.ts");

let place: Place;
before(async () => {
  place = await startPlace();
});
after(() => place.stop());

type Fields = Record<string, unknown>;
interface Sample {
  form: number;
  camp: { revision: number; words: Fields };
  seasons: { id: string; place: number; kept: Fields }[];
  weeks: {
    season: string;
    program: string;
    week: string;
    place: number;
    kept: Fields;
  }[];
  rows: {
    kind: string;
    name: string;
    entries: { place: number; format: number; id: string; row: Fields }[];
  }[];
}

const FOLDER = new URL("./kept-samples/", import.meta.url);
const sampleOf = (form: number): Sample =>
  JSON.parse(
    readFileSync(new URL(`form-${String(form)}.json`, FOLDER), "utf8")
  ) as Sample;

/** Each released sample as it was released, in the order of its form. */
const RELEASED = [
  "47165287da64a3b689bbb1c0954b4740a3fabd35a3ffbbd586568c5aac025baf"
];

/** Lays a sample in a camp's tables, as the camp's object had stored it. */
async function lay(local: LocalCamp, sample: Sample): Promise<void> {
  // Its tables are made at its first request.
  await local.send(`${place.server().url}/camp/read`, {
    method: "POST",
    body: JSON.stringify({ what: "camp" })
  });
  const by = ["sample", "2026-06-01T12:00:00.000Z"];
  const insert = (table: string, values: (string | number)[]) => ({
    query: `INSERT INTO "${table}" VALUES (${values.map(() => "?").join(", ")})`,
    values
  });
  const { revision, words } = sample.camp;
  const places = [
    ...sample.seasons,
    ...sample.weeks,
    ...sample.rows.flatMap(({ entries }) => entries)
  ].map((one) => one.place);
  await local.run(
    insert("keptCamp", [
      1,
      revision,
      Math.max(...places) + 1,
      sample.form,
      JSON.stringify(words),
      "[]",
      ...by
    ]),
    ...sample.seasons.map(({ id, place: at, kept }) =>
      insert("keptSeason", [id, at, JSON.stringify(kept), ...by])
    ),
    ...sample.weeks.map(({ season, program, week, place: at, kept }) =>
      insert("keptWeek", [
        season,
        program,
        week,
        at,
        JSON.stringify(kept),
        ...by
      ])
    ),
    ...sample.rows.map(({ kind, name, entries }) =>
      insert("keptRow", [kind, name, 0, JSON.stringify(entries), ...by])
    )
  );
}

/** Everything its tables hold. */
async function tables(local: LocalCamp): Promise<unknown[][]> {
  const ran = await local.run(
    ...["keptCamp", "keptSeason", "keptWeek", "keptRow"].map((table) => ({
      query: `SELECT * FROM "${table}" ORDER BY 1, 2, 3`,
      values: []
    }))
  );
  return ran.map(({ rows }) => rows);
}

/** The camp as a page opens it, every run's seats and choices brought. */
async function opened(
  local: LocalCamp,
  steps?: readonly Step[],
  send: Send = local.send
) {
  const shelf = await openWebShelf(
    place.server().url,
    send,
    undefined,
    undefined,
    steps
  );
  const kept = new KeptInTab(
    "own",
    shelf,
    () => [],
    () => undefined
  );
  assert.equal(kept.howLost, null);
  await kept.bring(shelf.had?.apart ?? []);
  return kept;
}

const inOrder = <T extends { kind: string; id: string }>(rows: T[]): T[] =>
  rows.toSorted((a, b) =>
    `${a.kind} ${a.id}`.localeCompare(`${b.kind} ${b.id}`)
  );
const rowsIn = (sample: Sample) =>
  inOrder(
    sample.rows.flatMap(({ kind, entries }) =>
      entries.map(({ id, row }) => ({ kind, id, row }))
    )
  );
const campIn = ({ camp, seasons, weeks }: Sample) => ({
  format: 1,
  ...camp.words,
  seasons: seasons.map(({ kept }) => kept),
  schedules: weeks.map(({ kept }) => kept)
});

const isHeld = (value: unknown): boolean =>
  value !== null &&
  value !== "" &&
  (typeof value !== "object" || Object.keys(value).length > 0);
/** Each field there is, by its path, and whether it holds something anywhere. */
function fieldsIn(
  value: unknown,
  path: string,
  found = new Map<string, boolean>()
): Map<string, boolean> {
  found.set(path, (found.get(path) ?? false) || isHeld(value));
  if (typeof value === "object" && value !== null) {
    for (const [name, one] of Object.entries(value)) {
      fieldsIn(one, `${path}.${Array.isArray(value) ? "*" : name}`, found);
    }
  }
  return found;
}

describe("the samples", () => {
  const forms = Array.from({ length: KEPT_FORMAT }, (_, at) => at + 1);

  it("one is kept for each form there has been, and a step for each change of form", () => {
    assert.deepEqual(
      readdirSync(FOLDER).toSorted(),
      forms.map((form) => `form-${String(form)}.json`)
    );
    assert.equal(STEPS.length, KEPT_FORMAT - 1);
  });

  it("none is edited once released", () => {
    assert.deepEqual(
      forms.map((form) =>
        createHash("sha256")
          .update(JSON.stringify(sampleOf(form)))
          .digest("hex")
      ),
      RELEASED
    );
  });

  it("the newest holds every kind of row, and every field of it something", () => {
    const sample = sampleOf(KEPT_FORMAT);
    assert.deepEqual(
      sample.rows.map(({ kind }) => kind).toSorted(),
      Object.keys(KINDS).toSorted()
    );
    const fields = new Map<string, boolean>();
    for (const { kind, row } of rowsIn(sample)) {
      fieldsIn(row, kind, fields);
    }
    fieldsIn(campIn(sample), "camp", fields);
    assert.deepEqual(
      [...fields].filter(([, is]) => !is).map(([path]) => path),
      []
    );
  });
});

describe("a kept camp opens in this build", () => {
  it("each released sample, row for row, and opening writes nothing", async () => {
    for (let form = 1; form <= KEPT_FORMAT; form += 1) {
      const sample = sampleOf(form);
      const local = place.campNamed(`released-${String(form)}`);
      await lay(local, sample);
      const was = await tables(local);
      const kept = await opened(local);
      const rows = inOrder(
        kept.rows.map(({ kind, id, row }) => ({ kind, id, row }))
      );
      if (form === KEPT_FORMAT) {
        assert.deepEqual(rows, rowsIn(sample));
        assert.deepEqual(kept.camp, campIn(sample));
      } else {
        assert.deepEqual(
          rows.map(({ kind, id }) => [kind, id]),
          rowsIn(sample).map(({ kind, id }) => [kind, id])
        );
      }
      assert.deepEqual(await tables(local), was);
    }
  });

  /** The field `now` under its earlier name, and the step that gives it back. */
  const named = (one: Fields, was: string, now: string): Fields => {
    const { [was]: value, ...rest } = one;
    return { ...rest, [now]: value };
  };

  it("a sample kept in an earlier form opens, row for row, and is written the new way at its next save", async () => {
    const now = sampleOf(KEPT_FORMAT);
    const earlier = structuredClone(now);
    for (const { kind, entries } of earlier.rows) {
      for (const entry of entries) {
        entry.format = 1;
        if (kind === "campers") {
          entry.row = named(entry.row, "name", "fullName");
        }
        if (kind === "seats") {
          entry.row = named(entry.row, "timeBlock", "time");
        }
      }
    }
    for (const one of earlier.seasons) {
      one.kept = named(one.kept, "revision", "version");
    }
    for (const one of earlier.weeks) {
      one.kept = named(one.kept, "notes", "memo");
    }
    earlier.camp.words = named(earlier.camp.words, "campWords", "terms");
    const step: Step = {
      rows: {
        campers: (row) => named(row, "fullName", "name"),
        seats: (row) => named(row, "time", "timeBlock")
      },
      season: (season) => named(season, "version", "revision"),
      week: (week) => named(week, "memo", "notes"),
      words: (words) => named(words, "terms", "campWords")
    };
    const local = place.campNamed("earlier");
    await lay(local, earlier);
    const was = await tables(local);
    const kept = await opened(local, [step]);
    assert.deepEqual(
      inOrder(kept.rows.map(({ kind, id, row }) => ({ kind, id, row }))),
      rowsIn(now)
    );
    assert.deepEqual(kept.camp, campIn(now));
    assert.deepEqual(await tables(local), was);

    const camper = kept.rows.find(({ kind }) => kind === "campers");
    assert.ok(camper);
    const renamed = { ...camper.row, name: "Made Up Too" };
    await kept.whole(() => {
      kept.keep(kept.camp, [{ ...camper, row: renamed }]);
      return Promise.resolve();
    });
    const [stored] = await local.run({
      query: `SELECT "kind", "entries" FROM "keptRow"
              WHERE "kind" IN ('campers', 'seats') ORDER BY "kind"`,
      values: []
    });
    const [camperNow, seatNow] = (stored?.rows as { entries: string }[]).map(
      ({ entries }) => (JSON.parse(entries) as [{ row: Fields }])[0].row
    );
    assert.deepEqual(camperNow, renamed);
    // What nobody changed stays as it was kept.
    assert.deepEqual(
      seatNow,
      earlier.rows.find(({ kind }) => kind === "seats")?.entries[0]?.row
    );
  });

  it("each step runs from its own form on, in order", () => {
    const adds = (letter: string): Step => ({
      rows: {
        campNamed: (row) => ({
          ...row,
          name: `${String(row["name"])}${letter}`
        })
      }
    });
    const row = (format: number) => ({
      format,
      kind: "campNamed",
      id: "camp",
      bundle: null,
      row: { id: "camp", name: "x" }
    });
    const { rows } = broughtUp({ camp: null, rows: [row(1), row(2), row(3)] }, [
      adds("a"),
      adds("b")
    ]);
    assert.deepEqual(
      rows.map((one) => (one.row as Fields)["name"]),
      ["xab", "xb", "x"]
    );
  });

  it("the camp's object passes an older record on with its form, and stamps what it saves", async () => {
    const older = sampleOf(1);
    older.camp.words = { ...older.camp.words, format: 0 };
    older.seasons = older.seasons.map((one) => ({
      ...one,
      kept: { ...one.kept, format: 0 }
    }));
    older.weeks = older.weeks.map((one) => ({
      ...one,
      kept: { ...one.kept, format: 0 }
    }));
    older.rows.forEach(({ entries }) => {
      entries.forEach((entry) => {
        entry.format = 0;
      });
    });
    const local = place.campNamed("passed-on");
    await lay(local, older);
    const ask = async (address: string, body: object) =>
      (await (
        await local.send(`${place.server().url}/camp/${address}`, {
          method: "POST",
          body: JSON.stringify(body)
        })
      ).json()) as {
        answer: {
          camp: { format: number; seasons: Fields[]; schedules: Fields[] };
          rows: { format: number }[];
        };
      };
    const { answer } = await ask("read", { what: "camp" });
    assert.deepEqual(
      [
        answer.camp.format,
        ...answer.camp.seasons.map((one) => one["format"]),
        ...answer.camp.schedules.map((one) => one["format"]),
        ...new Set(answer.rows.map((one) => one.format))
      ],
      [0, 0, 0, 0]
    );

    const now = sampleOf(1);
    await ask("save", {
      from: now.camp.revision,
      saveId: "stamps",
      camp: {
        format: KEPT_FORMAT,
        ...now.camp.words,
        seasons: now.seasons.map(({ kept }) => kept),
        schedules: now.weeks.map(({ kept }) => kept),
        goneSeasons: [],
        goneSchedules: []
      },
      rows: []
    });
    const stamps = await local.run(
      { query: `SELECT "words" AS "kept" FROM "keptCamp"`, values: [] },
      { query: `SELECT "kept" FROM "keptSeason"`, values: [] },
      { query: `SELECT "kept" FROM "keptWeek"`, values: [] }
    );
    assert.deepEqual(
      stamps.flatMap(({ rows }) =>
        (rows as { kept: string }[]).map(
          ({ kept }) => (JSON.parse(kept) as Fields)["format"]
        )
      ),
      [KEPT_FORMAT, KEPT_FORMAT, KEPT_FORMAT]
    );
  });
});

describe("records from a newer Shoresh are refused untouched", () => {
  const NEWER = KEPT_FORMAT + 1;
  const stamped = <T extends { kept: Fields }>(one: T): T => ({
    ...one,
    kept: { ...one.kept, format: NEWER }
  });
  const newerIn: Readonly<Record<string, (sample: Sample) => void>> = {
    "the camp": (sample) => {
      sample.form = NEWER;
    },
    "its words": ({ camp }) => {
      camp.words = { ...camp.words, format: NEWER };
    },
    "a season": (sample) => {
      sample.seasons = sample.seasons.map(stamped);
    },
    "a week": (sample) => {
      sample.weeks = sample.weeks.map(stamped);
    },
    "a row": ({ rows }) => {
      rows.forEach(({ entries }) => {
        entries.forEach((entry) => {
          entry.format = NEWER;
        });
      });
    }
  };

  it("by the camp's object, wherever the newer form is", async () => {
    for (const [what, make] of Object.entries(newerIn)) {
      const sample = sampleOf(KEPT_FORMAT);
      make(sample);
      const local = place.campNamed(`newer-${what.replaceAll(" ", "-")}`);
      await lay(local, sample);
      const was = await tables(local);
      // The object's own no, whatever a page would make of what it was sent.
      const reply = await local.send(`${place.server().url}/camp/read`, {
        method: "POST",
        body: JSON.stringify({ what: "camp" })
      });
      const { failure } = (await reply.json()) as {
        failure?: { problem: { says: string } };
      };
      assert.equal(failure?.problem.says, "savedByNewerVersion", what);
      await assert.rejects(opened(local), NewerCamp, what);
      assert.deepEqual(await tables(local), was, what);
    }
  });

  it("by a page that is behind the camp's object, which saves nothing", async () => {
    const local = place.campNamed("page-behind");
    await lay(local, sampleOf(KEPT_FORMAT));
    interface Reply {
      answer: {
        camp: {
          format: number;
          seasons: Fields[];
          schedules: Fields[];
        };
        rows: Fields[];
      };
    }
    const said: Readonly<Record<string, (reply: Reply) => void>> = {
      "the camp": ({ answer }) => {
        answer.camp.format = NEWER;
      },
      "a season": ({ answer }) => {
        Object.assign(answer.camp.seasons[0] ?? {}, { format: NEWER });
      },
      "a week": ({ answer }) => {
        Object.assign(answer.camp.schedules[0] ?? {}, { format: NEWER });
      },
      "a row": ({ answer }) => {
        Object.assign(answer.rows[0] ?? {}, { format: NEWER });
      }
    };
    for (const [what, change] of Object.entries(said)) {
      const asked: string[] = [];
      const send: Send = async (address, init) => {
        asked.push(address.slice(place.server().url.length));
        const reply = (await (await local.send(address, init)).json()) as Reply;
        change(reply);
        return Response.json(reply);
      };
      await assert.rejects(opened(local, undefined, send), NewerCamp, what);
      assert.deepEqual(asked, ["/camp/read"], what);
    }
  });
});

describe("a page left open through an update, once a file it needs is gone", () => {
  /** The camp's own site no longer has an earlier build's folder. */
  const gone = (t: TestContext): string => {
    const local = place.camp();
    const real = globalThis.fetch;
    t.mock.method(globalThis, "fetch", (address: string, init?: RequestInit) =>
      // The page's own asking, given the sign-in a browser would send. `local.send` fetches in turn.
      address.includes("/v/000000000000/") &&
      !new Headers(init?.headers).has("x-local-camp")
        ? local.send(address, { method: "GET" })
        : real(address, init)
    );
    return `${place.server().url}/v/000000000000/`;
  };

  it("says to reload, wherever the core is asked", async (t) => {
    const folder = gone(t);
    const core = coreInBackground(`${folder}engine.wasm`, `${folder}core.js`);
    const askCore = core.forSaves;
    const saysReload = (error: unknown): boolean => {
      assert.equal(
        (error as { body: { message: string } }).body.message,
        UPDATED
      );
      return true;
    };
    await assert.rejects(asked({ askCoreRaw: askCore }, {}), saysReload);
    await assert.rejects(askedOf(askCore, {}), saysReload);
    await assert.rejects(askCore("{}"), (error: unknown) => {
      const { failure } = error as {
        failure: Parameters<typeof needsFreshPage>[0];
      };
      assert.ok(needsFreshPage(failure));
      assert.ok(notGenerated(failure, "Week 1").endsWith(UPDATED));
      return true;
    });
  });
});
