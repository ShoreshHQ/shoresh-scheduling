/**
 * What a tab keeps of a camp is found again by the camp's fixed name, not by the address of the file it
 * came from, which changes with every build (app/page/start.ts); and the page starts the engine's file
 * coming as the page opens, before the camp is read.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import { campWithTimes } from "../app/camps.ts";
import { campInThisTab, fileOf, tab } from "./app-doors.ts";
import { answerRow, keptAnswer } from "../app/door/learned-book.ts";

const FILE = fileOf(campWithTimes("medium"));
const MORE = `${FILE}#a-later-build`;
const learned = answerRow({
  id: "g-g00-division",
  question: "guessed|old|division|g00",
  answer: "any",
  guess: "g00|division",
  savedAt: "2026-07-03T12:00:00.000Z",
  answeredOn: "2026-07-03"
});

describe("a camp kept in a tab", () => {
  it("is found again under the same name when the build's file has another address", async () => {
    const storage = tab();
    const first = campInThisTab(
      FILE,
      storage,
      undefined,
      "../camps/medium.json"
    );
    await first.seasons();
    first.keep([keptAnswer(learned)]);
    const later = campInThisTab(
      MORE,
      storage,
      undefined,
      "../camps/medium.json"
    );
    await later.seasons();
    assert.equal(later.kept("learned").length, 1);
  });

  it("is not found under another name, nor another camp's", async () => {
    const storage = tab();
    const first = campInThisTab(
      FILE,
      storage,
      undefined,
      "../camps/medium.json"
    );
    await first.seasons();
    first.keep([keptAnswer(learned)]);
    const other = campInThisTab(
      FILE,
      storage,
      undefined,
      "../camps/small.json"
    );
    await other.seasons();
    assert.equal(other.kept("learned").length, 0);
  });
});

describe("the page that opens a camp", () => {
  const start = readFileSync(
    path.resolve(import.meta.dirname, "../app/page/start.ts"),
    "utf8"
  );

  it("keeps a camp by its fixed name, never by the build's own address", () => {
    assert.match(start, /`\.\.\/camps\/\$\{key\}\.json`/);
    assert.match(
      start,
      /campInThisTab\(\s*`\$\{ASSETS\}camps\/\$\{key\}\.json`/
    );
  });

  it("starts the engine's file coming before the camp is read, so no first question waits to start it", () => {
    const warmed = start.indexOf("core.warm()");
    const read = start.indexOf("camp.seasons()");
    const answers = start.indexOf("answerWith(doorOver(camp))");
    assert.ok(warmed > 0 && warmed < answers, "before any call is answered");
    assert.ok(answers < read, "and so before the camp is read");
  });
});
