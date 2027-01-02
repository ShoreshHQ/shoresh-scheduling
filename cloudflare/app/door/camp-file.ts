/**
 * Save Camp File: everything the camp keeps, as one text. It is read from the camp's object afresh, by
 * the read a page opens with (web-shelf.ts) and with its checks (kept.ts), never from what a page
 * holds. The list of people isn't part of that read, so opening a file can never let anyone in.
 */
import { KEPT_FORMAT } from "../../../screens/records/kept-camp.ts";
import type { KeptCamp } from "../../../screens/records/setup-in-memory.ts";
import type { Send } from "../../../screens/records/web.ts";
import { refusalFromServer } from "./shared/errors.ts";
import { isSaid, KeptInTab, type KeptRow } from "./shared/kept.ts";
import { NewerCamp } from "./shared/shelf.ts";
import { NEWER, openWebShelf, UNREACHED, type SignIn } from "./web-shelf.ts";

/** What is in the file: all of it in the one form `form` names (kept-steps.ts brings an older one up). */
export interface CampFile {
  readonly format: "camp-file";
  readonly form: number;
  /** Null until anything of the camp itself was saved. */
  readonly camp: KeptCamp | null;
  readonly rows: readonly KeptRow[];
}

/** How often the camp is read from the start while someone else keeps saving it. */
const READS = 3;

async function readOnce(
  base: string,
  send: Send | undefined,
  signIn: SignIn | undefined
): Promise<KeptInTab> {
  const shelf = await openWebShelf(base, send, signIn);
  // Read only: nothing here is ever kept.
  const camp = new KeptInTab(
    "own",
    shelf,
    () => [],
    () => undefined
  );
  await camp.bring(shelf.had?.apart ?? []);
  return camp;
}

/**
 * The file's text, and the camp's name if someone gave it one. Throws in words a screen shows, and
 * gives nothing, unless all of the camp came and can be read, as it was at one moment.
 */
export async function campFile(
  base: string,
  send?: Send,
  signIn?: SignIn
): Promise<{ readonly campName: string | null; readonly text: string }> {
  for (let reads = 1; ; reads += 1) {
    try {
      const kept = await readOnce(base, send, signIn);
      const rows = kept.rows.filter(({ row }) => row !== null);
      const file: CampFile = {
        format: "camp-file",
        form: KEPT_FORMAT,
        camp: kept.camp,
        rows
      };
      const named = rows.find(({ kind }) => kind === "campNamed")?.row;
      return {
        campName: (named as { name: string } | undefined)?.name ?? null,
        text: JSON.stringify(file)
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
