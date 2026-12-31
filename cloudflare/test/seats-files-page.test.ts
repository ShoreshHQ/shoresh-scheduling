/**
 * The online page's own join of the files and the paper (`app/seats/filing.ts`), over two weeks: what a screen
 * reader hears while a file is being made is never left on the other week (ELECT-5.12). The rules are in
 * `seats-files-rules.test.ts`; this runs the join itself, bundled as the page has it.
 */
import assert from "node:assert/strict";
import { it } from "node:test";
import { answered } from "./seats-files-answered.ts";
import { heard, ONE, onWeekOne, viewOf } from "./seats-saves-page.ts";
import { ON_THE_PAGE, todaysCode } from "./todays.ts";
import { filesNow } from "./todays-files.ts";
import { seatsOnThePage } from "./todays-seats.ts";

const REPO = new URL("../..", import.meta.url).pathname;
const OPEN = "ElectiveSeatsController.runDownload";

interface Page {
  status: string;
  error: string | null;
  printout: unknown;
  printPending: boolean;
  print: () => Promise<void>;
  file: (kind: string) => Promise<void>;
}
interface Bundle {
  readonly pageOver: (open: unknown, words: readonly object[]) => Page;
  readonly answerWith: (door: Record<string, () => Promise<unknown>>) => void;
}

const bundle = (await todaysCode(
  `
import { buildTerms } from "c/terms";
import { Filing } from "${REPO}cloudflare/app/seats/filing.ts";
export { answerWith } from "${REPO}cloudflare/app/door/shared/calls.ts";
class Screen {
  static open = null;
  static t = null;
  open = Screen.open;
  t = Screen.t;
  terms = {};
  isFinal = true;
  busy = false;
  status = "";
  error = null;
  focusAfter = null;
  printout = null;
  printPending = false;
  printStyleLoaded = true;
  _setup = null;
  template = { querySelector: () => null };
  whereShown() { return ""; }
}
export const pageOver = (open, words) => {
  Screen.open = open;
  Screen.t = buildTerms(words);
  const page = new (Filing(Screen))();
  return Object.assign(page, {
    print: () => page.printRosters(),
    file: (kind) => page.download(kind)
  });
};
`,
  ON_THE_PAGE
)) as Bundle;

/** Week 1's files asked for, and held; the camp's place answers `answer` when it is let go. */
async function asked(fails: boolean) {
  const page = await seatsOnThePage();
  const run = (await filesNow()).downloadOfSeed(1);
  const download = await answered(page, run, false);
  let release = (): void => undefined;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  bundle.answerWith({
    [OPEN]: async () => {
      await gate;
      return fails ? Promise.reject(new Error("Try later.")) : download;
    }
  });
  const at = await onWeekOne(viewOf(ONE, { revision: 3 }));
  const screen = bundle.pageOver(at.open, run.words);
  return { at, screen, release };
}

it("the line that says the rosters are being got ready is gone from Week 2, once Week 1's are on paper", async () => {
  const { at, screen, release } = await asked(false);
  const held = screen.print();
  await heard();
  assert.equal(screen.status, "Preparing the rosters…");
  await at.goesToWeekTwo();
  release();
  await held;
  assert.equal(screen.status, "");
  assert.equal(screen.printPending, true);
});

it("the line that says a file is being made is gone from Week 2, once Week 1's failed, and the failure is named", async () => {
  const { at, screen, release } = await asked(true);
  const held = screen.file("rosters");
  await heard();
  assert.equal(screen.status, "Making the file…");
  await at.goesToWeekTwo();
  release();
  await held;
  assert.equal(screen.status, "");
  assert.match(
    screen.error ?? "",
    /^Chugim · Week 1: Nothing was downloaded\. /
  );
});
