/**
 * What the elective files are made of on this page: the run as `runDownload` answers it, matched up and
 * with its board (board.ts), and the words other screens give (c/lists' formula guard, days, clocks). What
 * the files hold is `screens/seats/files.ts`; filing.ts joins it to today's page.
 */
import { headingMeaning } from "c/choicesReader";
import { sanitizeCell, sheetName } from "c/lists";
import { dayLabel, shortClock } from "c/scheduleViews";
import { article, shortDate, type Terms } from "c/terms";
import { UNREAD } from "todays/electiveSeats/chosenWords";
import {
  readFiles,
  type Download,
  type FileSays,
  type FilesRead,
  type FilesView,
  wordsOfFiles
} from "../../../screens/seats/files.ts";
import { readRun } from "../../../screens/seats/reading.ts";
import type { AnsweredView } from "../core/chosen.ts";
import { buildBoard, timeWords } from "./board.ts";

export const SAYS: FileSays = {
  guard: sanitizeCell,
  day: (date) => dayLabel(date).label,
  clock: shortClock,
  shortDate,
  timeWords,
  sheetName,
  headingUse: (heading) => headingMeaning(heading)?.use ?? null,
  unread: UNREAD
};

/** Everything the files share, for a run the door gave for them. */
export function filesRead(
  download: Download<AnsweredView & FilesView>,
  t: Terms
): FilesRead {
  const run = readRun(download.view);
  return readFiles(
    download,
    run,
    buildBoard(run, t),
    wordsOfFiles({ ...t, aIn: (term) => article(t.sIn(term)) }),
    SAYS
  );
}
