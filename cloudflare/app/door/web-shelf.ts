/**
 * The shelf of a camp's own site: the camp kept by its own object on Cloudflare (docs/adr/0036), read
 * whole when the page opens, and at each save only the seasons, weeks and rows that changed. A save is
 * made from the camp's revision, so one made over another page's is refused, all of it.
 *
 * A save that gets no answer is sent again, the very same, and the server does it once. Still none, and
 * the camp is read again before anything else is done with it. A sign-in that ended keeps the save until
 * they have signed in again.
 *
 * A camp too big for one reply comes in pieces, all at one revision: saved in between, and it is read from
 * the start again.
 *
 * Someone else's save is taken in the same way: after one of this page's is refused for it, and when
 * `look` finds one, as the person comes back to the page (two people, or two tabs, in one camp).
 *
 * A camp put back to an earlier time isn't taken in: its weeks and special schedules count from where
 * they were, so what an old screen saw could pass for what is there now. The page does nothing more
 * until it is reloaded.
 *
 * Nothing here takes a camp away: one whose record is missing is lost, never a camp not begun.
 */
import {
  BUNDLED_KINDS,
  bytesIn,
  KEPT_FORMAT,
  MOST_SAVE_BYTES,
  MOST_STORED,
  type CampSave
} from "../../../screens/records/kept-camp.ts";
import { refused, type Failure } from "../../../screens/records/failure.ts";
import type { KeptCamp } from "../../../screens/records/setup-in-memory.ts";
import {
  anything,
  list,
  orNull,
  readAs,
  record,
  text,
  whole,
  yes
} from "../../../screens/records/shape.ts";
import {
  dayLimitSays,
  isFields,
  NO_ANSWER
} from "../../../screens/records/not-sent.ts";
import { asking, type Send, type Sent } from "../../../screens/records/web.ts";
import { ABOUT_THE_PERSON } from "../../../screens/week/failures.ts";
import {
  changedFromServer,
  refusalFromServer,
  thrown,
  type FromServer
} from "./shared/errors.ts";
import { broughtUp, STEPS, type Step } from "./kept-steps.ts";
import { isSaid, type KeptRow } from "./shared/kept.ts";
import { NewerCamp, type Save, type Shelf } from "./shared/shelf.ts";

const mark = text(100);
/** What a read answers. The camp and each row are checked as the app opens them (kept.ts). */
const wholeCamp = record({
  revision: whole(0, Number.MAX_SAFE_INTEGER),
  putBack: (value, at) => (value === undefined ? null : mark(value, at)),
  camp: orNull(anything),
  rows: list(
    record({
      format: anything,
      kind: text(100),
      id: text(200),
      bundle: orNull(text(200)),
      row: anything
    }),
    Infinity
  ),
  /** Of a piece alone: where its rows come among all of them, and what asks for the next. */
  places: (value, at) =>
    value === undefined
      ? null
      : list(whole(0, Number.MAX_SAFE_INTEGER), Infinity)(value, at),
  next: (value) => value ?? null,
  has: (value, at) =>
    value === undefined ? 0 : whole(0, Number.MAX_SAFE_INTEGER)(value, at),
  of: (value, at) =>
    value === undefined ? 0 : whole(0, Number.MAX_SAFE_INTEGER)(value, at),
  /** Of the first alone: the runs whose seats and choices were left out of it, to be asked for. */
  apart: (value, at) =>
    value === undefined ? [] : list(text(200), Infinity)(value, at)
});
/** How many runs' seats are asked for at once: a browser opens six ways to one place. */
const AT_ONCE = 4;
/** How often a camp is read from the start again while it keeps being saved between its pieces. */
const READS = 3;
/** What a read answers a page that has all there is. */
const same = record({ same: yes });
const saved = record({ revision: whole(1, Number.MAX_SAFE_INTEGER) });

/**
 * What a sign-in is asked for, as far as the page can tell: to save a change the server said no to, to
 * finish one whose sending got no answer and may be saved, or to read the camp again.
 */
export type SignInFor = "unsaved" | "unsure" | "read";

/**
 * Asks the person to sign in again, in another tab: true to try again, false when they won't.
 * `isStillOut`: they were asked, and still aren't signed in.
 */
export type SignIn = (isStillOut: boolean, of: SignInFor) => Promise<boolean>;

/** A save under way, as a page is told of it. */
export interface Saving {
  /** Of what is being sent, again from the start each time it is sent again. */
  readonly sent: Sent;
  /** Answered, or given up on. */
  readonly done: () => void;
}

