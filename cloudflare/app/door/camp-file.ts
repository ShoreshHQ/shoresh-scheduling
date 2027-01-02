/**
 * Save Camp File: everything the camp keeps, as one text. It is read from the camp's object afresh, by
 * the read a page opens with (web-shelf.ts) and with its checks (kept.ts), never from what a page
 * holds. The list of people isn't part of that read, so opening a file can never let anyone in.
 *
 * Open Camp File: such a text put in place of all the camp keeps. The whole file is checked here before
 * anything is sent: its print, which a cut-off or edited file no longer matches, its form, brought up if
 * older (kept-steps.ts), and every row by the checks a camp opens with. The camp then takes all of it or
 * none (src/storage/kept-camp.ts, `open`).
 */
import {
  bytesIn,
  KEPT_FORMAT,
  type CampOpen
} from "../../../screens/records/kept-camp.ts";
import type { KeptCamp } from "../../../screens/records/setup-in-memory.ts";
import { printOf } from "../../../screens/records/setup-store.ts";
import { asking, type Send } from "../../../screens/records/web.ts";
import { broughtUp, STEPS, type Step } from "./kept-steps.ts";
import { refusalFromServer } from "./shared/errors.ts";
import { isReadable, isSaid, KeptInTab, type KeptRow } from "./shared/kept.ts";
import { NewerCamp } from "./shared/shelf.ts";
import {
  bundleOf,
  NEWER,
  openWebShelf,
  UNREACHED,
  whyNot,
  type SignIn
} from "./web-shelf.ts";

/** What is in the file: all of it in the one form `form` names (kept-steps.ts brings an older one up). */
export interface CampFile {
  readonly format: "camp-file";
  readonly form: number;
  /** Of `form`, `camp` and `rows`: a file cut off or edited no longer matches it. */
  readonly print: string;
  /** Null until anything of the camp itself was saved. */
  readonly camp: KeptCamp | null;
  readonly rows: readonly KeptRow[];
}

export const NOT_CAMP_FILE =
  "That isn't a camp file Shoresh saved, so nothing was changed.";
export const DAMAGED_FILE =
  "That file is cut off or has been changed, so nothing was changed.";
export const NEWER_FILE =
  "A newer Shoresh saved that file, so nothing was changed. Reload the page.";
export const UNSURE =
  "Shoresh didn't answer, so it can't tell whether the file was opened. Reload the page and look.";

/** A part of an opened file is filled up to about this, under the most one request may be. */
const PART_BYTES = 4 * 1024 * 1024;

const printedAs = (
  form: number,
  camp: KeptCamp | null,
  rows: readonly KeptRow[]
): Promise<string> => printOf(JSON.stringify([form, camp, rows]));

/**
 * Refuses the file to anyone not known to be an admin. `may`: what the camp said at the press; null when
 * it couldn't say, and then no file either.
 */
export function adminsAlone(may: boolean | null): void {
  if (may !== true) {
    throw refusalFromServer(
      may === false
        ? "Only an admin can save the camp file."
        : "Shoresh can't tell who is signed in, so no file was saved. Try again."
    );
  }
}

/** What of a camp a person knows it by. */
export function holds(camp: KeptCamp | null, rows: readonly KeptRow[]) {
  const named = rows.find(({ kind }) => kind === "campNamed")?.row;
  return {
    campName: (named as { name: string } | undefined)?.name ?? null,
    seasons: camp?.seasons.map(({ setup }) => setup.season.name) ?? [],
    weeks: camp?.schedules.length ?? 0,
    campers: rows.filter(({ kind }) => kind === "campers").length
  };
}

/** How often the camp is read from the start while someone else keeps saving it. */
const READS = 3;

async function readOnce(
  base: string,
  send: Send | undefined,
  signIn: SignIn | undefined
): Promise<{ readonly kept: KeptInTab; readonly revision: number }> {
  const shelf = await openWebShelf(base, send, signIn);
  // Read only: nothing here is ever kept.
  const kept = new KeptInTab(
    "own",
    shelf,
    () => [],
    () => undefined
  );
  await kept.bring(shelf.had?.apart ?? []);
  return { kept, revision: shelf.revision ?? 0 };
}

/**
 * The file's text, what is in it, and the camp's revision it was read at. Throws in words a screen
 * shows, and gives nothing, unless all of the camp came and can be read, as it was at one moment.
 */
export async function campFile(
  base: string,
  send?: Send,
  signIn?: SignIn
): Promise<{
  readonly campName: string | null;
  readonly text: string;
  readonly revision: number;
  readonly camp: KeptCamp | null;
  readonly rows: readonly KeptRow[];
}> {
  for (let reads = 1; ; reads += 1) {
    try {
      const { kept, revision } = await readOnce(base, send, signIn);
      const rows = kept.rows.filter(({ row }) => row !== null);
      const { camp } = kept;
      const file: CampFile = {
        format: "camp-file",
        form: KEPT_FORMAT,
        print: await printedAs(KEPT_FORMAT, camp, rows),
        camp,
        rows
      };
      return {
        campName: holds(camp, rows).campName,
        text: JSON.stringify(file),
        revision,
        camp,
        rows
      };
    } catch (error) {
      if (error instanceof NewerCamp) {
        throw refusalFromServer(NEWER);
      }
      if (!isSaid(error)) {
        throw refusalFromServer(UNREACHED);
      }
      if (error.kind !== "changedSince" || reads === READS) {
        throw error;
      }
    }
  }
}

/** A file that was checked and may be opened: its camp and rows in this Shoresh's form. */
export interface ToOpen {
  readonly camp: KeptCamp;
  readonly rows: readonly KeptRow[];
}

