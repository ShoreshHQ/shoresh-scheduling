/**
 * The shelf of a camp's own site: the camp kept by its own object on Cloudflare (docs/adr/0036), read
 * whole when the page opens, and at each save only the seasons, weeks and rows that changed. A save is
 * made from the camp's revision, so one made over another page's is refused, all of it.
 *
 * Nothing here takes a camp away: one whose record is missing is lost, never a camp not begun.
 */
import {
  BUNDLED_KINDS,
  KEPT_FORMAT,
  type CampSave
} from "../../../screens/records/kept-camp.ts";
import type { Failure } from "../../../screens/records/failure.ts";
import type { KeptCamp } from "../../../screens/records/setup-in-memory.ts";
import {
  list,
  orNull,
  readAs,
  record,
  text,
  whole
} from "../../../screens/records/shape.ts";
import { asking, type Send } from "../../../screens/records/web.ts";
import { refusalFromServer, thrown, type FromServer } from "./shared/errors.ts";
import type { KeptRow } from "./shared/kept.ts";
import { NewerCamp, type Save, type Shelf } from "./shared/shelf.ts";

const asIs = (value: unknown): unknown => value;
/** What a read answers. The camp and each row are checked as the app opens them (kept.ts). */
const wholeCamp = record({
  revision: whole(0, Number.MAX_SAFE_INTEGER),
  camp: orNull(asIs),
  rows: list(
    record({
      format: asIs,
      kind: text(100),
      id: text(200),
      bundle: orNull(text(200)),
      row: asIs
    }),
    Infinity
  )
});
const saved = record({ revision: whole(1, Number.MAX_SAFE_INTEGER) });

/** A camp with nothing in it: what the first save writes when it says nothing of the camp itself. */
const EMPTY: KeptCamp = {
  format: 1,
  campWords: [],
  seasons: [],
  schedules: [],
  saves: []
};

/** The same text for the same value, whatever order its fields are in. */
const textOf = (value: unknown): string =>
  JSON.stringify(value, (_, one: unknown) =>
    typeof one === "object" && one !== null && !Array.isArray(one)
      ? Object.fromEntries(
          Object.entries(one).sort(([a], [b]) => (a < b ? -1 : 1))
        )
      : one
  );

type Week = Pick<KeptCamp["schedules"][number], "season" | "program" | "week">;
const weekKey = ({ season, program, week }: Week): string =>
  JSON.stringify([season, program, week]);

/** What the server holds of the camp itself, to tell what changed. */
const heldOf = ({ seasons, schedules }: KeptCamp) => ({
  seasons: new Map(
    seasons.map((one) => [one.setup.season.id, textOf(one)] as const)
  ),
  weeks: new Map(
    schedules.map((one) => {
      const { season, program, week } = one;
      return [
        weekKey(one),
        { at: { season, program, week }, text: textOf(one) }
      ] as const;
    })
  )
});

/** What a save says of the camp itself: the server's shape, its seasons and weeks as the page holds them. */
type CampChange = Omit<
  NonNullable<CampSave["camp"]>,
  "seasons" | "schedules" | "campWords" | "saves"
> &
  Pick<KeptCamp, "seasons" | "schedules" | "campWords" | "saves"> & {
    readonly format: typeof KEPT_FORMAT;
  };

function changeOf(held: ReturnType<typeof heldOf>, camp: KeptCamp): CampChange {
  const now = heldOf(camp);
  const goneSeasons = [...held.seasons.keys()].filter(
    (id) => !now.seasons.has(id)
  );
  return {
    format: KEPT_FORMAT,
    campWords: camp.campWords,
    saves: camp.saves,
    seasons: camp.seasons.filter(
      (one) =>
        held.seasons.get(one.setup.season.id) !==
        now.seasons.get(one.setup.season.id)
    ),
    schedules: camp.schedules.filter(
      (one) =>
        held.weeks.get(weekKey(one))?.text !== now.weeks.get(weekKey(one))?.text
    ),
    goneSeasons,
    // A season that is gone takes its weeks.
    goneSchedules: [...held.weeks]
      .filter(
        ([key, { at }]) =>
          !now.weeks.has(key) && !goneSeasons.includes(at.season)
      )
      .map(([, { at }]) => at)
  };
}

const keyOf = (kind: string, id: string): string => `${kind} ${id}`;
/** A seat or a choice is stored with its run (kept-camp.ts). */
const bundleOf = ({ kind, row }: KeptRow): string | null =>
  (BUNDLED_KINDS as readonly string[]).includes(kind) && row !== null
    ? (row as { readonly run: string }).run
    : null;