/** What a page may show of the camp coming and going. */
export interface Heard {
  /** Some of the camp came, while it is being opened. */
  readonly arrived: () => void;
  /** Of a camp in pieces: how much of it has come, of 1. */
  readonly part: (share: number) => void;
  /** The name someone gave the camp, as soon as it is read. */
  readonly named: (name: string) => void;
  readonly saving: () => Saving;
}

export const NEWER =
  "Your camp was saved by a newer Shoresh, so nothing was changed. Reload the page.";
export const UNREACHED =
  "Shoresh can't reach your camp, so nothing was changed. Check your connection, then try again.";
/** Said of a save refused as changed since, after one of this page's own got no answer. */
export const ARRIVED_LATE =
  "Your camp has changed, perhaps by your own last change arriving late, so this wasn't saved. Reload the page to see it.";

/** Said of a save made over someone else's that isn't done again (shared/again.ts). */
export const CHANGED_MEANWHILE =
  "Someone else changed your camp just now, so this wasn't saved. Try again.";

/** Said of one item too big to keep, which no other way of saving it would change. */
export const FILE_TOO_BIG =
  "The imported file is too big to keep, so nothing was changed. Split it into smaller files and import them one at a time.";
export const ITEM_TOO_BIG =
  "One part of that change is too big to keep, so nothing was changed.";

/** Said of a save too big to take, and of a camp that won't stand still long enough to be opened. */
export const TOO_MUCH_AT_ONCE =
  "That's more than can be saved at once, so nothing was changed.";
export const CHANGING_NOW =
  "Your camp is being changed right now. Reload the page.";

export const PUT_BACK =
  "Your camp was put back to an earlier time, so nothing was changed. Reload the page to see it.";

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
    readonly format: number;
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
export const bundleOf = ({ kind, row }: KeptRow): string | null =>
  (BUNDLED_KINDS as readonly string[]).includes(kind) && row !== null
    ? (row as { readonly run: string }).run
    : null;

/**
 * Why, in the words a screen shows. No reply keeps its own shape: the screens can't tell then. `sent`:
 * the rows of the save refused.
 */
export function whyNot(
  failure: Failure,
  sent: CampSave["rows"] = []
): FromServer {
  // The camp is read again before anything else, so there is nothing to reload.
  if (failure.kind === "changedSince") {
    return changedFromServer(CHANGED_MEANWHILE);
  }
  const says = failure.kind === "refused" ? failure.problem.says : null;
  if (says === "savedByNewerVersion") {
    return refusalFromServer(NEWER);
  }
  if (says === "requestTooBig") {
    const field = failure.kind === "refused" ? failure.problem.field : "";
    const at = /^rows\[(\d+)\]$/.exec(field ?? "")?.[1];
    const item = at === undefined ? undefined : sent[Number(at)];
    return refusalFromServer(
      item === undefined
        ? TOO_MUCH_AT_ONCE
        : item.kind === "importFiles"
          ? FILE_TOO_BIG
          : ITEM_TOO_BIG
    );
  }
  if (says === "dayLimit") {
    return refusalFromServer(dayLimitSays(Date.now()));
  }
  const aboutThem = says === null ? undefined : ABOUT_THE_PERSON[says];
  return aboutThem === undefined
    ? thrown(failure)
    : refusalFromServer(aboutThem);
}

/** Why a camp couldn't be opened: the person saved nothing, so nothing is said of that. */
function whyNotOpened(failure: Failure): FromServer {
  if (failure.kind === "changedSince") {
    return changedFromServer(CHANGING_NOW);
  }
  return failure.kind === "refused" && failure.problem.says === "dayLimit"
    ? refusalFromServer(dayLimitSays(Date.now(), true))
    : whyNot(failure);
}

type Reply = Awaited<ReturnType<ReturnType<typeof asking>>>;
const isUnanswered = (reply: Reply): boolean =>
  "failure" in reply && reply.failure.kind === "noAnswer";
const isSame = (reply: Reply): boolean =>
  "answered" in reply && "answer" in readAs(same, reply.answered);
const isSignedOut = (reply: Reply): boolean =>
  "failure" in reply &&
  reply.failure.kind === "refused" &&
  reply.failure.problem.says === "signInNeeded";

/**
 * `base`: where the camp's Shoresh is, from the page (".": beside it). `steps`: how what was kept in an
 * earlier form is brought up as it is read (a test's own, or else kept-steps.ts).
 */
