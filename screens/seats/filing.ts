/**
 * The files of a final run, sent: a press on a Download row or on Print Rosters reads the run for its files
 * (once for each run and its camp's words), makes the file, and says how it ended. What a file holds is
 * `files.ts`. Pressed on a run that has gone from the screen by the time its answer comes (Roots opened
 * another week meanwhile), it still gives the file the person asked for, and says so naming its run, over
 * nothing that is said there already, and moves no cursor there (ELECT-5.12).
 */
import {
  readFiles,
  titleOf,
  type Download,
  type FileSays,
  type FilesBoard,
  type FilesRead,
  type FileWords,
  type FilesView,
  type Sheet
} from "./files.ts";
import { fileOf, menuOf, type FileKind, type MenuRow } from "./file-kinds.ts";
import type { OpenRun } from "./open-run.ts";
import { paperOf, type Paper } from "./rosters.ts";
import type { Run } from "./reading.ts";
import type { RunInfo } from "./start-at.ts";

/** What of the run on screen says which it is. */
export interface Shown {
  readonly run: { readonly id: string; readonly name: string };
  readonly revision: unknown;
}
export interface FilingPlace<View extends FilesView> {
  /** The run as the files read it, matched up and with its board. A read that fails rejects. */
  readonly read: (runId: string) => Promise<{
    readonly download: Download<View>;
    readonly run: Run<View>;
    readonly board: FilesBoard;
  }>;
}
export interface FilingPage {
  readonly words: () => FileWords;
  /** Another value when the camp's words are other ones. */
  readonly wordsAre: () => unknown;
  readonly says: FileSays;
  /** The season's activities by id. */
  readonly activityNames: () => ReadonlyMap<string, string>;
  /** Nothing else is going on, and its seats are final. */
  readonly canFile: () => boolean;
  /** A file's name, from its title. */
  readonly fileName: (title: string) => string;
  /** The words of a refusal, as an error that says them as they are. */
  readonly refusal: (words: string) => unknown;
  /** Why nothing was made, in the camp's words. */
  readonly failed: (notDone: string, error: unknown) => string;
  /** What was said before goes, and nothing else can be started. */
  readonly started: () => void;
  /** Saves the sheets as a file. */
  readonly saves: (sheets: readonly Sheet[], file: string) => Promise<void>;
  /** Puts the rosters on the page, to be printed once they are drawn, and taken off after. */
  readonly onPaper: (paper: Paper) => Promise<void>;
  readonly tells: (status: string) => void;
  /** Takes `line` back if it is still what is said, wherever the person is: it says what is under way, and nothing else does. */
  readonly untell: (line: string) => void;
  /** `yields`: never said over what is said already. */
  readonly problem: (problem: { words: string; yields: boolean }) => void;
  /** `isHere`: its seats are on screen, so the cursor goes back to the menu. */
  readonly ended: (isHere: boolean) => void;
}
export interface SeatFiling {
  /** The Download menu's rows. */
  readonly menu: () => readonly MenuRow[];
  /** Each ends once all of it is said, and does nothing unless the seats are final and nothing is going on. */
  readonly download: (kind: FileKind) => Promise<void>;
  readonly print: () => Promise<void>;
}

export function seatFiling<
  Info extends RunInfo,
  On extends Shown,
  View extends FilesView
>(
  open: Pick<OpenRun<Info, On>, "state">,
  place: FilingPlace<View>,
  page: FilingPage
): SeatFiling {
  let held: {
    readonly runId: string;
    readonly revision: unknown;
    readonly words: unknown;
    readonly read: FilesRead;
  } | null = null;

  const viewNow = (): On | null => {
    const { state } = open;
    return state.is === "open" && state.run.is === "open"
      ? state.run.view
      : null;
  };

  /** The run as the files read it: read once for a run, its revision and the camp's words. */
  async function readOf(view: On): Promise<FilesRead> {
    const [runId, revision, words] = [
      view.run.id,
      view.revision,
      page.wordsAre()
    ];
    if (
      held?.runId === runId &&
      held.revision === revision &&
      held.words === words
    ) {
      return held.read;
    }
    const { download, run, board } = await place.read(runId);
    const read = readFiles(download, run, board, page.words(), page.says);
    // One made while the core gave no answer isn't kept: trying again reads it again.
    held = board.chosen.known ? { runId, revision, words, read } : null;
    return read;
  }

  /** The same steps for both: read, make what is asked, say how it ended. */
  async function filing(
    notDone: string,
    /** What a screen reader hears while it goes on. */
    underWay: string,
    make: (read: FilesRead) => Promise<string | null>
  ): Promise<void> {
    const view = viewNow();
    if (view === null || !page.canFile()) {
      return;
    }
    const { run } = view;
    const isHere = (): boolean => {
      const { state } = open;
      return (
        state.is === "open" &&
        state.run.is !== "none" &&
        state.run.id === run.id
      );
    };
    const named = (text: string): string =>
      isHere() ? text : `${run.name}: ${text}`;
    page.started();
    page.tells(underWay);
    try {
      const said = await make(await readOf(view));
      if (said !== null) {
        page.tells(named(said));
      } else {
        page.untell(underWay);
      }
    } catch (error) {
      page.untell(underWay);
      page.problem({
        words: named(page.failed(notDone, error)),
        yields: !isHere()
      });
    } finally {
      page.ended(isHere());
    }
  }

  return {
    menu: () => menuOf(page.words()),
    download: (kind) =>
      filing("Nothing was downloaded.", "Making the file…", async (read) => {
        const made = fileOf(kind, read, page.activityNames());
        if ("refused" in made) {
          throw page.refusal(made.refused);
        }
        const file = page.fileName(titleOf(read, made.what));
        await page.saves(made.sheets, file);
        return `Downloaded ${file}.${made.note ? ` ${made.note}` : ""}`;
      }),
    print: () =>
      filing(
        "The rosters weren't printed.",
        "Preparing the rosters…",
        async (read) => {
          await page.onPaper(paperOf(read, titleOf(read, "rosters")));
          return null;
        }
      )
  };
}