/** Why, in the words a screen shows. No reply keeps its own shape: the screens can't tell then. */
function whyNot(failure: Failure): FromServer {
  const says = failure.kind === "refused" ? failure.problem.says : null;
  if (says === "signInNeeded") {
    return refusalFromServer(
      "Sign in to use Shoresh. If you just did, reload the page."
    );
  }
  if (says === "requestTooBig") {
    return refusalFromServer(
      "That's more than can be saved at once, so nothing was changed."
    );
  }
  return thrown(failure);
}

/** `base`: where the camp's Shoresh is, from the page ("..", from /app/). */
export async function openWebShelf(base: string, send?: Send): Promise<Shelf> {
  const ask = asking(base, send);
  const reply = await ask("camp/read", { what: "camp" });
  if ("failure" in reply) {
    if (
      reply.failure.kind === "refused" &&
      reply.failure.problem.says === "savedByNewerVersion"
    ) {
      throw new NewerCamp("kept by a newer version");
    }
    // A no says why. No answer at all is the connection's, which the page says itself.
    if (reply.failure.kind !== "noAnswer") {
      throw whyNot(reply.failure);
    }
    throw new Error("the camp didn't come");
  }
  const read = readAs(wholeCamp, reply.answered);
  if ("failure" in read) {
    throw new Error("the camp didn't come");
  }
  const camp = read.answer.camp as KeptCamp | null;
  let { revision } = read.answer;
  // Every camp saved has its record, from its first save (`keep`).
  const isLost = camp === null && (revision > 0 || read.answer.rows.length > 0);
  let held = heldOf(camp ?? EMPTY);
  /** Each row the server holds, with the run it is stored under. */
  const rows = new Map(
    read.answer.rows.map(({ kind, id, bundle }) => [keyOf(kind, id), bundle])
  );

  const keep = async (save: Save): Promise<void> => {
    // The last of each: the server refuses a save that names one twice.
    const last = new Map(
      save.rows.map((one) => [keyOf(one.kind, one.id), one])
    );
    const sent: CampSave["rows"][number][] = [];
    for (const [key, one] of last) {
      const { kind, id, row } = one;
      const under = rows.get(key);
      // Made and deleted since the last save: the server never had it.
      if (row === null && under === undefined) {
        continue;
      }
      const bundle = row === null ? (under ?? null) : bundleOf(one);
      if (under !== undefined && under !== bundle) {
        // Kept under another run too, it would be read back twice.
        console.error(`Not kept: ${key} moved to another run`);
        throw refusalFromServer("That didn't work, and nothing was changed.");
      }
      sent.push({
        format: KEPT_FORMAT,
        kind,
        id,
        bundle,
        row: row as Record<string, unknown> | null
      });
    }
    const next = save.isCampNew ? save.camp : null;
    if (next === null && sent.length === 0) {
      return;
    }
    const part = next ?? (revision === 0 ? (save.camp ?? EMPTY) : null);
    const body = {
      from: revision,
      saveId: crypto.randomUUID(),
      camp: part === null ? null : changeOf(held, part),
      rows: sent
    };
    let answer = await ask("camp/save", body);
    if ("failure" in answer && answer.failure.kind === "noAnswer") {
      // Once more, the very same save: the server does it once (ADR 0036, choice 4). Only its
      // answer counts: a second no says nothing of the first.
      const again = await ask("camp/save", body);
      answer = "answered" in again ? again : answer;
    }
    if ("failure" in answer) {
      throw whyNot(answer.failure);
    }
    const done = readAs(saved, answer.answered);
    if ("failure" in done) {
      throw thrown({ kind: "noAnswer" });
    }
    revision = done.answer.revision;
    if (part !== null) {
      held = heldOf(part);
    }
    for (const { kind, id, bundle, row } of sent) {
      if (row === null) {
        rows.delete(keyOf(kind, id));
      } else {
        rows.set(keyOf(kind, id), bundle);
      }
    }
  };

  return {
    had:
      camp === null
        ? null
        : {
            file: null,
            camp,
            rows: read.answer.rows.map(({ kind, id, row }) => ({
              kind,
              id,
              row
            }))
          },
    isLost,
    isForgetful: false,
    started: Date.now(),
    keep,
    clear: () =>
      Promise.reject(new Error("A camp of its own is never cleared."))
  };
}