export async function openWebShelf(
  base: string,
  send?: Send,
  signIn: SignIn = () => Promise.resolve(false),
  heard?: Heard,
  steps: readonly Step[] = STEPS
): Promise<Shelf> {
  const ask = asking(base, send);
  /** `asked` again for as long as the sign-in has ended and they go on to sign in. */
  const signedIn = async (
    asked: () => Promise<Reply>,
    of: () => SignInFor
  ): Promise<Reply> => {
    let reply = await asked();
    let isStillOut = false;
    while (isSignedOut(reply) && (await signIn(isStillOut, of()))) {
      isStillOut = true;
      reply = await asked();
    }
    return reply;
  };

  /** The camp as it is there now; throws what the screen then says. */
  const readCamp = (reply: Reply, no = whyNot) => {
    if ("failure" in reply) {
      if (
        reply.failure.kind === "refused" &&
        reply.failure.problem.says === "savedByNewerVersion"
      ) {
        throw new NewerCamp("kept by a newer version");
      }
      // A no says why. No answer at all is the connection's, which the page says itself.
      if (reply.failure.kind !== "noAnswer") {
        throw no(reply.failure);
      }
      throw new Error("the camp didn't come");
    }
    const read = readAs(wholeCamp, reply.answered);
    if ("failure" in read) {
      throw new Error("the camp didn't come");
    }
    const { camp, rows } = broughtUp(read.answer, steps);
    return {
      camp: camp as KeptCamp | null,
      revision: read.answer.revision,
      putBack: read.answer.putBack,
      rows,
      apart: read.answer.apart
    };
  };

  let revision = 0;
  let held = heldOf(EMPTY);
  /** Each row the server holds, with the run it is stored under. */
  let rows = new Map<string, string | null>();
  /** The runs it holds seats or choices of that this page hasn't read. */
  let apart = new Set<string>();
  /** Takes what was read as what the server holds, and gives it as a shelf has it. */
  const take = (
    read: ReturnType<typeof readCamp>
  ): Pick<Shelf, "had" | "isLost"> => {
    const { camp } = read;
    revision = read.revision;
    held = heldOf(camp ?? EMPTY);
    rows = new Map(
      read.rows.map(({ kind, id, bundle }) => [keyOf(kind, id), bundle])
    );
    apart = new Set(read.apart);
    return {
      had:
        camp === null
          ? null
          : {
              file: null,
              camp,
              rows: read.rows.map(({ kind, id, row }) => ({ kind, id, row })),
              apart: read.apart
            },
      // Every camp saved has its record, from its first save (`keep`).
      isLost: camp === null && (revision > 0 || read.rows.length > 0)
    };
  };
  /** What was asked for in one reply, however many pieces it came in: the camp but its runs' seats, or a run's. */
  const readPieces = async (
    of: { readonly apart: true } | { readonly run: object },
    has?: object,
    /** While the camp is opened. */
    shows?: Heard
  ): Promise<Reply> => {
    const counted = shows !== undefined && { counted: true };
    const asked = {
      what: "camp",
      ...of,
      ...counted,
      ...(has !== undefined && { held: has })
    };
    const heardIt = {
      onArrived: shows?.arrived ?? (() => undefined)
    };
    let reply = await ask("camp/read", asked, heardIt);
    for (let reads = 1; ; reads++) {
      const first =
        "answered" in reply ? readAs(wholeCamp, reply.answered) : null;
      const named = ({
        rows
      }: {
        rows: readonly { readonly kind: string; readonly row: unknown }[];
      }): void => {
        const name = rows.find(({ kind }) => kind === "campNamed")?.row;
        if (isFields(name) && typeof name["name"] === "string") {
          shows?.named(name["name"]);
        }
      };
      // Not in pieces: taken as it is.
      if (first === null || "failure" in first || first.answer.next === null) {
        if (first !== null && "answer" in first) {
          named(first.answer);
        }
        return reply;
      }
      const pieces = [first.answer];
      let came = 0;
      const whole = first.answer.of;
      const show = (piece: (typeof pieces)[number]): void => {
        named(piece);
        came += piece.has;
        if (whole > 0) {
          shows?.part(Math.min(came / whole, 1));
        }
      };
      show(first.answer);
      let next: unknown = first.answer.next;
      let failed: Reply | null = null;
      while (next !== null && failed === null) {
        const one = await ask(
          "camp/read",
          { what: "camp", ...of, ...counted, next },
          heardIt
        );
        const piece =
          "answered" in one ? readAs(wholeCamp, one.answered) : null;
        if (piece === null || "failure" in piece) {
          failed = "failure" in one ? one : NO_ANSWER;
        } else {
          pieces.push(piece.answer);
          show(piece.answer);
          next = piece.answer.next;
        }
      }
      if (failed === null) {
        const rows = pieces
          .flatMap((piece) =>
            piece.rows.map((row, i) => [piece.places?.[i] ?? 0, row] as const)
          )
          .sort(([a], [b]) => a - b)
          .map(([, row]) => row);
        const { revision, putBack, camp, apart } = first.answer;
        return {
          answered: {
            revision,
            apart,
            ...(putBack !== null && { putBack }),
            camp,
            rows
          }
        };
      }
      const isSaved =
        "failure" in failed && failed.failure.kind === "changedSince";
      // Of a run, it is the whole camp that is to be read again.
      if (!isSaved || "run" in of || reads === READS) {
        return failed;
      }
      reply = await ask("camp/read", asked, heardIt);
    }
  };
  const readWhole = (has?: object): Promise<Reply> =>
    readPieces({ apart: true }, has);
  const opening = readCamp(
    await readPieces({ apart: true }, undefined, heard),
    whyNotOpened
  );
  const first = take(opening);

  /** A save got no answer, and the camp hasn't been read since. */
  let isInDoubt = false;
  /** One got none, and none has been saved since: it may yet arrive. */
  let mayArrive = false;
  /** A save was refused for someone else's, which isn't taken in yet. */
  let isBehind = false;
  /** Their camp as `look` found it, not yet taken in. */
  let newer: ReturnType<typeof readCamp> | null = null;
  /** The camp was put back since this page opened: it does nothing more. */
  let isPutBack = false;

  /**
   * Whether the camp was put back before this read. A revision lower than the one here says so too,
   * where nothing could be done to the camp after it went back; 0 is a camp whose record is missing.
   */
  const wentBack = (read: ReturnType<typeof readCamp>): boolean =>
    read.putBack !== opening.putBack ||
    (read.revision > 0 && read.revision < revision);

  const readAgain = async (): Promise<Pick<Shelf, "had" | "isLost">> => {
    let read: ReturnType<typeof readCamp>;
    try {
      read = readCamp(await signedIn(readWhole, () => "read"));
    } catch (error) {
      if (error instanceof NewerCamp) {
        throw refusalFromServer(NEWER);
      }
      throw isSaid(error) ? error : refusalFromServer(UNREACHED);
    }
    if (wentBack(read)) {
      isPutBack = true;
      throw refusalFromServer(PUT_BACK);
    }
    isInDoubt = false;
    isBehind = false;
    return take(read);
  };

  /** A run's seats and choices, as they came. */
  const seatsIn = (reply: Reply) => {
    if ("failure" in reply && reply.failure.kind === "changedSince") {
      isBehind = true;
      throw changedFromServer(CHANGED_MEANWHILE);
    }
    let read: ReturnType<typeof readCamp>;
    try {
      read = readCamp(reply);
    } catch (error) {
      if (error instanceof NewerCamp) {
        throw refusalFromServer(NEWER);
      }
      throw isSaid(error) ? error : refusalFromServer(UNREACHED);
    }
    if (wentBack(read)) {
      isPutBack = true;
      throw refusalFromServer(PUT_BACK);
    }
    return read.rows;
  };
  const bring = async (wanted: readonly string[]) => {
    // Each that is asked for, even one read before: what it was asked for again for isn't this page's to say.
    const came = new Map<string, ReturnType<typeof seatsIn>>();
    /** Those still to come, at this page's own revision. The first no stops the rest, and is the answer. */
    const theRest = async (): Promise<Reply> => {
      const left = wanted.filter((run) => !came.has(run));
      const noes: Reply[] = [];
      await Promise.all(
        Array.from({ length: AT_ONCE }, async () => {
          for (let run = left.shift(); run !== undefined; run = left.shift()) {
            const reply = await readPieces({ run: { revision, name: run } });
            try {
              if ("failure" in reply) {
                noes.push(reply);
                left.length = 0;
              } else {
                came.set(run, seatsIn(reply));
              }
            } catch (error) {
              left.length = 0;
              throw error;
            }
          }
        })
      );
      return noes[0] ?? { answered: null };
    };
    // One sign-in is asked for, whichever of them it had ended for.
    const reply = await signedIn(theRest, () => "read");
    if ("failure" in reply) {
      seatsIn(reply);
    }
    const all = wanted.flatMap((run) => came.get(run) ?? []);
    for (const { kind, id, bundle } of all) {
      rows.set(keyOf(kind, id), bundle);
    }
    apart = new Set([...apart].filter((run) => !came.has(run)));
    return all.map(({ kind, id, row }) => ({ kind, id, row }));
  };

  /** No sign-in is asked for and nothing is said: whatever is done next says why it can't be. */
  const look = async (): Promise<boolean> => {
    // Reading after a save of its own may ask for a sign-in: that waits for what they do next.
    if (isInDoubt || isBehind) {
      return false;
    }
    try {
      const reply = await readWhole({ revision, putBack: opening.putBack });
      if (!isSame(reply)) {
        const read = readCamp(reply);
        // A put-back raises it too.
        if (read.revision > revision) {
          newer = read;
        }
      }
    } catch {
      // Left as it is: a save made over theirs is refused all the same.
    }
    return newer !== null;
  };

  /** What is to be taken in before anything else is done, or null when this page is up to date. */
  const behind = (): ReturnType<NonNullable<Shelf["readAgain"]>> => {
    isPutBack ||= newer !== null && newer.putBack !== opening.putBack;
    if (isPutBack) {
      return Promise.resolve().then(() => {
        throw refusalFromServer(PUT_BACK);
      });
    }
    if (isInDoubt || isBehind) {
      return readAgain();
    }
    const found = newer;
    newer = null;
    // One saved from here since is past it.
    return found !== null && found.revision > revision
      ? Promise.resolve(take(found))
      : null;
  };

  /**
   * Sends a save, once more when it gets no answer: the very same save, which the server does once
   * (ADR 0036, choice 4). After one got no answer only a yes counts: a no says nothing of the first.
   */
  const sendSave = async (
    body: object,
    saving: Saving | undefined
  ): Promise<Reply> => {
    const sent = { wasUnanswered: false };
    const told = saving === undefined ? undefined : { onSent: saving.sent };
    const reply = await signedIn(
      async () => {
        const one = await ask("camp/save", body, told);
        if (!isUnanswered(one)) {
          return one;
        }
        sent.wasUnanswered = true;
        // Sent again without being watched go, so that a sign-in that ended is seen (web.ts).
        saving?.sent(null, 0);
        return ask("camp/save", body);
      },
      () => (sent.wasUnanswered ? "unsure" : "unsaved")
    );
    return sent.wasUnanswered && "failure" in reply ? NO_ANSWER : reply;
  };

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
      if (bundle !== null && apart.has(bundle)) {
        // This page hasn't seen what is there, so it can't say what it is to be.
        console.error(`Not kept: ${key} is in a run that isn't here`);
        throw refusalFromServer("That didn't work, and nothing was changed.");
      }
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
    // Measured here first: far over the limit, the server's no can be lost on the way, and the person
    // would be told it can't be known whether this was saved.
    const big = sent.findIndex((one) => bytesIn(one) > MOST_STORED);
    if (big >= 0 || bytesIn(body) > MOST_SAVE_BYTES) {
      const where = big >= 0 ? { field: `rows[${String(big)}]` } : {};
      throw whyNot(refused("requestTooBig", where).failure, sent);
    }
    const saving = heard?.saving();
    const answer = await sendSave(body, saving).finally(() => {
      saving?.done();
    });
    const done = "failure" in answer ? null : readAs(saved, answer.answered);
    if (done === null || "failure" in done) {
      const failure: Failure =
        "failure" in answer ? answer.failure : { kind: "noAnswer" };
      if (failure.kind === "noAnswer") {
        isInDoubt = true;
        mayArrive = true;
      }
      isBehind ||= failure.kind === "changedSince";
      if (failure.kind === "changedSince" && mayArrive) {
        throw refusalFromServer(ARRIVED_LATE);
      }
      throw whyNot(failure, sent);
    }
    mayArrive = false;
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
    ...first,
    putBack: opening.putBack,
    revision: opening.revision,
    isForgetful: false,
    started: Date.now(),
    keep,
    bring,
    readAgain: behind,
    look,
    clear: () =>
      Promise.reject(new Error("A camp of its own is never cleared."))
  };
}