const isFields = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** Each names one thing once: the camp would keep only the last of two. */
const eachOnce = (names: readonly unknown[]): boolean =>
  new Set(names.map((name) => JSON.stringify(name))).size === names.length;

/** Brought up from an earlier form, as a camp kept in it is read (kept-steps.ts). */
function inThisForm(
  form: number,
  camp: KeptCamp | null,
  rows: readonly KeptRow[],
  steps: readonly Step[]
): ToOpen {
  if (camp === null) {
    // Every camp kept has its record from its first save (web-shelf.ts).
    throw new Error("no camp");
  }
  const formed = <T extends object>(all: readonly T[]) =>
    all.map((one) => ({ ...one, format: form }));
  const up = broughtUp(
    {
      camp: {
        ...camp,
        format: form,
        seasons: formed(camp.seasons),
        schedules: formed(camp.schedules)
      },
      rows: formed(rows)
    },
    steps
  );
  return {
    camp: up.camp as KeptCamp,
    rows: up.rows.map(({ kind, id, row }) => ({ kind, id, row }))
  };
}

/** The whole file checked; throws in words a screen shows. */
export async function readCampFile(
  text: string,
  steps: readonly Step[] = STEPS
): Promise<ToOpen> {
  const no = (words: string) => refusalFromServer(words);
  let file: unknown;
  try {
    file = JSON.parse(text);
  } catch {
    throw no(DAMAGED_FILE);
  }
  if (!isFields(file) || file["format"] !== "camp-file") {
    throw no(NOT_CAMP_FILE);
  }
  const { form, print, camp, rows } = file as unknown as CampFile;
  if (!Number.isInteger(form) || form < 1) {
    throw no(DAMAGED_FILE);
  }
  if (form > steps.length + 1) {
    throw no(NEWER_FILE);
  }
  if (print !== (await printedAs(form, camp, rows))) {
    throw no(DAMAGED_FILE);
  }
  try {
    const opened = inThisForm(form, camp, rows, steps);
    const its = opened.camp;
    if (
      isReadable(its, opened.rows) &&
      opened.rows.every(({ row }) => row !== null) &&
      eachOnce(opened.rows.map(({ kind, id }) => [kind, id])) &&
      eachOnce(its.seasons.map(({ setup }) => setup.season.id)) &&
      eachOnce(
        its.schedules.map(({ season, program, week }) => [
          season,
          program,
          week
        ])
      )
    ) {
      return opened;
    }
  } catch {
    // No camp, or something else where a list belongs.
  }
  throw no(DAMAGED_FILE);
}

/** The camp as the parts it is sent in, in its own order. */
function partsOf({ camp, rows }: ToOpen): CampOpen["save"][] {
  const words = {
    format: KEPT_FORMAT,
    campWords: camp.campWords,
    saves: camp.saves,
    goneSeasons: [],
    goneSchedules: []
  };
  interface Part {
    readonly seasons: KeptCamp["seasons"][number][];
    readonly schedules: KeptCamp["schedules"][number][];
    readonly rows: unknown[];
  }
  const parts: Part[] = [];
  let last: Part = { seasons: [], schedules: [], rows: [] };
  let bytes = PART_BYTES;
  const into = (one: unknown) => {
    const size = bytesIn(one);
    if (bytes + size > PART_BYTES) {
      last = { seasons: [], schedules: [], rows: [] };
      parts.push(last);
      bytes = 0;
    }
    bytes += size;
    return last;
  };
  into(words);
  for (const one of camp.seasons) {
    into(one).seasons.push(one);
  }
  for (const one of camp.schedules) {
    into(one).schedules.push(one);
  }
  for (const one of rows) {
    const { kind, id, row } = one;
    const sent = {
      format: KEPT_FORMAT,
      kind,
      id,
      bundle: bundleOf(one),
      row
    };
    into(sent).rows.push(sent);
  }
  return parts.map(
    ({ seasons, schedules, rows: its }, n) =>
      ({
        camp:
          n === 0 || seasons.length > 0 || schedules.length > 0
            ? { ...words, seasons, schedules }
            : null,
        rows: its
      }) as unknown as CampOpen["save"]
  );
}

/**
 * Puts the file in place of all the camp keeps. `from`: the revision the camp was at when its copy was
 * saved; anyone's save since, and nothing is changed. Throws in words a screen shows.
 */
export async function openCampFile(
  base: string,
  file: ToOpen,
  from: number,
  send?: Send,
  signIn: SignIn = () => Promise.resolve(false)
): Promise<void> {
  const ask = asking(base, send);
  const parts = partsOf(file);
  const saveId = crypto.randomUUID();
  for (const [part, { camp, rows }] of parts.entries()) {
    const body = {
      part,
      of: parts.length,
      save: { from, saveId, camp, rows }
    };
    let wasUnanswered = false;
    let isStillOut = false;
    for (;;) {
      const reply = await ask("camp/open", body);
      if (!("failure" in reply)) {
        break;
      }
      const { failure } = reply;
      // Sent again, the very same, and done once.
      if (failure.kind === "noAnswer" && !wasUnanswered) {
        wasUnanswered = true;
        continue;
      }
      if (
        failure.kind === "refused" &&
        failure.problem.says === "signInNeeded" &&
        (await signIn(isStillOut, wasUnanswered ? "unsure" : "unsaved"))
      ) {
        isStillOut = true;
        continue;
      }
      // Only the last part changes anything.
      if (wasUnanswered && part === parts.length - 1) {
        throw refusalFromServer(UNSURE);
      }
      throw failure.kind === "noAnswer"
        ? refusalFromServer(UNREACHED)
        : whyNot(failure);
    }
  }
}
