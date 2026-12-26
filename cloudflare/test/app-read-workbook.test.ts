/**
 * How the page has its Excel files read by a worker (app/page/read-workbook.ts), with a worker of the
 * test's own: what it says is handed on, and one that never comes, never ends or dies is given up.
 */
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it, mock } from "node:test";
import type { FromFileWorker } from "../app/page/file-messages.ts";
import { readWorkbook } from "../app/page/read-workbook.ts";

let all: Reader[] = [];
class Reader extends EventTarget {
  readonly given: File[] = [];
  isStopped = false;
  readonly from: string;
  constructor(from: string) {
    super();
    this.from = from;
    all.push(this);
  }
  postMessage(file: File): void {
    this.given.push(file);
  }
  terminate(): void {
    this.isStopped = true;
  }
  says(data: FromFileWorker): void {
    this.dispatchEvent(new MessageEvent("message", { data }));
  }
}
const file = (name: string): File => new File(["made up"], name);
const book = { name: "a.xlsx", sheets: [] };
/** The worker reading now, once the page has had its turn. */
async function reader(): Promise<Reader> {
  await new Promise(setImmediate);
  const last = all.at(-1);
  assert.ok(last);
  return last;
}
/** What came of it, looked at when the test asks. */
const settled = (read: Promise<unknown>): Promise<unknown> =>
  read.catch((error: unknown) => error);
const inOwnWords = (message: string): Error =>
  Object.assign(new Error(message), { ownWords: true, importRefused: true });
const TOO_MUCH = inOwnWords(
  "That file is too big to open. Nothing was imported. Save a copy with only the sheets you need, and try again."
);

describe("an Excel file read in the background", () => {
  const { Worker: worker } = globalThis;
  beforeEach(() => {
    Object.assign(globalThis, { Worker: Reader });
    all = [];
    mock.timers.enable({ apis: ["setTimeout"] });
  });
  afterEach(() => {
    globalThis.Worker = worker;
    mock.timers.reset();
  });

  it("is given once its reader has come, and what is read is handed on", async () => {
    const read = readWorkbook(file("a.xlsx"));
    const its = await reader();
    // Where it is, among the files the build wrote, is test/app-addresses.test.ts's to say.
    assert.match(its.from, /^\.\.\/v\/[\w-]+\/file-worker\.js$/);
    assert.equal(its.given.length, 0);
    its.says({ ready: true });
    assert.equal(its.given[0]?.name, "a.xlsx");
    assert.equal(its.isStopped, false);
    its.says({ read: book });
    assert.equal(await read, book);
    assert.ok(its.isStopped);
  });

  it("is refused in the import's own words, or as one that can't be read, saying why to the console", async () => {
    const refused = settled(readWorkbook(file("a.xlsx")));
    const its = await reader();
    its.says({ ready: true });
    its.says({ refused: "Too many sheets.", why: "Error" });
    assert.deepEqual(await refused, inOwnWords("Too many sheets."));
    const broken = settled(readWorkbook(file("b.xlsx")));
    (await reader()).says({ refused: null, why: "it has no end" });
    assert.deepEqual(await broken, new Error("it has no end"));
  });

  it("is given up when it takes too long, counted from when it was given, and its reader stopped", async () => {
    const read = settled(readWorkbook(file("a.xlsx")));
    const its = await reader();
    mock.timers.tick(59_000);
    its.says({ ready: true });
    mock.timers.tick(29_000);
    await new Promise(setImmediate);
    assert.equal(its.isStopped, false);
    mock.timers.tick(1000);
    assert.deepEqual(await read, TOO_MUCH);
    assert.ok(its.isStopped);
  });

  it("is given up when its reader dies of it", async () => {
    const read = settled(readWorkbook(file("a.xlsx")));
    const its = await reader();
    its.says({ ready: true });
    const event = new Event("error", { cancelable: true });
    its.dispatchEvent(event);
    assert.deepEqual(await read, TOO_MUCH);
    assert.ok(its.isStopped && event.defaultPrevented);
  });

  it("can't be read when the reader itself never comes, which is no fault of the file's", async () => {
    for (const fail of [
      (its: Reader) => its.dispatchEvent(new Event("error")),
      () => {
        mock.timers.tick(60_000);
      }
    ]) {
      const read = settled(readWorkbook(file("a.xlsx")));
      const its = await reader();
      fail(its);
      assert.deepEqual(
        await read,
        inOwnWords("Reload the page and try again.")
      );
      assert.ok(its.isStopped);
    }
  });

  it("waits for the one before it, whatever came of that", async () => {
    const first = settled(readWorkbook(file("a.xlsx")));
    const second = readWorkbook(file("b.xlsx"));
    const its = await reader();
    assert.equal(all.length, 1);
    its.dispatchEvent(new Event("error"));
    await first;
    const next = await reader();
    assert.equal(all.length, 2);
    next.says({ ready: true });
    assert.equal(next.given[0]?.name, "b.xlsx");
    next.says({ read: book });
    assert.equal(await second, book);
  });
});
