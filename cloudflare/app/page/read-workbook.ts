/**
 * An Excel file a person chose, read in a worker of its own (file-worker.ts), so that the page goes on
 * working whatever is in the file. One that takes too long, or more memory than a worker gets, is given
 * up, and the person told. Files are read one at a time: each has the time and memory to itself.
 *
 * The app's build puts this where today's `readImportFile` reads a workbook (build.ts).
 */
import { ASSETS } from "./assets.ts";
import { didntCome, refusal, takesTooMuch } from "./file-bytes.ts";
import type { FileRead, FromFileWorker } from "./file-messages.ts";

/** Measured (README.md, "Files"): the largest honest file takes a quarter of it on a slow computer. */
const LONGEST_MS = 30_000;
/** For the worker's own files to come, over a slow line. */
const LONGEST_TO_COME_MS = 60_000;

function readAlone(file: File): Promise<FileRead> {
  const worker = new Worker(`${ASSETS}file-worker.js`);
  return new Promise<FileRead>((resolve, reject) => {
    const giveUp = (why: Error, ms: number): ReturnType<typeof setTimeout> =>
      setTimeout(() => {
        reject(why);
      }, ms);
    let why = didntCome();
    let timer = giveUp(why, LONGEST_TO_COME_MS);
    worker.addEventListener(
      "message",
      (event: MessageEvent<FromFileWorker>) => {
        const { data } = event;
        clearTimeout(timer);
        if ("ready" in data) {
          why = takesTooMuch();
          timer = giveUp(why, LONGEST_MS);
          worker.postMessage(file);
        } else if ("read" in data) {
          resolve(data.read);
        } else {
          reject(
            data.refused === null ? new Error(data.why) : refusal(data.refused)
          );
        }
      }
    );
    // Its files didn't come, or, once it was reading, it ran out of memory.
    worker.addEventListener("error", (event) => {
      event.preventDefault();
      clearTimeout(timer);
      reject(why);
    });
  }).finally(() => {
    worker.terminate();
  });
}

let last: Promise<unknown> = Promise.resolve();
export function readWorkbook(file: File): Promise<FileRead> {
  const read = last.then(() => readAlone(file));
  last = read.catch(() => undefined);
  return read;
}
