/**
 * What a tab keeps of a camp is found again by the camp's fixed name, not by the address of the file it
 * came from, which changes with every build (app/page/start.ts); and the page (app/page/open-app.ts) starts the engine's file
 * coming as the page opens, before the camp is read.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import { campWithTimes } from "../app/camps.ts";
import { campKeptAs, fileOf, tab, written } from "./app-doors.ts";
import { answerRow, keptAnswer } from "../app/door/learned/learned-book.ts";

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
    const first = campKeptAs("medium", FILE, storage);
    await first.seasons();
    first.keep([keptAnswer(learned)]);
    await written(first);
    const later = campKeptAs("medium", MORE, storage);
    await later.seasons();
    assert.equal(later.kept("learned").length, 1);
  });

  it("is not found under another name, nor another camp's", async () => {
    const storage = tab();
    const first = campKeptAs("medium", FILE, storage);
    await first.seasons();
    first.keep([keptAnswer(learned)]);
    await written(first);
    const other = campKeptAs("small", FILE, storage);
    await other.seasons();
    assert.equal(other.kept("learned").length, 0);
  });
});

describe("why what a tab kept isn't used", () => {
  const OTHER = fileOf(campWithTimes("small"));

  it("is 'updated' when the camp's own file is another now, and the camp is as its file has it", async () => {
    const storage = tab();
    const first = campKeptAs("medium", FILE, storage);
    await first.seasons();
    first.keep([keptAnswer(learned)]);
    await written(first);
    const later = campKeptAs("medium", OTHER, storage);
    await later.seasons();
    assert.equal(later.howLost, "updated");
    assert.equal(later.isLost, true);
    assert.equal(later.kept("learned").length, 0);
  });

  it("is 'unread' when what the tab kept can't be read", async () => {
    const storage = tab();
    storage.setItem("app-kept medium", "[{");
    const camp = campKeptAs("medium", FILE, storage);
    await camp.seasons();
    assert.equal(camp.howLost, "unread");
  });

  it("is nothing when what was kept is used, and when nothing was kept", async () => {
    const storage = tab();
    const first = campKeptAs("medium", FILE, storage);
    await first.seasons();
    assert.equal(first.howLost, null);
    first.keep([keptAnswer(learned)]);
    await written(first);
    const again = campKeptAs("medium", FILE, storage);
    await again.seasons();
    assert.equal(again.howLost, null);
  });
});

describe("the page that opens a camp", () => {
  const source = (name: string): string =>
    readFileSync(
      path.resolve(import.meta.dirname, `../app/page/${name}`),
      "utf8"
    );
  const start = source("start.ts");
  const open = source("open-app.ts");

  it("keeps a camp by its fixed name, never by the build's own address", () => {
    assert.match(start, /nameOf\(key\)/);
    assert.match(
      start,
      /openApp\(\s*\{ kind: "preview", file: `\$\{ASSETS\}camps\/\$\{key\}\.json` \}/
    );
  });

  it("starts the engine's file coming before the camp is read, so no first question waits to start it", () => {
    const warmed = open.indexOf("core.warm()");
    const read = open.indexOf("camp.seasons()");
    const answers = open.indexOf("answerWith(withLinkedGiven(doorOver(camp)");
    assert.ok(warmed > 0 && warmed < answers, "before any call is answered");
    assert.ok(answers < read, "and so before the camp is read");
  });

  it("says one sentence for an updated camp and the old one for a camp that can't be read", () => {
    assert.match(
      start,
      /howLost === "updated"\) \{\s*say\("This camp was updated, so it's back to how it started\."\);\s*\} else if \(howLost === "unread"\) \{\s*say\(\s*"Your changes in this tab couldn't be read, so this camp is back to how it started\."/
    );
  });
});
